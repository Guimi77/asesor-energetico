import * as pdfjsLib from 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
const PILOT='GRUPO XTRA';
const COMPLETENESS_VERSION='energy-2026.11.12.2';
const $=s=>document.querySelector(s);
const norm=v=>String(v??'').trim();
const clean=v=>norm(v).replace(/\s+/g,' ');
const semantic=v=>window.IBTPdfTextNormalizer?.repair?.(v)??clean(v);
const cleanKey=v=>norm(v).toUpperCase().replace(/[^A-Z0-9]/g,'');
const cupsKey=v=>{const x=cleanKey(v);return x.startsWith('ES')&&x.length>=20?x.slice(0,20):x};
const num=s=>{if(s==null)return 0;let x=String(s).replace(/\s/g,'').replace(/\./g,'').replace(',','.').replace(/[^0-9.-]/g,'');return Number(x)||0};
const euros=s=>[...String(s||'').matchAll(/(-?[\d.]+,\d{2})\s*€(?!\s*\/)/g)].map(m=>num(m[1]));
const lastEuro=s=>{const a=euros(s);return a.length?a.at(-1):0};
const round2=n=>Math.round((Number(n)||0)*100)/100;
const same=(a,b,t=.05)=>Math.abs((Number(a)||0)-(Number(b)||0))<=t;
function lines(items){
const pts=items.filter(i=>i.str?.trim()).map(i=>({s:i.str.trim(),x:i.transform[4],y:i.transform[5]})).sort((a,b)=>b.y-a.y||a.x-b.x),groups=[];
for(const q of pts){let g=groups.find(v=>Math.abs(v.y-q.y)<=2.2);if(!g)groups.push(g={y:q.y,a:[]});g.a.push(q)}
return groups.sort((a,b)=>b.y-a.y).map(g=>semantic(g.a.sort((a,b)=>a.x-b.x).map(v=>v.s).join(' ')));
}
const find=(a,re)=>a.find(x=>re.test(x))||'';
function section(a,start,ends){const i=a.findIndex(x=>start.test(x));if(i<0)return[];let j=a.length;for(let k=i+1;k<a.length;k++){if(ends.some(r=>r.test(a[k]))){j=k;break}}return a.slice(i,j)}
function prow(a,p){return a.find(x=>new RegExp(`^\\s*P${p}:?\\b`,'i').test(x))||''}
function sectionTotal(a){let n=0;for(let p=1;p<=6;p++){const ev=euros(prow(a,p));if(!ev.length)continue;n+=p===1&&ev.length>=2?ev.at(-2):ev.at(-1)}return round2(n)}
function afterLabel(line,re){return norm(String(line||'').replace(re,'').replace(/^\s*:?\s*/,''))}
function dateIn(line){return ((String(line||'').match(/\d{2}\/\d{2}\/\d{4}/)||[])[0])||''}
function isoDate(s){const m=norm(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:''}
function parsePeriod(s){const m=norm(s).match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})(?:\s*\((\d+)\s*(?:d[ií]as|days)\))?/i);return m?{start:isoDate(m[1]),end:isoDate(m[2]),days:m[3]?Number(m[3]):null}:{start:'',end:'',days:null}}
function status(value,present=true){return value!==''&&value!=null?'extracted':present?'unreliable':'not_present'}
const REVIEW_FIELD_LABELS={
 power_price_components:'Precio de potencia',
 energy_price_components:'Precio de energía',
 distributor_rights:'Derechos de distribuidora',
 meter_number:'Nº de contador',
 maximeters:'Maxímetros',
 excess_detail:'Detalle de excesos',
 reactive_detail:'Detalle de reactiva',
 tax_lines:'Detalle de impuestos',
 supply_address:'Dirección de suministro',
 contract_number:'Nº de contrato',
 access_contract_number:'Contrato de acceso'
};
function reviewReasons(completeness){
 return Object.entries(completeness||{}).filter(([,state])=>state==='unreliable'||state==='needs_review').map(([key,state])=>{
  const label=REVIEW_FIELD_LABELS[key]||key.replace(/_/g,' ');
  return state==='needs_review'?label+': revisar':label+': incompleto/no fiable';
 });
}
function powerPriceRows(a){
 const re=/([\d.,]+)\s*€\s*\/\s*kW\s*(?:d[ií]a|day)/gi;
 return (a||[]).map(line=>[...String(line||'').matchAll(re)].map(m=>num(m[1]))).filter(values=>values.length>=4);
}
function powerDetails(a,expectedPeriods=0){
const text=(a||[]).join('\n');
const expression=/([\d.,]+)\s*kW\s*[x×]\s*(\d+)\s*(?:d[ií]as?|days?)\s*=\s*(-?[\d.]+,\d{2})\s*€(?!\s*\/)/gi;
const entries=[...text.matchAll(expression)].map(m=>({contractedKw:num(m[1]),days:Number(m[2]),amount:num(m[3])}));
const labels=[...text.matchAll(/\bP([1-6])\s*:/g)].map(m=>Number(m[1])),uniqueLabels=[...new Set(labels)];
const sum=round2(entries.reduce((s,e)=>s+e.amount,0));
const remaining=text.replace(expression,'');
const subtotals=[...remaining.matchAll(/(-?[\d.]+,\d{2})\s*€(?!\s*\/)/g)].map(m=>num(m[1]));
const printed=subtotals.length===1?subtotals[0]:null;
const bound=(entries.length+1)*0.005+0.000001;
const expected=Number(expectedPeriods)||0;
const reliable=entries.length>0&&(expected?entries.length===expected:entries.length===uniqueLabels.length)&&subtotals.length<=1&&(printed==null||Math.abs(printed-sum)<=bound);
return {entries,labels,reliable,value:reliable&&printed!=null?printed:sum};
}
function maximeters(items){
const out={};if(!items?.length)return out;
const anchor=items.find(i=>/(?:Max[ií]metro|Maximeter)\s*\(kW\)/i.test(String(i.str||'')));if(!anchor)return out;
const ay=anchor.transform?.[5],ax=anchor.transform?.[4]??0;if(!Number.isFinite(ay))return out;
let vals=items.filter(i=>i!==anchor&&Math.abs((i.transform?.[5]??9999)-ay)<=3.2&&(i.transform?.[4]??0)>ax&&/^\s*-?[\d.]+,\d{2}\s*$/.test(String(i.str||''))).sort((a,b)=>(a.transform?.[4]??0)-(b.transform?.[4]??0)).map(i=>num(i.str));
if(vals.length<2)return out;vals=vals.slice(0,6);for(let p=1;p<=vals.length;p++)out[`P${p}`]=vals[p-1];out._reliable=true;return out;
}
function excessRows(a){
const out=[];
for(let p=1;p<=6;p++){
const line=prow(a,p);if(!line)continue;
const m=line.match(/P[1-6]:?\s*([\d.,-]+)\s*[x×]\s*([\d.,-]+)\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
if(m)out.push({period:p,excess_kw:num(m[1]),unit_price:num(m[2]),amount_eur:num(m[3])});
}
return out;
}
function reactiveRows(a){
const out=[];
for(let p=1;p<=6;p++){
const line=prow(a,p);if(!line)continue;
let m=line.match(/P[1-6]:?\s*([\d.,-]+)\s*kVArh\s+([\d.,-]+)\s+([\d.,-]+)\s*kVArh\s*[x×]\s*([\d.,-]+)\s*€\s*\/\s*kVArh\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
if(m){out.push({period:p,reactive_kvarh:num(m[1]),consumption_kvarh:num(m[1]),cos_phi:num(m[2]),excess_kvarh:num(m[3]),unit_price_eur_kvarh:num(m[4]),amount_eur:num(m[5])});continue}
m=line.match(/P[1-6]:?[\s\S]*?([\d.,-]+)\s*kVArh\s*[x×]\s*([\d.,-]+)\s*€\s*\/\s*kVArh\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
if(m)out.push({period:p,reactive_kvarh:null,consumption_kvarh:null,cos_phi:null,excess_kvarh:num(m[1]),unit_price_eur_kvarh:num(m[2]),amount_eur:num(m[3])});
}
return out;
}
function taxRows(a){
const out=[];
for(const line of a){
if(!/^\s*(IVA|IGIC|VAT|VAC)\b/i.test(line))continue;
const rawType=((line.match(/^\s*(IVA|IGIC|VAT|VAC)\b/i)||[])[1]||'').toUpperCase();
const type=rawType==='IGIC'?'IGIC':'IVA';
const label=(line.match(/^\s*((?:IVA|IGIC|VAT|VAC)(?:\s+(?:Reducido|Normal))?)/i)||[])[1]||type;
const rate=(line.match(/([\d.,]+)\s*%/)||[])[1];
const base=(line.match(/s\/\s*(-?[\d.]+,\d{2})/i)||[])[1];
const amount=lastEuro(line);
out.push({tax_type:type,label:norm(label),rate_pct:rate?num(rate):null,taxable_base_eur:base?num(base):null,amount_eur:amount});
}
return out;
}
function rightsDetail(a,total){
  const signal=/(?:Derechos (?:de )?(Verificaci[oó]n|Extensi[oó]n|Acceso|Enganche|Actuaci[oó]n Equipos) Distribuidora|Distributor (Verification|Extension|Access|Connection|Equipment Action) Fees)/ig;
  const block=[];let active=false;
  for(const line of a){
    signal.lastIndex=0;
    if(signal.test(line)){active=true;block.push(line);continue}
    if(active){if(/^(?:Bono social|Rates reduction|Impuesto electricidad|Electricity tax|Alquiler Equipo|Metering Equipment lease|IVA\b|VAT\b|VAC\b|IGIC\b|TOTAL FACTURA|TOTAL INVOICED)/i.test(line))break;block.push(line)}
  }
  const text=clean(block.join(' '));
  if(!text)return {text:'',items:[],status:'not_present',residual:0};
  signal.lastIndex=0;
  const matches=[...text.matchAll(signal)],items=[];
  for(let i=0;i<matches.length;i++){
    const m=matches[i],start=m.index??0,end=i+1<matches.length?(matches[i+1].index??text.length):text.length;
    const segment=text.slice(start,end),amountMatch=segment.match(/\((-?[\d.]+,\d{2})\s*€\)/i);
    if(!amountMatch)continue;
    const legal=(segment.match(/\(([^\)]*(?:R\.D\.|Art\.|Article)[^\)]*)\)/i)||[])[1]||null;
    const english=m[2]||'',englishMap={Verification:'Verificación',Extension:'Extensión',Access:'Acceso',Connection:'Enganche','Equipment Action':'Actuación Equipos'},label=m[1]||(englishMap[english]||english||'no identificado');
    items.push({concept:`Derechos ${label} Distribuidora`,amount_eur:num(amountMatch[1]),category:'distributor_right',legal_reference:legal,source_text:segment.slice(0,220)});
  }
  if(!items.length&&matches.length===1&&Number(total)!==0){
    const segment=text.slice(matches[0].index??0),legal=(segment.match(/\(([^\)]*(?:R\.D\.|Art\.|Article)[^\)]*)\)/i)||[])[1]||null;
    const english=matches[0][2]||'',englishMap={Verification:'Verificación',Extension:'Extensión',Access:'Acceso',Connection:'Enganche','Equipment Action':'Actuación Equipos'},label=matches[0][1]||(englishMap[english]||english||'no identificado');
    items.push({concept:`Derechos ${label} Distribuidora`,amount_eur:Number(total),category:'distributor_right',legal_reference:legal,source_text:segment.slice(0,220)});
  }
  const known=round2(items.reduce((sum,item)=>sum+Number(item.amount_eur||0),0));
  const residual=round2(Number(total||0)-known);
  if(Math.abs(residual)>.05){
    items.push({concept:'Derecho distribuidora no identificado',amount_eur:residual,category:'distributor_right_unidentified',legal_reference:null,source_text:text.slice(0,220)});
    return {text,items,status:'needs_review',residual};
  }
  return {text,items,status:items.length?'extracted':'needs_review',residual:0};
}
async function readPdf(file){
const task=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())});
const pages=[],raw=[];
try{
const pdf=await task.promise;
for(let i=1;i<=pdf.numPages;i++){
const p=await pdf.getPage(i),c=await p.getTextContent();
raw.push(c.items);pages.push(lines(c.items));
}
const data={pages,raw,rawPages:raw,text:pages.flat().join('\n')};return window.IBTPdfTextNormalizer?.normalizeData?.(data)??data;
}finally{
await task.destroy();
}
}
function extractFenieLegacy(d,file){
const a=d.pages[0]||[],text=d.text;
const reading=window.IBTReadingStatus?.classify?.(text)||{status:'unknown',sourceLabel:null};
const legacyNumber=()=>{
  // Compatibility with a previously cached portable module: accept explicit
  // labels only, not a customer's name on the same line as "Datos Factura".
  const marker=/(?:^|\s)(?:Factura\s+n(?:úm(?:ero)?\.?|\.\s*[º°]|[º°]|o\.?|(?=\s*:))|(?:n(?:\.\s*)?[º°]|n[uú]mero|no\.)\s+(?:de\s+)?factura|Invoice\s+(?:no\.?|number))(?=\s|:)\s*:?\s*([A-Z0-9][A-Z0-9._\/-]*)(?=\s|$)/i;
  const found=[...new Set(a.map(line=>line.match(marker)?.[1]).filter(x=>x&&!/^[A-Z]$|^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/i.test(x)))];
  return found.length===1?found[0]:'';
};
const invoiceNumber=window.IBTFenieParser?.invoiceNumber?.(d)??legacyNumber();
const cups=((find(a,/(?:CUPS|CUPS code)\s*:/i).match(/ES[A-Z0-9]{16,24}/i)||text.match(/ES[A-Z0-9]{16,24}/i)||[])[0])||'';
const tariff=((find(a,/(?:Tarifa|Tariff)\s*:/i).match(/(2\.0TD|3\.0TD|6\.1TD|6\.2TD|6\.3TD|6\.4TD)/i)||text.match(/(2\.0TD|3\.0TD|6\.1TD|6\.2TD|6\.3TD|6\.4TD)/i)||[])[1])||'';
const periodText=((find(a,/(?:Periodo Facturaci[oó]n|Invoicing Period)\s*:/i).match(/\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}(?:\s*\(\d+\s*(?:d[ií]as|days)\))?/i)||[])[0])||'';
const period=parsePeriod(periodText),total=lastEuro(find(a,/(?:TOTAL FACTURA|TOTAL INVOICED)/i));
const holderLine=find(a,/(?:Raz[oó]n Social|Company Name)\s*:/i),taxIdLine=find(a,/(?:NIF\s*\/\s*CIF|Tax ID)\s*:/i),addressLine=find(a,/(?:Dir\.\s*Suministro|Address of Supply)\s*:/i),accessLine=find(a,/(?:Contrato Acceso|Access Contract)\b/i);
const holderName=afterLabel(holderLine,/.*?(?:Raz[oó]n Social|Company Name)\s*:/i),holderTaxId=afterLabel(taxIdLine,/.*?(?:NIF\s*\/\s*CIF|Tax ID)\s*:/i).split(/\s+/)[0]||'',sourceSupplyAddress=afterLabel(addressLine,/.*?(?:Dir\.\s*Suministro|Address of Supply)\s*:/i);
const accessContract=((afterLabel(accessLine,/.*?(?:Contrato Acceso|Access Contract)\s*:?\s*/i).match(/[A-Z0-9._-]+/i)||[])[0])||'';
const issueDate=isoDate(dateIn(find(a,/(?:Fecha de Factura|Date of invoice)\s*:/i)));
const contract=((text.match(/\b(CO-\d{4}-[A-Z0-9._-]+)\b/i)||[])[1])||'';
const contractType=afterLabel(find(a,/(?:Tipo Contrato|Type of contract)\s*:/i),/.*?(?:Tipo Contrato|Type of contract)\s*:/i);
const contractEndDate=isoDate(dateIn(find(a,/(?:Fecha fin del contrato de suministro|End date of supply contract)\s*:/i)));
const meterLine=find(a,/(?:Alquiler Equipo medida.*N[º°o.]?\s*Contador|Metering Equipment lease.*Meter\s*N[º°o.]?)/i),meterNumber=((meterLine.match(/(?:N[º°o.]?\s*Contador|Meter\s*N[º°o.]?)\s*([A-Z0-9._-]+)/i)||[])[1])||'';
const es=section(a,/(?:T[eé]rmino (?:de )?energ[ií]a(?: variable)?|Variable energy term)/i,[/(?:T[eé]rmino de potencia|Power Term)/i]),periods={},energyPeriods=[];let kwh=0,energyPricesReliable=true;
for(let p=1;p<=6;p++){
const l=prow(es,p);if(!l)continue;
const km=l.match(/([\d.]+,\d{2})\s*kWh/i),consumption=km?num(km[1]):0,ev=euros(l),cost=ev.length?(ev.length>1?ev.at(-2):ev[0]):0;
const pr=[...l.matchAll(/([\d.,]+)\s*€\s*\/\s*kWh/gi)].map(m=>num(m[1]));if(pr.length<4)energyPricesReliable=false;
const price=pr.at(-1)||0;periods[`P${p}`]={consumption,cost,price};
energyPeriods.push({period:p,consumption_kwh:consumption,energy_cost_eur:cost,unit_price_eur_kwh:price||null,toll_price_eur_kwh:pr[0]??null,charges_price_eur_kwh:pr[1]??null,retailer_price_eur_kwh:pr[2]??null});kwh+=consumption;
}
const energy=round2(Object.values(periods).reduce((s,x)=>s+x.cost,0));
const ps=section(a,/(?:T[eé]rmino de potencia|Power Term)/i,[/(?:Excesos? de Potencia|Excesses? of Power)/i,/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i]),expectedPowerPeriods=/^2\.0TD$/i.test(tariff)?2:/^(?:3\.0TD|6\.[1-4]TD)$/i.test(tariff)?6:0,pd=powerDetails(ps,expectedPowerPeriods),power=pd.value;
const powerPriceComponents=powerPriceRows(ps);
let powerPricesReliable=pd.reliable&&powerPriceComponents.length>=pd.entries.length;
const powerPeriods=pd.reliable?pd.entries.map((e,i)=>{
const periodNo=expectedPowerPeriods?i+1:(pd.labels[i]||i+1),pr=powerPriceComponents[i]||[];if(pr.length<4)powerPricesReliable=false;
return {period:periodNo,contracted_kw:e.contractedKw,billed_power_eur:e.amount,unit_price_eur_kw_day:pr.at(-1)??null,toll_price_eur_kw_day:pr[0]??null,charges_price_eur_kw_day:pr[1]??null,retailer_price_eur_kw_day:pr[2]??null};
}):[];
const excessSection=section(a,/(?:Excesos? de Potencia|Excesses? of Power)/i,[/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i]),excess=sectionTotal(excessSection),excessPeriods=excessRows(excessSection);
const reactiveSection=section(a,/(?:Energ[ií]a reactiva|Reactive Energy)/i,[/Compensaci[oó]n Excedente/i,/Regularizaci[oó]n/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i]),reactive=sectionTotal(reactiveSection),reactivePeriods=reactiveRows(reactiveSection);
const mx=maximeters(d.raw?.[1]||[]),maximeterRows=Object.keys(mx).filter(k=>/^P\d$/.test(k)).map(k=>({period:Number(k.slice(1)),maximeter_kw:mx[k],reliable:!!mx._reliable,source:'FENIE · tabla maxímetro'}));
let compensation=lastEuro(find(a,/Compensaci[oó]n Excedente/i));if(compensation>0)compensation=-compensation;
const social=lastEuro(find(a,/(?:Bono social|Rates reduction)/i)),tax=lastEuro(find(a,/(?:Impuesto electricidad|Electricity tax)/i)),rental=lastEuro(find(a,/(?:Alquiler Equipo medida|Metering Equipment lease)/i)),billingFeeLine=find(a,/(?:Cuota Facturaci[oó]n Indexado|Indexed Billing (?:Fee|Charge))/i),billingFee=lastEuro(billingFeeLine),discountLines=a.filter(l=>/^\s*Descuento\b/i.test(l)),discounts=round2(discountLines.reduce((sum,line)=>sum+lastEuro(line),0));
let integratorAdjustment=0;const ii=a.findIndex(l=>/Ajuste por Integrador/i.test(l));if(ii>=0){const v=euros(a.slice(ii,ii+5).join(' ')),neg=v.find(x=>x<0);integratorAdjustment=neg??(v.length===1?v[0]:0)}
const regularizationReactive=lastEuro(find(a,/Regularizaci[oó]n\s+Reactiva/i));
const guaranteeRefundDetail=window.IBTFenieParser?.guaranteeRefundLines?.(a)||{items:[],amountEur:null,status:'not_present'};
const taxLines=taxRows(a),vat=round2(taxLines.filter(x=>x.tax_type==='IVA').reduce((s,x)=>s+x.amount_eur,0)),igic=round2(taxLines.filter(x=>x.tax_type==='IGIC').reduce((s,x)=>s+x.amount_eur,0));
let db='';const rightsRe=/(?:Derechos (?:de )?(?:Verificaci[oó]n|Extensi[oó]n|Acceso|Enganche|Actuaci[oó]n Equipos) Distribuidora|Distributor (?:Verification|Extension|Access|Connection|Equipment Action) Fees)/i,di=a.findIndex(l=>rightsRe.test(l));if(di>=0)for(let i=di;i<Math.min(a.length,di+8);i++){if(i>di&&/^(?:Bono social|Rates reduction|Impuesto electricidad|Electricity tax|Alquiler Equipo|Metering Equipment lease|IVA\b|VAT\b|VAC\b|IGIC\b|TOTAL FACTURA|TOTAL INVOICED)/i.test(a[i]))break;db+=' '+a[i]}const dv=euros(db),distributorCharges=dv.length?Math.max(...dv):0;
const rights=rightsDetail(a,distributorCharges);
const other=round2(social+rental+billingFee+discounts+integratorAdjustment+regularizationReactive+(guaranteeRefundDetail.amountEur??0)),accounted=round2(energy+power+excess+reactive+compensation+other+tax+vat+igic+distributorCharges),diff=round2(total-accounted);
const distributor=afterLabel(find(a,/(?:Empresa Distribuidora|Distribution Company)\b/i),/.*?(?:Empresa Distribuidora|Distribution Company)\s*:?\s*/i);
const adjustments=[];
if(billingFee)adjustments.push({concept:'Cuota Facturación Indexado',amount_eur:billingFee,category:'billing_fee',source_text:billingFeeLine});
if(discounts)adjustments.push({concept:'Descuento FENIE',amount_eur:discounts,category:'discount',source_text:discountLines.join(' | ')});
if(integratorAdjustment)adjustments.push({concept:'Ajuste por Integrador',amount_eur:integratorAdjustment,category:'adjustment'});
if(regularizationReactive)adjustments.push({concept:'Regularización Reactiva',amount_eur:regularizationReactive,category:'reactive_adjustment'});
adjustments.push(...guaranteeRefundDetail.items);

const reactiveApplicable=!/^2\.0TD$/i.test(tariff);
const completeness={
version:COMPLETENESS_VERSION,
invoice_number:status(invoiceNumber),cups:status(cups),billing_period:status(period.start&&period.end),issue_date:status(issueDate),
holder_name:status(holderName),holder_tax_id:status(holderTaxId),supply_address:status(sourceSupplyAddress),access_contract_number:status(accessContract),
contract_number:status(contract),contract_type:status(contractType,!!find(a,/(?:Tipo Contrato|Type of contract)\s*:/i)),contract_end_date:status(contractEndDate),meter_number:status(meterNumber),
tariff:status(tariff),distributor:status(distributor),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPricesReliable?'extracted':'unreliable',
power_periods:pd.reliable?'extracted':'unreliable',power_price_components:powerPricesReliable?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',
excess_detail:excessSection.length?(excessPeriods.length?'extracted':'unreliable'):'not_present',
reactive_detail:reactiveSection.length?(reactivePeriods.length?'extracted':'unreliable'):(reactiveApplicable?'unreliable':'not_applicable'),
compensation:find(a,/Compensaci[oó]n Excedente/i)?'extracted':'not_present',social_bonus:find(a,/(?:Bono social|Rates reduction)/i)?'extracted':'unreliable',
billing_fee:billingFeeLine?'extracted':'not_present',discounts:discountLines.length?'extracted':'not_present',
meter_rental:find(a,/(?:Alquiler Equipo medida|Metering Equipment lease)/i)?'extracted':'unreliable',electricity_tax:find(a,/(?:Impuesto electricidad|Electricity tax)/i)?'extracted':'unreliable',
tax_lines:taxLines.length?'extracted':'unreliable',distributor_rights:rights.status,
integrator_adjustment:find(a,/Ajuste por Integrador/i)?'extracted':'not_present',reactive_regularization:find(a,/Regularizaci[oó]n\s+Reactiva/i)?'extracted':'not_present',
consumption_regularization:find(a,/Regularizaci[oó]n\s+Consumo/i)?'unreliable':'not_present',guarantee_refund:guaranteeRefundDetail.status
};
const assessment=Object.values(completeness).some(v=>v==='unreliable'||v==='needs_review')?'needs_review':'complete';
return {parserVersion:window.IBTFenieParser?.revision||window.IBT_PARSER_VERSION||'FENIE',file:file.name,invoiceNumber,cups,tariff,periodText,period,total,kwh,energy,power,excess,reactive,compensation,social,rental,billingFee,tax,vat,igic,distributorCharges,other,accounted,diff,energyPeriods,powerPeriods,maximeterRows,excessPeriods,reactivePeriods,taxLines,adjustments,distributorRights:rights.items,distributor,retailer:'FENIE ENERGIA',contract,powerReliable:pd.reliable,holderName,holderTaxId,sourceSupplyAddress,accessContract,issueDate,contractType,contractEndDate,meterNumber,readingStatus:reading.status,readingSourceLabel:reading.sourceLabel,completeness,assessment};
}

const FENIE_HISTORY_SHADOW=new Map();
function fenieHistoryFromNormalized(model,file){
 const invoice=model?.invoice||{},billing=invoice.billing||{},parties=model?.parties||{},supply=model?.supply||{},contract=model?.contract||{},energy=model?.energy||{},power=model?.power||{},excess=model?.excess||{},reactive=model?.reactive||{},costs=model?.costs||{},reading=model?.reading||{},validation=model?.validation||{};
 return{
  parserVersion:model?.parser?.revision||model?.parser?.version||'',
  file:file?.name||'',invoiceNumber:invoice.number||'',cups:supply.cups||'',tariff:invoice.tariff||'',periodText:billing.text||'',period:{start:billing.start||'',end:billing.end||'',days:billing.days??null},
  total:Number(costs.totalEur)||0,kwh:Number(energy.totalKwh)||0,energy:Number(energy.totalEur)||0,power:Number(power.totalEur)||0,excess:Number(excess.totalEur)||0,reactive:Number(reactive.totalEur)||0,
  compensation:Number(costs.compensationEur)||0,social:Number(costs.socialBonusEur)||0,rental:Number(costs.meterRentalEur)||0,billingFee:Number(costs.billingFeeEur)||0,tax:Number(costs.electricityTaxEur)||0,vat:Number(costs.vatEur)||0,igic:Number(costs.igicEur)||0,
  distributorCharges:Number(costs.distributorChargesEur)||0,other:Number(costs.otherEur)||0,accounted:Number(costs.accountedEur)||0,diff:Number(costs.differenceEur)||0,
  energyPeriods:Array.isArray(energy.periods)?energy.periods:[],powerPeriods:Array.isArray(power.periods)?power.periods:[],maximeterRows:Array.isArray(power.maximeters)?power.maximeters:[],
  excessPeriods:Array.isArray(excess.periods)?excess.periods:[],reactivePeriods:Array.isArray(reactive.periods)?reactive.periods:[],taxLines:Array.isArray(model?.taxLines)?model.taxLines:[],
  adjustments:Array.isArray(model?.adjustments)?model.adjustments:[],distributorRights:Array.isArray(model?.distributorRights)?model.distributorRights:[],
  distributor:parties.distributor||'',retailer:parties.retailer||'FENIE ENERGIA',contract:contract.number||'',powerReliable:!!power.reliable,
  holderName:parties.holder?.name||'',holderTaxId:parties.holder?.taxId||'',sourceSupplyAddress:supply.address||parties.supplyAddress||'',accessContract:contract.accessNumber||'',
  issueDate:invoice.issueDate||'',contractType:contract.type||'',contractEndDate:contract.endDate||'',meterNumber:contract.meterNumber||'',
  readingStatus:reading.status||'unknown',readingSourceLabel:reading.sourceLabel||'',completeness:validation.completeness||{},assessment:validation.assessment||'needs_review'
 };
}
function fenieParityCanonical(x){
 return{
  invoiceNumber:x?.invoiceNumber||'',cups:x?.cups||'',tariff:x?.tariff||'',periodText:x?.periodText||'',period:x?.period||{},
  total:Number(x?.total)||0,kwh:Number(x?.kwh)||0,energy:Number(x?.energy)||0,power:Number(x?.power)||0,excess:Number(x?.excess)||0,reactive:Number(x?.reactive)||0,
  compensation:Number(x?.compensation)||0,social:Number(x?.social)||0,rental:Number(x?.rental)||0,billingFee:Number(x?.billingFee)||0,tax:Number(x?.tax)||0,vat:Number(x?.vat)||0,igic:Number(x?.igic)||0,
  distributorCharges:Number(x?.distributorCharges)||0,other:Number(x?.other)||0,accounted:Number(x?.accounted)||0,diff:Number(x?.diff)||0,
  energyPeriods:x?.energyPeriods||[],powerPeriods:x?.powerPeriods||[],maximeterRows:x?.maximeterRows||[],excessPeriods:x?.excessPeriods||[],reactivePeriods:x?.reactivePeriods||[],
  taxLines:x?.taxLines||[],adjustments:x?.adjustments||[],distributorRights:x?.distributorRights||[],distributor:x?.distributor||'',retailer:x?.retailer||'',contract:x?.contract||'',
  powerReliable:!!x?.powerReliable,holderName:x?.holderName||'',holderTaxId:x?.holderTaxId||'',sourceSupplyAddress:x?.sourceSupplyAddress||'',accessContract:x?.accessContract||'',
  issueDate:x?.issueDate||'',contractType:x?.contractType||'',contractEndDate:x?.contractEndDate||'',meterNumber:x?.meterNumber||'',
  readingStatus:x?.readingStatus||'unknown',readingSourceLabel:x?.readingSourceLabel||'',completeness:x?.completeness||{},assessment:x?.assessment||''
 };
}
function compareFenieHistoryModels(legacy,portable){
 const a=fenieParityCanonical(legacy),b=fenieParityCanonical(portable),fields=[];
 for(const key of Object.keys(a))if(JSON.stringify(a[key])!==JSON.stringify(b[key]))fields.push(key);
 return{ok:fields.length===0,fields};
}
function recordFenieHistoryShadow(legacy,portable,error=null){
 const key=[legacy?.invoiceNumber||portable?.invoiceNumber||'sin-factura',legacy?.period?.start||portable?.period?.start||'',legacy?.period?.end||portable?.period?.end||''].join('|');
 const comparison=error?{ok:false,fields:['portable_error'],error:String(error?.message||error)}:compareFenieHistoryModels(legacy,portable);
 FENIE_HISTORY_SHADOW.set(key,{invoiceNumber:legacy?.invoiceNumber||portable?.invoiceNumber||'',tariff:legacy?.tariff||portable?.tariff||'',...comparison});
}
function fenieHistoryShadowSummary(){
 const rows=[...FENIE_HISTORY_SHADOW.values()],mismatches=rows.filter(x=>!x.ok),fieldCounts={},tariffCounts={};
 for(const row of mismatches){
  tariffCounts[row.tariff||'sin tarifa']=(tariffCounts[row.tariff||'sin tarifa']||0)+1;
  for(const field of row.fields||[])fieldCounts[field]=(fieldCounts[field]||0)+1;
 }
 const sortedFields=Object.entries(fieldCounts).sort((a,b)=>b[1]-a[1]).map(([field,count])=>({field,count}));
 const sortedTariffs=Object.entries(tariffCounts).sort((a,b)=>b[1]-a[1]).map(([tariff,count])=>({tariff,count}));
 return{checked:rows.length,matched:rows.length-mismatches.length,mismatches:mismatches.length,fields:sortedFields,tariffs:sortedTariffs,details:mismatches.slice(0,12)};
}
function resetFenieHistoryShadow(){FENIE_HISTORY_SHADOW.clear()}
function extractFenie(d,file){
 const legacy=extractFenieLegacy(d,file),parser=window.IBTFenieParser;
 if(!parser?.parseNormalized){recordFenieHistoryShadow(legacy,null,new Error('parseNormalized no disponible'));return legacy}
 try{
  const model=parser.parseNormalized(d,file,{parserVersion:window.IBT_PARSER_VERSION||parser.revision||'FENIE',readingClassifier:window.IBTReadingStatus?.classify,completenessVersion:COMPLETENESS_VERSION});
  const portable=fenieHistoryFromNormalized(model,file),comparison=compareFenieHistoryModels(legacy,portable);
  // A proven monetary correction may supersede the legacy fallback only when
  // every other field retains parity. Invoices with unrelated differences
  // continue using the unchanged legacy protection.
  const regularizations=Array.isArray(model.regularizations)?model.regularizations:[],
    consumptionRegularizations=regularizations.filter(x=>x.category==='consumption_regularization'),
    consumptionDelta=consumptionRegularizations.reduce((sum,x)=>sum+Number(x.amount_eur||0),0),
    allowedDifferences=new Set(['other','accounted','diff','adjustments','completeness','assessment']),
    unrelatedAdjustments=x=>(x.adjustments||[]).filter(v=>!['consumption_regularization','reactive_adjustment'].includes(v.category));
  const signedCorrectionSafe=consumptionRegularizations.length>0
    &&model.validation?.readOk===true&&model.validation?.balanced===true
    &&regularizations.every(x=>x.status==='extracted'&&x.affected_period?.start&&x.affected_period?.end&&['charge','credit','neutral'].includes(x.direction))
    &&comparison.fields.length>0&&comparison.fields.every(field=>allowedDifferences.has(field))
    &&JSON.stringify(unrelatedAdjustments(legacy))===JSON.stringify(unrelatedAdjustments(portable))
    &&Math.abs((portable.other-legacy.other)-consumptionDelta)<=.05
    &&Math.abs((portable.accounted-legacy.accounted)-consumptionDelta)<=.05
    &&Math.abs((legacy.diff-portable.diff)-consumptionDelta)<=.05
    &&Math.abs(portable.diff)<=.05;
  recordFenieHistoryShadow(legacy,portable);
  if(signedCorrectionSafe)comparison.ok=true;
  return comparison.ok?portable:legacy;
 }catch(error){recordFenieHistoryShadow(legacy,null,error);return legacy}
}
function fenieShadowStatus(){
 const host=historyDiagnosticsHost();if(!host)return;
 let el=$('#fenieShadowStatus');if(!el){el=document.createElement('div');el.id='fenieShadowStatus';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.style.cssText='flex-basis:100%;width:100%;min-width:0;padding:7px 10px;margin:0;border-radius:7px;font-size:.68rem;line-height:1.4';host.appendChild(el)}
 const summary=fenieHistoryShadowSummary();
 if(!summary.checked){el.hidden=true;return}
 el.hidden=false;el.className='status '+(summary.mismatches?'review':'ok');
 const fieldText=(summary.fields||[]).slice(0,6).map(x=>x.field+' '+x.count).join(' · ');
 const tariffText=(summary.tariffs||[]).map(x=>x.tariff+' '+x.count).join(' · ');
 el.textContent='FENIE portable: '+summary.matched+'/'+summary.checked+' coinciden · '+summary.mismatches+' diferencias'+(fieldText?' · Campos: '+fieldText:'')+(tariffText?' · Tarifas: '+tariffText:'');
 if(summary.mismatches)el.title=summary.details.map(x=>(x.invoiceNumber||'sin factura')+' ['+(x.tariff||'sin tarifa')+']: '+(x.fields||[]).join(', ')).join('\n');
}

function extractEndesaLegacy(d,file,rowOverride=null){
const formats=window.IBTInvoiceFormats;if(!formats?.parseEndesa)return null;
const row=rowOverride||formats.parseEndesa(d,file,{parserVersion:window.IBT_PARSER_VERSION||'ENDESA',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:Number(value?.consumption)||0,energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const powerEntries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map((key,index)=>({period:Number(key.slice(1)),contracted_kw:Number(contracted[key])||0,billed_power_eur:powerEntries[index]?.amount==null?null:Number(powerEntries[index].amount),unit_price_eur_kw_day:null}));
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'ENDESA · tabla potencia'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=[];if(Number(row.discounts))adjustments.push({concept:'Descuentos',amount_eur:Number(row.discounts),category:'discount'});if(Number(row.otherResidual))adjustments.push({concept:'Otros',amount_eur:Number(row.otherResidual),category:'other'});if(Number(row.adjustments))adjustments.push({concept:'Ajustes de peajes',amount_eur:Number(row.adjustments),category:'adjustment'});if(Number(row.serviceTotal))adjustments.push({concept:'Servicios Endesa',amount_eur:Number(row.serviceTotal),category:'service'});
const reactivePeriods=[];
const reactiveApplicable=!/^2\.0TD$/i.test(tariff),hasMaximeters=!!mx._reliable;
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:'not_present',holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:'not_present',tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:'not_present',power_periods:powerPeriods.length?'extracted':'unreliable',power_price_components:'not_present',maximeters:hasMaximeters?'extracted':reactiveApplicable?'not_present':'not_applicable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':reactiveApplicable?'not_present':'not_applicable',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length?'complete':'needs_review';
return {file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods,taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'Endesa Energía S.A.U.',contract:row.contract||row.contractNumber||'',powerReliable:!!row.powerDetail?.reliable&&Number.isFinite(Number(row.power)),holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment};
}
const ENDESA_HISTORY_SHADOW=new Map();
function endesaHistoryFromNormalized(model,file){return fenieHistoryFromNormalized(model,file)}
function recordEndesaHistoryShadow(legacy,portable,error=null){
 const key=[legacy?.invoiceNumber||portable?.invoiceNumber||'sin-factura',legacy?.period?.start||portable?.period?.start||'',legacy?.period?.end||portable?.period?.end||''].join('|');
 const comparison=error?{ok:false,fields:['portable_error'],error:String(error?.message||error)}:compareFenieHistoryModels(legacy,portable);
 ENDESA_HISTORY_SHADOW.set(key,{invoiceNumber:legacy?.invoiceNumber||portable?.invoiceNumber||'',tariff:legacy?.tariff||portable?.tariff||'',...comparison});
}
function endesaHistoryShadowSummary(){
 const rows=[...ENDESA_HISTORY_SHADOW.values()],mismatches=rows.filter(x=>!x.ok),fieldCounts={},tariffCounts={};
 for(const row of mismatches){
  tariffCounts[row.tariff||'sin tarifa']=(tariffCounts[row.tariff||'sin tarifa']||0)+1;
  for(const field of row.fields||[])fieldCounts[field]=(fieldCounts[field]||0)+1;
 }
 const sortedFields=Object.entries(fieldCounts).sort((a,b)=>b[1]-a[1]).map(([field,count])=>({field,count}));
 const sortedTariffs=Object.entries(tariffCounts).sort((a,b)=>b[1]-a[1]).map(([tariff,count])=>({tariff,count}));
 return{checked:rows.length,matched:rows.length-mismatches.length,mismatches:mismatches.length,fields:sortedFields,tariffs:sortedTariffs,details:mismatches.slice(0,12)};
}
function resetEndesaHistoryShadow(){ENDESA_HISTORY_SHADOW.clear()}
function extractEndesa(d,file){
 const formats=window.IBTInvoiceFormats;
 if(!formats?.parseEndesa)return null;
 const options={parserVersion:window.IBT_PARSER_VERSION||'ENDESA',readingClassifier:window.IBTReadingStatus?.classify,completenessVersion:COMPLETENESS_VERSION};
 const row=formats.parseEndesa(d,file,options),legacy=extractEndesaLegacy(d,file,row);
 if(!legacy||!formats?.normalizeEndesaRow){if(legacy)recordEndesaHistoryShadow(legacy,null,new Error('normalizeEndesaRow no disponible'));return legacy}
 try{
  const model=formats.normalizeEndesaRow(row,options),portable=endesaHistoryFromNormalized(model,file),comparison=compareFenieHistoryModels(legacy,portable);
  recordEndesaHistoryShadow(legacy,portable);
  return comparison.ok?portable:legacy;
 }catch(error){recordEndesaHistoryShadow(legacy,null,error);return legacy}
}
function endesaShadowStatus(){
 const host=historyDiagnosticsHost();if(!host)return;
 let el=$('#endesaShadowStatus');if(!el){el=document.createElement('div');el.id='endesaShadowStatus';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.style.cssText='flex-basis:100%;width:100%;min-width:0;padding:7px 10px;margin:0;border-radius:7px;font-size:.68rem;line-height:1.4';host.appendChild(el)}
 const summary=endesaHistoryShadowSummary();
 if(!summary.checked){el.hidden=true;return}
 el.hidden=false;el.className='status '+(summary.mismatches?'review':'ok');
 const fieldText=(summary.fields||[]).slice(0,6).map(x=>x.field+' '+x.count).join(' · ');
 const tariffText=(summary.tariffs||[]).map(x=>x.tariff+' '+x.count).join(' · ');
 el.textContent='ENDESA portable: '+summary.matched+'/'+summary.checked+' coinciden · '+summary.mismatches+' diferencias'+(fieldText?' · Campos: '+fieldText:'')+(tariffText?' · Tarifas: '+tariffText:'');
 if(summary.mismatches)el.title=summary.details.map(x=>(x.invoiceNumber||'sin factura')+' ['+(x.tariff||'sin tarifa')+']: '+(x.fields||[]).join(', ')).join('\n');
}

function extractIberdrola(d,file){
const parser=window.IBTIberdrolaParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||'IBERDROLA',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'IBERDROLA · tabla maxímetro'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=[];if(Number(row.discounts))adjustments.push({concept:'Descuento sobre consumo',amount_eur:Number(row.discounts),category:'discount'});
const reactiveMeasurements=row.reactivePeriods||{};
const reactivePeriods=Object.entries(reactiveMeasurements)
  .filter(([key,value])=>/^P[1-6]$/.test(key)&&value!=null&&Number.isFinite(Number(value)))
  .map(([key,value])=>({period:Number(key.slice(1)),reactive_kvarh:Number(value),consumption_kvarh:Number(value),amount_eur:0,cos_phi:null,excess_kvarh:null,unit_price_eur_kvarh:null}));
const capacitiveMeasurements=row.capacitivePeriods||{};
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':'not_present',reactive_measurements:reactivePeriods.length?'extracted':'not_present',capacitive_measurements:Object.keys(capacitiveMeasurements).length?'extracted':'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'IBERDROLA CLIENTES, S.A.U.',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment};
}
function extractRepsol(d,file){
const parser=window.IBTRepsolParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||'REPSOL',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:mx._source==='billing_period_registered_power'?'REPSOL · potencia registrada del periodo':'REPSOL · máxima demandada anual'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];if(!adjustments.length&&Number(row.discounts))adjustments.push({concept:'Descuento comercial',amount_eur:Number(row.discounts),category:'discount'});
const reactiveMeasurements=row.reactivePeriods||{};
const reactivePeriods=Object.entries(reactiveMeasurements)
  .filter(([key,value])=>/^P[1-6]$/.test(key)&&value!=null&&Number.isFinite(Number(value)))
  .map(([key,value])=>({period:Number(key.slice(1)),reactive_kvarh:Number(value),consumption_kvarh:Number(value),amount_eur:0,cos_phi:null,excess_kvarh:null,unit_price_eur_kvarh:null}));
const excessPeriods=(row.excessDetail?.entries||[]).map(entry=>({period:Number(entry.period),excess_kw:Number(entry.excessKw),unit_price:Number(entry.price)*Number(entry.days),unit_price_eur_kw_day:Number(entry.price),days:Number(entry.days),amount_eur:Number(entry.amount)}));
const capacitiveMeasurements=row.capacitivePeriods||{};
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':'not_present',reactive_measurements:reactivePeriods.length?'extracted':'not_present',capacitive_measurements:Object.keys(capacitiveMeasurements).length?'extracted':'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods,reactivePeriods,taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'Repsol Comercializadora de Electricidad y Gas, S.L.U.',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment,...(row.sourceVariant==='legacy-30td'?{parserVersion:row.parserRevision}: {})};
}
function extractNaturgy(d,file){
const parser=window.IBTNaturgyParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||'NATURGY',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'NATURGY · maxímetro'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];if(!adjustments.length&&Number(row.discounts))adjustments.push({concept:'Descuento comercial',amount_eur:Number(row.discounts),category:'discount'});
const reactiveMeasurements=row.reactivePeriods||{};
const reactivePeriods=Object.entries(reactiveMeasurements)
  .filter(([key,value])=>/^P[1-6]$/.test(key)&&value!=null&&Number.isFinite(Number(value)))
  .map(([key,value])=>({period:Number(key.slice(1)),reactive_kvarh:Number(value),consumption_kvarh:Number(value),amount_eur:0,cos_phi:null,excess_kvarh:null,unit_price_eur_kvarh:null}));
const capacitiveMeasurements=row.capacitivePeriods||{};
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':'not_present',reactive_measurements:reactivePeriods.length?'extracted':'not_present',capacitive_measurements:Object.keys(capacitiveMeasurements).length?'extracted':'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'Naturgy Clientes, S.A.U.',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment};
}

function extractSomEnergia(d,file){
const parser=window.IBTSomEnergiaParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||parser.revision||'SOM_ENERGIA',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.dailyPrice==null?null:Number(entry.dailyPrice)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'SOM ENERGIA · maxímetro'}));
const taxLines=Array.isArray(row.taxLines)?row.taxLines.map(item=>({...item})):[];
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];
const compensationPeriods=Object.entries(row.compensationPeriods||{}).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({
  period:Number(key.slice(1)),
  exported_kwh:value?.excessKwh==null?null:Number(value.excessKwh),
  unit_price_eur_kwh:value?.price==null?null:Number(value.price),
  amount_eur:value?.amount==null?null:Number(value.amount),
  vat_rate_pct:value?.vatRatePct==null?null:Number(value.vatRatePct)
}));
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null&&item.billed_power_eur!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:'not_present',excess_detail:'not_present',reactive_detail:'not_present',reactive_measurements:'not_present',capacitive_measurements:'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:Number(row.integratorAdjustment)?'extracted':'not_present',reactive_regularization:'not_present'};
const complete=!!row.readOk&&!!row.validation?.economicBalance&&energyPeriods.length>0&&energyPriceComplete&&powerPeriods.length>0&&powerPriceComplete;
const assessment=complete?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'Som Energia, SCCL',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',parserVersion:row.parserRevision||row.parserVersion||parser.revision||'SOM_ENERGIA',compensationPeriods,exportedKwh:row.exportedKwh==null?null:Number(row.exportedKwh),completeness,assessment};
}

function extractSampol(d,file){
const parser=window.IBTSampolParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||'SAMPOL',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported||!row.readOk||!row.balanced)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'SAMPOL · maxímetro'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto sobre la electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length===3&&powerPeriods.length===2&&energyPriceComplete&&powerPriceComplete?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'SAMPOL ENERGIA',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment};
}
function extractUenergia(d,file){
const parser=window.IBTUenergiaParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||'UENERGIA',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{},mx=row.maximeters||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const maximeterRows=Object.keys(mx).filter(key=>/^P[1-6]$/.test(key)).map(key=>({period:Number(key.slice(1)),maximeter_kw:Number(mx[key])||0,reliable:!!mx._reliable,source:'U Energía · POTENCIA / maxímetro'}));
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto sobre la electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});if(Number(row.igic))taxLines.push({tax_type:'IGIC',label:'IGIC',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.igic)});
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:mx._reliable?'extracted':'unreliable',excess_detail:Number(row.excess)?'extracted':'not_present',reactive_detail:Number(row.reactive)?'extracted':'not_present',compensation:Number(row.compensation)?'extracted':'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:Number(row.excess)||0,reactive:Number(row.reactive)||0,compensation:Number(row.compensation)||0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:Number(row.igic)||0,distributorCharges:Number(row.distributorCharges)||0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'ELECTRICA SOLLERENSE SAU',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',completeness,assessment};
}
function extractSea(d,file){
const parser=window.IBTSeaParser;if(!parser?.parse)return null;
const row=parser.parse(d,file,{parserVersion:window.IBT_PARSER_VERSION||parser.revision||'SEA',readingClassifier:window.IBTReadingStatus?.classify});if(!row||row.unsupported)return null;
const periodText=norm(row.period),period=parsePeriod(periodText),tariff=norm(row.tariff),periods=row.periods||{},contracted=row.contracted||{};
const energyPeriods=Object.entries(periods).filter(([key])=>/^P[1-6]$/.test(key)).map(([key,value])=>({period:Number(key.slice(1)),consumption_kwh:value?.consumption==null?null:Number(value.consumption),energy_cost_eur:value?.cost==null?null:Number(value.cost),unit_price_eur_kwh:value?.price==null?null:Number(value.price)}));
const entries=row.powerDetail?.entries||[],powerKeys=Object.keys(contracted).filter(key=>/^P[1-6]$/.test(key)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
const powerPeriods=powerKeys.map(key=>{const periodNo=Number(key.slice(1)),entry=entries.find(item=>Number(item?.period)===periodNo)||entries[periodNo-1];return{period:periodNo,contracted_kw:Number(contracted[key])||0,billed_power_eur:entry?.amount==null?null:Number(entry.amount),unit_price_eur_kw_day:entry?.price==null?null:Number(entry.price)};});
const taxLines=[];if(Number(row.tax))taxLines.push({tax_type:'ELECTRICITY_TAX',label:'Impuesto electricidad',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.tax)});if(Number(row.vat))taxLines.push({tax_type:'IVA',label:'IVA',rate_pct:null,taxable_base_eur:null,amount_eur:Number(row.vat)});
const adjustments=Array.isArray(row.adjustments)?row.adjustments.map(item=>({...item})):[];
const energyPriceComplete=energyPeriods.length>0&&energyPeriods.every(item=>item.consumption_kwh===0||item.unit_price_eur_kwh!=null),powerPriceComplete=powerPeriods.length>0&&powerPeriods.every(item=>item.unit_price_eur_kw_day!=null);
const completeness={version:COMPLETENESS_VERSION,invoice_number:status(row.invoiceNumber),cups:status(row.cups),billing_period:status(period.start&&period.end),issue_date:status(row.issueDate,false),holder_name:status(row.company),holder_tax_id:status(row.taxId,false),supply_address:status(row.supplyAddress),access_contract_number:status(row.accessContract,false),contract_number:status(row.contract,false),contract_type:status(row.contractType,false),contract_end_date:status(row.renewalDate,false),meter_number:status(row.meterNumber,false),tariff:status(tariff),distributor:status(row.distributor,false),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPriceComplete?'extracted':'unreliable',power_periods:row.powerDetail?.reliable&&powerPeriods.length?'extracted':'unreliable',power_price_components:powerPriceComplete?'extracted':'unreliable',maximeters:'unreliable',excess_detail:'not_present',reactive_detail:'not_present',compensation:'not_present',social_bonus:Number(row.social)?'extracted':'not_present',meter_rental:Number(row.rental)?'extracted':'not_present',electricity_tax:Number(row.tax)?'extracted':'not_present',tax_lines:taxLines.length?'extracted':'not_present',distributor_rights:'not_present',integrator_adjustment:'not_present',reactive_regularization:'not_present'};
const assessment=row.readOk&&energyPeriods.length&&powerPeriods.length&&energyPriceComplete&&powerPriceComplete?'complete':'needs_review';
return{file:file.name,invoiceNumber:row.invoiceNumber,cups:row.cups,tariff,periodText,period,total:Number(row.total)||0,kwh:Number(row.kwh)||0,energy:Number(row.energy)||0,power:Number(row.power)||0,excess:0,reactive:0,compensation:0,social:Number(row.social)||0,rental:Number(row.rental)||0,tax:Number(row.tax)||0,vat:Number(row.vat)||0,igic:0,distributorCharges:0,other:Number(row.other)||0,accounted:Number(row.accounted)||0,diff:Number(row.diff)||0,energyPeriods,powerPeriods,maximeterRows:[],excessPeriods:[],reactivePeriods:[],taxLines,adjustments,distributorRights:[],distributor:row.distributor||'',retailer:row.retailer||'Servicios Energéticos Avanzados, S.L.',contract:row.contract||row.contractNumber||'',powerReliable:!!row.readOk&&!!row.powerDetail?.reliable,holderName:row.company||'',holderTaxId:row.taxId||'',sourceSupplyAddress:row.supplyAddress||'',accessContract:row.accessContract||'',issueDate:row.issueDate||'',contractType:row.contractType||'',contractEndDate:row.renewalDate||'',meterNumber:row.meterNumber||'',readingStatus:row.readingStatus||'unknown',readingSourceLabel:row.readingSourceLabel||'',parserVersion:row.parserRevision||row.parserVersion||parser.revision||'SEA',completeness,assessment};
}

function isSampolHistory(d){return /SAMPOL\s+INGENIER[IÍ]A\s+Y\s+OBRAS\s*,?\s*S\.?\s*A\.?/i.test(d?.text||'')}
function extractHistory(d,file){if(isSampolHistory(d))return extractSampol(d,file);const uenergia=window.IBTUenergiaParser;if(uenergia?.detect?.(d))return extractUenergia(d,file);const iberdrola=window.IBTIberdrolaParser;if(iberdrola?.detect?.(d))return extractIberdrola(d,file);const repsol=window.IBTRepsolParser;if(repsol?.detect?.(d))return extractRepsol(d,file);const naturgy=window.IBTNaturgyParser;if(naturgy?.detect?.(d))return extractNaturgy(d,file);const sea=window.IBTSeaParser;if(sea?.detect?.(d))return extractSea(d,file);const som=window.IBTSomEnergiaParser;if(som?.detect?.(d))return extractSomEnergia(d,file);const fenie=window.IBTFenieParser;if(fenie?.detect?.(d))return extractFenie(d,file);const formats=window.IBTInvoiceFormats,format=formats?.detect?.(d.text);if(format==='endesa')return extractEndesa(d,file);return null;}
async function waitForMainRow(file,parsed){
 for(let i=0;i<600;i++){
  const result=window.IBTAnalysisRuntime?.historySnapshot?.(file,parsed);
  if(result)return result;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 return null;
}
const HISTORY_SKIP_LABELS={no_internal_session:'sin sesión interna',fenie_ocr_failed:'OCR FENIE fallido',cups_missing:'CUPS ausente',invoice_number_missing:'nº factura ausente',billing_period_missing:'periodo ausente',power_detail_unreliable:'detalle potencia no fiable',main_parser_not_found:'fila principal no localizada',crosscheck_failed:'no coincide con parser principal',existing_invoice_differs:'diferencias con el histórico que requieren revisión',cups_not_assigned_to_account:'CUPS no autorizado para esta cuenta',client_session_required:'sesión de cliente no autorizada',holder_identity_mismatch:'identidad del titular distinta de la ficha',required_fields_missing:'faltan datos esenciales',invalid_validation:'validación inválida',invalid_invoice_identity:'identificación de factura inválida',invalid_billing_values:'periodo o valores inválidos',economic_validation_failed:'importes no coherentes',invalid_detail:'detalle por periodos inválido',period_details_missing:'faltan periodos de consumo',energy_periods_mismatch:'consumo por periodos no cuadra',possible_refacturation_ambiguous:'posible rectificativa: revisión necesaria'};
function skipSummary(reasons){
const entries=Object.entries(reasons||{}).filter(([,count])=>count>0);
return entries.length?' · '+entries.map(([reason,count])=>`${HISTORY_SKIP_LABELS[reason]||reason}: ${count}`).join(' · '):'';
}
// Keep the full diagnostics available on demand, not in the default upload view.
function historyUploadPanel(){
 let panel=$('#historyUploadDetails');
 if(!panel){const host=$('#dropZone');if(!host)return null;
  panel=document.createElement('details');panel.id='historyUploadDetails';panel.hidden=true;
  const toggle=document.createElement('summary');toggle.id='historyUploadToggle';toggle.title='Ver detalle del guardado';
  panel.appendChild(toggle);host.appendChild(panel);
 }
 return panel;
}
function historyDiagnosticsHost(){
 const panel=historyUploadPanel();if(!panel)return null;
 let host=$('#historyUploadDiagnostics');
 if(!host){host=document.createElement('div');host.id='historyUploadDiagnostics';panel.appendChild(host)}
 return host;
}
function historyStatus(text,type='ok',state={saved:0,pending:false}){
 const panel=historyUploadPanel();if(!panel)return;
 let el=$('#historyUploadStatus');
 if(!el){const host=$('#historyUploadToggle');el=document.createElement('span');el.id='historyUploadStatus';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.setAttribute('aria-atomic','true');host.appendChild(el)}
 const host=historyDiagnosticsHost();let diagnostic=$('#historyUploadTechnicalStatus');
 if(!diagnostic){diagnostic=document.createElement('div');diagnostic.id='historyUploadTechnicalStatus';host.appendChild(diagnostic)}
 diagnostic.textContent=text;
 const saved=Number.isSafeInteger(state.saved)&&state.saved>=0?state.saved:0;
 text=state.pending?'Guardando\u2026':`${saved} ${saved===1?'guardada':'guardadas'}`;
 panel.hidden=false;panel.dataset.saved=String(saved);panel.dataset.pending=String(!!state.pending);
 el.hidden=false;el.style.display='';el.textContent=text;el.className=`status ${type==='ok'?'ok':'review'}`;
}
function clearHistoryUploadUi(){
 resetFenieHistoryShadow();resetEndesaHistoryShadow();
 const panel=$('#historyUploadDetails');if(panel){panel.open=false;panel.hidden=true;panel.dataset.saved='0';panel.dataset.pending='false'}
 const technical=$('#historyUploadTechnicalStatus');if(technical)technical.textContent='';
 const bulk=$('#bulkUploadDiagnostics');if(bulk)bulk.remove();
 for(const selector of ['#historyUploadStatus','#historyReviewDetails','#historyWriteDetails','#fenieShadowStatus','#endesaShadowStatus']){
  const el=$(selector);if(!el)continue;el.textContent='';el.hidden=true;if(selector==='#historyUploadStatus')el.style.display='none';
 }
}
function historyReviewDetails(items){
 const host=historyDiagnosticsHost();if(!host)return;
 let box=$('#historyReviewDetails');
 if(!box){box=document.createElement('div');box.id='historyReviewDetails';box.style.cssText='flex-basis:100%;width:100%;min-width:0;margin:0;padding:8px 10px;border-radius:7px;background:#fff8e8;color:#7a4c00;font-size:.68rem;line-height:1.45';host.appendChild(box)}
 box.replaceChildren();
 if(!items?.length){box.hidden=true;return}
 box.hidden=false;
 const title=document.createElement('strong');title.textContent=`Detalle a revisar (${items.length})`;box.appendChild(title);
 const list=document.createElement('div');list.style.marginTop='4px';
 for(const item of items){
  const row=document.createElement('div');
  row.textContent=`Factura ${item.invoiceNumber||'sin número'} · ${item.reasons?.length?item.reasons.join(' · '):'Completitud histórica: revisar'}`;
  list.appendChild(row);
 }
 box.appendChild(list);
}
// Only database-confirmed modes count as writes. Unknown responses are never successes.
function historyWriteOutcome(result){
 if(!result?.ok)return {kind:'omitted',label:'No guardada',reason:String(result?.reason||'sin_confirmacion')};
 switch(result.mode){
  case 'inserted':return {kind:'inserted',label:'Nueva: guardada'};
  case 'inserted_refacturation':return {kind:'inserted',label:'Nueva rectificativa: guardada'};
  case 'existing_refreshed':return {kind:'updated',label:'Existente: actualizada'};
  case 'existing_unchanged':return {kind:'duplicate',label:'Factura principal existente: sin cambios'};
  case 'superseded_input_ignored':return {kind:'duplicate',label:'Factura principal sustituida: ignorada'};
  default:return {kind:'unconfirmed',label:'Respuesta no reconocida: verificar',reason:String(result.mode||'sin_modo')};
 }
}
function historyWriteDetails(items){
 const host=historyDiagnosticsHost();if(!host)return;
 let box=$('#historyWriteDetails');
 if(!box){box=document.createElement('div');box.id='historyWriteDetails';box.setAttribute('role','status');box.style.cssText='flex-basis:100%;width:100%;min-width:0;margin:0;padding:8px 10px;border-radius:7px;background:#eef6f5;color:#16524e;font-size:.72rem;line-height:1.55';host.appendChild(box)}
 box.replaceChildren();box.hidden=!items?.length;
 if(!items?.length)return;
 const title=document.createElement('strong');title.textContent='Resultado de la escritura principal por factura (respuesta de base de datos)';box.appendChild(title);const note=document.createElement('div');note.textContent='Aviso: las rutinas posteriores de enriquecimiento de completitud y lectura pueden escribir datos auxiliares. Sus cambios no están cuantificados por este indicador.';note.style.marginTop='4px';box.appendChild(note);
 const list=document.createElement('div');list.style.marginTop='5px';
 for(const item of items){
  const row=document.createElement('div');
  row.textContent=`${item.file} · ${item.label}${item.reason?' ('+item.reason+')':''}`;
  list.appendChild(row);
 }
 box.appendChild(list);
}
async function persistOne(file,simulator=null){
const profile=window.ibtCurrentProfile,supabase=window.ibtSupabase;
if(!supabase||!['admin','staff','client'].includes(profile?.role))return {skipped:true,reason:'no_internal_session'};
if(simulator&&!simulator.current())return {skipped:true,reason:'simulator_context_changed'};
const source=await readPdf(file),uenergia=window.IBTUenergiaParser,iberdrola=window.IBTIberdrolaParser,repsol=window.IBTRepsolParser,naturgy=window.IBTNaturgyParser,sea=window.IBTSeaParser,som=window.IBTSomEnergiaParser,fallback=window.IBTFenieOcrFallback;let prepared;if(simulator||isSampolHistory(source)||uenergia?.detect?.(source))prepared={data:source,attempted:false,error:null};else prepared=(iberdrola?.detect?.(source)||repsol?.detect?.(source)||naturgy?.detect?.(source)||sea?.detect?.(source)||som?.detect?.(source))?{data:source,attempted:false,error:null}:fallback?.prepare?await fallback.prepare(file,source,pdfjsLib):{data:source,attempted:false,error:null};
if(prepared.error)return {skipped:true,reason:'fenie_ocr_failed'};
const x=extractHistory(prepared.data,file);
if(!x?.cups)return {skipped:true,reason:'cups_missing'};
if(!x.invoiceNumber||/^Por identificar$/i.test(x.invoiceNumber))return {skipped:true,reason:'invoice_number_missing'};
if(!x.period.start||!x.period.end)return {skipped:true,reason:'billing_period_missing'};
if(!x.powerReliable)return {skipped:true,reason:'power_detail_unreliable'};
const ui=simulator?simulator.proof(file,x):await waitForMainRow(file,x);if(!ui)return {skipped:true,reason:'main_parser_not_found'};
const hasRequiredAmounts=['kwh','energy','power','total'].every(field=>typeof ui[field]==='number'&&Number.isFinite(ui[field]));
const validated=ui.matched===true&&ui.readOk===true&&ui.balanced===true&&!ui.blocked&&hasRequiredAmounts&&same(ui.kwh,x.kwh,.02)&&same(ui.energy,x.energy)&&same(ui.power,x.power)&&same(ui.excess,x.excess)&&same(ui.reactive,x.reactive)&&same(ui.total,x.total);
if(!validated)return {skipped:true,reason:'crosscheck_failed'};
const payload={validated:true,cups:x.cups,invoice_number:x.invoiceNumber,billing_start:x.period.start,billing_end:x.period.end,issue_date:x.issueDate,billing_days:x.period.days,tariff:x.tariff,retailer:x.retailer,distributor:x.distributor,
source_holder_name:x.holderName,source_holder_tax_id:x.holderTaxId,source_supply_address:x.sourceSupplyAddress,access_contract_number:x.accessContract,contract_number:x.contract,contract_type:x.contractType,contract_end_date:x.contractEndDate,meter_number:x.meterNumber,reading_status:x.readingStatus,reading_source_label:x.readingSourceLabel,
consumption_kwh:x.kwh,energy_cost_eur:x.energy,power_cost_eur:x.power,excess_cost_eur:x.excess,reactive_cost_eur:x.reactive,compensation_eur:x.compensation,social_bonus_eur:x.social,meter_rental_eur:x.rental,distributor_charges_eur:x.distributorCharges,electricity_tax_eur:x.tax,vat_eur:x.vat,igic_eur:x.igic,other_cost_eur:x.other,total_eur:x.total,accounted_eur:x.accounted,difference_eur:x.diff,average_total_eur_kwh:x.kwh?x.total/x.kwh:null,
parser_version:x.parserVersion||window.IBT_PARSER_VERSION||'FENIE',validation_message:'Validado contra parser principal antes de guardar histórico',completeness_assessment_status:x.assessment,source_completeness:x.completeness,
energy_periods:x.energyPeriods,power_periods:x.powerPeriods,maximeters:x.maximeterRows,excess_periods:x.excessPeriods,reactive_periods:x.reactivePeriods,tax_lines:x.taxLines,distributor_rights:x.distributorRights,adjustments:x.adjustments};
if(Array.isArray(x.compensationPeriods)){payload.compensation_periods=x.compensationPeriods;payload.exported_kwh=x.exportedKwh}
let confirmedSupplyId=null;
async function archiveAfterPersistence(result) {
  // Only an accepted write can own an original. Selecting a different
  // supply after submission does not revoke that confirmed association.
  if (!result?.ok || !['inserted','inserted_refacturation','existing_refreshed','existing_unchanged'].includes(String(result.mode || '').toLowerCase())) return result;
  if(simulator&&!simulator.sessionCurrent())return {...result,documentArchive:{status:'pending'}};
  const docs = window.IBTInvoiceDocuments;
  if (!docs?.archive) return {...result,documentArchive:{status:'error',reason:'Módulo de archivo no disponible'}};
  const documentArchive = simulator
    ? await docs.archive(file, x, result, {stillAuthorized:simulator.sessionCurrent,actor:profile.id,supplyId:confirmedSupplyId})
    : await docs.archive(file, x, result);
  return {...result, documentArchive};
}
if(profile.role==='client'){
  const {data:clientData,error:clientError}=await supabase.rpc('submit_client_energy_invoice_v1',{p_payload:payload});
  if(clientError)throw clientError;
  return archiveAfterPersistence({...(clientData||{ok:false,reason:'save_without_result'}),completeness:clientData?.ok?x.assessment:null,historyReview:clientData?.ok&&x.assessment==='needs_review'?{invoiceNumber:x.invoiceNumber,reasons:reviewReasons(x.completeness)}:null});
 }
 if(simulator){
   if(!simulator.current())return {skipped:true,reason:'simulator_context_changed'};
   const canonical=cupsKey(x.cups);
   if(!/^ES[A-Z0-9]{18}$/.test(canonical))return {skipped:true,reason:'invalid_invoice_identity'};
   const {data:matches,error:lookupError}=await supabase.from('supplies').select('id,cups_key').like('cups_key',canonical+'%').limit(3);
   if(lookupError)throw lookupError;
   if(!Array.isArray(matches)||matches.length!==1||cupsKey(matches[0].cups_key)!==canonical||
      (simulator.supplyId&&matches[0].id!==simulator.supplyId))return {skipped:true,reason:'simulator_supply_not_found'};
   if(!simulator.current())return {skipped:true,reason:'simulator_context_changed'};
   confirmedSupplyId=matches[0].id;
   if(!confirmedSupplyId)return {skipped:true,reason:'simulator_supply_not_found'};
 }
 // A disappearing CUPS must not create a new customer from the simulator.
 // The existing server helper needs a holder name only for provisional creation.
 const {data,error}=await (simulator
   ?supabase.rpc('upsert_xtra_energy_history_v3',{p_payload:{...payload,source_holder_name:null}})
   :supabase.rpc('upsert_xtra_energy_history_v3',{p_payload:payload}));if(error)throw error;
let result=data||{ok:false};
if(result?.ok&&(!simulator||simulator.current())){
  try{
    const {data:completenessData,error:completenessError}=await supabase.rpc('enrich_xtra_invoice_completeness',{p_payload:payload});
    if(completenessError)console.warn('Completitud XTRA:',file.name,completenessError);
    else if(completenessData?.ok===false)console.warn('Completitud XTRA:',file.name,completenessData);
    else if(completenessData?.ok)result={...result,completeness:completenessData.completeness};
  }catch(completenessError){console.warn('Completitud XTRA:',file.name,completenessError)}
  if(!simulator||simulator.current())try{
    const {data:readingData,error:readingError}=await supabase.rpc('enrich_xtra_invoice_reading_status',{p_payload:{validated:true,cups:x.cups,invoice_number:x.invoiceNumber,billing_start:x.period.start,billing_end:x.period.end,consumption_kwh:x.kwh,total_eur:x.total,reading_status:x.readingStatus,reading_source_label:x.readingSourceLabel}});
    if(readingError)console.warn('Calidad lectura XTRA:',file.name,readingError);
    else if(readingData?.ok===false)console.warn('Calidad lectura XTRA:',file.name,readingData);
  }catch(readingError){console.warn('Calidad lectura XTRA:',file.name,readingError)}
}
return archiveAfterPersistence({...result,historyReview:x.assessment==='needs_review'?{invoiceNumber:x.invoiceNumber,reasons:reviewReasons(x.completeness)}:null});
}
async function renderSummary(){
const supabase=window.ibtSupabase,profile=window.ibtCurrentProfile,view=$('#historicoView');
if(!view||!supabase||!['admin','staff'].includes(profile?.role))return;
if(view.querySelector('#historyApp')){window.IBTHistoryUI?.reload?.();return;}
const {count,error}=await supabase.from('invoices').select('id',{count:'exact',head:true});if(error)return;if(view.querySelector('#historyApp'))return;
view.innerHTML=`<section class="card placeholder-view"><div class="upload-icon">◷</div><h2>Histórico energético · ${PILOT}</h2><p>Conserva el histórico energético estructurado y permite archivar los PDF originales de facturas validadas en un almacenamiento privado.</p><strong style="font-size:2rem">${count||0}</strong><small>periodos históricos guardados</small><span id="historySyncStatus" class="status ok">Sincronización preparada</span></section>`;
}
let queue=Promise.resolve();
function enqueue(files){
 const list=[...files].filter(f=>f.name?.toLowerCase().endsWith('.pdf'));if(!list.length)return;
 let confirmedWrites=0;
 queue=queue.then(async()=>{
  const panel=historyUploadPanel();if(panel)panel.open=false;
  const bulk=$('#bulkUploadDiagnostics');if(bulk)bulk.remove();
  let saved=0,inserted=0,updated=0,duplicates=0,skipped=0,failed=0,unconfirmed=0,done=0,complete=0,review=0,documentStored=0,documentExisting=0,documentFailed=0,skipReasons={},reviewItems=[],writeItems=[];
  resetFenieHistoryShadow();resetEndesaHistoryShadow();fenieShadowStatus();endesaShadowStatus();
  historyReviewDetails([]);historyWriteDetails([]);
  const summary=()=>`Histórico: ${done}/${list.length} · ${inserted} nuevas · ${updated} actualizadas · ${duplicates} facturas existentes/ignoradas · ${skipped} no guardadas${skipped?skipSummary(skipReasons):''} · ${unconfirmed} sin confirmar · ${failed} errores · ${review} a revisar · PDF: ${documentStored} archivados, ${documentExisting} existentes, ${documentFailed} sin archivar`;
  historyStatus('Histórico: 0/'+list.length+' · validando y guardando…','review',{saved:0,pending:true});
  for(const file of list){
   try{
    const r=await persistOne(file),outcome=historyWriteOutcome(r);
    const doc=r?.documentArchive;
    if(doc?.status==='error'){documentFailed++;outcome.label+=' · PDF no archivado';outcome.reason=[outcome.reason,doc.reason].filter(Boolean).join(' · ')}
    else if(doc?.status==='stored'){documentStored++;outcome.label+=' · PDF privado archivado'}
    else if(doc?.status==='existing'){documentExisting++;outcome.label+=' · PDF ya archivado'}
    writeItems.push({file:file.name,...outcome,documentArchive:doc});
    if(outcome.kind==='inserted'||outcome.kind==='updated'){
     saved++;confirmedWrites=saved;if(outcome.kind==='inserted')inserted++;else updated++;
     if(r.completeness==='complete')complete++;
     else if(r.completeness==='needs_review'){review++;if(r.historyReview)reviewItems.push(r.historyReview)}
    }else if(outcome.kind==='duplicate')duplicates++;
    else if(outcome.kind==='unconfirmed'){unconfirmed++;console.warn('Histórico: modo de persistencia no reconocido',r?.mode)}
    else{skipped++;const reason=outcome.reason;skipReasons[reason]=(skipReasons[reason]||0)+1}
   }catch(e){failed++;writeItems.push({file:file.name,kind:'error',label:'Error al guardar',reason:String(e?.message||'error_desconocido')});console.warn('Histórico XTRA:',file.name,e)}
   done++;historyStatus(summary(),'review',{saved,pending:true});
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  await renderSummary();
  historyStatus(summary().replace(' · ',' · ✓ ')+' · '+complete+' completas',failed||skipped||unconfirmed||review||documentFailed?'review':'ok',{saved,pending:false});
  historyWriteDetails(writeItems);historyReviewDetails(reviewItems);
  fenieShadowStatus();endesaShadowStatus();
  window.dispatchEvent(new CustomEvent('xtra-history-updated',{detail:{saved,inserted,updated,duplicates,skipped,unconfirmed,failed,complete,review,documentStored,documentExisting,documentFailed,reviewItems,writeItems,fenieShadow:fenieHistoryShadowSummary(),endesaShadow:endesaHistoryShadowSummary()}}));
  if(saved>0)window.dispatchEvent(new CustomEvent('ibt-central-data-changed',{detail:{action:'history_ingest',saved,inserted,updated}}));
 }).catch(e=>{console.warn('Cola histórico XTRA',e);historyStatus('No se ha completado el guardado del histórico. Revisa la conexión.','review',{saved:confirmedWrites,pending:false})});
}
// Simulator submissions use the same validated write path while leaving the
// general uploader's queue counters and analysis rows untouched.
const simulatorIdentity=()=>JSON.stringify([window.ibtCurrentProfile?.id,window.ibtCurrentProfile?.role,window.ibtCurrentProfile?.active!==false]);
let simulatorSessionEpoch=0,lastSimulatorIdentity=simulatorIdentity();
window.addEventListener('ibt-auth-session-ended',()=>{simulatorSessionEpoch++;});
window.addEventListener('ibt-role-changed',()=>{
 const next=simulatorIdentity();
 if(next!==lastSimulatorIdentity){lastSimulatorIdentity=next;simulatorSessionEpoch++;}
});
function ingestSimulator(files,rows,{stillCurrent=()=>true,supplyId=null}={}){
 const profile=window.ibtCurrentProfile,db=window.ibtSupabase,actor=profile?.id,role=profile?.role,epoch=simulatorSessionEpoch;
 const sessionCurrent=()=>!!actor&&!!db&&window.ibtSupabase===db&&epoch===simulatorSessionEpoch&&
   window.ibtCurrentProfile?.id===actor&&window.ibtCurrentProfile.role===role&&
   window.ibtCurrentProfile.active!==false&&['admin','staff'].includes(role);
 const current=()=>sessionCurrent()&&stillCurrent();
 const items=[...files];
 const omit=reason=>items.map(()=>({kind:'omitted',reason}));
 if(!current())return Promise.resolve(omit('no_internal_session'));
 const proof=window.IBTInvoiceReader?.historyProof?.(items,rows);
 if(!proof)return Promise.resolve(omit('main_parser_not_found'));
 const work=queue.then(async()=>{
   const outcomes=[];
   let inserted=0,updated=0;
   for(const file of items){
     if(!current()){outcomes.push({kind:'omitted',reason:'simulator_context_changed'});continue;}
     try{
       const result=await persistOne(file,{current,sessionCurrent,proof,supplyId});
       const outcome=historyWriteOutcome(result);
       if(outcome.kind==='inserted')inserted++;
       if(outcome.kind==='updated')updated++;
       outcomes.push({kind:outcome.kind,mode:result?.mode,reason:outcome.reason,archive:result?.documentArchive?.status});
     }catch{
       outcomes.push({kind:'error'});
     }
   }
   const saved=inserted+updated;
   if(saved&&sessionCurrent()){
     const detail={saved,inserted,updated,source:'simulator'};
     window.dispatchEvent(new CustomEvent('xtra-history-updated',{detail}));
     window.dispatchEvent(new CustomEvent('ibt-central-data-changed',{detail:{...detail,action:'history_ingest'}}));
   }
   return outcomes;
 });
 queue=work.catch(()=>{});
 return work;
}
const input=$('#fileInput');if(input)input.addEventListener('change',e=>enqueue(e.target.files),{capture:true});
const dz=$('#dropZone');if(dz)dz.addEventListener('drop',e=>enqueue(e.dataTransfer?.files||[]),{capture:true});
const clearData=$('#clearData');if(clearData)clearData.addEventListener('click',clearHistoryUploadUi,{capture:true});
window.addEventListener('ibt-role-changed',()=>setTimeout(renderSummary,0));
window.addEventListener('DOMContentLoaded',()=>setTimeout(renderSummary,0));
window.XtraHistory={refresh:renderSummary,ingestSimulator,mode:'structured-history-only',completenessVersion:COMPLETENESS_VERSION,fenieShadowSummary:fenieHistoryShadowSummary,endesaShadowSummary:endesaHistoryShadowSummary};

