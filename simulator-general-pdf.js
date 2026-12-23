/* Internal, zero-added-margin overview using the existing annual ranking engine. */
(function(root){
'use strict';
const common=typeof module==='object'&&module.exports;
const ranker=()=>common?require('./simulator-best-offer.js'):root.EBTBestOffer;
const core=()=>common?require('./simulator-core.js'):root.EBTSimulatorCore;
const fenieDomain=()=>common?require('./simulator-fenie-scenario.js'):root.EBTFenieScenario;
const fenieCatalog=()=>common?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const num=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const fmt=n=>new Intl.NumberFormat('es-ES',{maximumFractionDigits:3}).format(n);
const safe=s=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,250):'';
const retailer=p=>p==='SEA'?'SEA / Energía BT':'Feníe';
function build({input,seaCatalog,fenieVersions,fenieEvidence={},identity={},historicalCurrent=null}){
 if(!input||!Array.isArray(seaCatalog)||!Array.isArray(fenieVersions))throw Error('No se han consultado todos los catálogos aplicables.');
 // Copy only the working quantities/prices; no margin, bank/contact data or private catalog leaves the model.
 const zero={...input,power:input.power.map(r=>({...r,fee:0})),energy:input.energy.map(r=>({...r,fee:0}))};
 const evidence={tariffVariant:fenieEvidence.tariffVariant==='renewal'?'renewal':'capture',
   publicCharging:fenieEvidence.publicCharging===true,commercialEnergyByOffer:fenieEvidence.commercialEnergyByOffer||{}};
 // FENIE fixed 2.0 uses its confirmed permissible minimum in rank(), not the brochure reference or the draft's rate.
 const result=ranker().rank({input:zero,seaCatalog,fenieVersions,fenieEvidence:evidence,historicalCurrent});
 if(!result.offers.length)throw Error('No hay ofertas fijas vigentes y compatibles para estos datos.');
 const annual=core().annualEvidence(zero);
 const quantities=annual?zero.energy.map(r=>r.quantity):core().annualSupplementEvidence(zero)?.energy;
 if(!quantities||!quantities.every(num))throw Error('Consumos anuales no acreditados.');
 const offers=result.offers.map(row=>{
   const product=row.provider==='FENIE'?fenieCatalog().products.find(p=>p.id===row.offer):null;
   const rates=row.entry;
   const powerRates=rates.power.map(value=>row.provider==='SEA'&&(rates.powerUnit||'EUR_KW_YEAR')==='EUR_KW_YEAR'?value/365:value);
   const energyRates=product?fenieDomain().customerEnergyPrices(product,rates,row.commissionRate):rates.energy.slice();
   return {provider:row.provider,name:safe(row.name),powerRates,energyRates,bands:product?.mode==='commercial',

   variant:row.provider==='FENIE'&&zero.access==='2.0TD'?(row.entry.tariffVariant==='renewal'?'Renovación':'Captación'):'',
   annualPower:row.powerCost,annualEnergy:row.energyCost,annualTotal:row.total,monthly:row.total/12,
   savings:row.annualSavings,minimum:row.pricingModel?row.commissionRate:null,until:safe(row.entry.until)};});
 const excluded=result.excluded.filter(x=>!/Sin una versión fija activa|Sin precios de renovación/.test(x.reason)).map(x=>({provider:x.provider,name:safe(x.name),reason:safe(x.reason)}));
 return {schema:'ebt-general-simulation-v1',access:zero.access,date:safe(zero.date),days:result.days,total:result.total,
   basis:result.basis,estimated:zero.sourceProvenance?.type==='new_supply_estimate',historical:result.baselineKind==='historical',
   baseline:result.baseline,power:zero.power.map(r=>r.quantity),energy:quantities.slice(),offers,excluded,
   identity:{name:safe(identity.name),cups:safe(identity.cups),address:safe(identity.address)}};
}
function render(jsPDF,model){
 if(model?.schema!=='ebt-general-simulation-v1'||!Array.isArray(model.offers)||!model.offers.length)throw Error('Simulación general no válida.');
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
 const teal=[0,107,104],ink=[25,50,50],muted=[80,103,102],pale=[234,245,243],mint=[206,242,235];
 const left=14,right=283,width=right-left;
 let y=0,page=0;
 function text(value,x,top,size=10,bold=false,color=ink,align='left'){
   doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);
   doc.text(String(value),x,top,{align});
 }
 function start(){
   if(page)doc.addPage();page++;
   text('ENERGÍA BT  /  ESTUDIO ENERGÉTICO',left,15,9,true,teal);
   text('Simulación general',left,25,23,true,teal);
   text('USO INTERNO · PRECIOS DE TRABAJO',right,15,9,true,muted,'right');
   text(model.access+' · '+model.date,left,31,10,false,muted);y=41;
 }
 function need(h){if(y+h>187)start();}
 function para(value,size=9){
   doc.setFont('helvetica','normal');doc.setFontSize(size);
   for(const line of doc.splitTextToSize(String(value),width)){need(5);text(line,left,y,size,false,muted);y+=4.5;}y+=2;
 }
 const columns=[30,66,34,34,34,34,37]; // 269 mm
 function tableRow(values,{header=false,best=false,shade=false,widths=columns}={}){
   if(header||best||shade){doc.setFillColor(...(header?teal:best?mint:pale));doc.rect(left,y,width,8,'F');}
   let x=left;
   for(let i=0;i<values.length;i++){
     text(values[i],i<2?x+2:x+widths[i]-2,y+5.4,8.6,header||best,header?[255,255,255]:ink,i<2?'left':'right');x+=widths[i];
   }y+=8;
 }
 const header=()=>tableRow(['Comercializadora','Oferta','Potencia/año','Energía/año','Total/año','Media/mes','Ahorro/año'],{header:true});
 start();
 para([model.identity.name,model.identity.address,model.identity.cups?'CUPS '+model.identity.cups:''].filter(Boolean).join(' · ')||'Suministro sin identificar',10);
 para('Base anual: '+fmt(model.total)+' kWh · '+model.days+' días · '+(model.estimated?'consumo orientativo':model.historical?'histórico facturado':model.basis==='accredited'?'histórico acreditado':model.basis==='supplement'?'reparto anual introducido/revisado':'consumo anual declarado'));
 para('Potencia (kW): '+model.power.map((q,i)=>'P'+(i+1)+' '+fmt(q)).join('  ·  ')+'  |  Energía (kWh): '+model.energy.map((q,i)=>'P'+(i+1)+' '+fmt(q)).join('  ·  '),8.5);
 para('SEA: FEE adicional de energía y potencia a 0. Feníe fijo 2.0: mínimo permitido de 0,20 €/MWh cuando aplica el modelo confirmado. Otras ofertas: precios de tarifario. No constituye una oferta contractual.',8.5);
 if(model.baseline!==null)para('Coste actual de referencia (potencia + energía): '+money(model.baseline)+' al año.',9);
 else para('Sin coste actual anual comparable: no se calcula ahorro.',9);
 need(17);header();
 model.offers.forEach((offer,i)=>{
   if(y+8>187){start();header();}
   const name=offer.name+(offer.variant?' · '+offer.variant:'');
   tableRow([retailer(offer.provider),name,money(offer.annualPower),money(offer.annualEnergy),money(offer.annualTotal),money(offer.monthly),offer.savings===null?'—':money(offer.savings)],{best:i===0,shade:i%2===1});
 });
 function ratesTable(kind){
   const label=kind==='power'?'Potencia · €/kW/día':'Energía · €/kWh';
   const n=kind==='power'?model.power.length:model.energy.length;
   const widths=[30,66,...Array(n).fill((width-96)/n)];
   const title=()=>{text(label,left,y,12,true,teal);y+=6;tableRow(['Comercializadora','Oferta',...Array.from({length:n},(_,i)=>'P'+(i+1))],{header:true,widths});};
   y+=6;need(24);title();
   const regular=model.offers.filter(o=>kind==='power'||!o.bands);
   regular.forEach((offer,i)=>{
     if(y+8>187){start();title();}
     const values=kind==='power'?offer.powerRates:offer.energyRates;
     tableRow([retailer(offer.provider),offer.name+(offer.variant?' · '+offer.variant:''),...values.map(v=>v.toLocaleString('es-ES',{minimumFractionDigits:6,maximumFractionDigits:6}))],{shade:i%2===1,widths});
   });
   if(kind==='energy')for(const o of model.offers.filter(o=>o.bands))para(retailer(o.provider)+' · '+o.name+' (franjas comerciales propias, €/kWh): '+o.energyRates.map((v,i)=>'Franja '+(i+1)+' '+v.toFixed(6).replace('.',',')).join(' · '),8.5);
 }
 ratesTable('power');ratesTable('energy');
 y+=6;para('Ordenado por coste anual ascendente. Importes antes de impuestos, alquiler de contador y otros conceptos. La media mensual es el total anual dividido entre 12. Vigencia y elegibilidad sujetas al tarifario de la fecha indicada.',8.5);
 if(model.excluded.length){
   need(10);text('Ofertas no comparables',left,y,12,true,teal);y+=7;
   for(const x of model.excluded)para(retailer(x.provider)+' · '+x.name+': '+x.reason,8);
 }
 const pages=doc.internal.getNumberOfPages();for(let i=1;i<=pages;i++){doc.setPage(i);doc.setDrawColor(...teal);doc.line(left,194,right,194);text('Energía BT · ELECTRICA BT MALLORCA S.L. · Uso interno',left,200,8,false,muted);text(i+' / '+pages,right,200,8,false,muted,'right');}
 doc.setProperties({title:'Simulación general '+model.identity.cups,author:'ELECTRICA BT MALLORCA SL',subject:'Comparación interna de ofertas'});
 return doc;
}
async function generate(model,{stillCurrent=()=>true}={}){
 const provider=root.IBTHistoryPdfReport;if(!provider?.ensurePdfLibrary)throw Error('Generador PDF no disponible.');
 const jsPDF=await provider.ensurePdfLibrary();if(!stillCurrent())throw Error('La simulación cambió durante la preparación.');
 return render(jsPDF,model);
}
const api=Object.freeze({build,render,generate});if(common)module.exports=api;else root.EBTGeneralSimulationPdf=api;
})(globalThis);
