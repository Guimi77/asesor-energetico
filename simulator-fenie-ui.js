/* Private admin import and independent fixed Feníe comparison. No source PDF leaves the browser. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const catalog=window.EBTFenieCatalog, domain=window.EBTFenieScenario;
const profile=()=>window.ibtCurrentProfile;
const internal=()=>['admin','staff'].includes(profile()?.role)&&profile()?.active!==false;
const admin=()=>internal()&&profile()?.role==='admin';
const key=()=>JSON.stringify([profile()?.id,profile()?.role,profile()?.active]);
const status=(id,value)=>{if($(id))$(id).textContent=value;};
const el=(tag,txt)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=txt;return node;};
const now=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
let versions=[],review=null,session=null,revision=0,readId=0,pending=false,catalogPending=false;
let variableEstimates=[], variableRequest=null, scenarioSave=null, scenarioReviewed=false, scenarioDisplay=null;
function refreshVariableEstimates(){
 if(!internal()||!window.ibtSupabase||variableRequest)return;
 const rev=revision,k=key();
 variableRequest=(async()=>{
  await Promise.resolve();
  try{
   const {data,error}=await window.ibtSupabase.from('fenie_variable_commission_estimates')
     .select('product,valid_from,valid_until,rate_min,rate_max,evidence_kind,source_label,monthly_contract_eur')
     .order('valid_from',{ascending:false});
   if(same(rev,k))variableEstimates=!error&&Array.isArray(data)?data:[];
  }catch{if(same(rev,k))variableEstimates=[];}
  finally{
   if(same(rev,k)){variableRequest=null;window.dispatchEvent(new Event('ibt-fenie-variable-estimates-changed'));}
  }
 })();
}
function variableEstimate(product,date){
 if(!internal()||!domain.date(date)||!catalog.products.some(p=>p.id===product))return null;
 const row=variableEstimates.find(r=>r.product===product&&domain.date(r.valid_from)&&domain.date(r.valid_until)
   &&r.valid_from<=date&&date<=r.valid_until);
 const min=Number(row?.rate_min),max=Number(row?.rate_max);
 return !!row&&row.rate_min!=null&&row.rate_max!=null&&min>=0&&max>=min&&max<=10000&&Number.isFinite(max)
   &&['product','product_range','family_range'].includes(row.evidence_kind)?
   {min,max,kind:row.evidence_kind,until:row.valid_until,source:String(row.source_label||''),
    monthly:row.monthly_contract_eur==null?null:Number(row.monthly_contract_eur)}:null;
}
const table=()=>window.ibtSupabase.from('fenie_fixed_tariff_versions');
const same=(rev,k)=>revision===rev&&key()===k&&internal();
const money=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'});

function paintReview(){
 const target=$('fenieReview');if(!target)return;
 target.replaceChildren();
 $('fenieSave').disabled=!review?.complete||pending;
 if(!review)return;
 if(!review.complete){
  for(const issue of review.issues)target.append(el('div',(issue.page?'Página '+issue.page+': ':'')+issue.message));
  return;
 }
 const list=el('table');const h=el('tr');
 for(const label of ['Producto','Potencia por periodo (€/kW/día)','Energía por periodo (€/kWh)','Oferta hasta'])h.append(el('th',label));
 list.append(h);
 for(const o of review.offers){
  const row=el('tr');
  const ps=(items,unique=false)=>(unique?[items[0]]:items).map((v,i)=>(unique?'Único':'P'+(i+1))+': '+v.toLocaleString('es-ES',{maximumFractionDigits:8})).join(' · ');
  for(const t of [o.offer,ps(o.power),ps(o.energy,o.mode==='single'),o.until])row.append(el('td',t));
  list.append(row);
 }
 target.append(list);
}

async function readFile(file){
 if(!admin())return;
 review=null;paintReview();
 const id=++readId,rev=revision,k=key();
 if(!file)return;
 try{
  status('fenieAdminStatus','Leyendo localmente…');
  const pages=await window.IBTInvoiceReader.previewTariffPages(file);
  if(!same(rev,k)||!admin()||id!==readId)return;
  review=window.EBTFeniePdfParser.parsePages(pages);
  paintReview();
  status('fenieAdminStatus',review.complete?review.offers.length+' ofertas fijas listas para revisar. Indexadas omitidas: '+review.indexedCount+'.':'No se puede guardar un tarifario incompleto.');
 }catch{
  if(same(rev,k)&&admin()&&id===readId)status('fenieAdminStatus','No se pudo leer el PDF. Comprueba el formato y el tamaño.');
 }
}

function paintVersions(){
 const target=$('fenieVersions');if(!target)return;
 target.replaceChildren();
 if(!admin())return;
 for(const v of versions){
  const row=el('p',v.effective_from+' · '+(v.state==='active'?'Activo':'Borrador'));
  if(v.state==='draft'){
   const button=el('button','Activar tras revisar');button.type='button';button.className='secondary';
   button.addEventListener('click',()=>void activate(v.id));row.append(' ',button);
  }
  target.append(row);
 }
}
function refresh({strict=false}={}){
 const unavailable=()=>Error('Catálogo privado Feníe no disponible.');
 const result=p=>p.then(data=>{if(data===null&&strict)throw unavailable();return data??[];});
 if(!internal()||!window.ibtSupabase)return result(Promise.resolve(null));
 refreshVariableEstimates();
 if(catalogPending)return result(catalogPending);
 const rev=revision,k=key();
 catalogPending=(async()=>{
  await Promise.resolve();
  try{
   const {data,error}=await table().select('id,effective_from,state,offers').order('effective_from',{ascending:false});
   if(!same(rev,k))return null;
   if(error||!Array.isArray(data))throw Error();
   versions=data;paintVersions();calculate(false);
   return structuredClone(versions);
  }catch{
   if(same(rev,k)){
    versions=[];paintVersions();
    status('fenieAdminStatus','Catálogo privado no disponible.');
    status('fenieResult','Catálogo privado no disponible.');
   }
   return null;
  }finally{
   if(same(rev,k)){
    catalogPending=false;
    window.dispatchEvent(new Event('ibt-fenie-tariffs-changed'));
   }
  }
 })();
 return result(catalogPending);
}
async function save(event){
 event.preventDefault();
 if(!admin()||!review?.complete||pending)return;
 const from=$('fenieStart').value;
 if(!domain.date(from)||review.offers.some(o=>o.until<from))return status('fenieAdminStatus','Indica una fecha inicial válida dentro de la vigencia del documento.');
 const rev=revision,k=key(),id=readId;pending=true;paintReview();
 try{
  const {error}=await table().insert({effective_from:from,offers:review.offers.map(o=>domain.stored(o.offer.startsWith('2.0TD:')?{...o,pricingModel:domain.fixed20PricingModel}:o))});
  if(!same(rev,k)||!admin())return;
  if(error)throw Error();
  if(id===readId){review=null;$('fenieFile').value='';}
  status('fenieAdminStatus','Borrador guardado en privado. Aún no se utiliza para simular.');
  await refresh();
 }catch{
  if(same(rev,k))status('fenieAdminStatus','No se pudo guardar el borrador privado.');
 }finally{if(same(rev,k)){pending=false;paintReview();}}
}
async function activate(id){
 if(!admin()||pending||!window.confirm('¿Has revisado los precios y la vigencia y quieres activar este tarifario fijo?'))return;
 const rev=revision,k=key();pending=true;
 try{
  const {data,error}=await table().update({state:'active'}).eq('id',id).eq('state','draft').select('id').single();
  if(!same(rev,k)||!admin())return;
  if(error||data?.id!==id)throw Error();
  status('fenieAdminStatus','Tarifario fijo activado.');await refresh();
 }catch{
  if(same(rev,k))status('fenieAdminStatus','No se pudo activar. Puede haber otra versión activa con la misma fecha.');
 }finally{if(same(rev,k))pending=false;}
}

function mountSettings(){
 if(!admin()||!$('settingsView')||$('fenieSettings'))return;
 const card=el('section');card.id='fenieSettings';card.className='card';
 card.innerHTML=`<h2>Tarifario fijo Feníe</h2><p>El PDF se lee en este equipo. Solo se guardan precios estructurados y fechas en el catálogo privado.</p>
  <form id="fenieImport"><label>PDF Feníe <input id="fenieFile" type="file" accept=".pdf,application/pdf"></label>
  <div class="table-wrap" id="fenieReview"></div>
  <label>Válido para ofertas desde <input id="fenieStart" type="date" required></label>
  <button class="secondary" id="fenieSave" type="submit" disabled>Guardar borrador</button></form>
  <p id="fenieAdminStatus" role="status"></p><h3>Versiones</h3><div id="fenieVersions"></div>`;
 $('settingsView').append(card);
 $('fenieFile').addEventListener('change',()=>void readFile($('fenieFile').files?.[0]));
 $('fenieImport').addEventListener('submit',save);
}
const chosen=()=>catalog.products.find(x=>x.id===$('fenieProduct')?.value);
function mountScenario(){
 if(!internal()||!$('simulatorMount')?.children.length||$('fenieScenario'))return;
 const view=el('details');view.id='fenieScenario';view.className='sim-documents';
 view.innerHTML=`<summary>Consumos de las dos franjas Feníe</summary>
  <p>Potencia y energía antes de impuestos. No modifica la factura, el histórico, ni la oferta de Energía BT.</p>
  <div class="sim-fields">
  <label>Producto <select id="fenieProduct"></select></label>
  <label>Fecha de oferta <input id="fenieDate" type="date"></label>
  <label>Días <input id="fenieDays" type="number" step="1" min="1"></label>
  <label>Consumo anual acreditado (kWh) <input id="fenieAnnual" type="number" min="0" step="any"></label>
  <label id="fenieShareField" hidden>Consumo anual en P3 (%) <input id="fenieShare" type="number" min="0" max="100" step="any"></label>
  <label>Coste actual comparable (€), opcional <input id="fenieCurrent" type="number" min="0" step="any"></label>
  </div>
  <div id="fenieQuantities" class="sim-fields"></div>
  <label id="feniePublicField" hidden><input id="feniePublicCharge" type="checkbox"> Recarga de acceso público acreditada</label>
  <label id="fenieBandsField" hidden><input id="fenieBands" type="checkbox"> Consumos de las dos franjas Feníe acreditados</label>
  <p><button class="secondary" id="fenieCopyInputs" type="button">Tomar datos del simulador</button>
  <button class="primary" id="fenieCalculate" type="button">Comparar fijo Feníe</button>
  <button class="secondary" id="fenieSaveScenario" type="button" disabled>Guardar simulación</button></p><p id="fenieResult" role="status" aria-live="polite"></p>`;
 $('simulatorMount').append(view);
 $('fenieDate').value=now();
 $('fenieProduct').append(...catalog.products.map(p=>new Option(p.access+' · '+p.name,p.id)));
 $('fenieProduct').addEventListener('change',paintFields);
 $('fenieCalculate').addEventListener('click',()=>calculate(true));
 $('fenieCopyInputs').addEventListener('click',copyInputs);
 $('fenieSaveScenario').addEventListener('click',()=>{
   const request=scenarioSave;
   void window.IBTSimulator?.saveFenie?.(request,$('fenieSaveScenario'),message=>status('fenieResult',message),()=>request===scenarioSave);
 });
 view.addEventListener('input',event=>{
   forgetScenario();
   if(event.target.id==='fenieDate')window.IBTSimulator?.syncFenieScenarioDate?.(chosen()?.id,event.target.value);
   status('fenieResult','');window.dispatchEvent(new Event('ibt-fenie-evidence-changed'));
 });
 view.addEventListener('toggle',()=>{if(view.open)void refresh();});
 paintFields();
}
function read(id){
 const input=$(id);
 if(!input||!input.value||!input.validity.valid)return null;
 return Number(input.value);
}
function inputField(label,id){
 const node=el('label',label+' '),input=el('input');input.type='number';input.id=id;input.step='any';input.min='0';
 node.append(input);return node;
}
function clearScenarioSave(){
 scenarioSave=null;
 if($('fenieSaveScenario'))$('fenieSaveScenario').disabled=true;
}
function forgetScenario(){
 scenarioReviewed=false;scenarioDisplay=null;clearScenarioSave();
 window.IBTSimulator?.paintFenieComparison?.({});
 window.IBTSimulator?.setFenieBandContract?.();
}
function paintFields(){
 forgetScenario();
 const p=chosen();if(!p)return;
 const n=p.access==='2.0TD'?2:6, m=p.mode==='commercial'?2:n===2?3:6;
 $('fenieSaveScenario').hidden=p.mode!=='commercial';
 const target=$('fenieQuantities');target.replaceChildren();
 for(let i=0;i<n;i++)target.append(inputField('kW P'+(i+1),'feniePower'+i));
 for(let i=0;i<m;i++)target.append(inputField('kWh '+(p.mode==='commercial'?'franja Feníe ':'P')+(i+1),'fenieEnergy'+i));
 $('feniePublicField').hidden=p.access!=='3.0TDVE';$('feniePublicCharge').checked=false;
 $('fenieBandsField').hidden=p.mode!=='commercial';$('fenieBands').checked=false;
 $('fenieShareField').hidden=p.p3===null;
 $('fenieShare').value='';$('fenieCurrent').value='';$('fenieDays').value='';$('fenieAnnual').value='';
 status('fenieResult','');
}
function copyInputs(){
 forgetScenario();
 if(!internal())return;
 const data=window.IBTSimulator?.fenieInputs?.(),p=chosen();
 if(!data||data.access!==p?.access)return status('fenieResult','La tarifa debe coincidir con la del simulador. Si no coincide, introduce los datos aquí.');
 const set=(id,v)=>{if($(id))$(id).value=v??'';};
 set('fenieDate',data.date);set('fenieDays',data.days);set('fenieAnnual',data.annualConsumption);set('fenieCurrent',data.currentCost);
 data.power.forEach((value,i)=>set('feniePower'+i,value));
 if(p.mode!=='commercial')data.energy.forEach((value,i)=>set('fenieEnergy'+i,value));
 status('fenieResult',p.mode==='commercial'?'Introduce las dos franjas propias de Feníe. No equivalen a P1 y P2 regulados.':'Datos copiados. Revisa los periodos antes de calcular.');
}
function calculate(force){
 if(!internal()||!$('fenieScenario')?.open)return;
 clearScenarioSave();
 if(!force){forgetScenario();status('fenieResult','');return;}
 const p=chosen(),entry=domain.select(versions,p,$('fenieDate').value);
 const values=(kind)=>[...$('fenieQuantities').querySelectorAll('input[id^=fenie'+kind+']')].map(e=>read(e.id));
 try{
  const p3=read('fenieShare');
  const commissionRate=window.IBTSimulator?.fenieTrialFor?.(p?.id,$('fenieDate').value)??null;
  const data={days:read('fenieDays'),annualConsumption:read('fenieAnnual'),
   commissionRate,p3Share:p3===null?null:p3/100,currentCost:read('fenieCurrent'),power:values('Power'),energy:values('Energy'),
   publicCharging:$('feniePublicCharge').checked,commercialBreakdownVerified:$('fenieBands').checked};
  const r=domain.estimate(p,entry,data);
  if(p.mode==='commercial'){
    const bandYear=[365,366].includes(data.days)&&data.commercialBreakdownVerified;
    const bands=bandYear?data.energy.reduce((total,x)=>total+x,0):null;
    if(bandYear&&Math.abs(bands-data.annualConsumption)>0.01)throw Error('La suma anual de las dos franjas no coincide con el consumo anual.');
    scenarioReviewed=true;
    scenarioDisplay={annualKwh:bands??data.annualConsumption,annualCosts:bandYear,days:data.days,
      power:r.powerCost,energy:r.energyCost,total:r.total};
    window.IBTSimulator?.paintFenieComparison?.(scenarioDisplay);
    window.IBTSimulator?.setFenieBandContract?.(p,entry,{...data,date:$('fenieDate').value});
    scenarioSave=window.IBTSimulator?.prepareFenieSave?.(p,entry,{
      date:$('fenieDate').value,days:data.days,power:data.power,energy:data.energy,current:data.currentCost,
      commissionRate,eligibleAnnualKwh:data.annualConsumption,p3Share:data.p3Share,publicCharging:data.publicCharging,
      commercialBreakdownVerified:data.commercialBreakdownVerified,
      annualKwh:bands??data.annualConsumption,annualBasis:bandYear?'bands':'manual'
    })??null;
    $('fenieSaveScenario').disabled=!scenarioSave;
  }
  status('fenieResult','Feníe: '+money.format(r.total)+' (potencia '+money.format(r.powerCost)+' · energía '+money.format(r.energyCost)+'). '+(catalog.separateRemuneration(p)?'Precio de tarifario; la retribución interna no cambia el coste.':commissionRate===null||commissionRate===0?'Precio base: sin comisión.':'Comisión incluida solo en energía.')+
   (r.difference===null?'':' Diferencia actual menos Feníe: '+money.format(r.difference)+'.'));
 }catch(e){forgetScenario();status('fenieResult',e.message);}
}
function sync(){
 const k=key();
 if(k!==session){
  scenarioReviewed=false;scenarioDisplay=null;clearScenarioSave();revision++;readId++;session=k;versions=[];variableEstimates=[];variableRequest=null;review=null;pending=false;catalogPending=false;
  $('fenieSettings')?.remove();$('fenieScenario')?.remove();
 }
 if(internal())mountSettings();else{$('fenieSettings')?.remove();$('fenieScenario')?.remove();}
}
function openScenario(id,{preserve=false}={}){
 if(!internal())return false;
 mountScenario();
 if(!$('fenieScenario')||!catalog.products.some(p=>p.id===id))return false;
 $('fenieScenario').hidden=false;$('fenieScenario').open=true;if(!preserve||$('fenieProduct').value!==id){$('fenieProduct').value=id;paintFields();copyInputs();}
 $('fenieScenario').querySelector('summary').focus();
 return true;
}
function commercialEvidence(){
 if(!internal())return {};
 const p=chosen();
 if(p?.mode!=='commercial'||!$('fenieBands')?.checked||![365,366].includes(read('fenieDays')))return {};
 const energy=[read('fenieEnergy0'),read('fenieEnergy1')];
 return energy.every(Number.isFinite)?{[p.id]:{energy,verified:true}}:{};
}
window.IBTFenieTariffs=Object.freeze({
 refresh,getVersions:()=>internal()?structuredClone(versions):[],
 variableEstimate,
 select:(p,date)=>internal()?domain.select(versions,p,date):null,openScenario,commercialEvidence,
 hideScenario:()=>{const panel=$('fenieScenario');if(panel){panel.hidden=true;panel.open=false;scenarioReviewed=false;scenarioDisplay=null;}}
});
window.addEventListener('ibt-fenie-trial-changed',()=>{
 if(scenarioReviewed&&chosen()?.mode==='commercial'&&$('fenieScenario')?.open)calculate(true);
 else{clearScenarioSave();status('fenieResult','');}
});
window.addEventListener('ibt-fenie-reference-repaint',()=>{
 if(scenarioDisplay&&$('fenieScenario')?.open)window.IBTSimulator?.paintFenieComparison?.(scenarioDisplay);
});
window.addEventListener('ibt-fenie-main-date-changed',event=>{
 if(chosen()?.id!==event.detail?.product||!$('fenieScenario')?.open)return;
 $('fenieDate').value=event.detail.date;forgetScenario();status('fenieResult','');
});
window.addEventListener('ibt-simulation-invalidated',clearScenarioSave);
window.addEventListener('ibt-role-changed',sync);
window.addEventListener('ibt-simulator-context-changed',()=>{if(internal())paintFields();});
$('settingsNav')?.addEventListener('click',()=>{sync();if(admin())void refresh();});
$('simuladorNav')?.addEventListener('click',sync);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
})();
