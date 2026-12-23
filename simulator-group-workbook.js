/* Internal group workbook: validated historical inputs, private fixed tariff snapshots,
   editable annual quantities/fees, native Excel formulas. No persistence or account data. */
(function(root){
'use strict';
const common=typeof module==='object'&&module.exports;
const core=()=>common?require('./simulator-core.js'):root.EBTSimulatorCore;
const adapter=()=>common?require('./simulator-invoice-adapter.js'):root.EBTSimulatorInvoiceAdapter;
const catalog=()=>common?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const scenario=()=>common?require('./simulator-fenie-scenario.js'):root.EBTFenieScenario;
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const text=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,250).trim():'';
const nsum=a=>a.reduce((s,n)=>s+n,0);
const pad=(a,n)=>Array.from({length:n},(_,i)=>a?.[i]??null);
const MS=86400000;
function span(inv){
 if(!scenario().date(inv.billing_start)||!scenario().date(inv.billing_end)||!Number.isInteger(inv.billing_days))return null;
 const start=Date.parse(inv.billing_start+'T00:00:00Z'),end=Date.parse(inv.billing_end+'T00:00:00Z');
 const diff=(end-start)/MS,days=inv.billing_days;
 return days>0&&days<=1096&&diff>=0&&(days===diff||days===diff+1)?{start,end:end+(days===diff+1?MS:0),days}:null;
}
// Generalize the existing simulator's conservative annual-history window to supported access shapes.
// Never choose an older anchor if newer valid history has a different tariff or incoherent dates.
function yearWindow(invoices,access){
 const rows=invoices.filter(x=>x?.validation_status==='valid'&&!x.superseded_by);
 if(!rows.length)return {reason:'Sin facturas válidas.'};
 if(!adapter()||!core().periods[access])return {reason:'Tarifa no soportada.'};
 if(rows.some(x=>!span(x)))return {reason:'Hay periodos de factura no verificables.'};
 rows.sort((a,b)=>span(b).end-span(a).end||span(b).start-span(a).start);
 const anchor=rows[0],end=span(anchor).end;
 if(anchor.tariff!==access)return {reason:'La última factura no coincide con la tarifa del suministro.'};
 const picked=[];let cursor=end;
 while(end-cursor<365*MS){
   const matches=rows.filter(x=>span(x).end===cursor);
   if(matches.length!==1||matches[0].tariff!==access)return {reason:'No hay un año continuo y no ambiguo de la misma tarifa.'};
   const row=matches[0];picked.push(row);cursor=span(row).start;
 }
 const result=adapter().validateStoredInvoiceRanges(picked);
 if(!result.ok||!result.continuous||![365,366].includes(result.days))return {reason:'No hay 365/366 días completos sin solapamientos.'};
 if(rows.some(row=>!picked.includes(row)&&span(row).start<end&&span(row).end>cursor))return {reason:'Hay facturas concurrentes con el año de referencia.'};
 return {bills:picked,...result};
}
function evidence(supply,invoices,energyRows,powerRows){
 const shape=core().periods[supply.access],master=pad(supply.power,6);
 const pending=reason=>({source:reason,days:null,from:'',to:'',power:master,energy:Array(6).fill(null),current:null,accredited:false});
 if(!shape)return pending('Tarifa pendiente o no soportada.');
 const win=yearWindow(invoices,supply.access);
 if(!win.bills)return pending(win.reason);
 const [np,ne]=shape,ids=new Set(win.bills.map(x=>x.id));
 const en=energyRows.filter(x=>ids.has(x.invoice_id)),pw=powerRows.filter(x=>ids.has(x.invoice_id));
 const p=Array(np).fill(null),e=Array(ne).fill(0);
 let billed=0,powerChanged=false;
 if(!adapter().validateStoredDetailTotals(win.bills,en,pw).ok)return pending('Los detalles no cuadran con las cabeceras.');
 for(const bill of win.bills){
   const ec=number(bill.energy_cost_eur),pc=number(bill.power_cost_eur),consumption=number(bill.consumption_kwh);
   if([ec,pc,consumption].some(x=>x===null))return pending('Cabeceras incompletas.');
   billed+=ec+pc;
   for(const [list,len,q,c,kind] of [[en,ne,'consumption_kwh','energy_cost_eur','e'],[pw,np,'contracted_kw','billed_power_eur','p']]){
     const detail=list.filter(x=>x.invoice_id===bill.id);
     if(detail.length!==len)return pending('Periodos de factura incompletos.');
     for(let i=0;i<len;i++){
       const m=detail.filter(x=>Number(x.period)===i+1);
       if(m.length!==1)return pending('Periodos duplicados o ausentes.');
       const qty=number(m[0][q]),cost=number(m[0][c]);
       if(qty===null||cost===null||(!qty&&cost>0))return pending('Cantidad o coste de periodo no verificable.');
       if(kind==='e')e[i]+=qty;
       else if(p[i]===null)p[i]=qty;
       else if(Math.abs(p[i]-qty)>0.0001)powerChanged=true;
     }
   }
 }
 // The historical comparison is valid only when the current contracted kW match measured kW.
 const changed=powerChanged||p.some((x,i)=>number(master[i])!==null&&Math.abs(x-master[i])>0.0001);
 return {source:changed?'Histórico anual; potencia actual distinta, coste no comparable.':'Histórico anual verificado.',
   days:win.days,from:win.from,to:win.to,power:pad(changed?master:p,6),energy:pad(e,6),
   current:changed?null:Math.round(billed*100)/100,accredited:!changed};
}
function retailerKind(value){return adapter().retailerKind(value);}
function productOffers(access,date,sea,fenie,refs,currentRetailer){
 const variantKind=retailerKind(currentRetailer);
 const out=[],shape=core().periods[access];
 if(!shape)return out;
 const [np,ne]=shape,validList=(list,len)=>Array.isArray(list)&&list.length===len&&list.every(v=>number(v)!==null);
 for(const offer of core().seaFixedOffers[access]||[]){
   const entry=core().selectTariff(sea,access,offer,date);
   if(!entry||entry.indexed===true||!validList(entry.power,np)||!validList(entry.energy,ne)||!['EUR_KW_YEAR','EUR_KW_DAY'].includes(entry.powerUnit)||entry.energyUnit&&entry.energyUnit!=='EUR_KWH')continue;
   if(core().singleEnergyOffer(offer)&&!entry.energy.every(v=>v===entry.energy[0]))continue;
   out.push({provider:'SEA',offer,variant:'',from:entry.from,until:entry.until||'',power:entry.power.map(v=>entry.powerUnit==='EUR_KW_YEAR'?v/365:v),
     energy:entry.energy.slice(),kind:'sea',single:core().singleEnergyOffer(offer),max:core().annualLimit(access,entry),
     note:'FEE adicional editable. Sin impuestos.'});
 }
 for(const p of catalog().products.filter(x=>x.access===access)){
   for(const variant of access==='2.0TD'?(variantKind?[variantKind]:['capture','renewal']):['capture']){
     const entry=scenario().select(fenie,p,date,variant);
     if(!entry||!validList(entry.power,np)||!validList(entry.energy,p.mode==='commercial'?2:ne))continue;
     const fixed20=scenario().fixed20PriceRule(p,entry),separate=catalog().separateRemuneration(p);
     if(p.mode==='single'&&!entry.energy.every(v=>v===entry.energy[0]))continue;
     const reference=refs?.[p.id],exact=separate&&reference?.kind==='product'&&reference.min===reference.max&&[reference.min,reference.monthly].every(v=>number(v)!==null);
     out.push({provider:'Feníe',offer:p.name,variant:access==='2.0TD'?(variant==='renewal'?'Renovación':'Captación'):'',from:entry.from,until:entry.until,
       power:entry.power.slice(),energy:entry.energy.slice(),kind:fixed20?'fenie20':separate?'fenieFixed':'fenieLegacy',
       product:p,renewal:variant==='renewal',commercial:p.mode==='commercial',rate:exact?reference.min:null,monthly:exact?reference.monthly:null,
       note:p.mode==='commercial'?'Se necesitan las dos franjas reales de este producto.':fixed20?'Comisión variable 0,20–8 €/MWh; ganancia variable (sin bonus).':separate?(exact?'Retribución acreditada; no incrementa el precio.':'Retribución exacta no acreditada.'):'Sin modelo 2.0 confirmado: precio de catálogo; ganancia pendiente.'});
   }
 }
 return out;
}
const headers={
 data:['CUPS','Suministro','Tarifa','Fuente / aviso original','Desde','Hasta','Días año (editar)','Coste histórico €','Coste actual anual declarado € (editar)','kW P1','kW P2','kW P3','kW P4','kW P5','kW P6','kWh P1','kWh P2','kWh P3','kWh P4','kWh P5','kWh P6','kWh/año','Estado cantidades','Coste actual comparable €','Recarga pública acreditada (1)','Días originales','kW P1 original','kW P2 original','kW P3 original','kW P4 original','kW P5 original','kW P6 original','kWh P1 original','kWh P2 original','kWh P3 original','kWh P4 original','kWh P5 original','kWh P6 original','Coste histórico original'],
 offers:['Elegir (1)','CUPS','Suministro','Tarifa','Comercializadora','Oferta','Tipo tarifario','Desde','Hasta','Estado oferta','FEE energía / comisión €/MWh','FEE potencia €/kW/año','Potencia €/año','Energía €/año','Total €/año','Total €/mes','Actual €/año','Ahorro €/año','Ganancia €/año','Ganancia €/mes','Notas'],
 detail:['CUPS','Comercializadora','Oferta','Tipo tarifario','Concepto','Periodo','Cantidad','Precio base (€/kWh o €/kW/día)','FEE efectivo (€/MWh o €/kW/año)','Precio final','Coste €/año','Ganancia variable €/año','FEE específico (opcional)'],
 summary:['CUPS','Suministro','Tarifa','Opciones marcadas','Estado selección','Oferta elegida','Coste €/año','Ahorro €/año','Ganancia €/año','Coste €/mes','Ganancia €/mes']
};
const col=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const ref=(sheet,col,row)=>"'"+sheet+"'!"+col+row;
const formula=(cell,f,result)=>{cell.value={formula:f,...(result===undefined?{}:{result})};};
const fmtMoney='#,##0.00 "€"',fmtRate='0.000000',fmtQty='#,##0.000';
function buildWorkbook(ExcelJS,{group,date,supplies,sea,fenie,references={}}){
 if(!ExcelJS?.Workbook||!scenario().date(date)||!Array.isArray(supplies)||!supplies.length||!Array.isArray(sea)||!Array.isArray(fenie))throw Error('Datos o catálogos incompletos.');
 const ids=new Set(),cups=new Set();
 for(const s of supplies){if(!s.id||!adapter().cupsKey(s.cups)||ids.has(s.id)||cups.has(adapter().cupsKey(s.cups)))throw Error('Grupo con CUPS duplicados o sin identificación central.');ids.add(s.id);cups.add(adapter().cupsKey(s.cups));}
 const wb=new ExcelJS.Workbook();wb.creator='Instal·lacions BT · Energía BT';wb.calcProperties.fullCalcOnLoad=true;
 const sim=wb.addWorksheet('Simulador'),inputs=wb.addWorksheet('Datos');
 const guide=wb.addWorksheet('Instrucciones'),summary=wb.addWorksheet('Resumen'),data=wb.addWorksheet('Datos CUPS'),offers=wb.addWorksheet('Ofertas'),detail=wb.addWorksheet('Periodos');
 const color={head:'006B68',light:'E8F5F1',edit:'FFF2CC',calc:'F1F4F4',white:'FFFFFF',ink:'193232'};
 function format(sheet,h,freeze=1){
   sheet.addRow(h);sheet.views=[{state:'frozen',xSplit:freeze,ySplit:1}];
   h.forEach((v,i)=>{sheet.getColumn(i+1).width=Math.max(15,Math.min(42,v.length+3));});
   sheet.getRow(1).height=34;sheet.getRow(1).eachCell(c=>{c.font={bold:true,color:{argb:color.white}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color.head}};c.alignment={wrapText:true,vertical:'middle'};});
 }
 function inputStyle(c,validation){c.protection={locked:false};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color.edit}};c.font={color:{argb:'9C6500'},bold:true};if(validation)c.dataValidation={allowBlank:true,showErrorMessage:true,errorStyle:'stop',errorTitle:'Valor no válido',...validation};}
 const decimal=(min,max)=>({type:'decimal',operator:'between',formulae:[min,max],error:'Introduce un número dentro del rango indicado.'});
 const count=(min,max)=>({type:'whole',operator:'between',formulae:[min,max],error:'Introduce un número entero en el rango.'});
 const shade=c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color.calc}};};
 function calc(sheet,r,c,f,result){const cell=sheet.getCell(r,c);formula(cell,f,result);shade(cell);}
 function mirror(target,tr,tc,source,sr,sc,numFmt){
   const address=ref(source.name,col(sc),sr);
   calc(target,tr,tc,'IF(ISNUMBER('+address+'),'+address+',IF('+address+'="","",'+address+'))');
   if(numFmt)target.getCell(tr,tc).numFmt=numFmt;
 }
 function transfer(target,tr,tc,source,sr,sc){
   const from=source.getCell(sr,sc),to=target.getCell(tr,tc);
   if(from.protection?.locked!==false){if(from.value!==null&&from.value!==undefined)mirror(target,tr,tc,source,sr,sc,from.numFmt);return;}
   to.value=from.value;to.numFmt=from.numFmt;
   inputStyle(to,from.dataValidation);
   const address=ref(target.name,col(tc),tr);
   // Empty editable fields remain unknown; numeric zero is never coerced to blank.
   formula(from,'IF(ISBLANK('+address+'),"",'+address+')');
   from.protection={locked:true};
 }

 for(const [sheet,key,freeze] of [[summary,'summary',2],[data,'data',3],[offers,'offers',4],[detail,'detail',4]])format(sheet,headers[key],freeze);
 data.columns.slice(25).forEach(c=>c.hidden=true);
 const instructions=[
 ['SIMULADOR COMERCIAL DE GRUPO',text(group)],['Fecha de catálogo',date],['Uso','Interno. Las tarifas se congelan en la fecha de exportación. No se guardan simulaciones ni contratos en la app.'],
 ['1 · Datos CUPS','Completa las celdas amarillas de potencia, consumo anual por periodo y días (365/366). No se anualizan facturas parciales. Cero es un dato; blanco significa pendiente.'],
 ['Coste actual','El coste histórico solo se usa con cantidades y días originales idénticos. Si los cambias, indica el coste anual actual declarado (solo potencia + energía) si lo conoces.'],
 ['2 · Ofertas','Incluye las ofertas fijas vigentes del catálogo para cada tarifa de acceso, aun si faltan datos o no son compatibles. El estado se recalcula por potencia/consumo y condiciones.'],
 ['FEE SEA','Energía en €/MWh; potencia en €/kW/año. Los valores comunes son el predeterminado (0). En Simulador, a la derecha, puedes indicar un FEE específico; blanco = valor común, cero = sin FEE. En ABF 1P, el FEE de energía P1 se aplica a todos los periodos.'],
 ['Feníe 2.0','Modelo fijo confirmado: comisión variable de 0,20 a 8 €/MWh, default 0,20, aplicada solo a energía con el mismo redondeo del asesor. Ganancia variable; no incluye bonus. Captación para otras comercializadoras y renovación para Feníe actual. Si se desconoce, confirma modalidad antes de elegir.'],
 ['Feníe 3.0/3.0TDVE','La retribución fija acreditada no altera el precio del cliente. Si no consta, queda en blanco. La recarga pública requiere indicar 1 en Datos CUPS. Los productos de dos franjas comerciales no se estiman con P1–P6.'],
 ['3 · Elegir','Marca 1 en una única fila de Simulador por CUPS; 0 o blanco para no elegir. Resumen no suma CUPS con dos elecciones o una oferta no aplicable. Son elecciones de trabajo, no aceptaciones de clientes.'],
 ['4 · Resumen','Los totales indican subtotal de suministros correctamente seleccionados. Ahorros/ganancias desconocidos quedan diferenciados. No confundir suma parcial con total del grupo.'],
 ['Periodos','Detalle de cantidad, precio base del tarifario, fee efectivo, precio final, coste y ganancia por periodo. FEE específico SEA en amarillo; ABF 1P energía P1 es vinculante. No edites las fórmulas ni reordenes filas; usa los filtros de encabezado para encontrar las ofertas.'],
 ['Límites','Sin IVA, impuesto eléctrico, alquiler, servicios ni otros conceptos. Media mensual = importe anual / 12.']
 ];
 guide.addRows(instructions);guide.getColumn(1).width=30;guide.getColumn(2).width=115;guide.eachRow(row=>{row.height=40;row.getCell(1).font={bold:true,color:{argb:color.head}};row.getCell(2).alignment={wrapText:true,vertical:'middle'};});guide.getRow(1).height=32;
 const indexed=[];
 for(const [i,s] of supplies.entries()){
   const r=i+2,ev=s.evidence,shape=core().periods[s.access],np=shape?.[0]||0,ne=shape?.[1]||0;
   const p=pad(ev?.power||s.power,6).map(number),e=pad(ev?.energy,6).map(number);
   const days=[365,366].includes(ev?.days)?ev.days:null,current=number(ev?.current);
   data.addRow([text(s.cups),text(s.name),text(s.access),text(ev?.source||'Sin datos anuales.'),text(ev?.from),text(ev?.to),days,current,null,...p,...e,null,null,null,null,days,...p,...e,current]);
   inputStyle(data.getCell(r,7),{type:'list',formulae:['"365,366"'],error:'Introduce 365 o 366 días.'});
   inputStyle(data.getCell(r,9),decimal(0,1e12));
   for(let j=0;j<np;j++){inputStyle(data.getCell(r,10+j),decimal(0,1e9));data.getCell(r,10+j).numFmt=fmtQty;}
   for(let j=0;j<ne;j++){inputStyle(data.getCell(r,16+j),decimal(0,1e9));data.getCell(r,16+j).numFmt=fmtQty;}
   if(s.access==='3.0TDVE')inputStyle(data.getCell(r,25),count(1,1));
   const pr=np?'J'+r+':'+col(9+np)+r:'J'+r+':O'+r,er=ne?'P'+r+':'+col(15+ne)+r:'P'+r+':U'+r;
   calc(data,r,22,ne?'IF(AND(COUNT('+er+')='+ne+',MIN('+er+')>=0,MAX('+er+')<=1000000000),SUM('+er+'),"")':'""');
   calc(data,r,23,shape?'IF(AND(OR(G'+r+'=365,G'+r+'=366),COUNT('+pr+')='+np+',MIN('+pr+')>=0,MAX('+pr+')<=1000000000,ISNUMBER(V'+r+'),MAX('+pr+')'+(s.access==='2.0TD'?'<=15':['3.0TD','3.0TDVE'].includes(s.access)?'>15':'<=1000000000')+'),"COMPLETO","PENDIENTE DATOS")':'"TARIFA PENDIENTE"');
   const originalChecks=[...Array.from({length:np},(_,j)=>'AND(ISNUMBER('+col(10+j)+r+'),ISNUMBER('+col(27+j)+r+'),'+col(10+j)+r+'='+col(27+j)+r+')'),...Array.from({length:ne},(_,j)=>'AND(ISNUMBER('+col(16+j)+r+'),ISNUMBER('+col(33+j)+r+'),'+col(16+j)+r+'='+col(33+j)+r+')')];
   calc(data,r,24,'IF(W'+r+'<>"COMPLETO","",IF(AND(ISNUMBER(I'+r+'),I'+r+'>=0,I'+r+'<=1000000000000),I'+r+',IF(AND(ISNUMBER(AM'+r+'),ISNUMBER(Z'+r+'),G'+r+'=Z'+r+','+originalChecks.concat('TRUE').join(',')+'),AM'+r+',"")))');
   [8,9,24].forEach(c=>data.getCell(r,c).numFmt=fmtMoney);
   indexed.push({s,r,shape,entries:productOffers(s.access,date,sea,fenie,references,s.currentRetailer)});
 }
 let detailRow=2,offerRow=2;
 for(const {s,r,shape,entries} of indexed){
   if(!shape)continue;
   const [np,ne]=shape;
   for(const entry of entries){
     const o=offerRow++,baseStatus=ref('Datos CUPS','W',r),annual=ref('Datos CUPS','V',r),days=ref('Datos CUPS','G',r);
     offers.addRow([null,text(s.cups),text(s.name),s.access,entry.provider,entry.offer,entry.variant,entry.from,entry.until,null,entry.kind==='sea'?0:entry.kind==='fenie20'?0.2:null,entry.kind==='sea'?0:null,null,null,null,null,null,null,null,null,entry.note]);
     inputStyle(offers.getCell(o,1),count(0,1));
     if(entry.kind==='sea'){inputStyle(offers.getCell(o,11),decimal(0,10000));inputStyle(offers.getCell(o,12),decimal(0,10000));}
     if(entry.kind==='fenie20')inputStyle(offers.getCell(o,11),decimal(.2,8));
     const checks=[];
     if(entry.max!=null)checks.push([annual+'<='+entry.max,'PEDIR OFERTA SEA']);
     if(entry.product){
       const p=entry.product;
       if(p.min!==null)checks.push([annual+(p.name==='Fijo 3P'||entry.renewal?'>':'>=')+p.min,'CONSUMO INFERIOR']);
       if(p.max!==null)checks.push([annual+(p.exclusive||entry.renewal?'<':'<=')+p.max,'CONSUMO FUERA DE OFERTA']);
       if(p.p3!==null)checks.push(['AND('+annual+'>0,'+ref('Datos CUPS','R',r)+'>='+annual+'*'+p.p3+')','REPARTO P3 INCOMPATIBLE']);
       if(p.access==='3.0TDVE')checks.push([ref('Datos CUPS','Y',r)+'=1','RECARGA NO ACREDITADA']);
       if(entry.commercial)checks.push(['FALSE','FALTAN FRANJAS FENIE']);
     }
     if(entry.kind==='sea')checks.push(['AND(ISNUMBER(K'+o+'),K'+o+'>=0,K'+o+'<=10000,ISNUMBER(L'+o+'),L'+o+'>=0,L'+o+'<=10000)','FEE NO VÁLIDO']);
     if(entry.kind==='fenie20')checks.push(['AND(ISNUMBER(K'+o+'),K'+o+'>=0.2,K'+o+'<=8,K'+o+'=ROUND(K'+o+',8))','COMISIÓN NO VÁLIDA']);
     const first=detailRow,powerStart=detailRow;
     for(const [kind,prices,count,qtyStart] of [['Potencia',entry.power,np,10],['Energía',entry.energy,entry.commercial?2:ne,16]]){
       for(let j=0;j<count;j++){
         const d=detailRow++,power=kind==='Potencia',qty=ref('Datos CUPS',col(qtyStart+j),r);
         detail.addRow([text(s.cups),entry.provider,entry.offer,entry.variant,kind,entry.commercial&&!power?'Franja '+(j+1):'P'+(j+1),null,prices[j],null,null,null,null]);
         calc(detail,d,7,entry.commercial&&!power?'""':'IF(ISNUMBER('+qty+'),'+qty+',"")');
         const fee=entry.kind==='sea'?ref('Ofertas',power?'L':'K',o):entry.kind==='fenie20'&&!power?ref('Ofertas','K',o):'0';
         if(entry.kind==='sea'){
           // Single-price energy has exactly one editable override, in P1.
           if(entry.single&&!power&&j>0){
             const linked='I'+(d-j);
             calc(detail,d,9,'IF(ISNUMBER('+linked+'),'+linked+',"")');
           }else{
             const target=15+(power?6:0)+j,over=ref('Simulador',col(target),o+6);
             inputStyle(sim.getCell(o+6,target),decimal(0,10000));
             // Audit mirror; the real blank/zero test reads the editable cell directly.
             calc(detail,d,13,'IF(ISBLANK('+over+'),"",'+over+')');
             const effective='IF(ISBLANK('+over+'),'+fee+','+over+')';
             calc(detail,d,9,'IF(AND(ISNUMBER('+effective+'),'+effective+'>=0,'+effective+'<=10000),'+effective+',"")');
           }
         }else calc(detail,d,9,entry.kind==='fenie20'&&!power?'IF(AND(ISNUMBER('+fee+'),'+fee+'>=0),'+fee+',"")':'0');
         const divisor=power?365:1000;
         const adjusted=entry.kind==='fenie20'&&!power?'ROUND(H'+d+'+(I'+d+'-3.5)*0.0030457,6)':entry.kind==='sea'?'H'+d+'+I'+d+'/'+divisor:'H'+d;
         calc(detail,d,10,'IF(ISNUMBER(I'+d+'),IF('+adjusted+'>=0,'+adjusted+',"") ,"")');
         calc(detail,d,11,'IF(AND(ISNUMBER(G'+d+'),G'+d+'>=0,ISNUMBER(J'+d+'),OR('+days+'=365,'+days+'=366)),G'+d+'*J'+d+(power?'*'+days:'')+',"")');
         calc(detail,d,12,entry.kind==='sea'||entry.kind==='fenie20'&&!power?'IF(AND(ISNUMBER(G'+d+'),ISNUMBER(I'+d+'),OR('+days+'=365,'+days+'=366)),G'+d+'*I'+d+'/'+divisor+(power?'*'+days:'')+',"")':entry.kind==='fenie20'?'0':'""');
         [8,10].forEach(c=>detail.getCell(d,c).numFmt=fmtRate);[11,12].forEach(c=>detail.getCell(d,c).numFmt=fmtMoney);
       }
     }
     const last=detailRow-1,energyStart=powerStart+np;
     // Record final unit price cells for the visible row, without copying formula arithmetic.
     for(let j=0;j<np;j++)mirror(sim,o+6,33+j,detail,powerStart+j,10,fmtRate);
     for(let j=0;j<(entry.commercial?2:ne);j++)mirror(sim,o+6,27+j,detail,energyStart+j,10,fmtRate);
     if(entry.kind==='sea')checks.push(['COUNT(Periodos!I'+first+':I'+last+')='+(last-first+1),'FEE NO VÁLIDO']);
     checks.push(['COUNT(Periodos!K'+first+':K'+last+')='+(last-first+1),'PRECIO NO CALCULABLE']);
     let status='"OK"';
     for(const [condition,reason] of checks.reverse())status='IF('+condition+','+status+',"'+reason+'")';
     calc(offers,o,10,'IF('+baseStatus+'<>"COMPLETO","PENDIENTE DATOS",'+status+')');
     calc(offers,o,13,'IF(J'+o+'="OK",SUM(Periodos!K'+powerStart+':K'+(energyStart-1)+'),"")');
     calc(offers,o,14,'IF(J'+o+'="OK",SUM(Periodos!K'+energyStart+':K'+last+'),"")');
     calc(offers,o,15,'IF(J'+o+'="OK",M'+o+'+N'+o+',"")');
     calc(offers,o,16,'IF(ISNUMBER(O'+o+'),O'+o+'/12,"")');
     const actual=ref('Datos CUPS','X',r);
     calc(offers,o,17,'IF(ISNUMBER('+actual+'),'+actual+',"")');
     calc(offers,o,18,'IF(AND(ISNUMBER(O'+o+'),ISNUMBER(Q'+o+')),Q'+o+'-O'+o+',"")');
     const gain=entry.kind==='sea'||entry.kind==='fenie20'?'SUM(Periodos!L'+first+':L'+last+')':entry.kind==='fenieFixed'&&entry.rate!==null?entry.monthly+'*12+'+annual+'*'+entry.rate+'/1000':null;
     calc(offers,o,19,gain?'IF(J'+o+'="OK",'+gain+',"")':'""');
     calc(offers,o,20,'IF(ISNUMBER(S'+o+'),S'+o+'/12,"")');
     for(let c=13;c<=20;c++)offers.getCell(o,c).numFmt=fmtMoney;
   }
 }
 const end=Math.max(2,offerRow-1);
 for(const {s,r,entries} of indexed){
   summary.addRow([text(s.cups),text(s.name),text(s.access)]);
   const pick='Ofertas!$A$2:$A$'+end,id='Ofertas!$B$2:$B$'+end,good='Ofertas!$J$2:$J$'+end,chosen='COUNTIFS('+id+',A'+r+','+pick+',1)';
   calc(summary,r,4,chosen);
   calc(summary,r,5,'IF(D'+r+'=0,"'+(entries.length?'SIN ELEGIR':'SIN OFERTAS')+'",IF(D'+r+'>1,"ELIGE SOLO UNA",IF(COUNTIFS('+id+',A'+r+','+pick+',1,'+good+',"OK")=1,"ELEGIDA","NO APLICABLE")))');
   // The workbook has one or more contiguous rows per CUPS; use MATCH on selected flag in that local group.
   let start=2;for(const prev of indexed){if(prev.r===r)break;start+=prev.entries.length;}
   const stop=start+entries.length-1,local='Ofertas!$A$'+start+':$A$'+Math.max(start,stop),lookup='MATCH(1,'+local+',0)';
   calc(summary,r,6,entries.length?'IF(E'+r+'="ELEGIDA",INDEX(Ofertas!$E$'+start+':$E$'+stop+','+lookup+')&" · "&INDEX(Ofertas!$F$'+start+':$F$'+stop+','+lookup+')&" "&INDEX(Ofertas!$G$'+start+':$G$'+stop+','+lookup+'),"")':'""');
   for(const [c,source] of [[7,'O'],[8,'R'],[9,'S']]){
     const range='Ofertas!$'+source+'$'+start+':$'+source+'$'+Math.max(start,stop);
     // INDEX of blank formula returns ""; ISNUMBER preserves unknown rather than SUMIFS coercion.
     calc(summary,r,c,entries.length?'IF(E'+r+'="ELEGIDA",IF(ISNUMBER(INDEX('+range+','+lookup+')),INDEX('+range+','+lookup+'),""),"")':'""');
   }
   calc(summary,r,10,'IF(ISNUMBER(G'+r+'),G'+r+'/12,"")');calc(summary,r,11,'IF(ISNUMBER(I'+r+'),I'+r+'/12,"")');
   for(let c=7;c<=11;c++)summary.getCell(r,c).numFmt=fmtMoney;
 }
 const limit=indexed.length+1,total=limit+2;
 summary.getCell(total,1).value='SUBTOTAL ELEGIDO';summary.getCell(total,5).value='No es el total si faltan CUPS';
 for(const c of [7,8,9,10,11]){const L=col(c);calc(summary,total,c,'IF(COUNT('+L+'2:'+L+limit+')>0,SUM('+L+'2:'+L+limit+'),"")');summary.getCell(total,c).numFmt=fmtMoney;}
 summary.getCell(total+1,1).value='CUPS con cifra conocida';
 for(const c of [7,8,9,10,11]){const L=col(c);calc(summary,total+1,c,'COUNT('+L+'2:'+L+limit+')');}
 summary.getCell(total+2,1).value='CUPS total';summary.getCell(total+2,2).value=indexed.length;
 for(const s of [summary,data,offers,detail]){s.autoFilter={from:{row:1,column:1},to:{row:s===summary?limit:Math.max(s.rowCount,1),column:s.columnCount}};}
 // Two work surfaces only. Existing formulas, history and per-period calculations
 // stay in veryHidden sheets; visible input cells are the sole editable sources.
 const simHeaders=['Elegir (1)','CUPS','Suministro','Tarifa','Comercializ.','Oferta / variante','Estado','FEE E / comisión €/MWh','FEE P €/kW/año','Coste €/año','Coste €/mes','Ahorro €/año','Ganancia €/año','Ganancia €/mes',...Array.from({length:6},(_,i)=>'FEE E P'+(i+1)),...Array.from({length:6},(_,i)=>'FEE P P'+(i+1)),...Array.from({length:6},(_,i)=>'Precio E P'+(i+1)+' €/kWh'),...Array.from({length:6},(_,i)=>'Precio P P'+(i+1)+' €/kW/día'),'Nota / condiciones'];
 const inputHeaders=['CUPS','Suministro','Tarifa','Estado cantidades','kWh/año','Coste actual comparable €','Coste actual declarado €','Días año',...Array.from({length:6},(_,i)=>'kW P'+(i+1)),...Array.from({length:6},(_,i)=>'kWh P'+(i+1)),'Recarga pública (1)','Fuente original','Desde','Hasta','Coste histórico €','Aviso coste actual','Comercializadora actual'];
 function band(sheet,row,start,stop,value,background='E8F5F1'){
   sheet.mergeCells(row,start,row,stop);const c=sheet.getCell(row,start);c.value=value;c.fill={type:'pattern',pattern:'solid',fgColor:{argb:background}};c.alignment={wrapText:true,vertical:'middle'};c.font={bold:true,color:{argb:color.ink}};
 }
 function visibleHeader(sheet,row,h,widths,xSplit){
   sheet.getRow(row).values=h;sheet.getRow(row).height=35;
   sheet.getRow(row).eachCell(c=>{c.font={bold:true,color:{argb:color.white}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color.head}};c.alignment={wrapText:true,vertical:'middle'};});
   h.forEach((v,i)=>{sheet.getColumn(i+1).width=widths[i]||13;});
   sheet.views=[{state:'frozen',xSplit,ySplit:row}];
 }
 band(sim,1,1,3,'SIMULACIÓN COMERCIAL','B9E4DE');band(sim,1,4,14,text(group)+' · Catálogo '+date,'B9E4DE');sim.getRow(1).height=27;
 band(sim,2,1,3,'1. Marca una oferta por CUPS');band(sim,2,4,14,'2. Edita celdas amarillas. 3. Datos: consumos/potencias una vez por CUPS. No acepta contratos.');
 sim.getRow(2).height=24;
 const counts='Resumen!$E$2:$E$'+limit;
 sim.getCell('A3').value='CUPS';sim.getCell('B3').value=indexed.length;
 sim.getCell('C3').value='Elegidos correctamente';formula(sim.getCell('D3'),'COUNTIF('+counts+',"ELEGIDA")');
 sim.getCell('E3').value='Pendientes';formula(sim.getCell('F3'),'B3-D3');
 band(sim,3,7,9,'SUBTOTAL (no total si faltan CUPS)','FFF2CC');
 for(const [c,source] of [[10,7],[11,10],[12,8],[13,9],[14,11]])mirror(sim,3,c,summary,total,source,fmtMoney);
 for(const addr of ['B3','D3','F3']){const c=sim.getCell(addr);c.alignment={horizontal:'center',vertical:'middle'};c.font={bold:true,color:{argb:color.ink}};}
 sim.getRow(3).height=25;
 band(sim,4,1,3,'Cobertura · CUPS');band(sim,4,4,9,'Cifras conocidas (los ausentes no cuentan como 0)');
 for(const [c,source] of [[10,7],[11,10],[12,8],[13,9],[14,11]])mirror(sim,4,c,summary,total+1,source);
 sim.getRow(4).height=23;
 band(sim,5,1,3,'FEE por periodo → columna O','FFF2CC');band(sim,5,4,14,'FEE común = H/I. Desplaza a la derecha para FEE específico. Blanco hereda, cero elimina FEE. ABF 1P: sólo energía P1 editable.');sim.getRow(5).height=25;
 band(sim,6,1,3,'Sin impuestos');band(sim,6,4,14,'Ahorro con coste histórico comparable o declarado; revisa/elimina el coste declarado al cambiar cantidades.');sim.getRow(6).height=25;
 band(sim,6,15,20,'FEE específico energía (€/MWh)');band(sim,6,21,26,'FEE específico potencia (€/kW/año)');band(sim,6,27,38,'Precios finales por periodo · sólo lectura');sim.getRow(6).height=25;
 visibleHeader(sim,7,simHeaders,[8,26,25,10,14,31,26,16,15,14,14,14,14,14],3);
 band(inputs,1,1,2,'DATOS DEL GRUPO','B9E4DE');band(inputs,1,3,8,'Editar una vez por CUPS','B9E4DE');inputs.getRow(1).height=27;
 band(inputs,2,1,2,'Amarillo editable');band(inputs,2,3,8,'Días (365/366), kW y kWh por periodo; 0 es un dato y blanco es pendiente. Desplaza a la derecha para P1–P6.');inputs.getRow(2).height=26;
 band(inputs,3,1,2,'IMPORTANTE · Coste declarado','FFF2CC');band(inputs,3,3,8,'Si cambias consumos, potencias o días, revisa o borra el coste actual declarado. Un coste desfasado produciría un ahorro incorrecto.','FFF2CC');inputs.getRow(3).height=32;
 visibleHeader(inputs,4,inputHeaders,[23,26,10,25,15,17,17,12,...Array(12).fill(13),15,45,14,14,17,42],2);
 const byCups=new Map(indexed.map(({s,r})=>[s.cups,{s,r}]));
 for(let o=2;o<offerRow;o++){
   const r=o+6,orig=offers.getRow(o);
   transfer(sim,r,1,offers,o,1);
   for(const [dest,src] of [[2,2],[3,3],[4,4],[5,5]])sim.getCell(r,dest).value=orig.getCell(src).value;
   const {s:supply,r:sr}=byCups.get(orig.getCell(2).value);
   const variant=orig.getCell(7).value,known=retailerKind(supply.currentRetailer);
   sim.getCell(r,6).value=[orig.getCell(6).value,variant].filter(Boolean).join(' · ')+(variant&&!known?' ⚠ confirmar modalidad':'');
   const status=ref('Ofertas','J',o),sel=ref('Resumen','E',sr);
   calc(sim,r,7,'IF(AND(A'+r+'=1,'+sel+'<>"ELEGIDA"),'+sel+'&" · "&'+status+','+status+')');
   transfer(sim,r,8,offers,o,11);transfer(sim,r,9,offers,o,12);
   for(const [dest,src] of [[10,15],[11,16],[12,18],[13,19],[14,20]])mirror(sim,r,dest,offers,o,src,fmtMoney);
   sim.getRow(r).height=29;for(const col of [3,6,7])sim.getCell(r,col).alignment={wrapText:true,vertical:'middle'};
   sim.getCell(r,39).value=(orig.getCell(21).value||'')+(variant&&!known?' · Comercializadora actual pendiente: confirmar modalidad.':'');
   sim.getRow(r).eachCell({includeEmpty:true},c=>{c.alignment={...(c.alignment||{}),vertical:'middle'};});
 }
 // Keep CUPS without fixed catalog candidates visible as non-editable rows.
 let lastVisibleRow=offerRow+5;
 for(const {s,entries,shape} of indexed){
   const variant=s.access==='2.0TD'&&retailerKind(s.currentRetailer);
   const missingVariant=variant&&!entries.some(x=>x.provider==='Feníe');
   if(!entries.length||missingVariant){
     const row=++lastVisibleRow;
     sim.getCell(row,2).value=text(s.cups);sim.getCell(row,3).value=text(s.name);sim.getCell(row,4).value=text(s.access);
     if(missingVariant){
       sim.getCell(row,5).value='Feníe';sim.getCell(row,6).value=variant==='renewal'?'Renovación':'Captación';
       sim.getCell(row,7).value=variant==='renewal'?'SIN RENOVACIÓN VIGENTE':'SIN CAPTACIÓN VIGENTE';
     }else sim.getCell(row,7).value=shape?'SIN OFERTAS VIGENTES':'TARIFA PENDIENTE';
   }
 }
 for(const {s,r} of indexed){
   const row=r+3;
   for(const c of [1,2,3])inputs.getCell(row,c).value=data.getCell(r,c).value;
   for(const [dest,src] of [[4,23],[5,22],[6,24]])mirror(inputs,row,dest,data,r,src,dest===6?fmtMoney:undefined);
   transfer(inputs,row,7,data,r,9);transfer(inputs,row,8,data,r,7);
   for(let j=0;j<12;j++)transfer(inputs,row,9+j,data,r,10+j);
   transfer(inputs,row,21,data,r,25);
   for(const [dest,src] of [[22,4],[23,5],[24,6],[25,8]]){inputs.getCell(row,dest).value=data.getCell(r,src).value;if(dest===25)inputs.getCell(row,dest).numFmt=fmtMoney;}
   calc(inputs,row,26,'IF(ISNUMBER(G'+row+'),"DECLARADO · Revisar al cambiar cantidades","")');
   inputs.getCell(row,27).value=text(s.currentRetailer);
 }
 sim.getColumn(39).width=55;
 sim.autoFilter={from:{row:7,column:1},to:{row:Math.max(7,lastVisibleRow),column:simHeaders.length}};
 inputs.autoFilter={from:{row:4,column:1},to:{row:indexed.length+4,column:inputHeaders.length}};
 for(const sheet of [guide,summary,data,offers,detail])sheet.state='veryHidden';
 for(const sheet of [sim,inputs,guide,summary,data,offers,detail])sheet.protect('',{autoFilter:true,sort:false,formatColumns:true,selectLockedCells:true,selectUnlockedCells:true});
 summary.getColumn(6).width=50;offers.getColumn(6).width=26;offers.getColumn(10).width=25;offers.getColumn(21).width=60;data.getColumn(4).width=45;
 return wb;
}
const api=Object.freeze({yearWindow,evidence,productOffers,buildWorkbook,retailerKind});
if(common)module.exports=api;else root.EBTGroupWorkbook=api;
})(globalThis);
