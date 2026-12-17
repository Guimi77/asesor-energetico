/* Manual, private SEA tariff catalog. PDF reading is local; no automatic price inference. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const admin = () => window.ibtCurrentProfile?.role === 'admin' && window.ibtCurrentProfile?.active !== false;
  const internal = () => ['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active !== false;
  const offers = {
    '2.0TD':['ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4','ABI'],
    '3.0TD':['ABF 6P','ABF 1P P0','ABF 6P P0','ABI'],
    '6.1TD':['ABF 6P P0','ABI']
  };
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let catalog = [];
  let loading = null;
  let requestNo = 0;
  let previewNo = 0;
  let mounted = false;
  let pdfReview = null;
  let pdfName = '';
  let formDirty = false;
  let importSession = '';
  const sessionKey = () => [window.ibtCurrentProfile?.id,window.ibtCurrentProfile?.role,window.ibtCurrentProfile?.active].join('|');
  function clearPdfReview(){
    pdfReview=null;pdfName='';
    if($('seaPdfText'))$('seaPdfText').closest('details').hidden=true;
    if($('seaPdfReview'))$('seaPdfReview').hidden=true;
    if($('seaPdfOffers'))$('seaPdfOffers').replaceChildren();
    if($('seaPdfTable'))$('seaPdfTable').replaceChildren();
    if($('seaPdfSummary'))$('seaPdfSummary').textContent='';
    if($('seaPdfApply'))$('seaPdfApply').disabled=true;
  }
  const status = (message) => { const el=$('seaTariffStatus'); if(el) el.textContent=message; };
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
  const api = () => window.ibtSupabase;
  function reset(){
    requestNo++;
    previewNo++;
    clearPdfReview();formDirty=false;
    catalog = [];
    if ($('seaTariffHistory')) $('seaTariffHistory').replaceChildren();
    if ($('seaPdfText')) $('seaPdfText').textContent='';
    if ($('seaPdfInput')) $('seaPdfInput').value='';
    if ($('seaTariffForm')) { $('seaTariffForm').reset(); $('seaTariffForm').classList.remove('sea-imported');$('seaMetaToggle').hidden=true;fillOffers(); }
    status('');
  }
  async function refresh({strict=false}={}){
    if(!internal() || !api()) { reset(); if(strict)throw Error('Catálogo privado SEA no disponible.'); return []; }
    const token=++requestNo;
    const task = api().rpc('get_sea_tariff_catalog');
    loading=task;
    try {
      const {data,error}=await task;
      if(token!==requestNo || !internal()){if(strict)throw Error('Consulta del catálogo SEA sustituida.');return [];}
      if(error) throw error;
      if(!Array.isArray(data)) throw Error('Catálogo privado no disponible');
      catalog=data;
      window.dispatchEvent(new Event('ibt-sea-tariffs-changed'));
      drawHistory();
      status('');
      return catalog.slice();
    } catch (error) {
      if(token===requestNo) { catalog=[]; window.dispatchEvent(new Event('ibt-sea-tariffs-changed')); drawHistory(); status('No se pudo consultar el tarifario privado: '+error.message); }
      if(strict)throw error;
      return [];
    } finally { if(loading===task) loading=null; }
  }
  function selectTariff(access,offer,when){
    if(!internal()) return null;
    return window.EBTSimulatorCore?.selectTariff(catalog,access,offer,when) || null;
  }
  function drawHistory(){
    const body=$('seaTariffHistory');
    if(!body || !admin()) return;
    body.replaceChildren();
    if(!catalog.length) { body.textContent='Sin versiones cargadas. Las ofertas permanecerán bloqueadas.'; return; }
    for(const entry of catalog){
      const article=document.createElement('article');
      article.className='sea-version';
      const text=document.createElement('div');
      text.textContent=[entry.access,entry.offer,entry.version,entry.from,
        entry.until ? 'a '+entry.until : 'sin fin indicado',
        entry.state === 'active' ? 'ACTIVA' : 'BORRADOR',
        entry.annualKwhMax ? ('Límite anual '+entry.annualKwhMax.toLocaleString('es-ES')+' kWh') : '',
        entry.source_label || ''].join(' · ');
      article.append(text);
      if(entry.state==='draft'){
        const button=document.createElement('button');
        button.type='button';button.className='secondary';button.textContent='Validar y activar';
        button.addEventListener('click',()=>activate(entry.id,button));article.append(button);
      }
      body.append(article);
    }
  }
  const numbers = kind => [...document.querySelectorAll('#seaTariffPeriods input[data-kind="'+kind+'"]')];
  const val = input => {
    const raw=input.value.trim().replace(',','.');
    if(!raw) return null;
    if(!/^\d+(?:\.\d{1,8})?$/.test(raw)) throw Error('Precio inválido en '+input.getAttribute('aria-label'));
    const n=Number(raw);
    if(!Number.isFinite(n)||n>10000) throw Error('Precio fuera de rango en '+input.getAttribute('aria-label'));
    return n;
  };
  function renderPeriods(){
    const access=$('seaTariffAccess')?.value || '2.0TD',offer=$('seaTariffOffer')?.value||'';
    const [np,ne]=window.EBTSimulatorCore.periods[access];
    const make = (kind,count,unit) => '<section><h4>'+ (kind==='power'?'Potencia':'Energía')+' ('+unit+')</h4><div class="sea-periods">'
      +Array.from({length:count},(_,i)=>'<label>P'+(i+1)+' <input data-kind="'+kind+'" type="text" inputmode="decimal" aria-label="'+kind+' P'+(i+1)+'" placeholder="Sin dato"'+(offer==='ABI'?' disabled':'')+'></label>').join('')
      +'</div></section>';
    $('seaTariffPeriods').innerHTML=make('power',np,'€/kW/día')+make('energy',ne,'€/kWh');
    if(offer.startsWith('ABF 1P')){
      const energy=numbers('energy');
      energy[0].addEventListener('input',()=>{
        for(const target of energy.slice(1)) target.value=energy[0].value;
      });
      for(const field of energy.slice(1)){field.readOnly=true;field.title='Precio único en todos los periodos';}
    }
    $('seaTariffHint').textContent=offer==='ABI'
      ?'Oferta indexada: guardar borrador sin inventar precios de mercado. Su activación queda bloqueada hasta validar la fórmula.'
      :'Introduce los precios base exactos. Campos vacíos = pendientes, nunca cero.';
  }
  function fillOffers(){
    const access=$('seaTariffAccess').value;
    $('seaTariffOffer').replaceChildren(...offers[access].map(name=>new Option(name,name)));
    renderPeriods();
  }
  async function saveDraft(event){
    event.preventDefault();
    if(!admin()) return;
    const button=$('seaSaveDraft');
    button.disabled=true;status('Guardando borrador privado…');
    try{
      const payload={
        p_access:$('seaTariffAccess').value,
        p_offer:$('seaTariffOffer').value,
        p_version:$('seaTariffVersion').value.trim(),
        p_from:$('seaTariffFrom').value||null,
        p_until:$('seaTariffUntil').value||null,
        p_source:$('seaTariffSource').value.trim(),
        p_document_date:$('seaTariffDocumentDate').value||null,
        p_power:numbers('power').map(val),
        p_energy:numbers('energy').map(val)
      };
      if(!date(payload.p_from) || !payload.p_source || payload.p_version.length<2)
        throw Error('Indica versión, documento y fecha de entrada en vigor comprobadas.');
      const limit=$('seaTariffAnnualLimit').value;
      if(limit){
        const maximum=Number(limit);
        if(!Number.isSafeInteger(maximum)||maximum<1||maximum>1000000)throw Error('Límite anual no válido.');
        payload.p_annual_kwh_max=maximum;
      }else if(payload.p_offer.endsWith(' P0'))throw Error('Indica el límite anual de la oferta P0.');
      const {data,error}=await api().rpc(limit?'create_sea_tariff_draft_with_limit':'create_sea_tariff_draft',payload);
      if(error) throw error;
      if(data?.ok!==true) throw Error(data?.reason||'Guardado rechazado');
      await refresh();
      status('Borrador guardado. No se utilizará en simulaciones hasta validarlo y activarlo.');
    }catch(error){status('No se ha guardado: '+error.message);}
    finally{button.disabled=false;}
  }
  async function activate(id,button){
    if(!admin() || !id) return;
    button.disabled=true;
    status('Validando periodos y activando la versión…');
    try{
      const {data,error}=await api().rpc('activate_sea_tariff',{p_id:id});
      if(error) throw error;
      if(data?.ok!==true) throw Error(data?.reason||'No se puede activar');
      await refresh();
      status('Versión activada y auditada. Los cálculos históricos no cambian.');
    }catch(error){status('Activación bloqueada: '+error.message);}
    finally{button.disabled=false;}
  }
  function showPdfOffer(){
    const entry=pdfReview?.offers[Number($('seaPdfOffers')?.value)];
    const target=$('seaPdfTable');if(!entry||!target)return;
    const n=entry.energy.length,table=document.createElement('table');
    const row=(label,values,header=false)=>{
      const tr=document.createElement('tr');
      const th=document.createElement('th');th.scope='row';th.textContent=label;tr.append(th);
      for(let i=0;i<n;i++){
        const cell=document.createElement(header?'th':'td');
        if(header)cell.scope='col';
        cell.textContent=values[i]??'\u2014';tr.append(cell);
      }
      return tr;
    };
    const head=document.createElement('thead');head.append(row('Concepto',Array.from({length:n},(_,i)=>'P'+(i+1)),true));table.append(head);
    const body=document.createElement('tbody');
    body.append(row('Potencia (\u20ac/kW/a\u00f1o)',entry.printed.annual),row('Potencia (\u20ac/kW/d\u00eda)',entry.printed.daily),
      row('Energ\u00eda (\u20ac/kWh)',entry.kind==='indexed'?Array(n).fill('F\u00f3rmula indexada'):entry.printed.energy));
    table.append(body);target.replaceChildren(table);
    $('seaPdfApply').disabled=entry.kind!=='fixed';
    $('seaPdfOfferNote').textContent=entry.kind==='indexed'
      ?'La energ\u00eda es una f\u00f3rmula, no un precio fijo. Esta oferta se muestra para consulta, sin completar valores ni activarla.'
      :'Al aplicar se rellenan los precios diarios de potencia impresos y los precios de energ\u00eda. No se guarda ni se activa nada.';
  }
  function applyPdfOffer(){
    if(!admin()||!pdfReview||importSession!==sessionKey())return;
    const entry=pdfReview.offers[Number($('seaPdfOffers').value)];if(!entry||entry.kind!=='fixed')return;
    if(formDirty&&!window.confirm('Se sustituir\u00e1 el formulario por la oferta del PDF. No se modificar\u00e1 ninguna versi\u00f3n guardada. \u00bfContinuar?'))return;
    $('seaTariffAccess').value=entry.access;fillOffers();$('seaTariffOffer').value=entry.offer;renderPeriods();
    $('seaTariffVersion').value=pdfReview.documentMonth;
    // Legacy limits keep their historical rules; newer document conditions are versioned.
    $('seaTariffAnnualLimit').value=pdfReview.parser==='sea-agent-tables-v2'?
      pdfReview.conditions.find(c=>c.access===entry.access)?.annualKwhMax??'':'';
    $('seaTariffSource').value=pdfName.slice(0,200);
    // A month heading and a filename are not evidence of an exact effective date.
    for(const id of ['seaTariffDocumentDate','seaTariffFrom','seaTariffUntil'])$(id).value='';
    numbers('power').forEach((el,i)=>{el.value=entry.printed.daily[i];});
    numbers('energy').forEach((el,i)=>{el.value=entry.printed.energy[i];});
    formDirty=false;
    $('seaTariffForm').classList.add('sea-imported');$('seaMetaToggle').hidden=false;
    status('Oferta '+entry.access+' '+entry.offer+' pasada al formulario, pendiente de revisar. Indica la fecha de vigencia comprobada antes de guardar. El PDF solo indica '+pdfReview.documentMonth+'.');
  }
  async function readPdf(){
    const token=++previewNo,key=sessionKey();
    const file=$('seaPdfInput')?.files?.[0];
    const text=$('seaPdfText');clearPdfReview();
    if(text)text.textContent='';
    if(!file || !text || !admin()) return;
    status('Leyendo y comprobando las tablas del PDF localmente...');
    try{
      const reader=window.IBTInvoiceReader;
      if(!reader?.previewText)throw Error('Lector PDF com\u00fan no disponible');
      const extracted=await reader.previewText(file);
      if(token!==previewNo || key!==sessionKey() || !admin() || $('seaPdfInput')?.files?.[0]!==file)return;
      text.textContent=extracted;
      if(!window.EBTSeaPdfParser?.parse)throw Error('Lector de tablas no disponible. Recarga la aplicaci\u00f3n.');
      pdfReview=window.EBTSeaPdfParser.parse(extracted);pdfName=file.name;
      const fixed=pdfReview.offers.filter(o=>o.kind==='fixed').length;
      $('seaPdfOffers').replaceChildren(...pdfReview.offers.map((o,i)=>new Option(o.access+' '+o.offer+(o.kind==='indexed'?' (indexada: solo consulta)':''),String(i))));
      const selected=pdfReview.offers.findIndex(o=>o.access===$('seaTariffAccess').value&&o.offer===$('seaTariffOffer').value);
      if(selected>=0)$('seaPdfOffers').value=String(selected);
      $('seaPdfSummary').textContent=pdfReview.offers.length+' ofertas le\u00eddas: '+fixed+' fijas y '+(pdfReview.offers.length-fixed)+' indexadas. Documento '+pdfReview.documentMonth+'. Revisa la oferta y p\u00e1sala al formulario. No se ha guardado ninguna versi\u00f3n.';
      $('seaPdfReview').hidden=false;showPdfOffer();
      $('seaPdfText').closest('details').hidden=false;
      status('Tablas le\u00eddas para revisi\u00f3n. La fecha exacta de vigencia no consta en el documento y no se deduce del nombre del archivo.');
    }catch(error){
      if(token!==previewNo || key!==sessionKey() || !admin())return;
      clearPdfReview();status('No se han importado precios: '+error.message+' El formulario anterior no se ha cambiado.');
      if(!text.textContent)text.textContent='No se ha podido leer el PDF localmente.';
    }
  }
  function mount(){
    if(mounted || !$('settingsView')) return;
    mounted=true;
    const card=document.createElement('section');
    card.id='seaTariffSettings'; card.className='card';card.hidden=true;
    card.innerHTML='<div class="section-head"><div><p class="eyebrow">Configuración comercial privada</p><h2>Tarifario SEA</h2><p class="subtitle">Importación manual, revisión y versiones. Solo administradores. Ningún precio se publica en GitHub.</p></div></div>'
      +'<div class="sea-tariff-admin"><div class="sea-tariff-form"><div class="sea-import-panel"><h3>Importar tarifario PDF</h3><label>Seleccionar PDF (lectura local)<input id="seaPdfInput" type="file" accept=".pdf,application/pdf"></label>'
      +'<div id="seaPdfReview" class="sea-pdf-review" hidden><p id="seaPdfSummary" role="status"></p><label>Oferta detectada<select id="seaPdfOffers"></select></label><div id="seaPdfTable" class="sea-pdf-table" tabindex="0" role="region" aria-label="Precios extra\u00eddos por periodo"></div><p id="seaPdfOfferNote"></p><button id="seaPdfApply" type="button" class="secondary" disabled>Pasar oferta al formulario</button></div>'
      +'<details class="sea-audit" hidden><summary>Texto original extra\u00eddo (auditor\u00eda)</summary><pre id="seaPdfText" class="sea-pdf-preview"></pre></details></div>'
      +'<form id="seaTariffForm"><div class="sea-fields"><label>Tarifa<select id="seaTariffAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label>'
      +'<label>Oferta<select id="seaTariffOffer"></select></label><label class="sea-metadata">Versión<input id="seaTariffVersion" maxlength="100" required placeholder="Ej. 2026-11"></label><label>Límite anual (kWh)<input id="seaTariffAnnualLimit" type="number" step="1" min="1" max="1000000" placeholder="Regla anterior si se deja vacío"></label>'
      +'<label class="sea-metadata">Documento fuente<input id="seaTariffSource" maxlength="200" required placeholder="Nombre del PDF oficial"></label>'
      +'<label>Fecha del documento<input id="seaTariffDocumentDate" type="date"></label><label>Vigente desde<input id="seaTariffFrom" type="date" required></label>'
      +'<label>Vigente hasta (si se acredita)<input id="seaTariffUntil" type="date"></label></div>'
      +'<button type="button" class="secondary sea-meta-toggle" id="seaMetaToggle" hidden>Editar datos del documento</button><div id="seaTariffPeriods"></div><p id="seaTariffHint"></p>'
      +'<button class="primary" type="submit" id="seaSaveDraft">Guardar borrador</button></form></div>'
      +'<div class="sea-history-panel"><h3>Histórico de versiones</h3><div id="seaTariffHistory" class="sea-history"></div></div></div>'
      +'<p id="seaTariffStatus" role="status" aria-live="polite"></p>';
    $('settingsView').append(card);
    const style=document.createElement('style'); style.textContent=
      '.sea-tariff-admin{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:20px;align-items:start}.sea-fields,.sea-periods{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}.sea-fields label,.sea-periods label,.sea-tariff-form>label{display:grid;gap:4px}.sea-pdf-preview{max-height:160px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;max-width:100%;margin:12px 0}.sea-history{max-height:470px;overflow:auto}.sea-version{display:flex;align-items:center;gap:12px;justify-content:space-between;padding:10px 0;border-bottom:1px solid #d5e0df;font-size:13px}.sea-version button{flex-shrink:0}';
    style.textContent+='.sea-pdf-review{border:1px solid #95c8bf;border-radius:8px;padding:12px;margin:12px 0;min-width:0}.sea-pdf-review label{display:grid;gap:6px}.sea-pdf-table{overflow:auto;max-width:100%;margin:12px 0}.sea-pdf-table table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}.sea-pdf-table th,.sea-pdf-table td{padding:7px;border-bottom:1px solid #d5e0df;white-space:nowrap;text-align:right}.sea-pdf-table th:first-child{text-align:left}.sea-tariff-form{min-width:0}.sea-tariff-form select,.sea-tariff-form input{max-width:100%;min-width:0}.sea-tariff-form details{margin:12px 0}@media print{#seaTariffSettings{display:none!important}}';
    style.textContent += `
      #settingsView #seaTariffSettings{padding:0;min-width:0}
      #seaTariffSettings .sea-tariff-admin{display:grid;grid-template-columns:minmax(0,1fr);padding:0 20px 20px;gap:18px}
      #seaTariffSettings .sea-tariff-form{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
      #seaTariffSettings .sea-fields{grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px}
      #seaTariffSettings label{font-size:.82rem;font-weight:650;color:#52657b}
      #seaTariffSettings input,#seaTariffSettings select{font:inherit;color:#1d292d;background:#fff;border:1px solid var(--line);border-radius:8px;padding:9px 10px;width:100%;min-height:36px}
      #seaTariffSettings input:focus,#seaTariffSettings select:focus{outline:2px solid var(--bt-teal);outline-offset:1px}
      #seaTariffSettings input:read-only,#seaTariffSettings input:disabled{background:#f3f7f7}
      #seaTariffSettings form{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:16px;border:1px solid var(--line);border-radius:12px;padding:16px}
      #seaTariffSettings #seaTariffPeriods{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:16px}
      #seaTariffSettings #seaTariffPeriods section{background:#f6f9f9;border:1px solid var(--line);border-radius:8px;padding:14px}
      #seaTariffSettings .sea-periods{grid-template-columns:repeat(auto-fit,minmax(min(100%,95px),1fr));gap:10px}
      #seaTariffSettings h3,#seaTariffSettings h4{margin:0 0 12px;font-size:.95rem}
      #seaTariffSettings #seaSaveDraft{justify-self:end}
      #seaTariffSettings .sea-version{padding:12px;line-height:1.5;flex-wrap:wrap;overflow-wrap:anywhere}
      #seaTariffSettings .sea-version:nth-child(odd){background:#f6f9f9}
      #seaTariffSettings summary{cursor:pointer;font-weight:650;color:var(--bt-teal-deep)}
      #seaTariffSettings .sea-import-panel,#seaTariffSettings .sea-history-panel,#seaTariffSettings details{min-width:0;overflow-wrap:anywhere;border:1px solid var(--line);border-radius:8px;padding:12px;margin:0}
      #seaTariffSettings #seaTariffStatus{margin:0;padding:0 20px 16px;font-size:.82rem}
      #seaTariffSettings #seaTariffStatus:empty{display:none}
      #seaTariffSettings .sea-audit{margin-top:8px;font-size:.75rem}
      
      #seaTariffSettings .sea-fields{grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));max-width:1050px}
      #seaTariffSettings .sea-periods{grid-template-columns:repeat(auto-fit,minmax(min(100%,95px),140px))}
      #seaTariffSettings #seaTariffPeriods{max-width:1050px}
      #seaTariffSettings .sea-import-panel{max-width:1050px}
      #seaTariffSettings .sea-import-panel input[type=file]{max-width:480px}
      #seaTariffSettings .sea-metadata{font-size:.72rem}
      #seaTariffSettings .sea-imported .sea-metadata{display:none}
      #seaTariffSettings .sea-meta-toggle{justify-self:start;margin:0}
      #seaTariffSettings .sea-tariff-form,#seaTariffSettings form{gap:10px}
      #seaTariffSettings [hidden]{display:none!important}
      #seaTariffSettings #seaTariffPeriods section,#seaTariffSettings label{min-width:0}
      #seaTariffSettings .sea-pdf-table{min-width:0}
      @media(max-width:480px){#seaTariffSettings .sea-tariff-admin{padding:0 10px 10px}#seaTariffSettings form{padding:10px}#seaTariffSettings #seaTariffPeriods section{padding:8px}}
    `;
    document.head.append(style);
    $('seaMetaToggle').addEventListener('click',()=>{$('seaTariffForm').classList.remove('sea-imported');$('seaMetaToggle').hidden=true;});
    $('seaTariffAccess').addEventListener('change',fillOffers);
    $('seaTariffOffer').addEventListener('change',renderPeriods);
    $('seaTariffForm').addEventListener('submit',saveDraft);
    $('seaTariffForm').addEventListener('input',()=>{formDirty=true;});
    $('seaTariffForm').addEventListener('change',()=>{formDirty=true;});
    $('seaPdfOffers').addEventListener('change',showPdfOffer);
    $('seaPdfApply').addEventListener('click',applyPdfOffer);
    $('seaPdfInput').addEventListener('change',()=>void readPdf());
    fillOffers();
  }
  window.IBTSeaTariffs=Object.freeze({
    refresh, selectTariff, getCatalog:()=>internal()?catalog.slice():[]
  });
  const sync=()=>{
    mount();
    const key=sessionKey();if(key!==importSession){reset();importSession=key;}
    const card=$('seaTariffSettings');
    if(card) card.hidden=!admin();
    if(internal()) void refresh(); else reset();
  };
  window.addEventListener('ibt-role-changed',sync);
  $('settingsNav')?.addEventListener('click',()=>{ if(admin()) void refresh(); });
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});
  else sync();
})();
