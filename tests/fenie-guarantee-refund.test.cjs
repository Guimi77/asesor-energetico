'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const parser=require('../fenie-parser.js');
const normalizer=require('../pdf-text-normalizer.js');
const file={name:'synthetic-guarantee-refund.pdf'};
const label='Devoluci\u00f3n de Garant\u00edas seg\u00fan Real Decreto 88/2026';
const eur='\u20ac';
const plain=x=>JSON.parse(JSON.stringify(x));

// Entirely synthetic fixture. No private invoice, identity or meter values.
function invoice(refundLines=[label+' -25,00 '+eur],total='29,51'){
  const page=[
    'FENIE ENERGIA','Raz\u00f3n Social: EMPRESA SINTETICA','NIF / CIF: B00000000',
    'CUPS: ES0000000000000000AA','Dir. Suministro: CALLE SINTETICA 1',
    'Contrato Acceso: TEST-ACCESS Tarifa: 3.0TD','Empresa Distribuidora: DISTRIBUIDORA SINTETICA',
    'Fecha de Factura: 15/11/2026','Periodo Facturaci\u00f3n: 01/11/2026 - 10/11/2026 (10 d\u00edas)',
    'Factura N\u00ba: SYNTH-GUARANTEE-001','N\u00ba de Contrato: CO-2026-SYNTHETIC',
    'Tipo Contrato: Indexado','Fecha fin del contrato de suministro: 31/12/2027',
    'T\u00e9rmino energ\u00eda variable',
    ...[10,20,30,0,0,40].map((kwh,i)=>`P${i+1}: 0,010000 ${eur}/kWh + 0,020000 ${eur}/kWh + 0,070000 ${eur}/kWh = 0,100000 ${eur}/kWh x ${kwh},00 kWh = ${kwh/10},00 ${eur}${i===0?' 10,00 '+eur:''}`),
    'T\u00e9rmino de potencia',
    ...Array.from({length:6},(_,i)=>`P${i+1}: 0,020000 ${eur}/kW d\u00eda + 0,030000 ${eur}/kW d\u00eda + 0,050000 ${eur}/kW d\u00eda = 0,100000 ${eur}/kW d\u00eda x 5,000 kW x 10 d\u00edas = 5,00 ${eur}${i===0?' 30,00 '+eur:''}`),
    'Excesos de Potencia',
    ...Array.from({length:6},(_,i)=>`P${i+1}: 0,00 x 1,000000 = 0,00 ${eur}${i===0?' 0,00 '+eur:''}`),
    'Energ\u00eda reactiva',
    ...Array.from({length:5},(_,i)=>`P${i+1}: 0,00 kVArh 1,00 0,00 kVArh x 0,000000${eur}/kVArh = 0,00 ${eur}${i===0?' 0,00 '+eur:''}`),
    'Bono social 1,00 '+eur,'Impuesto electricidad 5,00% s/ 41,00 2,05 '+eur,
    'Alquiler Equipo medida (N\u00ba Contador SYNTH-METER): 2,00 '+eur,
    'IVA 21,00% s/ 45,05 9,46 '+eur,...refundLines,'TOTAL FACTURA: '+total+eur
  ];
  const rawPages=[[],[
    {str:'Max\u00edmetro (kW)',transform:[1,0,0,1,10,200]},
    ...Array.from({length:6},(_,i)=>({str:'2,00',transform:[1,0,0,1,100+50*i,200]}))
  ]];
  return {pages:[page,[]],raw:rawPages,rawPages,text:page.join('\n')};
}
function historyApi(fenie=parser){
  const source=fs.readFileSync('xtra-history.js','utf8');
  const prefix=source.slice(0,source.indexOf('function fenieShadowStatus('))
    .replace(/^import[^\n]*\n/gm,'').replace(/^pdfjsLib\.GlobalWorkerOptions[^\n]*\n/gm,'');
  const ctx={window:{IBTFenieParser:fenie,IBT_PARSER_VERSION:'app-test'},document:{querySelector:()=>null},console};
  vm.createContext(ctx);
  vm.runInContext(prefix+'\nglobalThis.api={extractFenie,extractFenieLegacy,fenieHistoryFromNormalized,compareFenieHistoryModels,fenieHistoryShadowSummary};',ctx);
  return ctx.api;
}

test('guarantee refund: signed credit reconciles without changing energy, power or taxes',()=>{
  const d=invoice(),row=parser.parse(d,file,{parserVersion:'app-test'}),model=parser.parseNormalized(d,file);
  assert.equal(row.guaranteeRefund,-25);
  assert.equal(row.other,-22);
  assert.equal(row.total,29.51);
  assert.equal(row.accounted,29.51);
  assert.equal(row.diff,0);
  assert.equal(row.balanced,true);
  assert.equal(row.readOk,true);
  assert.equal(row.kwh,100);
  assert.equal(row.energy,10);
  assert.equal(row.power,30);
  assert.equal(row.tax,2.05);
  assert.equal(row.vat,9.46);
  assert.equal(row.parserVersion,'app-test');
  assert.equal(row.parserRevision,parser.revision);
  assert.equal(model.parser.revision,parser.revision);
  assert.equal(model.costs.guaranteeRefundEur,-25);
  assert.equal(model.validation.completeness.guarantee_refund,'extracted');
  assert.deepEqual(model.adjustments,[{
    concept:'Devoluci\u00f3n de garant\u00edas',category:'guarantee_refund',amount_eur:-25,direction:'credit',
    legal_reference:'Real Decreto 88/2026',source_text:label+' -25,00 '+eur,status:'extracted'
  }]);
  assert.deepEqual(model.energy,parser.parseNormalized(invoice([],'54,51'),file).energy);
  assert.deepEqual(model.taxLines,parser.parseNormalized(invoice([],'54,51'),file).taxLines);
});

test('guarantee refund: absent is null, not an actual zero',()=>{
  const d=invoice([],'54,51'),row=parser.parse(d,file),m=parser.parseNormalized(d,file);
  assert.equal(row.guaranteeRefund,null);
  assert.equal(row.readOk,true);
  assert.equal(m.costs.guaranteeRefundEur,null);
  assert.equal(m.validation.completeness.guarantee_refund,'not_present');
  assert.deepEqual(m.adjustments,[]);
});
test('guarantee refund: explicitly printed zero is retained with provenance',()=>{
  const d=invoice([label+' 0,00 '+eur],'54,51'),m=parser.parseNormalized(d,file);
  assert.equal(m.costs.guaranteeRefundEur,0);
  assert.equal(m.adjustments.length,1);
  assert.equal(m.adjustments[0].direction,'neutral');
  assert.equal(m.validation.completeness.guarantee_refund,'extracted');
  assert.equal(m.validation.readOk,true);
});
for(const amount of ['-25,00','- 25,00','\u221225,00','\u2212 25,00']){
  test('guarantee refund: preserves signed amount '+amount,()=>{
    const row=parser.parse(normalizer.normalizeData(invoice([label+' '+amount+' '+eur])),file);
    assert.equal(row.guaranteeRefund,-25);
    assert.equal(row.readOk,true);
  });
}
test('guarantee refund: standalone amount immediately below label is supported',()=>{
  const row=parser.parse(invoice([label,'-25,00 '+eur]),file);
  assert.equal(row.guaranteeRefund,-25);
  assert.equal(row.readOk,true);
  assert.equal(row.guaranteeRefundDetail.items[0].source_text,label+'\n-25,00 '+eur);
});
test('guarantee refund: thousands, credit invoices and singular accentless label',()=>{
  const row=parser.parse(invoice(['Devolucion de Garantia -1.025,00 '+eur],'-970,49'),file);
  assert.equal(row.guaranteeRefund,-1025);
  assert.equal(row.total,-970.49);
  assert.equal(row.readOk,true);
});
for(const [name,lines] of [
  ['missing amount',[label]],
  ['positive amount',[label+' 25,00 '+eur]],
  ['explicit positive amount',[label+' +25,00 '+eur]],
  ['two euro amounts',[label+' -10,00 '+eur+' -25,00 '+eur]],
  ['four decimals',[label+' -25,0000 '+eur]],
  ['malformed thousands',[label+' -1.25,00 '+eur]],
  ['missing currency',[label+' -25,00']],
  ['duplicate rows',[label+' -25,00 '+eur,label+' -25,00 '+eur]],
  ['invalid sign',[label+' --25,00 '+eur]],
  ['unbounded integer',[label+' -99999999999999999999,00 '+eur]],
  ['cannot borrow another concept',[label,'Otro concepto -25,00 '+eur]]
]){
  test('guarantee refund fails closed: '+name,()=>{
    // Even when all other concepts add up, an unreadable refund blocks saving.
    const d=invoice(lines,'54,51'),row=parser.parse(d,file),m=parser.parseNormalized(d,file);
    assert.equal(row.guaranteeRefund,null);
    assert.equal(row.readOk,false);
    assert.equal(row.balanced,false);
    assert.match(row.readMessage,/garant/);
    assert.equal(m.validation.completeness.guarantee_refund,'unreliable');
    assert.equal(m.validation.readOk,false);
    assert.deepEqual(m.adjustments,[]);
  });
}
test('guarantee refund: does not read a footnote after TOTAL or a different concept',()=>{
  const d=invoice([],'54,51');d.pages[0].push(label+' -25,00 '+eur);d.text=d.pages.flat().join('\n');
  assert.equal(parser.parse(d,file).guaranteeRefund,null);
  const r=parser.parse(invoice(['Otro ajuste -25,00 '+eur]),file);
  assert.equal(r.guaranteeRefund,null);
  assert.equal(r.readOk,false);
  assert.equal(r.diff,-25);
});
test('guarantee refund: never uses the balance difference as the refund',()=>{
  const r=parser.parse(invoice([label+' -25,00 '+eur],'29,00'),file);
  assert.equal(r.guaranteeRefund,-25);
  assert.equal(r.diff,-0.51);
  assert.equal(r.readOk,false);
});
test('guarantee refund: native and legacy history agree including provenance and completeness',()=>{
  const d=invoice(),api=historyApi(),legacy=api.extractFenieLegacy(d,file),
    model=parser.parseNormalized(d,file,{parserVersion:'app-test',completenessVersion:'energy-2026.11.12.2'}),
    portable=api.fenieHistoryFromNormalized(model,file),result=api.extractFenie(d,file);
  assert.deepEqual(plain(api.compareFenieHistoryModels(legacy,portable)),{ok:true,fields:[]});
  assert.equal(result.other,-22);
  assert.equal(result.accounted,29.51);
  assert.equal(result.diff,0);
  assert.equal(result.parserVersion,parser.revision);
  assert.deepEqual(plain(result.adjustments),model.adjustments);
  assert.equal(result.completeness.guarantee_refund,'extracted');
  assert.equal(api.fenieHistoryShadowSummary().mismatches,0);
});
test('guarantee refund: history fallback keeps the refund when portable normalization is unavailable',()=>{
  const p={...parser,parseNormalized:undefined},api=historyApi(p),r=api.extractFenie(invoice(),file);
  assert.equal(r.diff,0);
  assert.equal(r.adjustments[0].amount_eur,-25);
  assert.equal(r.parserVersion,parser.revision);
  assert.equal(api.fenieHistoryShadowSummary().mismatches,1);
});
test('guarantee refund: unrelated portable discrepancies still use legacy protection',()=>{
  const p={...parser,parseNormalized(...args){const model=parser.parseNormalized(...args);model.energy.totalKwh=999;return model;}};
  const api=historyApi(p),r=api.extractFenie(invoice(),file);
  assert.equal(r.kwh,100);
  assert.equal(r.adjustments[0].amount_eur,-25);
  assert.equal(api.fenieHistoryShadowSummary().mismatches,1);
});
test('guarantee refund: repeated reads do not accumulate or mutate source data',()=>{
  const d=invoice(),before=JSON.stringify(d),api=historyApi();
  assert.deepEqual(parser.parse(d,file),parser.parse(d,file));
  assert.deepEqual(plain(api.extractFenie(d,file)),plain(api.extractFenie(d,file)));
  assert.equal(JSON.stringify(d),before);
  assert.equal(api.fenieHistoryShadowSummary().checked,1);
});
test('guarantee refund: cache markers match the changed parser, history and bootstrap',()=>{
  const html=fs.readFileSync('index.html','utf8'),boot=fs.readFileSync('auth-bootstrap.js','utf8');
  for(const [name,host] of [['fenie-parser.js',html],['xtra-history.js',boot],['auth-bootstrap.js',html]]){
    const bytes=fs.readFileSync(name),hash=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex').slice(0,12);
    assert.ok(host.includes(name+'?v='+hash),name);
  }
});

async function persistSynthetic(d,role='admin'){
  const source=fs.readFileSync('xtra-history.js','utf8');
  const prefix=source.slice(0,source.indexOf('async function renderSummary('))
    .replace(/^import[^\n]*\n/gm,'').replace(/^pdfjsLib\.GlobalWorkerOptions[^\n]*\n/gm,'');
  const row=parser.parse(d,file),calls=[];
  const ctx={window:{IBTFenieParser:parser,IBT_PARSER_VERSION:'app-test',ibtCurrentProfile:{role},
    ibtSupabase:{rpc:async(name,args)=>{calls.push({name,payload:plain(args.p_payload)});return {data:{ok:true,mode:'inserted'}};}}},
    document:{querySelector:()=>null},console,data:d,main:{status:row.readOk?'Correcta':'Error',balance:row.balanced?'OK':'ERROR',...row}};
  vm.createContext(ctx);
  vm.runInContext(prefix+'\nreadPdf=async()=>data;waitForMainRow=async()=>main;globalThis.persist=persistOne;',ctx);
  return {result:await ctx.persist(file),calls};
}
for(const role of ['admin','staff','client']){
  test('guarantee refund: '+role+' persistence payload keeps one identified credit and no duplicate sum',async()=>{
    const {result,calls}=await persistSynthetic(invoice(),role);
    assert.equal(result.ok,true);
    const expected=role==='client'?'submit_client_energy_invoice_v1':'upsert_xtra_energy_history_v3';
    assert.equal(calls[0].name,expected);
    const p=calls[0].payload;
    assert.equal(p.validated,true);
    assert.equal(p.other_cost_eur,-22);
    assert.equal(p.accounted_eur,29.51);
    assert.equal(p.total_eur,29.51);
    assert.equal(p.difference_eur,0);
    assert.equal(p.adjustments.length,1);
    assert.equal(p.adjustments[0].amount_eur,-25);
    assert.equal(p.adjustments[0].category,'guarantee_refund');
    assert.equal(p.adjustments[0].source_text,label+' -25,00 '+eur);
    assert.equal(p.source_completeness.guarantee_refund,'extracted');
    assert.equal(p.parser_version,parser.revision);
    assert.equal(p.electricity_tax_eur,2.05);
    assert.equal(p.vat_eur,9.46);
  });
}
test('guarantee refund: invalid reading is stopped before any persistence call',async()=>{
  const {result,calls}=await persistSynthetic(invoice([label],'54,51'));
  assert.equal(result.skipped,true);
  assert.equal(result.reason,'crosscheck_failed');
  assert.deepEqual(calls,[]);
});
test('guarantee refund: consumption regularization remains distinct and history still promotes the validated correction',()=>{
  const d=invoice([
    'Regularizaci\u00f3n Consumo Periodo 01/10/2026 al 31/10/2026 10,00 '+eur,
    label+' -25,00 '+eur
  ],'39,51'),row=parser.parse(d,file),model=parser.parseNormalized(d,file),h=historyApi().extractFenie(d,file);
  assert.equal(row.readOk,true);
  assert.equal(row.kwh,100);
  assert.equal(row.regularizationConsumption,10);
  assert.equal(row.guaranteeRefund,-25);
  assert.deepEqual(model.adjustments.map(x=>[x.category,x.amount_eur]),[['consumption_regularization',10],['guarantee_refund',-25]]);
  assert.equal(h.other,-12);
  assert.equal(h.accounted,39.51);
  assert.equal(h.diff,0);
  assert.deepEqual(plain(h.adjustments),model.adjustments);
});
