/* Manual, private SEA tariff catalog. PDF reading is local; no automatic price inference. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const admin = () => window.ibtCurrentProfile?.role === 'admin' && window.ibtCurrentProfile?.active !== false;
  const internal = () => ['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active !== false;
  const offers = {
    '2.0TD':['ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4','ABI'],
    '3.0TD':['ABF 6P','ABI'],
    '6.1TD':['ABI']
  };
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let catalog = [];
  let loading = null;
  let requestNo = 0;
  let mounted = false;
  const status = (message) => { const el=$('seaTariffStatus'); if(el) el.textContent=message; };
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
  const api = () => window.ibtSupabase;
  function reset(){
    requestNo++;
    catalog = [];
    if ($('seaTariffHistory')) $('seaTariffHistory').replaceChildren();
    if ($('seaPdfText')) $('seaPdfText').textContent='';
    if ($('seaPdfInput')) $('seaPdfInput').value='';
    if ($('seaTariffForm')) { $('seaTariffForm').reset(); fillOffers(); }
    status('');
  }
  async function refresh(){
    if(!internal() || !api()) { reset(); return []; }
    const token=++requestNo;
    const task = api().rpc('get_sea_tariff_catalog');
    loading=task;
    try {
      const {data,error}=await task;
      if(token!==requestNo || !internal()) return [];
      if(error) throw error;
      if(!Array.isArray(data)) throw Error('Catálogo privado no disponible');
      catalog=data;
      drawHistory();
      status('');
      return catalog.slice();
    } catch (error) {
      if(token===requestNo) { catalog=[]; drawHistory(); status('No se pudo consultar el tarifario privado: '+error.message); }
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
      for(const field of energy.slice(1)){field.readOnly=true;field.title='Precio único P1-P3';}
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
      const {data,error}=await api().rpc('create_sea_tariff_draft',payload);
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
  async function readPdf(){
    const file=$('seaPdfInput')?.files?.[0];
    const text=$('seaPdfText');
    if(!file || !text || !admin()) return;
    text.textContent='Extrayendo texto en el navegador…';
    if(file.type!=='application/pdf' || file.size>12*1024*1024){
      text.textContent='Selecciona un PDF de hasta 12 MB.'; return;
    }
    try{
      const pdfjs=await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
      const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
      const lines=[];
      for(let page=1;page<=Math.min(doc.numPages,20);page++){
        const items=(await (await doc.getPage(page)).getTextContent()).items;
        lines.push('--- Página '+page+' ---');
        lines.push(items.map(item=>String(item.str||'')).join(' '));
      }
      text.textContent=lines.join('\n').slice(0,60000);
      status('Texto disponible solo para revisión local. Copia manualmente los precios contrastados; no se ha enviado el PDF ni se han activado ofertas.');
    }catch(error){text.textContent='No se ha podido leer el PDF localmente: '+error.message;}
  }
  function mount(){
    if(mounted || !$('settingsView')) return;
    mounted=true;
    const card=document.createElement('section');
    card.id='seaTariffSettings'; card.className='card';card.hidden=true;
    card.innerHTML='<div class="section-head"><div><p class="eyebrow">Configuración comercial privada</p><h2>Tarifario SEA</h2><p class="subtitle">Importación manual, revisión y versiones. Solo administradores. Ningún precio se publica en GitHub.</p></div></div>'
      +'<div class="sea-tariff-admin"><div class="sea-tariff-form"><label>PDF oficial (solo lectura local)<input id="seaPdfInput" type="file" accept=".pdf,application/pdf"></label><pre id="seaPdfText" class="sea-pdf-preview" aria-live="polite"></pre>'
      +'<form id="seaTariffForm"><div class="sea-fields"><label>Tarifa<select id="seaTariffAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option></select></label>'
      +'<label>Oferta<select id="seaTariffOffer"></select></label><label>Versión<input id="seaTariffVersion" maxlength="100" required placeholder="Ej. 2026-11"></label>'
      +'<label>Documento fuente<input id="seaTariffSource" maxlength="200" required placeholder="Nombre del PDF oficial"></label>'
      +'<label>Fecha del documento<input id="seaTariffDocumentDate" type="date"></label><label>Vigente desde<input id="seaTariffFrom" type="date" required></label>'
      +'<label>Vigente hasta (si se acredita)<input id="seaTariffUntil" type="date"></label></div>'
      +'<div id="seaTariffPeriods"></div><p id="seaTariffHint"></p>'
      +'<button class="primary" type="submit" id="seaSaveDraft">Guardar borrador</button></form></div>'
      +'<div><h3>Histórico de versiones</h3><div id="seaTariffHistory" class="sea-history"></div></div></div>'
      +'<p id="seaTariffStatus" role="status" aria-live="polite"></p>';
    $('settingsView').append(card);
    const style=document.createElement('style'); style.textContent=
      '.sea-tariff-admin{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:20px;align-items:start}.sea-fields,.sea-periods{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}.sea-fields label,.sea-periods label,.sea-tariff-form>label{display:grid;gap:4px}.sea-pdf-preview{max-height:160px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;max-width:100%;margin:12px 0}.sea-history{max-height:470px;overflow:auto}.sea-version{display:flex;align-items:center;gap:12px;justify-content:space-between;padding:10px 0;border-bottom:1px solid #d5e0df;font-size:13px}.sea-version button{flex-shrink:0}';
    document.head.append(style);
    $('seaTariffAccess').addEventListener('change',fillOffers);
    $('seaTariffOffer').addEventListener('change',renderPeriods);
    $('seaTariffForm').addEventListener('submit',saveDraft);
    $('seaPdfInput').addEventListener('change',()=>void readPdf());
    fillOffers();
  }
  window.IBTSeaTariffs=Object.freeze({
    refresh, selectTariff, getCatalog:()=>internal()?catalog.slice():[]
  });
  const sync=()=>{
    mount();
    const card=$('seaTariffSettings');
    if(card) card.hidden=!admin();
    if(admin()) void refresh(); else reset();
  };
  window.addEventListener('ibt-role-changed',sync);
  $('settingsNav')?.addEventListener('click',()=>{ if(admin()) void refresh(); });
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});
  else sync();
})();
