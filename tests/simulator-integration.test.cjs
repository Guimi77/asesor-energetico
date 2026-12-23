const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const index = read('index.html');
const master = read('master-v2.js');
const ui = read('simulator-ui.js');
const candidates = read('simulator-candidate-ui.js');
const tariffUI = read('simulator-tariff-ui.js');
const invoiceAdapter = read('simulator-invoice-adapter.js');
const pdfUI = read('simulator-pdf-ui.js');
const app = read('app.js');
const tariff = read('supabase/migrations/20261210144500_private_sea_tariff_catalog.sql');
const simulations = read('supabase/migrations/20261210150500_private_ebt_simulations.sql');
const possible = read('supabase/migrations/20261210153500_private_ebt_possible_clients.sql');
const blobHash = contents => {
 const bytes = Buffer.from(contents);
 return crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex').slice(0,12);
};
test('real native navigation keeps Análisis then Simulador and renders one simulator', () => {
 assert.match(index, /data-view="analisis"[^>]*>[^<]*Análisis<\/a><a id="simuladorNav" data-view="simulador"/);
 assert.match(index, /id="simuladorView" class="app-view hidden"/);
 assert.match(master, /simulador:\s*\[/);
 assert.match(master, /sim-supply/);
 assert.match(master, /IBTSimulator\?\.openForSupply/);
 assert.match(index, /id="simSupplyFromEditor"/);
});
test('all simulator script cache versions match actual Git blob content', () => {
 for(const file of ['simulator-core.js','simulator-ui.js','simulator-invoice-adapter.js','simulator-pdf-ui.js','simulator-tariff-ui.js','simulator-candidate-ui.js','master-v2.js','app.js']) {
   const expected = file+'?v='+blobHash(read(file));
   assert.ok(index.includes(expected), 'Missing current cache hash: '+expected);
 }
});
test('supply and invoice read adapter refuses stale, overlapping and invalid invoices', () => {
 assert.match(ui, /validation_status==='valid'/);
 assert.match(ui, /\.is\('superseded_by',null\)/);
 assert.match(ui, /\.eq\('supply_id',id\)/);
 assert.match(ui, /if\(token!==invoiceToken/);
 assert.match(ui, /validateStoredInvoiceRanges/);
 assert.match(invoiceAdapter, /Periodos solapados/);
 assert.match(ui, /['"]?invoice_power_periods['"]?/);
 assert.match(ui, /['"]?invoice_energy_periods['"]?/);
});
test('simulator does not write master or invoices, no persistence before explicit save', () => {
 assert.doesNotMatch(ui,/\.from\(['"](?:clients|supplies|invoices)['"]\)\s*\.\s*(?:insert|upsert|update|delete)\s*\(/);
 assert.match(ui,/function saveSimulation\(\)/);
 assert.match(ui,/\.rpc\('save_ebt_simulation'/);
 assert.match(candidates,/\.rpc\('preview_ebt_possible_client'/);
 assert.match(candidates,/\.rpc\('register_ebt_possible_client'/);
 assert.match(candidates,/window\.confirm/);
});
test('contractual FEE is read-only and converted before editable simulation', () => {
 assert.match(ui, /get_internal_supply_commercial_fee/);
 assert.match(ui, /\['energy',shape\[1\],1000\]/);
 assert.match(ui, /\['power',shape\[0\],365\]/);
 assert.doesNotMatch(ui, /set_internal_supply_commercial_fee/);
});
test('PDF reading uses shared parsers without enabling OCR or mutating invoice diagnostics',()=>{
 assert.match(app,/IBTInvoiceReader=Object.freeze/);
 assert.match(app,/parseInvoiceFile\(file,\{recordDiagnostics:false,allowOcr:false,maxPages:25\}\)/);
 assert.match(app,/if\(recordDiagnostics\)capturePdfJsPage/);
 assert.match(app,/if\(!allowOcr\)return parseInvoice\(original,file\)/);
 assert.match(pdfUI,/reader\.readOnly\(file\)/);
 assert.match(pdfUI,/adapter\.aggregate\(rows/);
 assert.match(pdfUI,/applyPdfDraft\(draft\)/);
 assert.match(pdfUI,/simPdfApply/);
 assert.doesNotMatch(pdfUI,/\.(?:insert|upsert|update|delete|upload|rpc)\(/);
 assert.match(invoiceAdapter,/no se distribuye el total/i);
 assert.match(invoiceAdapter,/Hay periodos facturados solapados/);
 assert.doesNotMatch(invoiceAdapter,/\blocalStorage\b/);
 assert.doesNotMatch(invoiceAdapter,/\bfetch\s*\(/);
});
test('historical prefill does not invent an average contracted power',()=>{
 assert.match(ui,/Potencia P.*distinta en el histórico/);
 assert.doesNotMatch(ui,/contracted_kw\)\*.*billing_days/);
});
test('tariff PDF preview reuses shared PDF.js and destroys its worker', () => {
 assert.match(app, /previewText:async\(file\)=>/);
 assert.match(app, /if\(doc.numPages>20\)throw Error/);
 assert.match(app, /await task.destroy\(\)/);
 assert.match(app, /adminTariffReaderAllowed\(\)/);
 assert.match(tariffUI, /reader\.previewText\(file\)/);
 assert.match(tariffUI, /token!==previewNo/);
 assert.doesNotMatch(tariffUI, /await import\('https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js/);
});
test('async calculation, persistence and history discard stale sessions and CUPS', () => {
 assert.match(ui, /calcRevision\+\+/);
 assert.match(ui, /if\(revision!==calcRevision \|\| !roleOK\(\)\)\{/);
 assert.match(ui, /p_input:structuredClone\(lastInput\),p_result:structuredClone\(calculation\)/);
 assert.match(ui, /if\(!roleOK\(\) \|\| revision!==calcRevision\)return/);
 assert.match(ui, /request!==historyRequest/);
 assert.match(ui, /selectedSupplyId!==\(supply\?\.supplyId\|\|null\)/);
});
test('reviewed PDF CUPS stays locked until a fresh manual simulation', () => {
 assert.match(ui, /\$\('simCups'\)\.readOnly=true;/);
 assert.match(ui, /const canonical=adapter\.cupsKey\(draft\.cups\)/);
 assert.match(ui, /if\(\$\('simCups'\)\)\$\('simCups'\)\.readOnly=false/);
});
test('contract PDF includes the normalized reviewed CUPS when no master supply is linked', () => {
 assert.match(ui, /const cups=supply\?\.cups\|\|enteredCups\(\)\|\|'';/);
 assert.match(ui, /'CUPS: '\+cups/);
 assert.match(ui, /pdf\.render\(jsPDF,\{identity,lines\}\)\.save\(pdf\.filename\(identity\)\)/);
});
test('late historic invoice and contractual FEE preloads never overwrite a reviewed PDF', () => {
 assert.match(ui, /const startRevision=calcRevision/);
 assert.match(ui, /startRevision!==calcRevision/);
 assert.match(ui, /const id=next\?\.supplyId,token=invoiceToken,startRevision=calcRevision/);
 assert.match(ui, /hasPdf=false;\s*invoiceToken\+\+;\s*invalidate\(\{render:false\}\);\s*dataOrigin=\{type:'local_pdf_common_parsers'/);
});
test('historic preload rejects tariff header totals that disagree with period details', () => {
 assert.match(ui, /validateStoredDetailTotals/);
 assert.match(ui, /consumption_kwh,energy_cost_eur,power_cost_eur/);
 assert.match(ui, /if\(!integrity\?\.ok\)/);
 assert.match(invoiceAdapter, /El coste de potencia por periodos no coincide/);
 assert.match(invoiceAdapter, /\['consumption_kwh','consumption_kwh','consumo',0\.15\]/);
 assert.match(invoiceAdapter, /'El '\+unit\+' por periodos no coincide/);
});
test('annual historical consumption is not inferred from partial or gapped invoice ranges', () => {
 assert.match(ui, /ranges\.continuous && \(days===365\|\|days===366\)/);
 assert.match(ui, /items\.every\(inv=>number\(inv\.consumption_kwh\)!==null\)/);
 assert.match(ui, /Consumo anual pendiente: no hay 365\/366 días consecutivos comprobables/);
 assert.match(invoiceAdapter, /continuous:parsed\.every/);
});
test('tariff and simulation migrations fail closed with private tables and role RPCs', () => {
 for(const [text,table] of [
   [tariff,'sea_tariff_versions'],[simulations,'ebt_simulations'],[possible,'ebt_possible_clients']
 ]) {
   assert.ok(text.includes('private.'+table));
   assert.ok(text.includes('alter table private.'+table+' enable row level security;'));
   assert.ok(text.includes('revoke all on private.'+table+' from public'));
 }
 assert.match(tariff,/indexed_formula_unverified/);
 assert.match(tariff,/incomplete_or_invalid_prices/);
 assert.match(simulations,/pending_review/);
 assert.match(simulations,/idempotency_conflict/);
 assert.match(possible,/cups_belongs_to_other_client/);
 assert.match(possible,/contradictory_client_identity/);
 assert.match(possible,/candidate_supply_race_requires_review/);
 assert.match(possible,/status='inactive'/);
 assert.match(possible,/v_write->>'mode' is distinct from 'inserted'/);
 assert.match(candidates,/suministro prospectivo inactivo/);
});
test('role and private PDF controls are present without automatic Drive sync', () => {
 assert.match(tariffUI,/window\.ibtCurrentProfile\?\.role === 'admin'/);
 assert.match(tariffUI,/get_sea_tariff_catalog/);
 assert.match(tariffUI,/create_sea_tariff_draft/);
 assert.match(tariffUI,/activate_sea_tariff/);
 assert.match(app,/file\.arrayBuffer\(\)/);
 assert.match(tariffUI,/reader\.previewText\(file\)/);
 assert.doesNotMatch(tariffUI,/(?:drive\.google\.com|synchronizeDrive|syncDriveTariff)/i);
 assert.match(ui,/Fórmula indexada sin todos los componentes reales/);
 assert.match(ui,/Más de 30\.000 kWh\/año/);
});
