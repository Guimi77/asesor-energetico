/* Native EBT simulator: DOM adapter only. Opening and calculating never write. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const roleOK=()=>['admin','staff'].includes(window.ibtCurrentProfile?.role) && window.ibtCurrentProfile?.active!==false;
 const core=()=>window.EBTSimulatorCore;
 const offers={'2.0TD':['ABF 1P 15','ABF 1P 10','ABF 1P 4','ABF 3P 15','ABF 3P 10','ABF 3P 4','ABI'],'3.0TD':['ABF 6P','ABF 1P P0','ABF 6P P0','ABI'],'3.0TDVE':[],'6.1TD':['ABF 6P P0','ABI']};
 const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
 const number=v=>v==null||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const parse=el=>{const s=String(el?.value??'').trim().replace(',','.');if(!s)return null;if(!/^(?:\d+(?:\.\d{1,8})?|\.\d{1,8})$/.test(s)||Number(s)>1e9)throw Error('Valor no válido en '+el.getAttribute('aria-label'));return Number(s)};
 const eur=n=>Number(n).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
 let supply=null,invoices=[],selected=[],calculation=null,chosenTariff=null,hasPdf=false,previewUrl=null,mounted=false,invoiceToken=0,lastInput=null,saveKey=null,navigatingFromSupply=false,dataOrigin=null,calcRevision=0,historyRequest=0;
 let pdfRetailer='',reportInvoice=null,altaApplied=null,altaPdfValidation=null,displayInput=null;
 let cupsLookupTimer=0,cupsLookupToken=0,typedCupsKey='',preloadRequest=0;
 let relationshipEdited=false,feedbackRequested=true;
 let workingOffers=new Map(),referenceOffers=[],referenceToken=0,referenceDigest='',contractQuote=null;
 const decimal=n=>n===null||n===undefined?'—':Number(n).toLocaleString('es-ES',{minimumFractionDigits:6,maximumFractionDigits:6});
 const showMoney=n=>n===null||n===undefined?'—':eur(n);
 const annualMode=()=>$('simBasis')?.value==='annual';
 const proposalMode=()=>$('simMode')?.value==='contract';
 const noPrevious=()=>['new','contract'].includes($('simMode')?.value);
 let rankingRequest=0,generalRequest=0;
 const fenieMode=()=>$('simProvider')?.value==='FENIE';
 const fenieProducts=()=>window.EBTFenieCatalog?.products||[];
 const fenieProduct=()=>fenieProducts().find(p=>p.id===$('simOffer')?.value);
 const hasFenieVariant=()=>$('simAccess')?.value==='2.0TD'&&$('simMode')?.value!=='new';
 // Current retailer comes from the same supply's authoritative master, then a reviewed invoice.
 const currentFenieVariant=()=>{
   const identify=window.EBTSimulatorInvoiceAdapter?.retailerKind;
   if(!identify)return null;
   return identify(supply?.manualRetailer)||identify(supply?.retailer)||identify(pdfRetailer)||identify(invoices[0]?.retailer);
 };
 const fenieVariant=()=>hasFenieVariant()?(currentFenieVariant()||($('simFenieVariant')?.value==='renewal'?'renewal':'capture')):'capture';
 const fenieVariantName=variant=>variant==='renewal'?'Renovación':'Captación';
 function syncFenieVariant(){
   const input=$('simFenieVariant');
   if(input){
     const known=hasFenieVariant()?currentFenieVariant():null;
     if(known)input.value=known;
     input.disabled=Boolean(known);
     input.title=known?'Tarifario determinado por la comercializadora actual del suministro.':'Selecciona captación o renovación si no conocemos la comercializadora actual.';
     input.closest('label').hidden=!hasFenieVariant();
   }
 }
 const separateFenie=()=>fenieMode()&&window.EBTFenieCatalog?.separateRemuneration(fenieProduct());
 const declaredPrices=()=>!fenieMode()&&['manual','reference'].includes($('simPriceSource')?.value);
 const providerName=()=>fenieMode()?'Feníe':'ENERGÍA BT';
 let receivedSeaDraft=false;
 const offerKey=()=>receivedSeaDraft?JSON.stringify(['sea-received',supply?.supplyId||supply?.cups||enteredCups()||null,$('simAccess').value,$('simOffer').value]):
   $('simAccess').value+'|'+$('simOffer').value;
 const msg=t=>{if($('simMessage'))$('simMessage').textContent=t};
 const markEdited=()=>{if(dataOrigin)dataOrigin.userModified=true;};
 const set=(id,v)=>{if($(id)){$(id).value=v==null?'':String(v);if(id==='simRelationship')$(id).dataset.value=$(id).value;}};
 const text=(id,v)=>{if($(id))$(id).textContent=v};
 const fixed20RangeMessage='Introduce una comisión entre 0,20 y 8 €/MWh.';
 const fenieRateDisplay=rate=>String(rate).replace('.',',');
 let fenieFeeScope='',fenieRequest=null,fenieCostPreference=null,costViewBeforeFenie=null,fenieCatalogSelection=null;
 // Apply a default only to the matching selection and catalog price model.
 function fenieTrialFor(offer,date){
   const field=$('simFenieFeeTrialRate');
   if(!roleOK()||!fenieMode()||separateFenie()||!field||offer!==fenieProduct()?.id||date!==$('simDate').value||
      fenieFeeScope!==JSON.stringify([offer,$('simCups')?.value.trim().toUpperCase(),date,fixed20UsesRule(),fenieVariant()]))return null;
   try{const model=fixed20UsesRule();
     const {fixed20Minimum,fixed20Maximum}=window.EBTFenieScenario;
     const rate=parse(field)??(model?fixed20Minimum:0);
     return (model?rate<fixed20Minimum||rate>fixed20Maximum:rate>10000)?NaN:rate;}catch{return NaN;}
 }
 const fixed20UsesRule=(p=fenieProduct(),entry=selectedPrices())=>window.EBTFenieScenario?.fixed20PriceRule(p,entry)===true;
 const currentFenieTrial=()=>fenieTrialFor(fenieProduct()?.id,$('simDate')?.value);
 function updateFenieFee(){
   const panel=$('simFenieCommission');if(!panel)return;
   const product=fenieProduct(),field=$('simFenieFeeTrialRate');
   const visible=roleOK()&&fenieMode()&&Boolean(product);
   panel.hidden=!visible;
   const separate=separateFenie(),model=visible&&fixed20UsesRule();
   const startingRate=model?fenieRateDisplay(window.EBTFenieScenario.fixed20Minimum):'';
   field.placeholder=startingRate||'0';
   text('simFenieFeeRange',model?'De 0,20 a 8 €/MWh':'');
   $('simFenieFeeInput').hidden=separate;
   field.disabled=separate;
   text('simFeniePriceNote',separate?'Precio de tarifario: la retribución interna no cambia energía ni potencia.':model?'Precio calculado en energía respecto a la comisión de referencia de 3,50 €/MWh. La potencia no cambia.':'Se suma solo a la energía. La potencia no cambia.');
   $('simRows').querySelectorAll('[data-fenie-price-hint]').forEach(hint=>{
     hint.textContent=separate?'Precio de tarifario':hint.dataset.feniePriceHint==='power'?'Sin comisión':model?'Precio calculado':'Base + comisión a probar';
   });
   const scope=visible?JSON.stringify([product.id,$('simCups')?.value.trim().toUpperCase(),$('simDate')?.value,model,fenieVariant()]):'';
   if(scope!==fenieFeeScope){fenieFeeScope=scope;set(field.id,startingRate);}
   const trial=currentFenieTrial();
   const invalid=Number.isNaN(trial);
   field.setCustomValidity(invalid?(model?fixed20RangeMessage:'Introduce una comisión válida en €/MWh.'):'');
   if(invalid)field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');
   if(!visible)return;
   for(const id of ['PowerCost','EnergyCost','TotalCost','FeeTrialAmount'])text('simFenie'+id,'—');
   text('simFenieFeeTrialDetail',invalid?(model?fixed20RangeMessage:'Introduce una comisión válida en €/MWh.'):'');text('simFenieCostCadence','Costes de la simulación');
   paintFenieComparison({});
 }
 function fenieGain(annualKwh,total){
   if(!Number.isFinite(annualKwh))return null;
   const product=fenieProduct(),trial=currentFenieTrial();
   if(separateFenie()){
     const reference=window.IBTFenieTariffs?.variableEstimate(product.id,$('simDate').value);
     return Number.isFinite(total)?window.EBTFenieScenario.annualRemuneration(product,reference,annualKwh)?.total??null:null;
   }
   return Number.isFinite(trial)?annualKwh/1000*trial:null;
 }
 function paintFenieComparison({annualKwh=null,annualCosts=false,monthlyCosts=false,power=null,energy=null,total=null,days=null}={}){
   if(!roleOK()||!fenieMode()||!fenieProduct()||hasPdf)return;
   const trial=currentFenieTrial(),valid=Number.isFinite,annual=valid(annualKwh);
   for(const [id,value] of [['PowerCost',power],['EnergyCost',energy],['TotalCost',total]])
     text('simFenie'+id,valid(value)?eur(value):'—');
   const cadence=$('simFenieCostCadence');
   cadence.textContent=annualCosts?'Costes anuales':monthlyCosts?'Costes · media mensual':valid(days)?days+' días simulados':'Costes de la simulación';
   const separate=separateFenie(), product=fenieProduct();
   const reference=separate?window.IBTFenieTariffs?.variableEstimate(product.id,$('simDate').value):null;
   const remuneration=separate&&valid(total)?window.EBTFenieScenario.annualRemuneration(product,reference,annualKwh):null;
   text('simFenieFeeTrialAmount',showMoney(fenieGain(annualKwh,total)));
   text('simFenieFeeTrialDetail',separate?(remuneration?'Previsión a 12 meses: '+eur(remuneration.fixed)+' por contrato + '+eur(remuneration.consumption)+' por consumo.':
     !annual?'Sin consumo anual: no se extrapola una factura.':
     'Retribución no calculada: faltan precios o una referencia de comisión vigente para esta oferta.') : Number.isNaN(trial)?(fixed20UsesRule()?fixed20RangeMessage:'Introduce una comisión válida en €/MWh.'):
     !annual?'Sin consumo anual: no se extrapola una factura.':
     trial===0?'Sin comisión: se aplica el precio base.':trial!==null?'Con la comisión indicada.':'');
   if(fenieProduct().mode==='commercial'){
     $('simQuoteHighlights').hidden=!annualCosts||!valid(total);
     text('simClientMonthly',annualCosts&&valid(total)?showMoney(total/12):'—');
     const gain=fenieGain(annualKwh,total);
     text('simIncomeMonthly',annualCosts&&gain!==null?showMoney(gain/12):'—');
     text('simIncomeCaption','Retribución interna Feníe');
     text('simClientCaption','Potencia + energía');
   }else{
     const gain=fenieGain(annualKwh,total);
     for(const prefix of ['sim','simLive']){
       $(prefix+'FenieGainRow').hidden=gain===null;
       text(prefix+'FenieGainAnnual',showMoney(gain));
       // This is the annual forecast divided by 12, not an invoice amount.
       text(prefix+'FenieGainMonthly',gain===null?'—':eur(gain/12));
       $(prefix+'FenieGainMonthlyNote').hidden=gain===null;
     }
   }
 }
 function renderFenieGainOnly(){
   if(!fenieMode()||!fenieProduct()||hasPdf)return;
   if(lastInput&&calculation&&chosenTariff)renderComparison(lastInput,chosenTariff,calculation);
   else previewFenie(false);
 }
 function showFenieProjection(data,view){
   const basis=view.display;
   paintFenieComparison({annualKwh:fenieAnnualForGain(data).annualKwh,annualCosts:basis==='annual',monthlyCosts:basis==='monthly',days:data.days,
     power:view.totals.power.proposed[basis],energy:view.totals.energy.proposed[basis],total:view.proposed[basis]});
 }
 function bindFenieFee(){
   $('simFenieFeeTrialRate').addEventListener('input',()=>{
     invalidate();
     window.dispatchEvent(new Event('ibt-fenie-trial-changed'));
   });
 }
 function syncFenieScenarioDate(product,date){
   if(!roleOK()||!fenieMode()||fenieProduct()?.id!==product||fenieProduct()?.mode!=='commercial'||!$('simDate')||$('simDate').value===date)return;
   set('simDate',date);
   markEdited();invalidate();window.dispatchEvent(new Event('ibt-fenie-trial-changed'));
 }
 const formatKwh=value=>value.toLocaleString('es-ES',{maximumFractionDigits:2});
 const seaLimitText=limit=>'SEA: pedir oferta por consumo superior a '+formatKwh(limit)+' kWh/año.';
 function updateSeaLimitWarning(t=selectedPrices()){
   const el=$('simWarning'),manual=$('simSeaManualNote');
   const consumption=number($('simAnnual')?.value);
   const above=!fenieMode()&&!declaredPrices()&&t&&core().needsAuthorization($('simAccess').value,t,consumption);
   el.hidden=!above;
   if(above){
     const limit=core().annualLimit($('simAccess').value,t);
     text('simWarning',limit===30000?'Más de 30.000 kWh/año. Pedir oferta a SEA.':seaLimitText(limit));
   }
   manual.hidden=fenieMode()||!declaredPrices()||$('simPriceSource').value!=='manual';
 }
 function enterReceivedSeaOffer(offer){
   if(!roleOK()||hasPdf||!offers[$('simAccess').value]?.includes(offer))return;
   receivedSeaDraft=true;
   set('simProvider','SEA');
   set('simPriceSource','manual');
   offerChange({preserve:true,preferred:offer});
   $('sim-power-0-baseInput')?.focus();
 }
 function clearRanking(){
   rankingRequest++;generalRequest++;
   if($('simGeneral')){$('simGeneral').disabled=false;$('simGeneral').removeAttribute('aria-busy');}
   text('simGeneralStatus','');
   if($('simBestOffer')){$('simBestOffer').disabled=false;$('simBestOffer').removeAttribute('aria-busy');}
   $('simBestResults')?.replaceChildren();
   text('simBestStatus','');
 }
 function invalidate({render=true,keepRanking=false}={}){
   if(!keepRanking)clearRanking();
   calcRevision++;$('simulatorMount').dataset.calculationState='partial';text('simVersionUsed','');fenieRequest=null;fenieCatalogSelection=null;altaPdfValidation=null;contractQuote=null;
   calculation=null;chosenTariff=null;lastInput=null;displayInput=null;saveKey=null;
   window.dispatchEvent(new Event('ibt-simulation-invalidated'));
   if($('simSave'))$('simSave').disabled=true;
   if($('simDraftDownload'))$('simDraftDownload').disabled=true;
   if($('simResults'))$('simResults').hidden=true;
   if($('simLiveResults'))$('simLiveResults').hidden=true;
   if($('simResultPlaceholder'))$('simResultPlaceholder').hidden=false;
   document.querySelectorAll('#simRows [data-amount],#simRows [data-average],#simRows [data-total]').forEach(el=>el.textContent='—');
   syncFenieVariant();
   updateFenieFee();
   paintRates();
   if($('simCopy'))$('simCopy').disabled=true;
   if($('simQuoteHighlights'))$('simQuoteHighlights').hidden=true;
   if(!fenieMode()||fenieProduct()?.mode!=='commercial')window.IBTFenieTariffs?.hideScenario();
   if($('simWarning')&&mounted)updateSeaLimitWarning();
   if(render)preview();
 }
 function clearScreenshot(){
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=null;
   if($('simScreenshot'))$('simScreenshot').value='';
   const image=$('simScreenshotPreview');
   if(image){image.hidden=true;image.removeAttribute('src');}
 }
 function periodRows({preserve=false}={}){
   const previous=new Map(preserve
     ? [...$('simRows').querySelectorAll('input')].map(el=>[el.id,el.value]) : []);
   const sources=new Map(preserve?[...$('simRows').querySelectorAll('tr[data-kind]')].map(el=>[el.id,{basis:el.dataset.currentBasis,price:el.dataset.currentRawPrice,text:el.dataset.currentPriceText,explicit:el.dataset.explicitPrice}]):[]);
   const [np,ne]=core().periods[$('simAccess').value];
   const table=(kind,n)=>{
     const power=kind==='power',label=power?'Potencia':'Energía';
     return `<section class="sim-detail" aria-labelledby="sim-${kind}-title">
       <div class="sim-heading"><h3 id="sim-${kind}-title">${label}</h3><span>${power?'Precios en €/kW/día · Fees en €/kW/año':'Precios en €/kWh · Fees en €/MWh'}</span></div>
       <div class="sim-scroll" tabindex="0" role="region" aria-label="Detalle de ${label.toLowerCase()}"><table class="sim-table">
       <thead><tr><th>Periodo</th><th data-quantity-label="${kind}">${power?'kW':annualMode()?'kWh/año':'kWh del periodo'}</th><th>Precio actual</th><th title="Precio base sin FEE">Precio fee 0<small class="sim-unit-hint">Sin FEE</small></th><th title="Precio final con FEE incluido">${fenieMode()?'Precio Feníe':'Precio EBT'}<small class="sim-unit-hint" ${fenieMode()?'data-fenie-price-hint="'+kind+'"':''}>${fenieMode()?(power?'Sin comisión':fixed20UsesRule()?'Precio calculado':'Base + comisión a probar'):'Con FEE'}</small></th><th>FEE editable</th><th data-cost-heading="current">Coste Actual</th><th data-cost-heading="proposed">Coste ENERGÍA BT</th><th>Ingreso bruto EBT</th></tr></thead><tbody>
       ${Array.from({length:n},(_,i)=>`<tr id="sim-row-${kind}-${i}" data-kind="${kind}" data-index="${i}" data-current-basis="${sources.get('sim-row-'+kind+'-'+i)?.basis||'cost'}">
       <th scope="row">P${i+1}</th><td><input id="sim-${kind}-${i}-quantity" class="sim-amount" inputmode="decimal" type="text" placeholder="Pendiente" aria-label="${kind} quantity P${i+1}"><span data-display-quantity hidden>—</span></td>
       <td><input id="sim-${kind}-${i}-currentPrice" class="sim-unit-price" inputmode="decimal" type="text" placeholder="Pendiente" aria-label="Precio actual ${label.toLowerCase()} P${i+1}"><span data-no-current-price hidden>—</span></td>
       <td class="sim-rate"><span id="sim-${kind}-${i}-base">—</span><input id="sim-${kind}-${i}-baseInput" class="sim-unit-price" inputmode="decimal" type="text" placeholder="Precio base" aria-label="Precio base sin FEE ${label.toLowerCase()} P${i+1}" hidden></td><td id="sim-${kind}-${i}-proposedPrice" class="sim-rate sim-after">—</td>
       <td><input id="sim-${kind}-${i}-fee" class="sim-amount" inputmode="decimal" type="text" placeholder="Pendiente" aria-label="${kind} fee P${i+1}"></td>
       <td><input id="sim-${kind}-${i}-currentCost" class="sim-cost-input" inputmode="decimal" type="text" placeholder="Pendiente" aria-label="${kind} currentCost P${i+1}" title="Importe real del periodo. No se altera el dato de la factura."><span data-amount="current" hidden>—</span></td>
       <td class="sim-after" data-amount="proposed">—</td><td data-amount="commission">—</td></tr>`).join('')}</tbody>
       <tfoot>${power?'':`<tr><th scope="row">Precio medio</th><td data-average="quantity">—</td><td data-average="current">—</td><td data-average="base">—</td><td class="sim-after" data-average="proposed">—</td><td colspan="${fenieMode()?2:4}"></td></tr>`}
       <tr><th colspan="6" scope="row">Total ${label.toLowerCase()}</th><td data-total="${kind}-current">—</td><td class="sim-after" data-total="${kind}-proposed">—</td><td data-total="${kind}-commission">—</td></tr></tfoot></table></div></section>`;
   };
   $('simRows').innerHTML=table('power',np)+table('energy',ne);
   if(fenieMode()){
     $('simRows').querySelectorAll('thead th:nth-child(6),thead th:nth-child(9),tbody input[id$="-fee"],tbody [data-amount="commission"],tfoot [data-total$="-commission"]').forEach(el=>(el.tagName==='INPUT'?el.closest('td'):el).hidden=true);
     $('simRows').querySelectorAll('tfoot th[colspan="6"]').forEach(el=>el.colSpan=5);
   }
   for(const [id,value] of previous)if($(id))$(id).value=value;
   for(const [id,value] of sources)if($(id)&&value.price!==undefined){$(id).dataset.currentRawPrice=value.price;$(id).dataset.currentPriceText=value.text;if(value.explicit!==undefined)$(id).dataset.explicitPrice=value.explicit;}
   if($('simOffer').value.startsWith('ABF 1P')){
     // A single-price offer cannot silently adopt one of several different fees.
     const fees=Array.from({length:ne},(_,i)=>$('sim-energy-'+i+'-fee').value);
     if(preserve && fees.some(value=>value!==fees[0])){
       for(let i=0;i<ne;i++)set('sim-energy-'+i+'-fee','');
       msg('FEE por periodos distintos: indica el FEE único de la oferta ABF 1P.');
     }
     const first=$('sim-energy-0-fee');
     first.addEventListener('input',()=>{for(let i=1;i<ne;i++)$('sim-energy-'+i+'-fee').value=first.value;});
     for(let i=1;i<ne;i++){$('sim-energy-'+i+'-fee').readOnly=true;$('sim-energy-'+i+'-fee').title='Fee único de energía';}
   }
   $('simRows').querySelectorAll('input').forEach(el=>el.addEventListener('input',()=>{
     if(el.id.endsWith('-baseInput'))updateBaseInput(el);
     else syncCurrent(el.closest('tr[data-kind]'),el.id.split('-').pop());
     if(estimateActive()&&el.id.startsWith('sim-energy-')&&el.id.endsWith('-quantity')){
       altaApplied.edited=true;
       text('simAltaStatus','Consumos estimados ajustados a mano. '+altaGuardText);
     }
     if(el.id.startsWith('sim-power-')&&el.id.endsWith('-quantity')&&altaVisible()&&$('simAltaProfile').value)refreshAlta();
     updateAnnual();markEdited();invalidate();
   }));
   syncBaseInputs();
   modeChange();
 }
 function syncCurrent(row,edited){
   if(!row)return;
   const kind=row.dataset.kind,i=row.dataset.index,prefix='sim-'+kind+'-'+i+'-';
   if(edited==='currentPrice'){delete row.dataset.explicitPrice;row.dataset.currentBasis='price';delete row.dataset.currentRawPrice;delete row.dataset.currentPriceText;}
   if(edited==='quantity'||edited==='days')row.dataset.currentBasis='price';
   if(edited==='currentCost'){row.dataset.currentBasis='cost';delete row.dataset.explicitPrice;}
   try{
     const q=parse($(prefix+'quantity')),days=parse($('simDays'));
     if(row.dataset.currentBasis==='price'){
       const field=$(prefix+'currentPrice'),cached=number(row.dataset.currentRawPrice);
       const price=cached!==null&&field.value===row.dataset.currentPriceText?cached:parse(field);
       const cost=core().costFromPrice(kind,q,price,days);
       set(prefix+'currentCost',cost===null?null:Number(cost.toFixed(8)));
     }
     else {
       const originalCost=parse($(prefix+'currentCost'));
       const explicit=number(row.dataset.explicitPrice);
       const price=explicit??core().priceFromCost(kind,q,originalCost,days);
       if(originalCost===null&&explicit!==null){
         const derived=core().costFromPrice(kind,q,explicit,days);
         if(derived!==null)set(prefix+'currentCost',Number(derived.toFixed(8)));
       }
       set(prefix+'currentPrice',price===null?null:Number(price.toFixed(8)));
       if(price===null)delete row.dataset.currentRawPrice;else row.dataset.currentRawPrice=String(price);
       row.dataset.currentPriceText=$(prefix+'currentPrice').value;
       $(prefix+'currentPrice').title='Precio efectivo calculado desde el importe; el coste original conserva su precisión.';
     }
   }catch{if(row.dataset.currentBasis==='price')set(prefix+'currentCost','');else set(prefix+'currentPrice','');}
 }
 function syncPrices(edited){document.querySelectorAll('#simRows tr[data-kind]').forEach(row=>syncCurrent(row,edited));}
 function updateAnnual(){
   if(!annualMode())return;
   try{
     const values=[...$('simRows').querySelectorAll('input[id^="sim-energy-"][id$="-quantity"]')].map(parse);
     const total=values.length&&values.every(v=>v!==null)?values.reduce((a,b)=>a+b,0):null;
     set('simAnnual',estimateActive()&&total!==null?Number(total.toFixed(8)):total);
   }catch{set('simAnnual','');}
 }
 function basisChange(){
   resetAlta();
   feedbackRequested=true;fenieCostPreference=null;costViewBeforeFenie=null;
   // Do not annualize billed amounts or quantities. The source unit prices
   // of a reviewed invoice are valid inputs for an explicitly labelled projection.
   const keepRates=annualMode()&&reportInvoice?.validationState==='reviewed'&&reportInvoice.access===$('simAccess').value;
   const previousRates=keepRates?new Map([...$('simRows').querySelectorAll('input[id$="-currentPrice"]')].map(e=>[e.id,e.value])):new Map();
   dataOrigin=null;invoiceToken++;historyRequest++;
   for(const kind of ['power','energy']){
     const n=core().periods[$('simAccess').value][kind==='power'?0:1];
     for(let i=0;i<n;i++){
       for(const key of ['currentPrice','currentCost'])set('sim-'+kind+'-'+i+'-'+key,'');
       if(kind==='energy')set('sim-'+kind+'-'+i+'-quantity','');
     }
   }
   set('simDays',annualMode()?365:null);set('simAnnual','');
   set('simCostView',annualMode()?'monthly':'period');
   $('simDays').readOnly=annualMode();$('simAnnual').readOnly=annualMode();
   text('simDaysLabel',annualMode()?'Días de la previsión anual':'Días facturados');
   text('simAnnualLabel',annualMode()?'Consumo anual declarado (kWh)':'Consumo anual acreditado (kWh)');
   document.querySelectorAll('#simRows tr[data-kind]').forEach(row=>{
     row.dataset.currentBasis='price';delete row.dataset.explicitPrice;delete row.dataset.currentRawPrice;delete row.dataset.currentPriceText;
   });
   for(const [id,value] of previousRates)set(id,value);
   periodRows({preserve:true});
   if(previousRates.size)syncPrices('days');
   msg(annualMode()?'Base anual: introduce consumos anuales previstos por periodo; los precios actuales solo se necesitan en Comparativa. No se ha extrapolado ninguna factura.':'Base de periodo: indica los días y los importes o precios del periodo facturado.');
 }
 function setPeriodBasis(){
   resetAlta({clear:true});
   fenieCostPreference=null;costViewBeforeFenie=null;
   set('simBasis','period');set('simCostView','period');
   if($('simDays'))$('simDays').readOnly=false;
   if($('simAnnual'))$('simAnnual').readOnly=false;
   text('simDaysLabel','Días facturados');
   text('simAnnualLabel','Consumo anual acreditado (kWh)');
 }
 function paintRates(){
   if(!mounted||!$('simOffer')||!core())return;
   const tariff=roleOK()?selectedPrices():null;
   const trial=fenieMode()?currentFenieTrial():null;
   const usesRule=fenieMode()&&fixed20UsesRule(fenieProduct(),tariff);
   let adjusted=null;
   if(usesRule&&!Number.isNaN(trial))try{adjusted=window.EBTFenieScenario.customerEnergyPrices(fenieProduct(),tariff,trial);}catch{}
   for(const row of document.querySelectorAll('#simRows tr[data-kind]')){
     const kind=row.dataset.kind,i=Number(row.dataset.index),p='sim-'+kind+'-'+i+'-';
     const raw=tariff?.[kind]?.[i],base=typeof raw==='number'?(kind==='power'&&(tariff.powerUnit||'EUR_KW_YEAR')==='EUR_KW_YEAR'?raw/365:raw):null;
     let fee=null;try{fee=parse($(p+'fee'));}catch{}
     text(p+'base',decimal(base));text(p+'proposedPrice',decimal(fenieMode()?base!==null&&kind==='energy'?(usesRule?adjusted?.[i]??null:Number.isNaN(trial)?null:base+(trial??0)/1000):base:base!==null&&fee!==null?base+fee/(kind==='power'?365:1000):null));
   }
   if(fenieMode()){
     text('simTariffSource',tariff?'Feníe · '+(fenieProduct()?.access==='2.0TD'?fenieVariantName(fenieVariant())+' · ':'')+'Catálogo privado · Vigente desde '+tariff.from+' hasta '+tariff.until:fenieProduct()?.mode==='commercial'?'Este fijo usa dos franjas propias de Feníe, no los seis periodos regulados.':fenieVariant()==='renewal'?'No hay precios Feníe de renovación para la fecha seleccionada.':'No hay tarifario fijo Feníe activo para la fecha seleccionada.');
     return;
   }
   text('simTariffSource',tariff?.sourceType==='declared'?'Precios de trabajo ('+tariff.source+'). No son una oferta activada; revisar antes de contratar.':tariff?'Tarifario '+tariff.version+' · '+(tariff.source_label||'Catálogo privado')+' · Vigente desde '+tariff.from+(core().annualLimit(tariff.access,tariff)!==null?' · Límite del suministro o agrupación: '+core().annualLimit(tariff.access,tariff).toLocaleString('es-ES')+' kWh/año.':''):'Pendiente de tarifario privado vigente, validado y activado.');
 }
 function renderComparison(data,tariff,result,{provisional=false,partial=false}={}){
   const prefix=partial?'simLive':'sim';
   const view=core().comparisonView(data,tariff,result);
   const regularFenie=fenieMode()&&fenieProduct()?.mode!=='commercial';
   const costChoice=$('simCostView');
   let display=costChoice.value;
   if(regularFenie){
     if(costViewBeforeFenie===null)costViewBeforeFenie=display;
     const annualBasis=view.annualAvailable&&view.evidence.kind!=='supplement';
     const selection=fenieCostPreference??(view.annualAvailable?'annual':'period');
     display=!view.annualAvailable?'period':annualBasis&&selection==='period'?'annual':selection;
     set('simCostView',display);
     costChoice.querySelector('option[value="period"]').disabled=annualBasis;
     costChoice.querySelector('option[value="monthly"]').disabled=!view.annualAvailable;
     costChoice.querySelector('option[value="annual"]').disabled=!view.annualAvailable;
   }else{
     for(const option of costChoice.options)option.disabled=false;
     if(costViewBeforeFenie!==null){display=costViewBeforeFenie;set('simCostView',display);costViewBeforeFenie=null;}
   }
   view.display=display;
   const projection=regularFenie&&display!=='period'&&view.evidence?.kind==='supplement'?
     core().annualSupplementEvidence(data):null;
   const displayedEnergy=regularFenie&&(projection||display==='monthly')?
     (projection?.energy??data.energy.map(row=>row.quantity)).map(q=>q===null?null:display==='monthly'?q/12:q):null;
   const quantityLabel=$('simRows').querySelector('[data-quantity-label="energy"]');
   quantityLabel.textContent=regularFenie&&display==='monthly'?'kWh · media mensual':
     projection||annualMode()||regularFenie&&view.evidence?.kind==='accredited'?'kWh/año':'kWh del periodo';
   const primary=view.annualAvailable&&view.evidence.kind!=='supplement'?'monthly':'period';
   const costLabel={period:'del periodo',monthly:'Mensual',annual:'Anual'}[display];
   document.querySelectorAll('#simRows [data-cost-heading]').forEach(el=>el.textContent='Coste '+costLabel+' '+(el.dataset.costHeading==='current'?'Actual':providerName()));
   for(const kind of ['power','energy']){
     view.rows[kind].forEach((value,i)=>{
       const row=$('sim-row-'+kind+'-'+i),input=$('sim-'+kind+'-'+i+'-currentCost');
       const quantity=$('sim-'+kind+'-'+i+'-quantity'),shownQuantity=row.querySelector('[data-display-quantity]');
       const showProjection=kind==='energy'&&displayedEnergy!==null;
       quantity.hidden=showProjection;shownQuantity.hidden=!showProjection;
       if(showProjection)shownQuantity.textContent=Number.isFinite(displayedEnergy[i])?
         displayedEnergy[i].toLocaleString('es-ES',{maximumFractionDigits:6}):'—';
       const output=row.querySelector('[data-amount="current"]');
       const editing=document.activeElement===input;
       const editBilled=display==='period';
       input.hidden=!editBilled||data.newSupply||(!editing&&value.current.period!==null);output.hidden=!input.hidden;
       output.textContent=data.newSupply?'—':showMoney(value.current[display]);
       if(editBilled&&!data.newSupply){output.tabIndex=0;output.title='Editar importe';const edit=()=>{output.hidden=true;input.hidden=false;input.focus();};output.onclick=edit;output.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();edit();}};input.onblur=()=>{const hasValue=input.value.trim()!=='';input.hidden=hasValue;output.hidden=!hasValue;};}else{output.removeAttribute('tabindex');output.onclick=null;output.onkeydown=null;}
       row.querySelector('[data-amount="proposed"]').textContent=showMoney(value.cost[display]);
       row.querySelector('[data-amount="commission"]').textContent=showMoney(value.commissionView?.[display]??(display==='period'?value.commission:null));
       text('sim-'+kind+'-'+i+'-base',decimal(value.basePrice));
       text('sim-'+kind+'-'+i+'-proposedPrice',decimal(value.proposedPrice));
     });
     for(const key of ['current','proposed','commission'])document.querySelector('[data-total="'+kind+'-'+key+'"]').textContent=showMoney(view.totals[kind][key][display]);
   }
   let average=view.average;
   if(displayedEnergy){
     const quantitiesKnown=displayedEnergy.every(q=>Number.isFinite(q));
     const quantity=quantitiesKnown?displayedEnergy.reduce((sum,q)=>sum+q,0):null;
     const weightedBase=quantity>0&&view.rows.energy.every(row=>Number.isFinite(row.basePrice))?
       displayedEnergy.reduce((sum,q,i)=>sum+q*view.rows.energy[i].basePrice,0)/quantity:null;
     const weighted=value=>quantity>0&&Number.isFinite(value)?value/quantity:null;
     average={quantity,base:weightedBase,current:weighted(view.totals.energy.current[display]),proposed:weighted(view.totals.energy.proposed[display])};
   }
   for(const [key,value] of Object.entries(average))document.querySelector('[data-average="'+key+'"]').textContent=key==='quantity'&&value!==null?value.toLocaleString('es-ES',{maximumFractionDigits:6}):decimal(value);
   for(const [id,value] of [['Current',view.current],['Proposed',view.proposed],['Difference',view.difference],['PowerCommission',view.totals.power.commission],['EnergyCommission',view.totals.energy.commission],['Commission',view.commission]]){
     text(prefix+id,showMoney(value[primary]));text(prefix+id+'Annual',showMoney(value.annual));
   }
   const shownRatio=regularFenie?
     (view.current.annual>0&&Number.isFinite(view.difference.annual)?view.difference.annual/view.current.annual:null):view.ratio;
   const ratio=shownRatio===null?'':new Intl.NumberFormat('es-ES',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2}).format(shownRatio);
   text(prefix+'DifferenceRatio',ratio?' ('+ratio+')':'');
   const shownDifference=regularFenie?view.difference[display]:result.difference;
   $(prefix+'DifferenceRow').classList.toggle('sim-negative',shownDifference!==null&&shownDifference<0);
   $(prefix+'DifferenceRow').classList.toggle('sim-positive',shownDifference!==null&&shownDifference>=0);
   updateProposalHighlights(view,data);
   text(prefix+'ProposedLabel','Coste '+providerName());
   if($(prefix+'CommissionSection'))$(prefix+'CommissionSection').hidden=fenieMode();
   $(prefix+'DifferenceRow').hidden=data.newSupply;$(prefix+'CurrentRow').hidden=data.newSupply;
   document.querySelectorAll('#'+prefix+'Results [data-primary-heading]').forEach(el=>el.textContent=primary==='monthly'?'Media mensual':'Periodo ('+data.days+' días)');
   text(prefix+'CoverageNote',view.annualAvailable?(view.evidence.kind==='supplement'?'Previsión anual con consumos introducidos y precios actuales disponibles. ':view.evidence.kind==='declared'?'Consumos anuales declarados, pendientes de revisión. ':'Consumo anual acreditado por el histórico. ')+'Media mensual = anual ÷ 12.':'Comparación de '+data.days+' días. Sin reparto anual acreditado: no se extrapolan consumos ni ahorros mensuales/anuales.');
   text(prefix+'PreviewNote',provisional?'Resultados actualizados automáticamente.':tariff?.sourceType==='declared'?'Cálculo con precios declarados, pendiente de revisión comercial.':'Cálculo revisado con el tarifario indicado.');
   $('simResults').hidden=partial;$('simResultPlaceholder').hidden=!partial;
   $('simLiveResults').hidden=!partial;
   if(partial)text(prefix+'PreviewNote','Resultados disponibles. Los valores pendientes se muestran con una raya, nunca como cero.');
   $(prefix+'FenieGainRow').hidden=true;
   if(regularFenie)showFenieProjection(data,view);
   return view;
 }
 const estimateActive=()=>altaApplied!==null;
 const altaVisible=()=>Boolean(window.EBTAltaEstimate&&$('simMode')?.value==='new'&&
   ['2.0TD','3.0TD','6.1TD'].includes($('simAccess')?.value));
 const altaGuardText='Consumo orientativo: no acredita elegibilidad. Puedes descargar un PDF orientativo cuando los datos estén completos, pero no guardar ni preparar el contrato desde esta estimación.';
 const altaPdfKey=tariff=>JSON.stringify([calcRevision,$('simCups')?.value,currentFenieTrial(),tariff]);
 function altaPdfReady(){
   return roleOK()&&mounted&&estimateActive()&&altaVisible()&&!hasPdf&&altaPdfValidation!==null&&altaPdfValidation===altaPdfKey(selectedPrices());
 }
 function signalAltaPdf(){window.dispatchEvent(new Event('ibt-alta-pdf-changed'));}
 function validateAltaPdf(tariff){altaPdfValidation=altaPdfKey(tariff);signalAltaPdf();}
 const altaEnergy=()=>[...$('simRows').querySelectorAll('input[id^="sim-energy-"][id$="-quantity"]')];
 function resetAlta({clear=false}={}){
   if(clear&&estimateActive()){altaEnergy().forEach(el=>el.value='');set('simAnnual','');}
   altaApplied=null;altaPdfValidation=null;signalAltaPdf();
   const annualOption=$('simBasis')?.querySelector('option[value="annual"]');if(annualOption)annualOption.textContent='Consumo anual declarado';
   for(const id of ['simAltaProfile','simAltaTotal','simAltaLoad','simAltaHours','simAltaPowerPeriod'])set(id,'');
   set('simAltaMethod','profile');
   text('simAltaStatus','Elige la finalidad para estimar y repartir el consumo anual.');
   for(const id of ['simAltaTotalWrap','simAltaLoadWrap','simAltaHoursWrap','simAltaPowerWrap','simAltaApply'])if($(id))$(id).hidden=true;
   const sips=$('simSipsSection')?.parentElement;if(sips)sips.hidden=false;
   if($('simClientDocuments'))$('simClientDocuments').hidden=false;
 }
 function setPeriodBasisAfterAlta(){
   setPeriodBasis();set('simDays','');
   periodRows({preserve:true});
 }
 function refreshAlta({explicit=false}={}){
   if(!roleOK()||!altaVisible())return;
   const api=window.EBTAltaEstimate,access=$('simAccess').value,profile=$('simAltaProfile').value;
   const choice=api.rule(access,profile),methodBox=$('simAltaMethod');
   const manual=choice.kind==='manual';
   methodBox.options[0].disabled=manual;
   if(manual&&methodBox.value==='profile')methodBox.value='total';
   if(!profile){
     if(estimateActive())setPeriodBasisAfterAlta();
     else{resetAlta();modeChange();}
     return;
   }
   $('simAltaApply').hidden=false;
   const method=methodBox.value,n=core().periods[access][0];
   const powers=Array.from({length:n},(_,i)=>{try{return parse($('sim-power-'+i+'-quantity'));}catch{return NaN;}});
   const different=powers.every(v=>Number.isFinite(v))&&powers.some(v=>v!==powers[0]);
   const usePower=method==='profile'&&choice.kind==='power';
   const powerPicker=$('simAltaPowerPeriod'),old=powerPicker.value;
   powerPicker.replaceChildren(new Option('Seleccionar',''),...powers.map((v,i)=>new Option('P'+(i+1)+' · '+(v??'—')+' kW',String(i))));
   if(different&&[...powerPicker.options].some(o=>o.value===old))powerPicker.value=old;
   $('simAltaPowerWrap').hidden=!usePower||!different;
   $('simAltaTotalWrap').hidden=method!=='total';
   $('simAltaLoadWrap').hidden=method!=='load';$('simAltaHoursWrap').hidden=method!=='load';
   const sips=$('simSipsSection')?.parentElement;if(sips)sips.hidden=true;
   const read=id=>{try{return parse($(id));}catch{return NaN;}};
   const result=api.estimate({access,profile,method,powers,period:powerPicker.value===''?null:Number(powerPicker.value),
     total:read('simAltaTotal'),load:read('simAltaLoad'),hours:read('simAltaHours')});
   if(hasPdf){text('simAltaStatus','Retira o revisa los PDF pendientes antes de estimar.');return;}
   if(!result.ok){
     text('simAltaStatus',result.reason+(estimateActive()?' Se conserva el reparto anterior, no se ha recalculado.':''));
     return;
   }
   const fields=altaEnergy();
   const hasManual=estimateActive()?altaApplied.edited:fields.some(el=>el.value!=='')||$('simAnnual').value!=='';
   if(hasManual&&!explicit){
     text('simAltaStatus','No se cambian tus datos. Pulsa «Aplicar estimación» para sustituirlos.');return;
   }
   if(hasManual&&explicit&&!window.confirm('¿Sustituir el consumo que has editado por esta estimación?'))return;
   const basisChanged=!annualMode();
   set('simBasis','annual');set('simDays',365);set('simAnnual',result.total);
   if(basisChanged)set('simCostView','annual');
   $('simDays').readOnly=true;$('simAnnual').readOnly=true;
   text('simDaysLabel','Días de la previsión anual');
   text('simAnnualLabel','Consumo anual estimado (kWh)');
   $('simBasis').querySelector('option[value="annual"]').textContent='Consumo anual estimado';
   fields.forEach((el,i)=>el.value=String(result.energy[i]));
   altaApplied={profile,method,split:result.split,edited:false};
   if($('simClientDocuments'))$('simClientDocuments').hidden=true;
   dataOrigin=null;
   // Rebuild labels for an annual input without changing power, fees or prices.
   if(basisChanged)periodRows({preserve:true});
   const detail=result.reference?' · '+formatKwh(result.reference.kw)+' kW'+(result.reference.period?' de P'+result.reference.period:'')+' × '+result.hours+' h equivalentes':'';
   text('simAltaStatus','Estimación orientativa: '+formatKwh(result.total)+' kWh/año'+detail+
     '. Reparto balear '+(result.split==='idae'?'residencial (IDAE).':'por tarifa (CNMC).')+
     (profile==='storage'&&method==='profile'?' Trastero de uso ocasional y sin refrigeración.':'')+' '+altaGuardText);
   if($('simFenieSpecial'))$('simFenieSpecial').hidden=true;
   window.IBTFenieTariffs?.hideScenario();
   invalidate();
 }
 function collectDraft(){
   const invalid=[];
   const read=id=>{
     const el=$(id);if(!el)return null;
     el.removeAttribute('aria-invalid');
     try{return parse(el);}catch(error){invalid.push(error.message);el.setAttribute('aria-invalid','true');return null;}
   };
   const access=$('simAccess').value,[np,ne]=core().periods[access],fresh=noPrevious();
   const rows=(kind,n)=>Array.from({length:n},(_,i)=>({quantity:read('sim-'+kind+'-'+i+'-quantity'),fee:read('sim-'+kind+'-'+i+'-fee'),currentPrice:fresh?null:read('sim-'+kind+'-'+i+'-currentPrice'),currentCost:fresh?null:read('sim-'+kind+'-'+i+'-currentCost')}));
   const data={access,offer:$('simOffer').value,date:$('simDate').value,days:read('simDays'),newSupply:fresh,
     annualConsumption:read('simAnnual'),power:rows('power',np),energy:rows('energy',ne)};
   if(annualMode())data.consumptionBasis='annual';
   if(declaredPrices())data.priceSource='declared';
   if(proposalMode())data.purpose='contract_proposal';
   if(estimateActive())data.sourceProvenance={type:'new_supply_estimate',...altaApplied};
   else if(dataOrigin)data.sourceProvenance=structuredClone(dataOrigin);
   // A bad unit-price edit may clear its derived amount; still name the edited field.
   document.querySelectorAll('#simRows input[id$="-currentPrice"]').forEach(el=>{if(!fresh)read(el.id);});
   return {data,invalid};
 }
 function preview(){
   if(!mounted||!$('simRows')||!roleOK())return null;
   if(hasPdf){text('simValidationStatus','Revisa y aplica los PDF seleccionados antes de comparar.');$('simulatorMount').dataset.calculationState='partial';return null;}
   if(fenieMode()){
     try{return previewFenie(true);}catch(error){invalidate({render:false,keepRanking:true});text('simValidationStatus','No se pudo actualizar la vista: '+error.message);return null;}
   }
   try{
     const {data,invalid}=collectDraft();
     const tariff=selectedPrices();
     const draft=core().preview(data,tariff),complete=draft.complete&&!invalid.length;
     if(!complete)renderComparison(data,draft.tariff,draft.result,{provisional:true,partial:true});
     const fields=draft.issues.filter(i=>!i.field.startsWith('tariff'));
     if(feedbackRequested)for(const issue of fields){
       const id=issue.field==='days'?'simDays':/^((power)|(energy))\.\d+\./.test(issue.field)?'sim-'+issue.field.replaceAll('.','-'):null;
       if(id&&$(id))$(id).setAttribute('aria-invalid','true');
     }
     const notices=[...invalid,...fields.map(i=>i.message)];
     if(draft.issues.some(i=>i.field.startsWith('tariff')))notices.push(declaredPrices()?'Completa el precio base sin FEE de cada periodo.':'Elige precios de catálogo, introduce precios base o carga tu HTML local.');
     const shown=notices.slice(0,3),more=notices.length-shown.length;
     if(complete){
       // Use the very same strict calculation that the former Calcular button used.
       // Only local state changes here: persistence remains an explicit click.
       validateSea(data);
     }
     const message=complete?(estimateActive()?'Vista previa con consumo estimado. '+altaGuardText:declaredPrices()?'Cálculo completo con precios declarados. Revisa las condiciones comerciales antes de contratar.':'Comparación actualizada automáticamente.'):
       'Resultados parciales. '+shown.join(' ')+(more>0?' ('+more+' comprobaciones adicionales pendientes.)':'');
     text('simValidationStatus',message);
     $('simValidationStatus').dataset.state=complete?'ready':'pending';
     $('simulatorMount').dataset.calculationState=complete&&!estimateActive()?'validated':complete?'preview':'partial';
     return {...draft,complete,invalid,message};
   }catch(error){
     invalidate({render:false,keepRanking:true});
     text('simValidationStatus','No se pudo actualizar la vista: '+error.message);
     return null;
   }
 }
 function fenieEligibility(data){
   const p=fenieProduct();
   if(!p)throw Error('Selecciona un fijo de Feníe compatible.');
   if(p.mode==='commercial')throw Error('Introduce las dos franjas propias del producto Feníe.');
   const powers=data.power.map(r=>r.quantity);
   const usable=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
   if(!powers.every(usable))throw Error('Completa la potencia contratada de todos los periodos.');
   const direct=core().annualEvidence(data),supplement=data.sourceProvenance?.annualSupplement;
   let vector=direct?data.energy.map(r=>r.quantity):null;
   if(!vector&&supplement?.access===data.access&&supplement.annualConfirmed===true&&supplement.validationState==='reviewed'
      &&Array.isArray(supplement.energy)&&supplement.energy.length===data.energy.length&&supplement.energy.every(usable)
      &&usable(supplement.total)&&Math.abs(supplement.energy.reduce((a,b)=>a+b,0)-supplement.total)<=0.01)vector=supplement.energy;
   const annualConsumption=vector?vector.reduce((a,b)=>a+b,0):data.annualConsumption;
   const p3Share=vector&&annualConsumption>0&&p.access==='2.0TD'?vector[2]/annualConsumption:null;
   const publicCharging=$('simFeniePublicCharge')?.checked===true;
   const issues=window.EBTFenieCatalog.eligibility(p,{annualConsumption,p3Share,maxPower:Math.max(...powers),publicCharging});
   if(fenieVariant()==='renewal'&&!window.EBTFenieScenario.renewalLimit(p,annualConsumption))issues.push('Consumo fuera del tarifario de renovación.');
   if(p.access==='2.0TD'&&Math.max(...powers)>15)issues.push('La potencia supera 15 kW en 2.0TD.');
   if(issues.length)throw Error(issues.join('. '));
   return {eligibleAnnualKwh:annualConsumption,p3Share,publicCharging};
 }
 function prepareFenieSave(p,entry,input){
   if(!roleOK()||!fenieMode()||hasPdf||estimateActive()||p?.id!==fenieProduct()?.id||!entry)return null;
   // Do not store a typed alias as a CUPS, or silently drop a verified link.
   const cups=supply?.cups||enteredCups()||null;
   if(!cups&&$('simCups')?.value.trim())return null;
   const v=window.IBTFenieTariffs?.getVersions?.().find(v=>v.state==='active'&&v.effective_from===(entry.catalogFrom??entry.from));
   if(!v?.id)return null;
   return {
     revision:calcRevision,
     args:{p_request_id:crypto.randomUUID(),p_supply_id:supply?.supplyId||null,
       p_cups:cups,p_tariff_id:v.id,p_input:{...input,product:p.id,...(fixed20UsesRule(p,entry)?{pricingModel:entry.pricingModel}:{}),...(entry.tariffVariant==='renewal'?{tariffVariant:'renewal'}:{})}}
   };
 }
 async function saveFenie(request,button,feedback,owns=()=>true){
   const current=()=>roleOK()&&fenieMode()&&request?.revision===calcRevision&&button?.isConnected&&owns();
   if(!current()||button.disabled)return;
   button.disabled=true;
   try{
     const {data,error}=await window.ibtSupabase.rpc('save_fenie_simulation',request.args);
     if(!current())return;
     if(error)throw error;
     if(data?.ok!==true){
       const reasons={
         tariff_changed:'El tarifario ha cambiado. Revisa los precios actualizados antes de guardar.',
         tariff_not_in_force:'La oferta no estaba vigente en la fecha elegida.',
         cups_already_exists_link_supply:'Abre el simulador desde la ficha del suministro para vincular este CUPS.',
         cups_supply_mismatch:'El CUPS no coincide con el suministro seleccionado.',
         offer_not_applicable:'Revisa si la oferta admite este consumo anual y esta potencia.'
       };
       throw Error(reasons[data?.reason]||'El guardado ha sido rechazado. Revisa los datos de la simulación.');
     }
     feedback('Simulación Feníe '+(data.created?'guardada.':'ya guardada.')+
       (request.args.p_supply_id?' Disponible en la ficha del suministro. Ganancia pendiente de aceptación.':' No está vinculada a un suministro.'));
   }catch(error){
     if(!current())return;
     button.disabled=false;
     feedback('No se pudo guardar la simulación: '+error.message);
   }
 }
 function fenieAnnualForGain(data){
   const direct=core().annualEvidence(data);
   const supplement=data.consumptionBasis==='annual'?null:core().annualSupplementEvidence(data);
   return direct?{annualKwh:direct.total,annualBasis:direct.kind}:
     supplement?{annualKwh:supplement.total,annualBasis:'supplement'}:{annualKwh:null,annualBasis:null};
 }
 function previewFenie(validate){
   const {data,invalid}=collectDraft();
   const relationship=$('simRelationship')?.value;
   if(['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO'].includes(relationship))data.internalRelationship=relationship;
   const badValues=invalid.filter(message=>!message.includes(' fee '));
   const trial=currentFenieTrial();
   let warning='',tariff=selectedPrices(),eligibility;
   fenieCatalogSelection=JSON.stringify(tariff);
   const usesRule=fixed20UsesRule(fenieProduct(),tariff);
   let calculationTariff=tariff;
   try{
     if(Number.isNaN(trial))throw Error(usesRule?fixed20RangeMessage:'Introduce una comisión variable válida en €/MWh.');
     eligibility=fenieEligibility(data);
     if(!tariff)throw Error(fenieVariant()==='renewal'?'No hay precios Feníe de renovación para la fecha seleccionada.':'No hay precios fijos Feníe activos para la fecha seleccionada.');
     if(usesRule)calculationTariff={...tariff,energy:window.EBTFenieScenario.customerEnergyPrices(fenieProduct(),tariff,trial)};
   }catch(error){warning=error.message;tariff=calculationTariff=null;}
   for(const kind of ['power','energy'])data[kind]=data[kind].map(row=>({...row,fee:kind==='power'||usesRule?0:trial??0}));
   const draft=core().preview(data,calculationTariff);
   const complete=!badValues.length&&tariff&&draft.result.proposed!==null&&draft.issues.every(issue=>issue.field.endsWith('.currentCost'));
   renderComparison(data,draft.tariff,draft.result,{provisional:!validate,partial:!complete});
   text('simVersionUsed',complete?'Feníe · vigencia comercial hasta '+tariff.until:'');
   const message=badValues[0]||warning||(complete?(estimateActive()?'Coste previsto Feníe. '+altaGuardText+' ':'Comparación Feníe calculada. ')+(separateFenie()?'Precios de tarifario, sin recargo al cliente.':usesRule?'Precio calculado solo en energía con la comisión indicada.':trial===0?'Precios base: sin comisión.':'Comisión incluida solo en energía.'):'Completa los consumos por periodo y los días.');
   text('simValidationStatus',message);
   $('simValidationStatus').dataset.state=complete?'ready':'pending';
   $('simulatorMount').dataset.calculationState=complete?(validate?'validated':'preview'):'partial';
   if(validate){
     // Prior invoice costs are not needed for a contract sheet; other issues must block it.
     if(complete){
       setContractQuote(buildContractQuote(data,draft.tariff,draft.result));
       if(draft.complete&&!estimateActive()){
         calculation=core().calculate(data,draft.tariff);chosenTariff=draft.tariff;lastInput=data;
         $('simDraftDownload').disabled=false;
       }
     }
     msg(message);
     const annual=complete?fenieAnnualForGain(data):null;
     if(complete&&annual&&(trial===null||trial<=10000)){
       fenieRequest=prepareFenieSave(fenieProduct(),tariff,{
         date:data.date,days:data.days,power:data.power.map(r=>r.quantity),energy:data.energy.map(r=>r.quantity),
         current:draft.result.current,commissionRate:trial,commercialBreakdownVerified:false,...eligibility,...annual
       });
     }
     $('simSave').disabled=!fenieRequest;
     if(complete&&estimateActive())validateAltaPdf(tariff);
     if(complete&&!fenieRequest)msg(estimateActive()?altaGuardText:message+(separateFenie()?' Revisa el CUPS y los datos antes de guardar.':' Revisa el CUPS, la comisión y el consumo anual antes de guardar.'));
   }
   return draft;
 }
 async function withCatalogTimeout(task){
   let timer;
   try{return await Promise.race([Promise.resolve(task),new Promise((_,reject)=>{
     timer=setTimeout(()=>reject(Error('El catálogo no responde. Vuelve a probar sin perder tus datos.')),8000);
   })]);}finally{clearTimeout(timer);}
 }
 function renderBest(results,{target=$('simBestResults'),status=$('simBestStatus'),secondary=false}={}){
   const make=(tag, content)=>{
     const node=document.createElement(tag);if(content!=null)node.textContent=content;return node;
   };
   target.replaceChildren();
   const label=row=>row.provider==='FENIE'?'Feníe':'SEA';
   const providers=new Set(results.offers.map(row=>row.provider));
   const limits=results.excluded.filter(x=>x.provider==='SEA'&&Number.isFinite(x.annualKwhMax));
   const seaLimit=!providers.has('SEA')&&!results.unavailable.includes('SEA')&&limits.length?
     Math.max(...limits.map(x=>x.annualKwhMax)):null;
   if(!secondary&&seaLimit!==null){
     const box=make('div');box.id='simBestSeaLimit';box.className='sim-warning';
     box.append(make('strong',seaLimitText(seaLimit)),
       make('p','Consumo anual: '+formatKwh(results.total)+' kWh.'));
     const received=limits.filter(x=>x.annualKwhMax===seaLimit);
     const offer=(received.find(x=>!x.offer.startsWith('ABF 1P'))??received[0]).offer;
     const button=make('button','Introducir oferta recibida de SEA');
     button.type='button';button.className='secondary';
     button.addEventListener('click',()=>enterReceivedSeaOffer(offer));
     box.append(button);target.append(box);
   }
   const best=results.best;
   const rowsUseFixed20=results.offers.some(row=>row.pricingModel===window.EBTFenieScenario?.fixed20PricingModel);
   const rowsUseSeparateFenie=results.offers.some(row=>row.provider==='FENIE'&&row.entry?.offer&&
     window.EBTFenieCatalog?.separateRemuneration(fenieProducts().find(p=>p.id===row.offer)));
   const historical=results.historical;
   const labelDate=value=>value.split('-').reverse().join('/');
   const historicalScope=historical?' Histórico: '+historical.count+' facturas, '+labelDate(historical.from)+' a '+labelDate(historical.to)+' ('+formatKwh(results.total)+' kWh facturados, no consumo SIPS).':'';
   const estimateNote=results.estimated?'Estimación orientativa, no acredita elegibilidad. ':'';
   const incomplete=results.unavailable.length>0;
   const warning=estimateNote+(incomplete?'Comparativa incompleta: no se pudo consultar '+results.unavailable.join(' y ')+'. ':'');
   if(!best)text(status.id,warning+(incomplete?'No hay ofertas comparables en los catálogos consultados.':'No hay ofertas fijas vigentes que cumplan las condiciones con estos datos.'));
   else{
     const delta=best.annualSavings;
     text(status.id,warning+'Menor coste entre las ofertas comparadas: '+label(best)+' · '+best.name+' · '+eur(best.total)+'/año. '+
       (historical?(delta>=0?'Ahorro estimado frente a lo facturado: '+eur(delta)+'/año.':'Sobrecoste estimado frente a lo facturado: '+eur(-delta)+'/año.')+historicalScope:delta===null?(results.estimated?'Sin ahorro: es un alta nueva.':(results.hasHistoricalComparison?'Para el ahorro, consulta la comparación con el histórico.':'Ahorro no calculado: faltan precios actuales en algún periodo con consumo o potencia.')):delta>=0?'Ahorro estimado: '+eur(delta)+'/año frente a '+eur(results.baseline)+'/año a los precios de referencia.':'Con los precios actuales proyectados sale '+eur(-delta)+'/año más cara.')+
       (!incomplete&&seaLimit===null&&providers.size<2?' No hay ofertas comparables de la otra comercializadora con estos datos.':''));
   }
   if(results.offers.length){
     const note=make('p','Mismos kW y kWh anuales. Solo energía y potencia, sin impuestos, alquiler ni servicios. '+
       (providers.has('SEA')&&results.seaFeesDefaulted?'SEA: los FEE no informados se calculan a cero; confirma el precio final antes de contratar. ':'')+
       (providers.has('FENIE')?(rowsUseFixed20?'Feníe fijo 2.0: búsqueda con la comisión mínima de 0,20 €/MWh. ':rowsUseSeparateFenie?'Feníe: precio de tarifario, sin recargo por retribución interna. ':'Feníe: solo se incluye la comisión escrita para la oferta seleccionada. El resto son precios base. '):'')+
       (historical?'Se aplican los precios de cada oferta al mismo consumo por periodo, potencia y días de las facturas. No es un ahorro futuro garantizado; el histórico puede incluir contratos anteriores.':results.baseline!==null?'Se aplican los precios unitarios de referencia al consumo anual; no es el gasto anual histórico.':''));
     const table=make('table'),head=make('thead'),titles=make('tr'),body=make('tbody');
     let sortKey='total',descending=false;
     const sortable=[];
     const rows=results.offers.map((row,index)=>{
       const tr=make('tr');
       tr.classList.toggle('sim-best-lowest',row===best);
       const name=row.provider==='FENIE'?row.name+(row.pricingModel?' · '+fenieVariantName(row.entry?.tariffVariant):'')+(row.pricingModel?' · Precio calculado':rowsUseSeparateFenie?' · Precio de tarifario':row.commissionRate?' · Con comisión':' · Precio base'):row.name;
       for(const value of [label(row),name,eur(row.powerCost),eur(row.energyCost),eur(row.total),row.annualSavings===null?'—':eur(row.annualSavings)])tr.append(make('td',value));
       const cell=make('td'),button=make('button','Usar oferta');button.className='secondary';button.type='button';
       button.addEventListener('click',()=>applyBestOffer(row,{historical:Boolean(historical)}));cell.append(button);tr.append(cell);
       return {row,tr,index};
     });
     function sortRows(){
       const direction=descending?'descending':'ascending';
       for(const {key,th,mark} of sortable){
         if(key===sortKey)th.setAttribute('aria-sort',direction);
         else th.removeAttribute('aria-sort');
         mark.textContent=key===sortKey?(descending?'▼':'▲'):'↕';
       }
       const ordered=rows.slice().sort((a,b)=>{
         const x=a.row[sortKey],y=b.row[sortKey];
         if(!Number.isFinite(x))return Number.isFinite(y)?1:a.index-b.index;
         if(!Number.isFinite(y))return -1;
         return (descending?y-x:x-y)||a.index-b.index;
       });
       body.replaceChildren(...ordered.map(entry=>entry.tr));
     }
     for(const [title,key,defaultDescending] of [
       ['Comercializadora'],['Oferta'],['Potencia/año','powerCost'],['Energía/año','energyCost'],
       ['Total/año','total'],['Ahorro/año','annualSavings',true],['Selección']
     ]){
       const th=make('th');th.scope='col';
       if(key){
         const button=make('button');button.type='button';button.className='sim-best-sort';
         const mark=make('span');mark.setAttribute('aria-hidden','true');
         button.append(make('span',title),mark);th.append(button);
         button.addEventListener('click',()=>{
           descending=sortKey===key?!descending:Boolean(defaultDescending);
           sortKey=key;sortRows();
         });
         sortable.push({key,th,mark});
       }else th.textContent=title;
       titles.append(th);
     }
     head.append(titles);table.append(head,body);sortRows();
     target.append(note);
     if(results.historyUnavailable)target.append(make('p','No se pudieron consultar los precios de facturas anteriores. Vuelve a intentar la búsqueda.'));
     if(!historical&&results.refs?.length){
       const refs=make('p','Precios de energía de facturas anteriores: '+results.refs.map(ref=>
         'P'+ref.period+' ('+ref.from.split('-').reverse().join('/')+'–'+ref.to.split('-').reverse().join('/')+')').join(', ')+
         '. Estimación anual con las facturas indicadas, no un precio garantizado.');
       refs.id='simBestSeasonalReferences';target.append(refs);
     }
     target.append(table);
   }
   if(results.excluded.length){
     const details=make('details'),items=make('ul');
     details.append(make('summary','Ofertas no comparadas ('+results.excluded.length+')'));
     for(const row of results.excluded)items.append(make('li',label(row)+' · '+row.name+': '+
       (Number.isFinite(row.annualKwhMax)?seaLimitText(row.annualKwhMax):row.reason)));
     details.append(items);target.append(details);
   }
 }
 function applyBestOffer(row,{historical=false}={}){
   if(!roleOK()||hasPdf)return;
   set('simProvider',row.provider);set('simPriceSource','catalog');
   if(row.provider==='FENIE')set('simFenieVariant',row.entry?.tariffVariant==='renewal'?'renewal':'capture');
   if(row.provider==='FENIE'&&proposalMode())set('simMode','compare');
   offerChange({preserve:true,preferred:row.offer});
   if(row.provider==='SEA'){
     // Use the same explicit working assumption as the recommendation.
     document.querySelectorAll('#simRows input[id$="-fee"]').forEach(el=>{if(el.value==='')el.value='0';});
   }
   if(row.pricingModel===window.EBTFenieScenario?.fixed20PricingModel&&Number.isFinite(row.commissionRate)&&fenieProduct()?.id===row.offer)
     set('simFenieFeeTrialRate',fenieRateDisplay(row.commissionRate));
   periodRows({preserve:true});
   if(row.provider==='FENIE'&&fenieProduct()?.mode==='commercial'){
     window.IBTFenieTariffs?.openScenario(row.offer,{preserve:true});
     $('simOffer').focus();
   }else if(row.provider==='FENIE'&&!$('simFenieCommission').hidden){
     // Continue below the ranking without jumping to the top or opening the keyboard.
     $('simFenieFeeHeading').focus({preventScroll:true});
   }else $('simOffer').focus();
   text('simBestStatus',(row.provider==='FENIE'?'Feníe':'SEA')+' · '+row.name+' seleccionada. '+(historical?'En el histórico: ':'Total anual estimado: ')+eur(row.total)+'.'+
     (row.seaFeesDefaulted?' Los FEE que faltaban se han dejado a cero para esta simulación.':''));
 }
 async function seasonalRankingReferences(data,request){
   const anchor=invoices[0],adapter=window.EBTSimulatorInvoiceAdapter;
   if(data.newSupply||data.access!=='3.0TD'||!supply?.supplyId||!anchor||
     reportInvoice?.historyAnchorId!==anchor.id||selected.length!==1||selected[0]!==anchor.id)return [];
   const annual=core().annualEvidence(data)?data.energy.map(row=>row.quantity):
     data.consumptionBasis!=='annual'?core().annualSupplementEvidence(data)?.energy:null;
   if(!annual)return [];
   const needed=data.energy.flatMap((row,i)=>annual[i]>0&&row.currentPrice===null&&
     reportInvoice.energy[i]?.quantity===0&&reportInvoice.energy[i]?.currentCost===0?[i+1]:[]);
   if(!needed.length)return [];
   const db=window.ibtSupabase;
   const supplyId=supply.supplyId;
   const earliest=new Date(Date.parse(anchor.billing_end+'T00:00:00Z')-366*86400000).toISOString().slice(0,10);
   const scoped=invoices.filter(inv=>inv.id===anchor.id||inv.tariff==='3.0TD'&&
     inv.billing_end>=earliest&&inv.billing_end<=anchor.billing_start);
   if(scoped.length<2)return [];
   const matches=await db.from('invoices')
     .select('id,retailer,contract_type,contract_number').eq('supply_id',supplyId)
     .eq('validation_status','valid').is('superseded_by',null).in('id',scoped.map(inv=>inv.id));
   if(request!==rankingRequest||!roleOK()||supply?.supplyId!==supplyId)return [];
   if(matches.error||!Array.isArray(matches.data))throw Error('Historical contract references unavailable');
   const fields=new Map(matches.data.map(row=>[row.id,row]));
   if(!fields.has(anchor.id))return [];
   const compatible=inv=>({...inv,...fields.get(inv.id)});
   const candidates=adapter.seasonalReferenceCandidates(compatible(anchor),scoped.filter(inv=>fields.has(inv.id)).map(compatible));
   if(!candidates.length)return [];
   const {data:details,error}=await db.from('invoice_energy_periods')
     .select('invoice_id,period,consumption_kwh,energy_cost_eur').in('invoice_id',candidates.map(inv=>inv.id));
   if(error||!Array.isArray(details))throw Error('Historical energy prices unavailable');
   return adapter.seasonalEnergyReferences(candidates,details,needed);
 }
 async function historicalRankingBasis(data,request){
   const anchor=invoices[0],adapter=window.EBTSimulatorInvoiceAdapter,supplyId=supply?.supplyId;
   if(data.newSupply||data.access!=='3.0TD'||!supplyId||!anchor||
     reportInvoice?.historyAnchorId!==anchor.id||selected.length!==1||selected[0]!==anchor.id)return null;
   const windowOfBills=adapter.annualHistoryWindow(anchor,invoices);
   if(!windowOfBills)return null;
   const ids=windowOfBills.bills.map(inv=>inv.id),db=window.ibtSupabase;
   const [e,p]=await Promise.all([
     db.from('invoice_energy_periods').select('invoice_id,period,consumption_kwh,energy_cost_eur').in('invoice_id',ids),
     db.from('invoice_power_periods').select('invoice_id,period,contracted_kw,billed_power_eur').in('invoice_id',ids)
   ]);
   if(request!==rankingRequest||!roleOK()||supply?.supplyId!==supplyId)return null;
   if(e.error||p.error)throw Error('Historical annual details unavailable');
   return adapter.annualHistoryAmounts(windowOfBills,e.data,p.data,data.power.map(row=>row.quantity));
 }
 async function searchBestOffer(){
   if(!roleOK()||!mounted)return;
   clearRanking();
   const request=rankingRequest,button=$('simBestOffer');
   button.disabled=true;button.setAttribute('aria-busy','true');
   try{
     if(hasPdf)throw Error('Carga y aplica los datos de la factura antes de buscar.');
     const {data,invalid}=collectDraft();
     if(invalid.length)throw Error(invalid[0]);
     text('simBestStatus','Buscando fijos vigentes de SEA y Feníe…');
     const fetchCatalog=api=>withCatalogTimeout(Promise.resolve().then(()=>api?.refresh({strict:true})).then(data=>{
       if(!Array.isArray(data))throw Error('Catálogo no disponible.');
       return data;
     }));
     const [sea,fenie,history]=await Promise.allSettled([fetchCatalog(window.IBTSeaTariffs),fetchCatalog(window.IBTFenieTariffs),
       estimateActive()?Promise.resolve([]):withCatalogTimeout(seasonalRankingReferences(data,request))]);
     if(request!==rankingRequest||!roleOK()||!button.isConnected)return;
     const unavailable=[...(sea.status==='rejected'?['SEA']:[]),...(fenie.status==='rejected'?['Feníe']:[])];
     if(unavailable.length===2)throw Error('No se pudieron consultar los catálogos de SEA y Feníe. Vuelve a probar.');
     const trial=currentFenieTrial();
     const commissionByOffer=fenieMode()&&trial!==null?{[fenieProduct().id]:trial}:{};
     const fenieEvidence={tariffVariant:fenieVariant(),commissionByOffer,publicCharging:$('simFeniePublicCharge')?.checked===true,commercialEnergyByOffer:estimateActive()?{}:window.IBTFenieTariffs?.commercialEvidence()};
     const refs=history.value??[];
     // Apply historical prices to the annual ranking only; this must never
     // rewrite the current bill, the entered prices, the saved quote or a PDF.
     const rates=new Map(refs.map(ref=>[ref.period,ref.rate]));
     const input=refs.length?{...data,energy:data.energy.map((row,i)=>rates.has(i+1)?{...row,currentPrice:rates.get(i+1)}:row)}:data;
     const catalogs={seaCatalog:sea.value??[],fenieVersions:fenie.value??[],fenieEvidence};
     let results=null,historical=null,historicalResult=null,historyUnavailable=history.status==='rejected',projectionError=null;
     const canUseHistory=!estimateActive()&&!data.newSupply&&data.access==='3.0TD';
     try{results=window.EBTBestOffer.rank({input,...catalogs});}
     catch(error){
       if(!canUseHistory||data.consumptionBasis==='annual'||core().annualEvidence(input)||core().annualSupplementEvidence(input)||input.annualConsumption!==null)throw error;
       projectionError=error;
     }
     if(canUseHistory){
       try{
         historical=await withCatalogTimeout(historicalRankingBasis(data,request));
       }catch{historyUnavailable=true;}
       if(request!==rankingRequest||!roleOK()||!button.isConnected)return;
       if(historical){
         const rows=(kind)=>historical[kind].map((row,i)=>({...row,fee:data[kind][i].fee}));
         const historicalInput={...data,days:historical.days,consumptionBasis:'annual',annualConsumption:historical.total,
           power:rows('power'),energy:rows('energy')};
         // Two commercial bands cannot reuse a breakdown from a different annual window.
         historicalResult=window.EBTBestOffer.rank({input:historicalInput,...catalogs,historicalCurrent:historical.current,
           fenieEvidence:{...fenieEvidence,commercialEnergyByOffer:{}}});
       }
     }
     if(!results&&!historicalResult)throw projectionError;
     const catalogStatus=result=>{
       if(sea.status==='rejected')result.excluded=result.excluded.filter(x=>x.provider!=='SEA');
       if(fenie.status==='rejected')result.excluded=result.excluded.filter(x=>x.provider!=='FENIE');
       return result;
     };
     if(!results){
       renderBest({...catalogStatus(historicalResult),unavailable,historical,historyUnavailable});
     }else{
       const hasHistoricalComparison=Boolean(historicalResult?.offers.length);
       renderBest({...catalogStatus(results),estimated:estimateActive(),unavailable,refs,historyUnavailable,hasHistoricalComparison});
       if(hasHistoricalComparison){
         const section=document.createElement('section'),title=document.createElement('h4'),status=document.createElement('p'),target=document.createElement('div');
         section.id='simBestHistorical';section.className='sim-client-tools';
         title.textContent='Comparación con el año facturado';
         status.id='simBestHistoricalStatus';status.setAttribute('role','status');
         section.append(title,status,target);$('simBestResults').append(section);
         renderBest({...catalogStatus(historicalResult),unavailable,historical},{target,status,secondary:true});
       }
     }
   }catch(error){
     if(request===rankingRequest&&roleOK()&&button.isConnected)text('simBestStatus',error.message);
   }finally{
     if(request===rankingRequest&&roleOK()&&button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}
   }
 }
 async function downloadGeneral(){
   const button=$('simGeneral');
   if(!roleOK()||!mounted||!button||button.disabled)return;
   const request=++generalRequest,rankRequest=rankingRequest,actor=sessionKey;
   const current=()=>roleOK()&&mounted&&request===generalRequest&&actor===sessionKey&&rankRequest===rankingRequest&&button.isConnected&&!hasPdf;
   button.disabled=true;button.setAttribute('aria-busy','true');
   const status=t=>{if(button.isConnected&&request===generalRequest&&roleOK())text('simGeneralStatus',t);};
   try{
     if(hasPdf)throw Error('Revisa y aplica las facturas seleccionadas antes de generar la simulación general.');
     const {data,invalid}=collectDraft();
     // The general report deliberately ignores every entered fee; malformed measured quantities still prevent it.
     if(invalid.some(x=>!x.includes(' fee ')))throw Error(invalid.find(x=>!x.includes(' fee ')));
     if($('simCups').value.trim()&&!supply?.cups&&!enteredCups())throw Error('Selecciona el suministro o deja el campo vacío.');
     const identity=reportIdentity(supply?.cups||enteredCups()||'');
     const fenieEvidence={tariffVariant:fenieVariant(),publicCharging:$('simFeniePublicCharge')?.checked===true,
       commercialEnergyByOffer:estimateActive()?{}:window.IBTFenieTariffs?.commercialEvidence()};
     status('Consultando todas las ofertas vigentes…');
     // Independently read the same role-gated catalogs without refreshing the form
     // or invalidating a reviewed two-band Feníe scenario during this export.
     const fetchCatalog=read=>withCatalogTimeout(Promise.resolve().then(read).then(({data,error})=>{
       if(error||!Array.isArray(data))throw Error('No se pudo consultar un catálogo. No se generará un informe incompleto.');return data;
     }));
     const db=window.ibtSupabase;
     const [sea,fenie]=await Promise.all([
       data.access==='3.0TDVE'?Promise.resolve([]):fetchCatalog(()=>db.rpc('get_sea_tariff_catalog')),
       data.access==='6.1TD'?Promise.resolve([]):fetchCatalog(()=>db.from('fenie_fixed_tariff_versions').select('id,effective_from,state,offers').order('effective_from',{ascending:false}))
     ]);
     if(!current())return;
     let input=data,historicalCurrent=null;
     const annual=core().annualEvidence(input)||core().annualSupplementEvidence(input);
     if(!annual&&data.access==='3.0TD'&&!data.newSupply&&!estimateActive()&&data.consumptionBasis!=='annual'&&data.annualConsumption===null){
       const historical=await withCatalogTimeout(historicalRankingBasis(data,rankRequest));
       if(!current())return;
       if(historical){
         input={...data,days:historical.days,consumptionBasis:'annual',annualConsumption:historical.total,
           power:historical.power,energy:historical.energy};historicalCurrent=historical.current;
         fenieEvidence.commercialEnergyByOffer={};
       }
     }
     if(historicalCurrent===null&&data.access==='3.0TD'&&annual&&!estimateActive()){
       // For seasonal tariffs, use verified previous current prices only when the ordinary ranking does.
       try{
         const refs=await withCatalogTimeout(seasonalRankingReferences(data,rankRequest));
         if(!current())return;
         const rates=new Map(refs.map(ref=>[ref.period,ref.rate]));
         if(rates.size)input={...input,energy:input.energy.map((r,i)=>rates.has(i+1)?{...r,currentPrice:rates.get(i+1)}:r)};
       }catch{/* costs stay valid independently of incomplete current rates; savings remain unavailable */}
     }
     if(!current())return;
     const model=window.EBTGeneralSimulationPdf.build({input,seaCatalog:sea,fenieVersions:fenie,fenieEvidence,identity,historicalCurrent});
     status('Generando PDF de '+model.offers.length+' ofertas…');
     const doc=await window.EBTGeneralSimulationPdf.generate(model,{stillCurrent:current});
     if(!current())return;
     doc.save('Simulación general'+(identity.cups?' '+identity.cups.replace(/[^A-Z0-9]/gi,''):'')+'.pdf');
     status('PDF generado con '+model.offers.length+' ofertas comparables. Los datos de la simulación no se han modificado.');
   }catch(error){status('No generado: '+error.message);}
   finally{if(button.isConnected&&request===generalRequest){button.disabled=false;button.removeAttribute('aria-busy');}}
 }
 function selectedPrices(){
   if(!roleOK()||!$('simPriceSource'))return null;
   const access=$('simAccess').value,offer=$('simOffer').value,date=$('simDate').value;
   if(fenieMode()){
     const p=fenieProduct(),entry=p?.mode!=='commercial'&&window.IBTFenieTariffs?.select(p,date,fenieVariant());
     return entry?{...entry,access,offer,version:'Feníe · '+(entry.tariffVariant==='renewal'?'Renovación · ':'')+entry.from,sourceType:'fenie_fixed',powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',verified:true,active:true}:null;
   }
   if(!declaredPrices())return window.IBTSeaTariffs?.selectTariff(access,offer,date)||null;
   const api=window.EBTOfferInput;if(!api)return null;
   const source=$('simPriceSource').value;
   const entry=source==='reference'?referenceOffers.find(t=>t.access===access&&t.offer===offer):workingOffers.get(offerKey());
   try{return api.declaredOffer(access,offer,date,entry||{},source==='reference'?
     {source:'HTML local',version:'HTML local '+referenceDigest,powerUnit:entry?.powerUnit||'EUR_KW_YEAR'}:{});
   }catch{return null;}
 }
 function syncBaseInputs(){
   const manual=!fenieMode()&&$('simPriceSource')?.value==='manual',entry=workingOffers.get(offerKey());
   for(const row of document.querySelectorAll('#simRows tr[data-kind]')){
     const p='sim-'+row.dataset.kind+'-'+row.dataset.index+'-',el=$(p+'baseInput');
     if(!el)continue;
     el.hidden=!manual;$(p+'base').hidden=manual;
     set(el.id,entry?.[row.dataset.kind]?.[Number(row.dataset.index)]??null);
     const linked=manual&&row.dataset.kind==='energy'&&$('simOffer').value.startsWith('ABF 1P')&&Number(row.dataset.index)>0;
     el.readOnly=linked;el.title=linked?'Precio base único en todos los periodos':'Precio base sin FEE: no incluye nuestro margen.';
   }
 }
 function updateBaseInput(el){
   const row=el.closest('tr[data-kind]'),kind=row.dataset.kind,i=Number(row.dataset.index);
   const [np,ne]=core().periods[$('simAccess').value];
   const entry=workingOffers.get(offerKey())||{power:Array(np).fill(null),energy:Array(ne).fill(null)};
   let value=null;try{value=parse(el);el.removeAttribute('aria-invalid');}catch{el.setAttribute('aria-invalid','true');}
   entry[kind][i]=value;
   if(kind==='energy'&&$('simOffer').value.startsWith('ABF 1P')){
     entry.energy=Array(ne).fill(value);for(let n=1;n<ne;n++)set('sim-energy-'+n+'-baseInput',value);
   }
   workingOffers.set(offerKey(),entry);
 }
 function prepareContract(){
   if(!roleOK())return;
   if($('simAccess').value==='3.0TDVE'){set('simMode','compare');msg('La propuesta WOLF no está disponible para 3.0TDVE.');return;}
   if(fenieMode()){set('simProvider','SEA');offerChange({preserve:true});}
   cancelCupsLookup();referenceToken++;invoiceToken++;historyRequest++;
   hasPdf=false;if($('simPdf'))$('simPdf').value='';
   if($('simLocalReview'))$('simLocalReview').hidden=true;clearScreenshot();
   set('simMode','contract');set('simBasis','annual');basisChange();
   // Explicitly start with zero added margin, shown in editable inputs.
   document.querySelectorAll('#simRows input[id$="-fee"]').forEach(el=>{if(el.value==='')el.value='0';});
   if(!selectedPrices())set('simPriceSource',referenceOffers.length?'reference':'manual');
   syncBaseInputs();feedbackRequested=true;invalidate();
   text('simPdfStatus','');invoiceStatus('idle','');
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   msg('Propuesta de contrato: introduce potencias, consumos anuales previstos y FEE. No necesita factura ni precios anteriores.');
 }
 async function loadReference(file){
   if(!roleOK()||!file)return;
   const token=++referenceToken,session=sessionKey;
   try{
     if(file.size>1024*1024)throw Error('El HTML supera 1 MB.');
     const html=await file.text();
     if(token!==referenceToken||session!==sessionKey||!roleOK())return;
     const entries=window.EBTOfferInput.referenceFromHtml(html);
     const digest=crypto.subtle?await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html)):null;
     if(token!==referenceToken||session!==sessionKey||!roleOK())return;
     referenceDigest=digest?Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''):'referencia en memoria';
     referenceOffers=entries;
     $('simPriceSource').querySelector('option[value="reference"]').disabled=false;
     set('simPriceSource','reference');syncBaseInputs();invalidate();
     text('simReferenceStatus',entries.length+' ofertas fijas leídas localmente. Sin ejecutar el HTML ni subirlo.');
   }catch(error){if(token===referenceToken&&session===sessionKey&&roleOK())text('simReferenceStatus',error.message+' No se ha aplicado el archivo.');}
   finally{if(token===referenceToken&&$('simReferenceFile'))$('simReferenceFile').value='';}
 }
 function updateProposalHighlights(view,data){
   const el=$('simQuoteHighlights');if(!el)return;
   el.hidden=!view.annualAvailable;
   text('simClientMonthly',showMoney(view.proposed.monthly));
   const fenie=fenieMode();
   const annualGain=fenie?(view.proposed.annual===null?null:fenieGain(fenieAnnualForGain(data).annualKwh,view.proposed.annual)):view.commission.annual;
   text('simIncomeMonthly',showMoney(annualGain===null||annualGain===undefined?null:annualGain/12));
   text('simIncomeCaption',fenie?(separateFenie()?'Retribución interna Feníe':'Comisión variable Feníe · energía'):'FEE de potencia + FEE de energía');
   text('simClientCaption',fenie?'Potencia + energía':'Potencia + energía, FEE incluido');
 }
 function downloadDraft(){
   if(!roleOK()||hasPdf||estimateActive()||$('simDraftDownload')?.disabled||!calculation||!chosenTariff||!lastInput)return;
   const snapshot={schema:'ebt-commercial-proposal-v1',createdAt:new Date().toISOString(),validationState:'pending_review',
     priceSource:chosenTariff.sourceType==='declared'?'declared':'catalog',
     input:structuredClone(lastInput),offer:structuredClone(chosenTariff),result:structuredClone(calculation),
     projection:core().comparisonView(displayInput||lastInput,chosenTariff,calculation)};
   if(fenieMode()){
     snapshot.provider='FENIE';snapshot.commissionRate=currentFenieTrial();
     snapshot.annualGrossGain=fenieGain(fenieAnnualForGain(lastInput).annualKwh,snapshot.projection.proposed.annual);
   }
   const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='propuesta-ebt-borrador-interno.json';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   msg('Borrador interno descargado. No se ha guardado en el histórico ni activado una tarifa.');
 }


 function syncRelationship(){
   if(!roleOK()||relationshipEdited||!$('simRelationship'))return;
   const clientId=supply?.clientId||window.EnergyMaster?.find?.(supply?.cups||'')?.clientId;
   const state=window.IBTClientClassification?.readInternal?.(clientId);
   set('simRelationship',state?.ready?state.value||'':'');
   $('simRelationship').dataset.value=$('simRelationship').value;
 }
 function offerChange({preserve=false,preferred}={}){
   const access=$('simAccess').value,old=preferred??$('simOffer').value;
   if(access==='3.0TDVE')set('simProvider','FENIE');
   const choices=fenieMode()?fenieProducts().filter(p=>p.access===access).map(p=>[p.id,p.name]):
     (offers[access]||[]).map(v=>[v,v]);
   $('simOffer').replaceChildren(...choices.map(([id,label])=>new Option(label,id)));
   if(choices.some(([id])=>id===old))$('simOffer').value=old;
   $('simPriceSource').closest('label').hidden=fenieMode();
   $('simLoadReference').hidden=fenieMode();$('simReferenceStatus').hidden=fenieMode();
   $('simFenieEvidence').hidden=!fenieMode();
   $('simFeniePublicLabel').hidden=access!=='3.0TDVE';
   periodRows({preserve});
 }

 function modeChange(){
   const fresh=noPrevious();
   if($('simMode').value==='new')set('simFenieVariant','capture');
   $('simAltaProfilePanel').hidden=!altaVisible();
   $('simFenieSpecial').hidden=estimateActive()||!(fenieMode()&&fenieProduct()?.mode==='commercial');
   $('simRows').querySelectorAll('input[id$="-currentCost"],input[id$="-currentPrice"]').forEach(el=>{el.disabled=fresh;if(fresh)el.value='';if(el.id.endsWith('-currentPrice'))el.hidden=fresh;});
   $('simRows').querySelectorAll('[data-no-current-price]').forEach(el=>el.hidden=!fresh);
   text('simModeHelp',proposalMode()?'Propuesta de contrato sin factura anterior: ajusta nuestro FEE y revisa el pago previsto del cliente y el ingreso bruto EBT.':fresh?'Alta nueva: sin coste anterior. No se inventan ahorros.':'Solo se comparan términos de potencia y energía, sin impuestos ni otros conceptos.');
   invalidate();
 }
 function collect(){
   const access=$('simAccess').value,offer=$('simOffer').value,[np,ne]=core().periods[access];
   const fresh=noPrevious();
   const build=(kind,n)=>Array.from({length:n},(_,i)=>({
     quantity:parse($('sim-'+kind+'-'+i+'-quantity')),
     fee:parse($('sim-'+kind+'-'+i+'-fee')),
     currentCost:fresh?null:parse($('sim-'+kind+'-'+i+'-currentCost'))
   }));
   const days=parse($('simDays'));
   if(!Number.isInteger(days)||days<=0)throw Error('Indica los días reales del periodo.');
   const data={access,offer,date:$('simDate').value,days,newSupply:fresh,annualConsumption:parse($('simAnnual')),power:build('power',np),energy:build('energy',ne)};
   if(annualMode()){if(![365,366].includes(days))throw Error('Base anual pendiente de revisión');data.consumptionBasis='annual';}
   if(declaredPrices())data.priceSource='declared';
   if(proposalMode())data.purpose='contract_proposal';
   const relationship=$('simRelationship')?.value;
   if(['FAMILIAR','AMIGO','NEUTRAL','ENEMIGO'].includes(relationship))data.internalRelationship=relationship;
   if(estimateActive())data.sourceProvenance={type:'new_supply_estimate',...altaApplied};
   else if(dataOrigin)data.sourceProvenance=structuredClone(dataOrigin);
   return data;
 }
 function validateSea(draftInput){
   const data=collect(),tariff=selectedPrices();
   if(data.offer==='ABI')throw Error('Fórmula indexada sin todos los componentes reales: cálculo bloqueado.');
   if(!tariff)throw Error('No hay precios base disponibles para completar la propuesta EBT.');
   const result=core().calculate(data,tariff);
   chosenTariff=tariff;calculation=result;lastInput=data;displayInput=draftInput;saveKey??=crypto.randomUUID();
   $('simSave').disabled=estimateActive()||!tariff.id;
   $('simDraftDownload').disabled=estimateActive();
   text('simVersionUsed',tariff.sourceType==='declared'?'Precios declarados: pendientes de revisión comercial.':'Tarifario '+result.version+' (vigente desde '+tariff.from+').');
   renderComparison(draftInput,tariff,result);
   setContractQuote(buildContractQuote(data,tariff,result));
   if(estimateActive()&&!result.authorizationRequired)validateAltaPdf(tariff);
 }
 async function withCurrentCatalog(button,action){
   if(!roleOK()||hasPdf||!button||button.disabled)return;
   if(declaredPrices()||fenieMode()&&fenieProduct()?.mode==='commercial')return action();
   const revision=calcRevision,scope=JSON.stringify([sessionKey,$('simCups').value,$('simProvider').value,$('simOffer').value,$('simDate').value]);
   const original=JSON.stringify(selectedPrices());
   const refresh=fenieMode()?window.IBTFenieTariffs?.refresh:window.IBTSeaTariffs?.refresh;
   if(!refresh)return;
   button.disabled=true;
   try{
     await withCatalogTimeout(refresh({strict:true}));
     if(revision!==calcRevision || !roleOK()){
       if(roleOK()&&button.isConnected&&scope===JSON.stringify([sessionKey,$('simCups').value,$('simProvider').value,$('simOffer').value,$('simDate').value])&&original!==JSON.stringify(selectedPrices()))
         msg('El tarifario ha cambiado. Revisa los nuevos precios antes de guardar o descargar.');
       return;
     }
     // Catalog events validate/revoke snapshots. An unchanged catalog retains
     // the exact request, PDF and idempotency key already reviewed on screen.
     button.disabled=false;
     return action();
   }catch(error){
     if(!roleOK()||revision!==calcRevision||!button.isConnected)return;
     button.disabled=false;msg('No se pudo comprobar el tarifario. '+error.message);
   }
 }
 function buildContractQuote(input,tariff,result,energyBands=null){
   return {input,tariff,result,energyBands,retailer:$('simProvider')?.selectedOptions[0]?.textContent,
     offerName:($('simOffer')?.selectedOptions[0]?.textContent||'')+(tariff.tariffVariant==='renewal'?' · Renovación':'')};
 }
 function copySnapshot(){return hasPdf||estimateActive()?null:contractQuote;}
 function syncContractButton(){
   const button=$('simCopy');
   if(button)button.disabled=!roleOK()||!copySnapshot()||button.dataset.exporting==='true';
 }
 function setContractQuote(quote){contractQuote=quote;syncContractButton();}
 function setFenieBandContract(p,entry,data){
   if(!roleOK()||!mounted||!fenieMode()||estimateActive()||hasPdf||fenieProduct()?.mode!=='commercial')return;
   if(!p||p.id!==fenieProduct().id||data?.date!==$('simDate').value){setContractQuote(null);return;}
   // The scenario validates these exact two commercial bands, not the regulated P1–P6.
   const tariff={...entry,powerUnit:'EUR_KW_DAY'};
   const fee=window.EBTFenieCatalog.separateRemuneration(p)?0:(data.commissionRate??0);
   const result=Object.fromEntries(['power','energy'].map(kind=>[kind,data[kind].map((quantity,i)=>{
     const base=entry[kind][i],power=kind==='power';
     return {period:i+1,quantity,base,fee:power?0:fee,proposed:power?quantity*base*data.days:quantity*base+quantity*fee/1000};
   })]));
   const input={access:p.access,offer:p.id,days:data.days,annualConsumption:data.annualConsumption};
   setContractQuote(buildContractQuote(input,tariff,result,[365,366].includes(data.days)?'anual':'del periodo'));
 }
 async function downloadContractData(){
   const quote=copySnapshot(),button=$('simCopy');if(!roleOK()||!quote||button?.disabled)return;
   try{
     if(!supply?.cups&&$('simCups')?.value.trim()&&!enteredCups()){
       msg('Elige un suministro de la búsqueda o deja el campo vacío antes de descargar los datos de contratación.');
       return;
     }
     const revision=calcRevision,owner=sessionKey,actorId=window.ibtCurrentProfile?.id,actorRole=window.ibtCurrentProfile?.role;
     const sameActor=()=>roleOK()&&sessionKey===owner&&button?.isConnected&&
       window.ibtCurrentProfile?.id===actorId&&window.ibtCurrentProfile?.role===actorRole;
     const current=()=>sameActor()&&revision===calcRevision&&copySnapshot()===quote;
     const {input:data,result:calculation,tariff:chosenTariff,retailer,offerName,energyBands}=structuredClone(quote),proof=data.sourceProvenance?.annualBreakdown;
     // WOLF asks for annual consumption by period, not the simulated billing kWh.
     // Preserve accredited annual detail only while the measured inputs still match.
     const annualDeclared=data.consumptionBasis==='annual'&&core().annualEvidence(data)?.kind==='declared';
     const annualKnown=proof && [365,366].includes(proof.days) && data.days===proof.days &&
       Array.isArray(proof.energy) && proof.energy.length===data.energy.length &&
       proof.energy.every((value,i)=>typeof value==='number' && Number.isFinite(value) &&
         value>=0 && value===data.energy[i].quantity) && data.annualConsumption!==null &&
       Math.abs(proof.energy.reduce((sum,value)=>sum+value,0)-data.annualConsumption)<0.000001;
     const cups=supply?.cups||enteredCups()||'';
     const matched=reportIdentity(cups);
     const clean=value=>String(value||'').replace(/\s+/gu,' ').trim();
     const identity={name:clean(matched.name),address:clean(matched.address),cups};
     const address=identity.address;
     const lines=['DATOS SUMINISTRO:',
       'CUPS: '+cups,
       'Dirección suministro:'+ (address?' '+address:''),
       'Tarifa de acceso: '+data.access,
       'Comercializadora: '+(retailer||'pendiente'),
       'Oferta: '+(offerName||data.offer),
       'Consumo anual total indicado: '+(data.annualConsumption===null?'pendiente':data.annualConsumption+' kWh')];
     for(const kind of ['power','energy']){
       lines.push(kind==='power'?'POTENCIA':'ENERGÍA');
       calculation[kind].forEach(r=>{
         const quantity=kind==='power'?'potencia '+r.quantity+' kW':
           (energyBands?'consumo '+energyBands+' ':annualDeclared?'consumo anual declarado ':annualKnown?'consumo anual acreditado ':'consumo del periodo ')+r.quantity+' kWh';
         const base=kind==='power'&&(chosenTariff.powerUnit||'EUR_KW_YEAR')==='EUR_KW_YEAR'?r.base/365:r.base;
         lines.push((kind==='energy'&&energyBands?'Franja ':'P')+r.period+': '+quantity+', '+(kind==='energy'&&chosenTariff.pricingModel?'precio calculado '+base+' €/kWh':'base '+base+', fee '+r.fee)+', coste del periodo '+r.proposed.toFixed(5));
       });
     }
     const pdf=window.EBTContractDataPdf,provider=window.IBTHistoryPdfReport;
     if(!pdf||!provider?.ensurePdfLibrary)throw Error('Generador PDF no disponible.');
     button.dataset.exporting='true';syncContractButton();
     try{
       const jsPDF=await provider.ensurePdfLibrary();
       if(!current())return;
       // The current master only receives full bank data from the existing
       // admin-gated server response. Never look up other supplies or use an
       // invoice, a typed customer name, or an unverified draft for banking.
       const master=matchingReportMaster(cups);
       const account=window.ibtCurrentProfile?.role==='admin'?clean(master?.effectiveBankAccount).replace(/\s/g,'').toUpperCase():'';
       const iban=/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(account)&&(!account.startsWith('ES')||account.length===24)?account:'';
       const line=(label,value)=>label+':'+(value?' '+value:'');
       lines.push('','DATOS CLIENTE:',line('Nombre',identity.name),line('NIF/CIF',clean(master?.holderTaxId)),
         'Dirección Fiscal:',line('Correo electrónico',clean(master?.effectiveEmail)),line('Teléfono',clean(master?.effectivePhone)),line('IBAN',iban));
       pdf.render(jsPDF,{identity,lines}).save(pdf.filename(identity));
       const notice=calculation.authorizationRequired&&$('simProvider')?.value==='SEA'?' Consumo superior a '+core().annualLimit(data.access,chosenTariff).toLocaleString('es-ES')+' kWh/año. Solicitar autorización a SEA.':
         data.access==='3.0TD'&&data.annualConsumption===null?' Revisa el consumo anual para comprobar si se puede aplicar la oferta.':'';
       msg('PDF de datos de contratación descargado.'+notice);
     }catch(error){if(current())msg('No se pudo descargar el PDF: '+error.message);}
     finally{if(button.isConnected){delete button.dataset.exporting;syncContractButton();}}
   }catch(error){if(button?.isConnected&&roleOK())msg('No se pudo preparar el PDF: '+error.message);}
 }
 async function saveSimulation(){
   if(estimateActive()||hasPdf||!roleOK()||$('simSave')?.disabled)return;
   if(fenieMode()){
     const request=fenieRequest;
     return saveFenie(request,$('simSave'),msg,()=>fenieRequest===request);
   }
   if(!roleOK()||!calculation||!chosenTariff?.id||!lastInput||!saveKey)return;
   const revision=calcRevision;
   // Freeze all click-time values so an in-flight save never combines different CUPS/inputs.
   const request={
     p_request_id:saveKey,p_supply_id:supply?.supplyId||null,
     p_cups:supply?.cups||enteredCups()||null,
     p_tariff_id:chosenTariff.id,
     p_input:structuredClone(lastInput),p_result:structuredClone(calculation)
   };
   const button=$('simSave');button.disabled=true;
   try{
     const {data,error}=await window.ibtSupabase.rpc('save_ebt_simulation',request);
     if(!roleOK() || revision!==calcRevision)return;
     if(error)throw error;
     if(data?.ok!==true)throw Error(data?.reason||'Guardado rechazado');
     window.dispatchEvent(new CustomEvent('ibt-simulation-saved',{detail:{id:data.id}}));
     msg('Simulación '+(data.created?'guardada':'ya guardada')+' como registro comercial independiente · pendiente de revisión. ID '+data.id+'.');
   }catch(error){
     if(!roleOK() || revision!==calcRevision)return;
     button.disabled=false;msg('No se pudo guardar la simulación: '+error.message);
   }
 }
 function savedUnitPrices(input,tariff,result,fenie,offer){
   // Prices already frozen by the save RPCs; never read today's catalog,
   // divide an amount by usage, or reuse an internal remuneration estimate.
   const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
   const access=tariff.access||input.access||offer.split(':')[0];
   const expected=core().periods[access];
   const bands=fenie&&access==='3.0TD'&&input.commercialBreakdownVerified===true&&
     Array.isArray(input.energy)&&input.energy.length===2;
   return ['power','energy'].map((kind,i)=>{
     const rows=input[kind],prices=tariff[kind],power=kind==='power';
     const length=!power&&bands?2:expected?.[i];
     const unit=power?tariff.powerUnit:tariff.energyUnit;
     const validUnit=power?['EUR_KW_DAY','EUR_KW_YEAR'].includes(unit):unit==='EUR_KWH';
     if(!length||!Array.isArray(rows)||rows.length!==length||!Array.isArray(prices)||prices.length!==length||!validUnit)return [];
     return prices.map((base,index)=>{
       // A stored null/omitted Feníe rate is no surcharge, including fixed
       // remuneration; an old positive rate remains part of that old quote.
       const fee=fenie?(power||tariff.pricingModel==='fixed20_reference_350_v1'?0:input.commissionRate??0):rows[index]?.fee;
       const original=Array.isArray(result[kind])?result[kind][index]:null;
       const consistent=!original||((original.period===undefined||original.period===index+1)&&
         (original.base===undefined||original.base===base)&&(original.fee===undefined||original.fee===fee));
       const divisor=power?365:1000;
       const rate=valid(base)&&valid(fee)&&consistent?(power&&unit==='EUR_KW_YEAR'?base/365:base)+fee/divisor:null;
       return {label:(!power&&bands?'Franja ':'P')+(index+1),rate:valid(rate)?rate:null};
     });
   });
 }
 function savedRow(record,node,current){
   const el=(tag,value)=>{const item=document.createElement(tag);if(value!==undefined)item.textContent=value;return item;};
   const s=record.input_snapshot||{},t=record.tariff_snapshot||{},r=record.result_snapshot||{};
   const fenie=record.provider==='FENIE',provider=fenie?'FENIE':'SEA';
   const dateValue=record.created_at&&new Date(record.created_at);
   const date=dateValue&&Number.isFinite(dateValue.getTime())?dateValue.toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}):'Sin fecha';
   const savedOffer=[t.offer,s.product,s.offer].find(value=>typeof value==='string'&&value.trim())?.trim()||'';
   const offer=(fenie?savedOffer.replace(/^(?:2\.0TD|3\.0TD(?:VE)?|6\.[1-4]TD):\s*/i,''):savedOffer)||'Oferta sin identificar';
   const retailer=fenie?(t.tariffVariant==='renewal'?'Feníe · Renovación':'Feníe'):'SEA',cups=record.cups_hint||'Sin CUPS';
   const title=retailer+' · '+offer+' · '+cups+' · '+date;
   const row=el('div');row.className='sim-saved-row';
   const details=el('details');details.className='sim-saved-details';
   const summary=el('summary');
   summary.append(retailer+' · ',el('strong',offer),' · '+cups+' · '+date+' · ',el('span',record.accepted===true?'Aceptada':'Sin aceptar'));
   details.append(summary);
   details.addEventListener('toggle',()=>{
     if(!details.open||details.childElementCount>1)return;
     const money=v=>Number.isFinite(v)?eur(v):'—';
     const qty=(v,unit)=>Number.isFinite(v)?formatKwh(v)+' '+unit:'—';
     const list=el('dl');list.className='sim-saved-values';
     const field=(name,value)=>{const group=el('div');group.append(el('dt',name),el('dd',value));list.append(group);};
     field('Oferta elegida',retailer+' · '+offer);
     field('Fecha de la oferta',s.date||'—');
     field('Tarifario',t.version||'—');
     field('Días simulados',qty(s.days??r.days,'días'));
     field('Consumo anual',qty(fenie?s.annualKwh:s.annualConsumption??s.annualSupplement?.total,'kWh'));
     field('Coste actual del periodo',money(r.current));
     field('Coste propuesto del periodo',money(r.proposed));
     field('Diferencia del periodo',money(r.difference));
     if(fenie){
       const gain=r.annualGain;
       if(gain?.kind==='fixed_remuneration'){
         field('Retribución interna fija',qty(gain.monthly,'€/mes'));
         field('Retribución interna por consumo',qty(gain.rate,'€/MWh'));
       }else if(Number.isFinite(s.commissionRate))field('Comisión variable interna',qty(s.commissionRate,'€/MWh'));
       const range=Number.isFinite(gain?.min)&&Number.isFinite(gain?.max)&&gain.max>gain.min
         ?money(gain.min)+' – '+money(gain.max):money(gain?.min);
       field(gain?.kind==='reference'?'Ganancia anual estimada (interna)':'Ganancia anual (interna)',range);
     }else field('Comisión interna del periodo',money(r.commission));
     details.append(list);
     const rates=savedUnitPrices(s,t,r,fenie,savedOffer);
     const section=el('section');section.className='sim-saved-rates';
     section.append(el('h4','Precios para el cliente (sin impuestos)'));
     const priceFormat=new Intl.NumberFormat('es-ES',{minimumFractionDigits:6,maximumFractionDigits:10});
     for(const [i,label,unit] of [[0,'Potencia','€/kW/día'],[1,'Energía','€/kWh']]){
       const block=el('div'),items=el('dl');
       items.className='sim-saved-values';
       block.append(el('h5',label+' · '+unit));
       for(const entry of rates[i]){
         const group=el('div');
         group.append(el('dt',entry.label),el('dd',entry.rate===null?'—':priceFormat.format(entry.rate)));
         items.append(group);
       }
       block.append(rates[i].length?items:el('p','Precio no disponible en la simulación guardada.'));
       section.append(block);
     }
     details.append(section);
     for(const [values,label,unit] of [[s.power,'Potencia','kW'],[s.energy,'Consumo simulado','kWh']]){
       if(!Array.isArray(values)||!values.length)continue;
       const bands=fenie&&unit==='kWh'&&values.length===2;
       details.append(el('p',label+': '+values.slice(0,6).map((v,i)=>
         (bands?'Franja ':'P')+(i+1)+' '+qty(fenie?v:v?.quantity,unit)).join(' · ')));
     }
     details.append(el('p','Datos de la simulación guardada. No modifican la simulación abierta.'));
   });
   row.append(details);
   if(record.can_accept===true&&record.supply_id&&record.id){
     const accepted=record.accepted===true;
     const action=el('button',accepted?'Desmarcar aceptación':'Marcar como aceptada');
     action.type='button';action.className='secondary sim-saved-accept';
     action.addEventListener('click',async()=>{
       if(!current()||!row.isConnected||action.disabled)return;
       const question=accepted?'¿Desmarcar la oferta? Dejará de imputar ganancia en la ficha.':
         record.acceptance_decision?'¿Marcar esta oferta como aceptada? Sustituirá a la anterior en la ficha del suministro.':
         '¿El cliente ha aceptado esta oferta? Su ganancia anual prevista se mostrará en la ficha.';
       if(!window.confirm(question))return;
       action.disabled=true;
       try{
         const {data,error}=await window.ibtSupabase.rpc('set_ebt_simulation_acceptance',{
           p_supply_id:record.supply_id,p_id:record.id,p_provider:provider,p_accept:!accepted,
           p_expected_decision:record.acceptance_decision??null
         });
         if(error||data?.ok!==true)throw Error(data?.reason||'acceptance_failed');
         window.dispatchEvent(new CustomEvent('ibt-simulation-acceptance-changed',{detail:{supplyId:record.supply_id}}));
         if(!current()||!row.isConnected)return;
         msg(accepted?'Aceptación retirada.':'Oferta marcada como aceptada.');
         await savedHistory();
       }catch{
         if(current()&&row.isConnected){
           msg('No se pudo cambiar la aceptación. Consulta la lista actualizada y vuelve a intentarlo.');
           await savedHistory();
         }
       }finally{if(current()&&row.isConnected)action.disabled=false;}
     });
     row.append(action);
   }
   if(record.accepted!==true&&record.can_archive===true&&typeof record.id==='string'&&record.id){
     const x=el('button','×');x.type='button';x.className='secondary sim-saved-remove';
     x.setAttribute('aria-label','Quitar simulación: '+title);
     x.title='Quitar de la lista';
     x.addEventListener('click',async()=>{
       if(!current()||!row.isConnected||x.disabled)return;
       if(!window.confirm('¿Quitar esta simulación de la lista?\n'+title+'\nNo se modifican el suministro, las facturas ni el histórico.'))return;
       x.disabled=true;
       try{
         const {data,error}=await window.ibtSupabase.rpc('archive_ebt_simulation',{
           p_id:record.id,p_provider:provider,p_supply_id:record.supply_id??null});
         if(error||data?.ok!==true)throw Error('archive_failed');
         if(!current()||!row.isConnected)return;
         row.remove();if(!node.hasChildNodes())node.textContent='Sin simulaciones guardadas.';
         window.dispatchEvent(new CustomEvent('ibt-simulation-archived',{detail:{id:record.id}}));
         msg('Simulación quitada de la lista. No se han modificado las facturas ni el suministro.');
         $('simSaved')?.focus({preventScroll:true});
       }catch{
         if(current()&&row.isConnected){x.disabled=false;msg('No se pudo quitar la simulación. Actualiza la lista y vuelve a intentarlo.');}
       }
     });
     row.append(x);
   }
   return row;
 }
 async function savedHistory(){
   if(!roleOK()||!window.ibtSupabase)return;
   const request=++historyRequest,node=$('simSavedList');
   const selectedSupplyId=supply?.supplyId||null;
   const current=()=>{
     if(!roleOK()||request!==historyRequest||selectedSupplyId!==(supply?.supplyId||null))return false;
     return Boolean(node?.isConnected);
   };
   try{
     const {data,error}=await window.ibtSupabase.rpc('get_ebt_simulations',{p_supply_id:selectedSupplyId});
     if(!current())return;
     if(error)throw error;
     if(!Array.isArray(data))throw Error('Respuesta inesperada');
     node.replaceChildren(...data.slice(0,30).map(record=>savedRow(record,node,current)));
     if(!node.hasChildNodes())node.textContent='Sin simulaciones guardadas.';
   }catch(error){
     if(current())msg('No se pudo consultar las simulaciones: '+error.message);
   }
 }
 function clearSupplySuggestions(){
   const list=$('simSupplyMatches');
   if(list){list.replaceChildren();list.hidden=true;}
 }
 function cancelCupsLookup(){
   clearTimeout(cupsLookupTimer);cupsLookupTimer=0;cupsLookupToken++;
   clearSupplySuggestions();
 }
 const searchText=value=>String(value??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
 const enteredCups=()=>window.EBTSimulatorInvoiceAdapter?.normalizeCups($('simCups')?.value)||'';
 function suggestSupplies(){
   const input=$('simCups'),list=$('simSupplyMatches'),adapter=window.EBTSimulatorInvoiceAdapter;
   if(!roleOK()||!input||!list||input.readOnly||hasPdf||dataOrigin?.type==='local_pdf_common_parsers')return;
   const q=searchText(input.value);
   clearSupplySuggestions();
   if(q.length<2){lookupStatus('Busca por nombre, alias de cliente, CUPS o alias de suministro.');return;}
   const found=[],seen=new Set(),compact=q.replace(/\s/g,'');
   const rows=window.EnergyMaster?.all()||[];
   for(const row of rows){
     const full=adapter?.normalizeCups(row?.cups);
     if(!full||seen.has(full))continue;
     const fields=[row.client,row.clientName,row.clientAlias,row.holder,row.holderName,row.company,row.portfolioName,row.portfolioAlias,row.alias,row.supplyAlias,row.name];
     if(!fields.some(value=>searchText(value).includes(q))&&!full.toLowerCase().includes(compact))continue;
     seen.add(full);found.push({row,full});
   }
   if(!found.length){lookupStatus('Sin coincidencias en el maestro cargado. También puedes escribir un CUPS completo.');return;}
   for(const {row,full} of found.slice(0,8)){
     const li=document.createElement('li'),button=document.createElement('button');
     button.type='button';button.className='secondary';
     const title=document.createElement('strong');
     title.textContent=[row.client||row.clientName||row.holder||row.holderName||row.company,row.clientAlias].filter(Boolean).join(' · ')||'Suministro';
     const detail=document.createElement('span');
     detail.textContent=[row.alias||row.supplyAlias||row.name,full].filter(Boolean).join(' · ');
     button.append(title,detail);li.append(button);list.append(li);
     button.addEventListener('click',()=>{
       if(!roleOK()||input.readOnly||hasPdf||dataOrigin?.type==='local_pdf_common_parsers')return;
       set('simCups',full);
       input.focus();
       void lookupCups();
     });
   }
   list.hidden=false;
   lookupStatus(found.length>8?'Elige un suministro o escribe más para acotar.':'Elige un suministro para cargar su última factura válida.');
 }
 function lookupStatus(message){text('simLookupStatus',message);}
 function cupsEdited(){
   if(!roleOK() || $('simCups').readOnly)return;
   cancelCupsLookup();
   const key=window.EBTSimulatorInvoiceAdapter?.cupsKey($('simCups').value)||'';
   // Detach immediately. Old invoice values must never become a proposal for
   // a newly typed or incomplete CUPS while a lookup is still pending.
   if(supply || dataOrigin || estimateActive() || (typedCupsKey && key!==typedCupsKey)){
     supply=null;pdfRetailer='';set('simFenieVariant','capture');reportInvoice=null;dataOrigin=null;relationshipEdited=false;set('simRelationship','');setPeriodBasis();invoiceToken++;historyRequest++;
     clearInvoices();clearScreenshot();
     set('simDays','');set('simAnnual','');periodRows();
     invoiceStatus('idle','');text('simFeeHint','');text('simSavedList','');
   }
   typedCupsKey=key;
   invalidate();
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   if(key){
     lookupStatus('Buscando la última factura del CUPS. Solo lectura.');
     cupsLookupTimer=setTimeout(()=>void lookupCups(),450);
   }else suggestSupplies();
 }
 async function lookupCups(){
   cancelCupsLookup();
   if(!roleOK() || !mounted)return;
   const adapter=window.EBTSimulatorInvoiceAdapter;
   const key=adapter?.cupsKey($('simCups').value);
   if(!key){suggestSupplies();return;}
   if(hasPdf || dataOrigin?.type==='local_pdf_common_parsers'){
     lookupStatus('Hay PDF seleccionados o revisados. Inicia una nueva simulación para sustituirlos por el histórico.');return;
   }
   const token=cupsLookupToken,revision=calcRevision,db=window.ibtSupabase;
   const current=()=>roleOK() && mounted && token===cupsLookupToken && revision===calcRevision &&
     key===adapter.cupsKey($('simCups')?.value) && !hasPdf;
   if(!db){lookupStatus('Conexión al histórico no disponible.');return;}
   lookupStatus('Consultando el CUPS en el histórico. Solo lectura.');
   try{
     // cups_key is normalized in PostgreSQL. The optional suffix does not
     // identify another supply. RLS still filters this bounded SELECT.
     const {data,error}=await db.from('supplies').select('id,cups,current_tariff,current_retailer,manual_retailer')
       .like('cups_key',key+'%').limit(3);
     if(!current()){
       if(token===cupsLookupToken && roleOK() && mounted)lookupStatus('Búsqueda descartada al editar los datos. Pulsa Buscar última factura para repetirla.');
       return;
     }
     if(error)throw error;
     if(!Array.isArray(data))throw Error('Respuesta inesperada del histórico');
     const matches=data.filter(row=>row?.id && adapter.cupsKey(row.cups)===key);
     if(!matches.length){lookupStatus('No se ha encontrado un suministro accesible con ese CUPS. Puedes cargar un PDF o completar los datos manualmente.');return;}
     if(matches.length!==1){lookupStatus('CUPS ambiguo en el histórico. Revisa los suministros; no se ha precargado ninguna factura.');return;}
     const row=matches[0];
     await setSupply({supplyId:row.id,cups:row.cups,tariff:row.current_tariff,retailer:row.current_retailer,manualRetailer:row.manual_retailer},{latest:true,editableCups:true});
   }catch(error){if(current())lookupStatus('No se pudo consultar el histórico: '+error.message);}
 }
 function invoiceStatus(state,message){
   const node=$('simInvoiceStatus'),busy=state==='loading-list'||state==='loading-detail';
   if(node){node.textContent=message;node.dataset.state=state;node.setAttribute('aria-busy',String(busy));}
   if($('simPreload'))$('simPreload').disabled=busy||!selected.length;
 }
 function clearInvoices(){
   invoices=[];selected=[];preloadRequest++;
   const box=$('simInvoiceList');if(box)box.textContent=supply?'Consultando histórico…':'Sin CUPS seleccionado.';
   // A previous success is not evidence that the next asynchronous read finished.
   invoiceStatus(supply?'loading-list':'idle',supply?'Consultando las facturas del suministro…':'');
 }
 async function loadInvoices({latest=false}={}){
   clearInvoices();const id=supply?.supplyId,token=++invoiceToken;let startRevision=calcRevision;
   if(!roleOK()||!id||!window.ibtSupabase){const message='Suministro sin identificador central, no se puede precargar histórico.';invoiceStatus('blocked',message);msg(message);return;}
   try{
     const {data,error}=await window.ibtSupabase.from('invoices')
       .select('id,invoice_number,billing_start,billing_end,billing_days,tariff,validation_status,superseded_by,consumption_kwh,energy_cost_eur,power_cost_eur,source_holder_name,source_supply_address,retailer')
       .eq('supply_id',id).eq('validation_status','valid').is('superseded_by',null)
       .order('billing_end',{ascending:false,nullsFirst:false})
       .order('billing_start',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).limit(150);
     if(error)throw error;
     if(token!==invoiceToken||supply?.supplyId!==id||!roleOK())return;
     if(!Array.isArray(data))throw Error('Respuesta inesperada del histórico');
     const priorVariant=fenieVariant();
     invoices=data.filter(v=>v.validation_status==='valid'&&!v.superseded_by);
     // Updating issuer evidence cancels any in-flight offer search, without overwriting draft values.
     if(fenieVariant()!==priorVariant){
       const untouched=startRevision===calcRevision;
       invalidate();
       if(untouched)startRevision=calcRevision;
     }else syncFenieVariant();
     const box=$('simInvoiceList');box.replaceChildren();
     if(!invoices.length){box.textContent='Sin facturas válidas disponibles en este CUPS.';invoiceStatus('empty',box.textContent);lookupStatus('CUPS encontrado, sin facturas válidas no sustituidas. Puedes cargar un PDF.');return;}
     for(const row of invoices){
       const label=document.createElement('label');
       label.style.cssText='display:flex;align-items:center;gap:8px;padding:4px 0';
       const check=document.createElement('input');check.type='checkbox';check.value=row.id;
       check.addEventListener('change',()=>{
         selected=[...box.querySelectorAll('input:checked')].map(e=>e.value);
         preloadRequest++;invalidate();invoiceStatus('ready','Seleccionadas '+selected.length+' factura(s). Precarga para revisar los datos.');
       });
       label.append(check,document.createTextNode((row.invoice_number||'Factura')+' · '+(row.billing_start||'?')+' a '+(row.billing_end||'?')));
       box.append(label);
     }
     invoiceStatus('ready','Histórico consultado. Selecciona las facturas que quieras precargar.');
     if(latest && startRevision===calcRevision && !hasPdf){
       const last=invoices[0];
       if(!Object.hasOwn(core().periods,last.tariff)){
         const message='La última factura válida tiene una tarifa no soportada. No se ha precargado.';invoiceStatus('blocked',message);lookupStatus(message);return;
       }
       $('simAccess').value=last.tariff;offerChange();
       selected=[last.id];
       for(const check of box.querySelectorAll('input'))check.checked=check.value===last.id;
       lookupStatus('Comprobando detalle de la última factura válida: '+(last.invoice_number||'sin número')+'.');
       const applied=await preload();
       if(token!==invoiceToken || supply?.supplyId!==id || !roleOK())return;
       if(applied){
         lookupStatus('Última factura válida precargada: '+(last.invoice_number||'sin número')+
           ' - '+last.billing_start+' a '+last.billing_end+'. Completa los datos de la simulación.');
         return true;
       }
       lookupStatus('La última factura no se ha aplicado. Revisa el aviso; no se sustituyen datos que hayas editado.');
     }
   }catch(error){if(token===invoiceToken && roleOK()){const message='No se pudo consultar histórico: '+error.message;invoiceStatus('error',message);lookupStatus(message);}}
 }
 async function preload(){
   if(!roleOK()||!supply?.supplyId||!selected.length)return;
   if(hasPdf){const message='Hay PDF pendientes: revísalos o retíralos antes de precargar el histórico.';invoiceStatus('blocked',message);msg(message);return false;}
   const startRevision=calcRevision,loadToken=invoiceToken,loadSupplyId=supply.supplyId,request=++preloadRequest;
   const current=()=>request===preloadRequest && loadToken===invoiceToken && supply?.supplyId===loadSupplyId && roleOK();
   const reject=message=>{invoiceStatus('error',message);msg(message);return false;};
   const items=invoices.filter(inv=>selected.includes(inv.id));
   if(items.length!==selected.length)return reject('Se ha perdido alguna selección.');
   const ranges=window.EBTSimulatorInvoiceAdapter?.validateStoredInvoiceRanges?.(items);
   if(!ranges?.ok)return reject(ranges?.reason||'Periodos no validados; operación detenida.');
   const access=$('simAccess').value,[np,ne]=core().periods[access];
   if(items.some(v=>v.tariff&&v.tariff!==access))return reject('Las facturas seleccionadas no pertenecen a la misma tarifa.');
   invoiceStatus('loading-detail','Comprobando detalle de las facturas seleccionadas…');
   try{
     const ids=items.map(v=>v.id),db=window.ibtSupabase;
     const [a,b]=await Promise.all([
       db.from('invoice_energy_periods').select('invoice_id,period,consumption_kwh,energy_cost_eur').in('invoice_id',ids),
       db.from('invoice_power_periods').select('invoice_id,period,contracted_kw,billed_power_eur').in('invoice_id',ids)
     ]);
     if(a.error||b.error)throw a.error||b.error;
     if(!current())return;
     if(startRevision!==calcRevision){invoiceStatus('cancelled','Precarga descartada: los datos cambiaron durante la consulta. No se han sustituido tus ediciones.');return false;}
     const integrity=window.EBTSimulatorInvoiceAdapter?.validateStoredDetailTotals?.(items,a.data,b.data);
     if(!integrity?.ok)return reject(integrity?.reason||'Totales del histórico no comprobables.');
     const days=ranges.days;
     const annualVerified=ranges.continuous && (days===365||days===366) &&
       items.every(inv=>number(inv.consumption_kwh)!==null);
     const annualKwh=annualVerified ? items.reduce((sum,inv)=>sum+number(inv.consumption_kwh),0) : null;
     setPeriodBasis();$('simMode').value='compare';modeChange();set('simDays',days);
     set('simAnnual',annualKwh);
     const cautions=[];
     function fill(kind,list,count){
       for(let i=0;i<count;i++){
         const groups=ids.map(id=>(list||[]).filter(v=>v.invoice_id===id&&Number(v.period)===i+1));
         let qty=null,cost=null;
         if(groups.every(g=>g.length===1)){
           const rows=groups.map(g=>g[0]),qfield=kind==='power'?'contracted_kw':'consumption_kwh',cfield=kind==='power'?'billed_power_eur':'energy_cost_eur';
           if(rows.every(r=>number(r[qfield])!==null)){
             if(kind==='power'){
               const contracted=rows.map(r=>number(r[qfield]));
               if(contracted.every(v=>Math.abs(v-contracted[0])<0.0001))qty=contracted[0];
               else cautions.push('Potencia P'+(i+1)+' distinta en el histórico: no se calcula una media.');
             }else qty=rows.reduce((sum,r)=>sum+number(r[qfield]),0);
           }
           if(rows.every(r=>number(r[cfield])!==null))cost=rows.reduce((sum,r)=>sum+number(r[cfield]),0);
         }
         set('sim-'+kind+'-'+i+'-quantity',qty);
         set('sim-'+kind+'-'+i+'-currentCost',cost);
       }
     }
     fill('power',b.data,np);fill('energy',a.data,ne);
     document.querySelectorAll('#simRows tr[data-kind]').forEach(row=>row.dataset.currentBasis='cost');syncPrices();
     invoiceStatus('loaded','Precargados '+items.length+' documentos, '+days+' días. '+
       (annualVerified?'Consumo anual completo y acreditado: '+annualKwh+' kWh.':'Consumo anual pendiente: no hay 365/366 días consecutivos comprobables.')+
       ' Campos sin dato = pendientes, nunca cero. '+cautions.join(' '));
     invalidate({render:false});
     dataOrigin={type:'historic_invoice_detail',invoices:items.map(i=>({id:i.id,number:i.invoice_number,from:i.billing_start,to:i.billing_end})),
       annualBreakdown:annualVerified?{days,energy:Array.from({length:ne},(_,i)=>number($('sim-energy-'+i+'-quantity').value))}:null,userModified:false};
     const last=items.slice().sort((x,y)=>String(y.billing_end).localeCompare(String(x.billing_end)))[0];
     const lastDays=window.EBTSimulatorInvoiceAdapter.validateStoredInvoiceRanges([last]).days;
     const detail=(kind,list,n)=>Array.from({length:n},(_,i)=>{
       const rows=list.filter(r=>r.invoice_id===last.id&&Number(r.period)===i+1),r=rows.length===1?rows[0]:null;
       return {quantity:number(r?.[kind==='power'?'contracted_kw':'consumption_kwh']),currentCost:number(r?.[kind==='power'?'billed_power_eur':'energy_cost_eur'])};
     });
     reportInvoice={validationState:'reviewed',cups:supply.cups,access,number:last.invoice_number,
       historyAnchorId:items.length===1?last.id:null,from:last.billing_start,to:last.billing_end,days:lastDays,identity:{name:last.source_holder_name,address:last.source_supply_address},power:detail('power',b.data,np),energy:detail('energy',a.data,ne)};
     window.dispatchEvent(new Event('ibt-simulator-evidence-changed'));
     preview();return true;
   }catch(error){if(current()){if(startRevision===calcRevision)return reject('Precarga rechazada: '+error.message);invoiceStatus('cancelled','Precarga descartada: los datos cambiaron durante la consulta.');}}
 }
 async function prefillSupplyFees(next){
   const id=next?.supplyId,token=invoiceToken,startRevision=calcRevision;
   if(!id || !roleOK() || !window.ibtSupabase)return;
   try{
     const {data,error}=await window.ibtSupabase.rpc('get_internal_supply_commercial_fee',{p_supply_id:id});
     if(error)throw error;
     if(!data?.ok || token!==invoiceToken || supply?.supplyId!==id || startRevision!==calcRevision || !roleOK())return;
     const shape=core().periods[$('simAccess')?.value];
     if(!shape)return;
     // Supply fee units: energy €/kWh, power €/kW/day.
     // Simulator commercial fee units: energy €/MWh, power €/kW/year.
     for(const [kind,count,multiplier] of [['energy',shape[1],1000],['power',shape[0],365]]){
       for(let i=0;i<count;i++){
         const raw=data[kind]?.['P'+(i+1)];
         const n=number(raw);
         const target=$('sim-'+kind+'-'+i+'-fee');
         if(target && n!==null && target.value==='')target.value=String(Number((n*multiplier).toFixed(8)));
       }
     }
     if($('simOffer').value.startsWith('ABF 1P')){
       const source=$('sim-energy-0-fee')?.value;
       const linked=Array.from({length:shape[1]-1},(_,i)=>i+1);
       if(source && linked.some(i=>$('sim-energy-'+i+'-fee')?.value!==source)){
         linked.forEach(i=>set('sim-energy-'+i+'-fee',''));
         msg('FEE de energía por periodos distintos. Revisa el FEE único de la oferta ABF 1P.');
       }
     }
     invalidate();
     text('simFeeHint','FEE precargados del suministro como valores de trabajo, convertidos a las unidades del simulador. Los originales no se modifican.');
   }catch(error){if(token===invoiceToken&&supply?.supplyId===id&&startRevision===calcRevision&&roleOK())text('simFeeHint','FEE internos no precargados. Revisa manualmente sus valores.');}
 }
 async function setSupply(next,{latest=false,editableCups=false}={}){
   feedbackRequested=true;
   if(!roleOK()||!next?.cups)return;
   receivedSeaDraft=false;
   cancelCupsLookup();typedCupsKey='';
   historyRequest++;reportInvoice=null;dataOrigin=null;pdfRetailer='';invoices=[];supply=next;set('simMode','compare');set('simFenieVariant','capture');fenieFeeScope='';relationshipEdited=false;setPeriodBasis();set('simRelationship','');invalidate();hasPdf=false;clearScreenshot();
   if($('simPdf'))$('simPdf').value='';
   if($('simLocalReview'))$('simLocalReview').hidden=true;
   text('simPdfStatus','');text('simSavedList','');
   set('simAnnual','');set('simDays','');set('simCups',next.cups);
   if($('simCups'))$('simCups').readOnly=!editableCups;
   $('simFeniePublicCharge').checked=false;
   $('simAccess').value=offers[next.tariff]?next.tariff:'2.0TD';if($('simAccess').value==='6.1TD')set('simProvider','SEA');offerChange();
   const np=core().periods[$('simAccess').value][0];
   for(let i=0;i<np;i++){const n=number(next['p'+(i+1)]);if(n!==null)set('sim-power-'+i+'-quantity',n);}
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   syncRelationship();
   msg('Suministro y facturas en modo lectura. Los FEE contractuales permanecen intactos.');
   lookupStatus('Consultando las facturas guardadas del CUPS.');
   const revision=calcRevision;
   const applied=await loadInvoices({latest});
   if(supply!==next || !roleOK() || hasPdf)return;
   // Sequence the FEE read after automatic invoice preloading, so neither
   // request invalidates the other. User edits still cancel late responses.
   if(applied || revision===calcRevision)await prefillSupplyFees(next);
 }
 function openForSupply(s){
   if(!roleOK())return;
   if(!mounted)mount();
   navigatingFromSupply=true;
   $('simuladorNav')?.click();
   navigatingFromSupply=false;
   void setSupply(s,{latest:true});
 }
 // Applies only a reviewed, structured draft from the shared parser adapter.
 // The proposal's FEE remains an editable commercial value, never a supply write.
 function context(){
   return {supplyId:supply?.supplyId||null,cups:supply?.cups||enteredCups(),
     tariff:supply?.tariff||null};
 }
 function applyPdfDraft(draft){
   if(!roleOK()||!draft||typeof draft!=='object')return {ok:false,reason:'invalid_draft'};
   const access=String(draft.access||''),shape=core().periods[access];
   const adapter=window.EBTSimulatorInvoiceAdapter;
   if(!shape || !adapter || !Array.isArray(draft.power) || !Array.isArray(draft.energy) ||
     draft.power.length!==shape[0] || draft.energy.length!==shape[1] ||
     !Number.isInteger(draft.days) || draft.days<1 || draft.days>1096)
      return {ok:false,reason:'invalid_periods'};
   const canonical=adapter.cupsKey(draft.cups),expected=adapter.cupsKey(context().cups);
   if(!canonical || (expected && canonical!==expected) ||
     (supply?.tariff && access!==String(supply.tariff).trim()))
      return {ok:false,reason:'cups_or_tariff_mismatch'};
   const valid=value=>value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=0);
   if([...draft.power,...draft.energy].some(row=>!row ||
       !valid(row.quantity)||!valid(row.currentCost)))
      return {ok:false,reason:'unverified_period_values'};
   const oldAccess=$('simAccess').value,fees={};
   if(oldAccess===access){
     for(const kind of ['power','energy']){
       const count=shape[kind==='power'?0:1];
       fees[kind]=Array.from({length:count},(_,i)=>$('sim-'+kind+'-'+i+'-fee')?.value||'');
     }
   }
   setPeriodBasis();
   $('simMode').value='compare';
   pdfRetailer=typeof draft.retailer==='string'?draft.retailer:'';
   $('simAccess').value=access;
   $('simFeniePublicCharge').checked=false;if(access==='6.1TD')set('simProvider','SEA');
   offerChange();
   $('simCups').value=supply?.cups||draft.cups;
   // The CUPS imported from a PDF is immutable for this draft. A new CUPS requires
   // a fresh manual simulation, otherwise provenance could point to a different supply.
   $('simCups').readOnly=true;clearSupplySuggestions();
   set('simDays',draft.days);
   // Annual consumption is never inferred from partial invoice coverage.
   set('simAnnual','');
   for(const kind of ['power','energy']){
     draft[kind].forEach((row,i)=>{
       set('sim-'+kind+'-'+i+'-quantity',row.quantity);
       set('sim-'+kind+'-'+i+'-currentCost',row.currentCost);
       if(typeof row.currentPrice==='number'&&Number.isFinite(row.currentPrice)&&row.currentPrice>=0)$('sim-row-'+kind+'-'+i).dataset.explicitPrice=String(row.currentPrice);
       if(fees[kind] && fees[kind][i])set('sim-'+kind+'-'+i+'-fee',fees[kind][i]);
     });
   }
   document.querySelectorAll('#simRows tr[data-kind]').forEach(row=>row.dataset.currentBasis='cost');syncPrices();
   hasPdf=false;
   invoiceToken++;
   invalidate({render:false});
   dataOrigin={type:'local_pdf_common_parsers',invoices:Array.isArray(draft.sourceInvoices)?structuredClone(draft.sourceInvoices):[],userModified:false};
   reportInvoice=draft.comparisonInvoice?structuredClone(draft.comparisonInvoice):draft.sourceInvoices?.length===1?
     {validationState:'reviewed',cups:draft.cups,access,number:draft.sourceInvoices[0].invoiceNumber,
       from:draft.from,to:draft.to,days:draft.days,power:structuredClone(draft.power),energy:structuredClone(draft.energy)}:null;
   window.dispatchEvent(new Event('ibt-simulator-evidence-changed'));
   preview();
   text('simPdfStatus','PDF revisados y aplicados al formulario.');
   msg('Datos de facturas revisados y aplicados en memoria, del '+draft.from+' al '+draft.to+
     '. Completa los campos pendientes si los hay.');
   return {ok:true,complete:!!draft.complete};
 }
  function attachImage(file){
   if(!file||!file.type.startsWith('image/'))return;
   if(file.size>8*1024*1024){msg('La captura supera 8 MB.');return;}
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=URL.createObjectURL(file);
   $('simLocalReview').hidden=false;$('simScreenshotPreview').src=previewUrl;$('simScreenshotPreview').hidden=false;
   window.IBTSimulatorDocuments?.attachImage(file);
   msg('Captura local. Transcribe únicamente periodos e importes legibles. No se reparte el consumo anual por estimación.');
 }
 function matchingReportMaster(cups){
   const key=window.EBTSimulatorInvoiceAdapter?.cupsKey,verified=key?.(cups);
   if(!supply?.supplyId||!verified||key(supply.cups)!==verified)return null;
   const candidate=window.EnergyMaster?.find?.(cups);
   return candidate?.supplyId===supply.supplyId&&key(candidate.cups)===verified?candidate:null;
 }
 function reportIdentity(cups){
   const key=window.EBTSimulatorInvoiceAdapter?.cupsKey;
   const verified=key?.(cups);
   const fromInvoice=verified&&verified===key(reportInvoice?.cups)?reportInvoice?.identity:null;
   // Reuse only the loaded master entry for the same verified supply; a
   // typed search or a different customer's local alias is not identity.
   const master=matchingReportMaster(cups);
   const field=(...values)=>values.find(value=>typeof value==='string'&&value.trim()&&!/^(?:por identificar|sin datos?|[—-])$/iu.test(value.trim()))?.trim()||'';
   return {cups,name:field(master?.holder,master?.company,supply?.holder,supply?.holderName,supply?.company,fromInvoice?.name,supply?.clientName),
     address:field(master?.address,supply?.address,fromInvoice?.address)};
 }
 function reportContext({forExport=false,kind}={}){
   if(!roleOK()||!mounted)throw Error('Acceso interno requerido.');
   if(hasPdf)throw Error('Revisa o retira las facturas pendientes antes de generar documentos.');
   const altaPdf=kind==='alta_estimate';
   if(estimateActive()&&!altaPdf)throw Error(altaGuardText);
   if(altaPdf&&(!forExport||!altaPdfReady()))throw Error('Completa los datos con una oferta compatible antes de descargar el PDF orientativo.');
   const {data,invalid}=collectDraft();
   let tariff=fenieMode()?null:selectedPrices();
   if(fenieMode()&&forExport){
     const rate=currentFenieTrial();
     if(!fenieProduct()||fenieProduct().mode==='commercial')throw Error('Esta oferta usa dos franjas propias. El PDF por periodos no se puede generar para este producto.');
     if(!separateFenie()&&(rate===null||Number.isNaN(rate)))throw Error('Indica la comisión variable elegida en Feníe antes de descargar el PDF.');
     fenieEligibility(data);
     const entry=selectedPrices();
     if(!entry)throw Error('No hay precios fijos Feníe activos para la fecha seleccionada.');
     // Only final rates cross into the document flow. No base tariff,
     // commission setting or SEA fees become part of this snapshot.
     tariff={...entry,energy:fixed20UsesRule(fenieProduct(),entry)?window.EBTFenieScenario.customerEnergyPrices(fenieProduct(),entry,rate):entry.energy.map(price=>price+(rate??0)/1000),
       publicOffer:fenieProduct().name+(entry.tariffVariant==='renewal'?' · Renovación':'')};
     for(const kind of ['power','energy'])data[kind]=data[kind].map(row=>({...row,fee:0}));
   }
   const cups=supply?.cups||enteredCups()||'';
   if(altaPdf){
     if(invalid.some(message=>!fenieMode()||!message.includes(' fee ')))throw Error('Revisa los valores de la estimación.');
     return structuredClone({revision:calcRevision,quote:{input:data,tariff},identity:reportIdentity(cups)});
   }
   const direct=core().annualEvidence(data),supplement=dataOrigin?.annualSupplement;
   let annual=null;
   if(direct){
     const energy=data.energy.map(r=>r.quantity);
     const matching=core().annualSupplementEvidence(data);
     const sameSupplement=matching&&matching.days===direct.days&&matching.energy.every((q,i)=>q===energy[i]);
     annual=sameSupplement?supplement:{
       source:direct.kind==='accredited'&&!dataOrigin?.userModified?'historic_invoice_detail':'manual_annual',
       validationState:'reviewed',annualConfirmed:true,cups,access:data.access,
       energy,total:direct.total,days:direct.days,period:null
     };
   }else if(data.consumptionBasis!=='annual'&&core().annualSupplementEvidence(data))annual=supplement;
   return structuredClone({revision:calcRevision,quote:{input:data,tariff},identity:reportIdentity(cups),annual,lastInvoice:reportInvoice,invalid});
 }
 function setManualAnnual({access,energy,total}){
   if(!roleOK()||!mounted||estimateActive())return;
   const count=core().periods[access]?.[1],valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9;
   const compatible=access===$('simAccess').value;
   const complete=compatible&&count&&energy.length===count&&energy.every(valid)&&valid(total)&&Math.abs(energy.reduce((a,b)=>a+b,0)-total)<=0.01;
   dataOrigin={...(dataOrigin||{}),annualSupplement:complete?{source:'manual_annual',validationState:'reviewed',annualConfirmed:true,cups:context().cups,access,energy:energy.slice(),total,period:null}:null};
   set('simAnnual',compatible&&valid(total)?total:'');
   if(complete&&annualMode())energy.forEach((v,i)=>set('sim-energy-'+i+'-quantity',v));
   invalidate();
 }
 function applyAnnualEvidence(evidence,{useForSimulation=false}={}){
   if(estimateActive())throw Error('Reinicia la estimación antes de aplicar datos acreditados.');
   if(!roleOK()||!mounted||hasPdf)throw Error('Revisa primero las facturas pendientes.');
   const reviewed=window.EBTSipsParser.review(evidence,{cups:context().cups,access:$('simAccess').value});
   if(annualMode()&&!useForSimulation&&reviewed.energy.some((q,i)=>number($('sim-energy-'+i+'-quantity').value)!==q))throw Error('La simulaci\u00f3n contiene otro reparto anual. Usa Simular con este consumo anual para sustituirlo expresamente.');
   if(!context().cups)set('simCups',reviewed.cups);
   set('simAnnual',reviewed.total);
   dataOrigin={...(dataOrigin||{type:'sips_summary'}),annualSupplement:reviewed};
   if(useForSimulation){
     cancelCupsLookup();invoiceToken++;set('simMode',reportInvoice?'compare':'contract');set('simBasis','annual');set('simDays',reviewed.period?.days||365);
     $('simDays').readOnly=true;
     reviewed.energy.forEach((v,i)=>set('sim-energy-'+i+'-quantity',v));
     syncPrices('days');
     document.querySelectorAll('#simRows input[id$="-fee"]').forEach(el=>{if(el.value==='')el.value='0';});
     if(!selectedPrices())set('simPriceSource',referenceOffers.length?'reference':'manual');
     syncBaseInputs();modeChange();
   }
   invalidate();window.dispatchEvent(new Event('ibt-simulator-evidence-changed'));
   msg('Consumo anual SIPS revisado en la simulaci\u00f3n. La factura de referencia se conserva por separado; no se suma de nuevo.');
   return structuredClone(reviewed);
 }
 function mount(){
   if(mounted||!$('simulatorMount'))return;
   mounted=true;

   $('simulatorMount').innerHTML=`
   <header class="sim-banner"><div class="sim-brand">ENERGÍA <strong>BT</strong></div><h2>SIMULADOR COMPARATIVA</h2></header>
   <div class="sim-proposal-start"><button id="simPrepareContract" type="button" class="primary">Preparar contrato sin factura</button><button id="simReset" type="button" class="secondary">Reiniciar simulación</button><button id="simGeneral" type="button" class="secondary">Simulación general</button><span>Precio final del cliente e ingreso bruto EBT al ajustar el FEE.</span></div><p id="simGeneralStatus" class="sim-note" role="status" aria-live="polite"></p>
   <div class="sim-toolbar">
     <label>Modo<select id="simMode"><option value="compare">Comparativa</option><option value="new">Alta nueva</option><option value="contract">Preparar contrato</option></select></label>
     <label>Tarifa de acceso<select id="simAccess"><option>2.0TD</option><option>3.0TD</option><option>6.1TD</option><option>3.0TDVE</option></select></label>
     <label>Comercializadora<select id="simProvider"><option value="SEA">SEA / Energía BT</option><option value="FENIE">Feníe Energía</option></select></label>
     <label>Oferta<select id="simOffer"></select></label>
     <label hidden>Tarifario Feníe<select id="simFenieVariant"><option value="capture">Captación</option><option value="renewal">Renovación</option></select></label>
     <label>Relación laboral<select id="simRelationship" title="Dato interno de la simulación. No cambia la ficha ni aplica FEE automáticos."><option value="">Seleccionar</option><option value="ENEMIGO">Enemigo</option><option value="NEUTRAL">Neutral</option><option value="AMIGO">Amigo</option><option value="FAMILIAR">Familiar</option></select></label>
     <label>Precios base<select id="simPriceSource"><option value="catalog">Catálogo privado</option><option value="manual">Introducir precios base</option><option value="reference" disabled>HTML local cargado</option></select></label><button id="simLoadReference" class="secondary" type="button">Cargar precios del HTML</button><input id="simReferenceFile" type="file" accept=".html,.htm,text/html" hidden><span id="simReferenceStatus" role="status"></span><label class="sim-view-choice">COSTES<select id="simCostView"><option value="period">Periodo facturado</option><option value="monthly">Media mensual</option><option value="annual">Anual</option></select></label>
   </div>
   
   <section id="simAltaProfilePanel" class="sim-client-tools" hidden aria-labelledby="simAltaHeading">
     <h3 id="simAltaHeading">Consumo previsto para el alta</h3>
     <div class="sim-fields">
       <label>Finalidad del suministro<select id="simAltaProfile"><option value="">Seleccionar</option></select></label>
       <label>Cómo estimarlo<select id="simAltaMethod"><option value="profile">Perfil orientativo</option><option value="total">Indicar consumo anual</option><option value="load">Carga media y horas</option></select></label>
       <label id="simAltaTotalWrap" hidden>Consumo previsto (kWh/año)<input id="simAltaTotal" type="text" inputmode="decimal" aria-label="Consumo previsto"></label>
       <label id="simAltaLoadWrap" hidden>Carga media en uso (kW)<input id="simAltaLoad" type="text" inputmode="decimal" aria-label="Carga media en uso"></label>
       <label id="simAltaHoursWrap" hidden>Horas de uso al año<input id="simAltaHours" type="text" inputmode="decimal" aria-label="Horas de uso al año"></label>
       <label id="simAltaPowerWrap" hidden>Potencia de referencia<select id="simAltaPowerPeriod"></select></label>
     </div>
     <button id="simAltaApply" class="secondary" type="button" hidden>Aplicar estimación</button>
     <p id="simAltaStatus" class="sim-note" role="status" aria-live="polite">Elige la finalidad para estimar y repartir el consumo anual.</p>
   </section>
   <div class="sim-source-bar"><label>Suministro (opcional)<input id="simCups" placeholder="Nombre, alias de cliente, CUPS o alias de suministro" autocomplete="off" aria-controls="simSupplyMatches" aria-describedby="simLookupStatus"></label><button id="simCupsSearch" type="button" class="secondary">Buscar última factura</button>
   <div id="simPdfDrop" class="sim-pdf-drop" role="button" tabindex="0" aria-controls="simPdf"><strong>Arrastra facturas PDF</strong><span>o pulsa para elegir · validación antes de guardar</span></div></div>
   <ul id="simSupplyMatches" aria-label="Suministros encontrados" hidden></ul>
   <p id="simLookupStatus" class="sim-note" role="status" aria-live="polite">Busca por nombre, alias de cliente, CUPS o alias de suministro.</p>
   <div class="sim-fields sim-context"><label>Base de consumo<select id="simBasis"><option value="period">Periodo facturado</option><option value="annual">Consumo anual declarado</option></select></label>
   <label>Fecha oferta<input id="simDate" type="date"></label><label><span id="simDaysLabel">Días facturados</span><input id="simDays" type="number" step="1" min="1" placeholder="Pendiente"></label>
   <label hidden><span id="simAnnualLabel">Consumo anual acreditado (kWh)</span><input id="simAnnual" type="number" step="any" min="0" placeholder="Sin dato"></label></div>
   <div class="sim-document-tools sim-compact-documents"><details class="sim-documents" hidden><summary>Facturas del CUPS</summary><div id="simInvoiceList">Sin CUPS seleccionado.</div><button id="simPreload" type="button" class="secondary">Precargar seleccionadas</button><p id="simInvoiceStatus" role="status" aria-live="polite" data-state="idle" aria-busy="false"></p></details>
   <div class="sim-documents" id="simLocalReview" hidden><input id="simPdf" type="file" accept=".pdf" multiple hidden><p id="simPdfStatus"></p><input id="simScreenshot" type="file" accept="image/*" hidden><img id="simScreenshotPreview" hidden alt="Captura de consumo para transcripción manual"></div></div>
   <section id="simFenieEvidence" hidden><label id="simFeniePublicLabel" hidden><input type="checkbox" id="simFeniePublicCharge"> Recarga de acceso público acreditada</label>
   <div id="simFenieSpecial" hidden><p>Este producto usa dos franjas propias de Feníe. Introduce sus consumos sin convertirlos desde P1–P6.</p><button id="simFenieOpenSpecial" type="button" class="secondary">Introducir franjas Feníe</button></div></section>
   <section id="simFenieCommission" class="sim-client-tools sim-fenie-commission" hidden aria-labelledby="simFenieFeeHeading">
     <div class="sim-fenie-commission-head">
       <h3 id="simFenieFeeHeading" tabindex="-1">Coste y ganancia Feníe</h3>
       <label id="simFenieFeeInput" class="sim-fenie-rate"><span>Comisión variable Feníe (€/MWh)</span>
         <input id="simFenieFeeTrialRate" type="text" inputmode="decimal" autocomplete="off" aria-label="Comisión variable Feníe (€/MWh)" aria-describedby="simFenieFeeRange" placeholder="0"/>
         <small id="simFenieFeeRange"></small>
       </label>
     </div>
     <dl class="sim-fenie-totals" aria-live="polite">
       <div><dt>Potencia</dt><dd id="simFeniePowerCost">—</dd></div>
       <div><dt>Energía</dt><dd id="simFenieEnergyCost">—</dd></div>
       <div><dt>Coste total del cliente</dt><dd id="simFenieTotalCost">—</dd></div>
       <div><dt>Ganancia bruta anual (interna)</dt><dd id="simFenieFeeTrialAmount">—</dd></div>
     </dl>
     <div class="sim-fenie-commission-notes">
       <p class="sim-note" id="simFeniePriceNote"></p>
       <p class="sim-note"><span id="simFenieCostCadence"></span> · Antes de impuestos.</p>
       <p class="sim-note" id="simFenieFeeTrialDetail"></p>
     </div>
   </section>
   <p id="simValidationStatus" class="sim-validation" role="status" aria-live="polite"></p>
   <p id="simWarning" hidden class="sim-warning"></p>
   <p id="simSeaManualNote" hidden class="sim-note">Oferta manual de SEA: introduce el precio base recibido y tu FEE por separado. El cálculo es interno y no activa una tarifa de catálogo.</p>
   <section aria-label="Configuración de precios y FEE"><h3>Precios y FEE por periodo</h3><p class="sim-note">Ajusta el FEE para ver el precio final, el coste del cliente y el ingreso bruto EBT. Importes antes de impuestos.</p><div id="simRows"></div></section>
   <div id="simResultPlaceholder" aria-label="Resultados calculables"></div>
   <div id="simResults" hidden>
     <div class="sim-summary">
       <section><div class="sim-heading"><h3>Resultado económico</h3></div><table><thead><tr><th>Potencia + energía</th><th data-primary-heading>Periodo</th><th>Anual</th></tr></thead><tbody>
       <tr id="simCurrentRow"><th scope="row">Coste Comercializadora Actual</th><td id="simCurrent"></td><td id="simCurrentAnnual"></td></tr>
       <tr><th id="simProposedLabel" scope="row">Coste ENERGÍA BT</th><td id="simProposed" class="sim-after"></td><td id="simProposedAnnual" class="sim-after"></td></tr>
       <tr id="simFenieGainRow" hidden><th scope="row">Ganancia bruta (interna)</th><td><span id="simFenieGainMonthly">—</span><small id="simFenieGainMonthlyNote" hidden> · Media mensual</small></td><td id="simFenieGainAnnual">—</td></tr></tbody>
       <tfoot><tr id="simDifferenceRow"><th scope="row">Diferencia total</th><td id="simDifference"></td><td><span id="simDifferenceAnnual"></span><small id="simDifferenceRatio"></small></td></tr></tfoot></table></section>
       <section id="simCommissionSection"><div class="sim-heading"><h3>Comisiones ENERGÍA BT</h3><span>Ingresos brutos</span></div><table><thead><tr><th>Concepto</th><th data-primary-heading>Periodo</th><th>Anual</th></tr></thead><tbody>
       <tr><th scope="row">Potencia</th><td id="simPowerCommission"></td><td id="simPowerCommissionAnnual"></td></tr>
       <tr><th scope="row">Energía</th><td id="simEnergyCommission"></td><td id="simEnergyCommissionAnnual"></td></tr></tbody><tfoot>
       <tr><th scope="row">Comisión total EBT</th><td id="simCommission" class="sim-after"></td><td id="simCommissionAnnual" class="sim-after"></td></tr></tfoot></table></section>
     </div><details class="sim-note"><summary>Base y vigencia del cálculo</summary><p id="simCoverageNote" class="sim-note"></p><p id="simPreviewNote" class="sim-note"></p><p id="simVersionUsed" class="sim-note"></p></details>
   </div>
   <div id="simQuoteHighlights" class="sim-quote-highlights" hidden aria-live="polite"><div><span>El cliente pagaría · media mensual</span><strong id="simClientMonthly">—</strong><small id="simClientCaption">Potencia + energía, FEE incluido</small></div><div><span>Ingreso bruto previsto EBT · mensual</span><strong id="simIncomeMonthly">—</strong><small id="simIncomeCaption">FEE de potencia + FEE de energía</small></div><p>Previsión anual ÷ 12. Antes de impuestos, alquiler y servicios. No es beneficio neto ni factura final.</p></div>
   <section class="sim-client-tools" id="simBestSection"><button class="primary" type="button" id="simBestOffer">Buscar mejor oferta</button>
   <p class="sim-note">Compara los fijos vigentes de SEA y Feníe con los consumos anuales por periodo y los precios de referencia de la factura.</p>
   <p id="simBestStatus" role="status" aria-live="polite"></p><div id="simBestResults" class="table-wrap"></div></section>
   <div class="sim-actions"><button class="secondary" id="simCopy" disabled type="button">Datos Contratación</button><button class="secondary" id="simSave" disabled type="button">Guardar simulación</button><button class="secondary" id="simDraftDownload" disabled type="button">Descargar borrador local</button><button class="secondary" id="simSaved" type="button">Consultar simulaciones guardadas</button></div><div id="simSavedList"></div>
   <p id="simMessage" role="status" aria-live="polite">Completa los datos de la simulación.</p><p id="simFeeHint" class="sim-note"></p><p id="simTariffSource" class="sim-note"></p><p id="simModeHelp" class="sim-note"></p><p class="sim-note">Los originales y el histórico no se modifican. Relación laboral y FEE: información interna, no destinada a informes de cliente.</p>`;
   // Reuse the same result component for partial values without marking them validated.
   const partialPanel=$('simResults').cloneNode(true);
   for(const node of [partialPanel,...partialPanel.querySelectorAll('[id]')])node.id=node.id.replace(/^sim/,'simLive');
   partialPanel.hidden=false;$('simResultPlaceholder').append(partialPanel);
   set('simDate',today());
   $('simAltaProfile').append(...Object.entries(window.EBTAltaEstimate?.profiles||{}).map(([v,label])=>new Option(label,v)));
   if(!core()?.periods){
     text('simValidationStatus','No se ha cargado el motor del simulador. Recarga la aplicación antes de calcular.');
     return;
   }
   offerChange();
   $('simAccess').addEventListener('change',()=>{
     if(estimateActive()){setPeriodBasis();set('simDays','');}
     else resetAlta();
     $('simFeniePublicCharge').checked=false;
     if($('simAccess').value==='6.1TD')set('simProvider','SEA');
     markEdited();offerChange();invalidate();
     if(fenieMode())void window.IBTFenieTariffs?.refresh();
   });
   $('simProvider').addEventListener('change',()=>{
     if(fenieMode())receivedSeaDraft=false;
     if($('simAccess').value==='3.0TDVE'&&!fenieMode()){set('simProvider','FENIE');msg('Para 3.0TDVE no hay oferta SEA en este simulador.');return;}
     if(fenieMode()&&$('simAccess').value==='6.1TD'){set('simProvider','SEA');msg('No hay fijos Feníe para 6.1TD en este catálogo.');return;}
     if(fenieMode()&&proposalMode())set('simMode','compare');
     const access=$('simAccess').value;
     const differentFees=new Set([...document.querySelectorAll('#simRows input[id^=sim-energy-][id$="-fee"]')].map(e=>e.value)).size>1;
     offerChange({preserve:true,preferred:!fenieMode()&&access==='2.0TD'&&differentFees?'ABF 3P 15':undefined});
     if(fenieMode())void window.IBTFenieTariffs?.refresh();
   });
   bindFenieFee();
   $('simFeniePublicCharge').addEventListener('change',()=>invalidate());
   $('simFenieOpenSpecial').addEventListener('click',()=>{if(!estimateActive())window.IBTFenieTariffs?.openScenario(fenieProduct()?.id);});
   $('simBestOffer').addEventListener('click',()=>void searchBestOffer());
   $('simCups').addEventListener('input',cupsEdited);
   $('simCups').addEventListener('keydown',event=>{
     if(event.key==='Enter'){event.preventDefault();void lookupCups();}
     if(event.key==='ArrowDown'&&!$('simSupplyMatches').hidden){
       event.preventDefault();$('simSupplyMatches').querySelector('button')?.focus();
     }
     if(event.key==='Escape')clearSupplySuggestions();
   });
   $('simSupplyMatches').addEventListener('keydown',event=>{
     if(event.key==='Escape'){$('simCups').focus();clearSupplySuggestions();}
   });
   $('simCupsSearch').addEventListener('click',()=>void lookupCups());
   $('simFenieVariant').addEventListener('change',()=>{markEdited();invalidate();});
   $('simOffer').addEventListener('change',()=>{markEdited();periodRows({preserve:true});});
   $('simMode').addEventListener('change',()=>{
     if(estimateActive())setPeriodBasisAfterAlta();
     else resetAlta();
     if(proposalMode()){prepareContract();return;}
     if($('simMode').value==='new')document.querySelectorAll('#simRows input[id^="sim-energy-"][id$="-quantity"]').forEach(el=>el.value='');
     updateAnnual();markEdited();modeChange();
   });
   for(const id of ['simDate','simDays','simAnnual'])$(id).addEventListener('input',()=>{
     if(id==='simDays')syncPrices('days');
     markEdited();invalidate();
     if(id==='simDate'&&fenieMode()&&fenieProduct()?.mode==='commercial')
       window.dispatchEvent(new CustomEvent('ibt-fenie-main-date-changed',{detail:{product:fenieProduct().id,date:$('simDate').value}}));
   });
   $('simBasis').addEventListener('change',basisChange);
   $('simAltaProfile').addEventListener('change',()=>{
     set('simAltaMethod',window.EBTAltaEstimate?.rule($('simAccess').value,$('simAltaProfile').value).kind==='manual'?'total':'profile');
     for(const id of ['simAltaTotal','simAltaLoad','simAltaHours','simAltaPowerPeriod'])set(id,'');
     refreshAlta();
   });
   for(const id of ['simAltaMethod','simAltaPowerPeriod'])$(id).addEventListener('change',()=>refreshAlta());
   for(const id of ['simAltaTotal','simAltaLoad','simAltaHours'])$(id).addEventListener('input',()=>refreshAlta());
   $('simAltaApply').addEventListener('click',()=>refreshAlta({explicit:true}));
   $('simRelationship').addEventListener('change',()=>{relationshipEdited=true;$('simRelationship').dataset.value=$('simRelationship').value;markEdited();invalidate();});
   $('simCostView').addEventListener('change',()=>{
     if(fenieMode())fenieCostPreference=$('simCostView').value;
     if(calculation&&lastInput&&chosenTariff)renderComparison(displayInput||lastInput,chosenTariff,calculation);else if(fenieMode())previewFenie(false);else preview();
   });
   $('simCopy').addEventListener('click',()=>void withCurrentCatalog($('simCopy'),downloadContractData));
   $('simSave').addEventListener('click',()=>void withCurrentCatalog($('simSave'),saveSimulation));
   $('simSaved').addEventListener('click',()=>void savedHistory());
   $('simPrepareContract').addEventListener('click',prepareContract);
   $('simReset').addEventListener('click',resetSimulation);
   $('simGeneral').addEventListener('click',()=>void downloadGeneral());
   $('simPriceSource').addEventListener('change',()=>{if($('simPriceSource').value!=='manual')receivedSeaDraft=false;referenceToken++;syncBaseInputs();markEdited();invalidate();});
   $('simLoadReference').addEventListener('click',()=>$('simReferenceFile').click());
   $('simReferenceFile').addEventListener('change',()=>void loadReference($('simReferenceFile').files?.[0]));
   $('simDraftDownload').addEventListener('click',()=>void withCurrentCatalog($('simDraftDownload'),downloadDraft));
   $('simPreload').addEventListener('click',()=>void preload());
   $('simPdf').addEventListener('change',()=>{
      cancelCupsLookup();
      hasPdf=$('simPdf').files.length>0;
      $('simLocalReview').hidden=!hasPdf;
      text('simPdfStatus',hasPdf?'PDF pendientes de lectura con parsers comunes. Se bloquea el cálculo hasta retirar o validar los documentos.':'');
      invalidate();
   });
   window.IBTSimulatorDocuments?.mount();
   const bestSection=$('simBestSection');
   $('simSipsSection')?.parentElement.after(bestSection);
   bestSection.after($('simFenieCommission'));
   $('simScreenshot').addEventListener('change',e=>attachImage(e.target.files?.[0]));
   $('simulatorMount').onpaste=e=>{
      if(e.defaultPrevented||!$('simulatorMount').getClientRects().length||e.target?.isContentEditable||
        e.target?.closest?.('input,textarea,select,[role="textbox"]'))return;
      const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'));
      if(item){attachImage(item.getAsFile());e.preventDefault();}
   };
 }
 // Remove the draft's DOM and invalidate work tied to it. Catalogs and
 // server-side simulations are deliberately outside this lifecycle.
 function discardDraft(){
   feedbackRequested=true;
   receivedSeaDraft=false;workingOffers.clear();referenceOffers=[];referenceDigest='';contractQuote=null;referenceToken++;
   cancelCupsLookup();typedCupsKey='';
   relationshipEdited=false;calcRevision++;historyRequest++;preloadRequest++;rankingRequest++;generalRequest++;
   supply=null;pdfRetailer='';reportInvoice=null;invoices=[];selected=[];calculation=null;chosenTariff=null;lastInput=null;displayInput=null;saveKey=null;fenieRequest=null;dataOrigin=null;hasPdf=false;invoiceToken++;
   fenieFeeScope='';fenieCostPreference=null;costViewBeforeFenie=null;fenieCatalogSelection=null;
   window.dispatchEvent(new Event('ibt-simulation-invalidated'));
   clearScreenshot();
   altaApplied=null;altaPdfValidation=null;signalAltaPdf();
   $('simulatorMount')?.replaceChildren();
   mounted=false;
 }
 function resetSimulation(){
   const button=$('simReset');
   if(!roleOK()||!mounted||!button||button.disabled)return;
   if(!window.confirm('¿Reiniciar la simulación? Se borrarán los datos de este borrador. Lo ya guardado no se modifica.'))return;
   discardDraft();
   mount();
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   lookupStatus('Busca por nombre, alias de cliente, CUPS o alias de suministro.');
   msg('Simulación reiniciada. Puedes empezar de cero.');
   $('simCups')?.focus({preventScroll:true});
 }
 let sessionKey=null;
 function sync(){
   const profile=window.ibtCurrentProfile;
   const nextKey=JSON.stringify([profile?.id||null,profile?.role||null,profile?.active!==false]);
   const changed=nextKey!==sessionKey;
   sessionKey=nextKey;
   $('simuladorNav')?.classList.toggle('hidden',!roleOK());
   if(!roleOK() || changed){
     discardDraft();
     if(!roleOK() && $('simuladorView'))$('simuladorView').classList.add('hidden');
   }
   if(roleOK() && !mounted)mount();
 }
 function openManual(){
   feedbackRequested=true;
   if(!roleOK() || navigatingFromSupply || !mounted)return;
   receivedSeaDraft=false;
   cancelCupsLookup();typedCupsKey='';lookupStatus('Busca por nombre, alias de cliente, CUPS o alias de suministro.');
   relationshipEdited=false;reportInvoice=null;pdfRetailer='';set('simFenieVariant','capture');fenieFeeScope='';set('simRelationship','');setPeriodBasis();historyRequest++;supply=null;invoiceToken++;invoices=[];selected=[];dataOrigin=null;hasPdf=false;clearScreenshot();
   for(const id of ['simCups','simDays','simAnnual'])set(id,'');
   text('simFeeHint','');
   if($('simCups'))$('simCups').readOnly=false;
   if($('simPdf'))$('simPdf').value='';
   text('simPdfStatus','');text('simSavedList','');
   $('simMode').value='compare';$('simFeniePublicCharge').checked=false;offerChange();
   $('simInvoiceList').textContent='Sin CUPS seleccionado.';
   invoiceStatus('idle','');
   window.dispatchEvent(new Event('ibt-simulator-context-changed'));
   msg('Entrada manual. Ningún suministro se crea ni se modifica al abrir o calcular.');
 }
 $('simuladorNav')?.addEventListener('click',openManual);
 document.addEventListener('click',e=>{
   const button=e.target.closest('.sim-supply');
   if(!button || button.closest('#cupsBody') || !roleOK())return;
   e.preventDefault();e.stopPropagation();
   openForSupply(window.EnergyMaster?.find(button.dataset.cups));
 });
 $('simSupplyFromEditor')?.addEventListener('click',()=>{
   const next=window.EnergyMaster?.find($('clientCups')?.value);
   if(!next){window.alert('Primero guarda y válida el suministro para simular desde su CUPS.');return;}
   if(!window.confirm('Se abrirá el simulador con los datos guardados. Los cambios de ficha sin guardar se descartarán.'))return;
   $('cancelClient')?.click();openForSupply(next);
 });
 // Read only the quantities shared with the independent Feníe comparison.
 function fenieInputs(){
   if(!roleOK()||!mounted||hasPdf||estimateActive())return null;
   const {data,invalid}=collectDraft();
   const costs=[...data.power,...data.energy].map(row=>row.currentCost);
   if(invalid.length)return null;
   return {access:data.access,date:data.date,days:data.days,annualConsumption:data.annualConsumption,
     power:data.power.map(row=>row.quantity),energy:data.energy.map(row=>row.quantity),
     currentCost:!annualMode()&&!data.newSupply&&costs.every(x=>Number.isFinite(x)&&x>=0)?costs.reduce((a,b)=>a+b,0):null};
 }
 window.IBTSimulator=Object.freeze({openForSupply,context,applyPdfDraft,reportContext,altaPdfState:()=>({visible:roleOK()&&mounted&&estimateActive()&&altaVisible(),ready:altaPdfReady()}),applyAnnualEvidence,setManualAnnual,fenieInputs,fenieTrialFor,prepareFenieSave,saveFenie,paintFenieComparison,setFenieBandContract,syncFenieScenarioDate,open:()=>{if(roleOK())$('simuladorNav')?.click()}});
 window.addEventListener('energy-master-ready',()=>{
   const field=$('simCups');
   if(mounted&&field===document.activeElement&&!enteredCups())suggestSupplies();
 });
 window.addEventListener('ibt-role-changed',sync);
 window.addEventListener('ibt-client-classifications-changed',syncRelationship);
 function syncSeaCatalog(){
   if(!roleOK()||!mounted)return;
   // At the cutover, the active P0 replaces the older 3.0TD name. Historical dates and manual quotes remain unchanged.
   const access=$('simAccess').value;
   if(!fenieMode()&&!declaredPrices()&&!$('simBestOffer').disabled&&access==='3.0TD'&&$('simOffer').value==='ABF 6P'&&
      !selectedPrices()&&window.IBTSeaTariffs?.selectTariff(access,'ABF 6P P0',$('simDate').value)){
     set('simOffer','ABF 6P P0');periodRows({preserve:true});return;
   }
   paintRates();
   updateSeaLimitWarning();
   if(!fenieMode()&&!declaredPrices()){
     if(calculation||copySnapshot()){
       if(JSON.stringify(chosenTariff)!==JSON.stringify(selectedPrices()))invalidate({keepRanking:true});
     }else preview();
   }
 }
 window.addEventListener('ibt-sea-tariffs-changed',()=>{syncSeaCatalog();signalAltaPdf();});

 window.addEventListener('ibt-fenie-tariffs-changed',()=>{
   if(roleOK()&&mounted&&fenieMode()){
     if(calculation||copySnapshot()||fenieRequest||altaPdfValidation!==null){
       if(fenieCatalogSelection!==JSON.stringify(selectedPrices()))invalidate({keepRanking:true});
     }else{updateFenieFee();paintRates();preview();}
   }
 });
 window.addEventListener('ibt-fenie-variable-estimates-changed',()=>{
   if(!mounted||!roleOK()||!fenieMode())return;
   if(fenieProduct()?.mode==='commercial')window.dispatchEvent(new Event('ibt-fenie-reference-repaint'));
   else if(!hasPdf)renderFenieGainOnly();
 });
 window.addEventListener('ibt-fenie-evidence-changed',clearRanking);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
})();
