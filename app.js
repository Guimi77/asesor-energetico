import * as pdfjsLib from 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
const PARSER_VERSION='2026.11.12.2';window.IBT_PARSER_VERSION=PARSER_VERSION;
const PDFJS_DIAGNOSTIC_PAGES=[];
function clonePdfJsItem(item,index){
 const t=Array.isArray(item?.transform)?item.transform.slice(0,6):[];
 return{index,text:String(item?.str??''),x:Number(t[4]??0),y:Number(t[5]??0),width:Number(item?.width??0),height:Number(item?.height??0),hasEOL:!!item?.hasEOL,dir:String(item?.dir??''),fontName:String(item?.fontName??''),transform:t.map(v=>Number(v??0))};
}
function clearPdfJsDiagnostic(fileName=''){
 if(!fileName){PDFJS_DIAGNOSTIC_PAGES.length=0;return}
 for(let i=PDFJS_DIAGNOSTIC_PAGES.length-1;i>=0;i--)if(PDFJS_DIAGNOSTIC_PAGES[i].file===fileName)PDFJS_DIAGNOSTIC_PAGES.splice(i,1);
}
function capturePdfJsPage(file,pageNumber,items,viewport){
 PDFJS_DIAGNOSTIC_PAGES.push({file:file?.name||'',page:pageNumber,pageWidth:Number(viewport?.width??0),pageHeight:Number(viewport?.height??0),invoiceNumber:'',sourceFormat:'',parserVersion:PARSER_VERSION,items:(items||[]).map(clonePdfJsItem),reconstructedLines:rawLines(items||[])});
}
function finalizePdfJsDiagnostic(fileName,row){
 for(const page of PDFJS_DIAGNOSTIC_PAGES)if(page.file===fileName){page.invoiceNumber=String(row?.invoiceNumber||'');page.sourceFormat=String(row?.sourceFormat||'');page.parserVersion=String(row?.parserVersion||PARSER_VERSION);}
}
window.IBTParserDiagnostics={
 clear:()=>clearPdfJsDiagnostic(),
 pages:()=>PDFJS_DIAGNOSTIC_PAGES.map(p=>({...p,items:p.items.map(i=>({...i,transform:[...i.transform]})),reconstructedLines:[...p.reconstructedLines]})),
 items:()=>PDFJS_DIAGNOSTIC_PAGES.flatMap(p=>p.items.map(i=>({file:p.file,invoiceNumber:p.invoiceNumber,sourceFormat:p.sourceFormat,parserVersion:p.parserVersion,page:p.page,pageWidth:p.pageWidth,pageHeight:p.pageHeight,...i}))),
 lines:()=>PDFJS_DIAGNOSTIC_PAGES.flatMap(p=>p.reconstructedLines.map((text,index)=>({file:p.file,invoiceNumber:p.invoiceNumber,sourceFormat:p.sourceFormat,parserVersion:p.parserVersion,page:p.page,lineIndex:index,text}))),
 stats:()=>PDFJS_DIAGNOSTIC_PAGES.reduce((a,p)=>{a.pages++;a.items+=p.items.length;a.lines+=p.reconstructedLines.length;return a},{pages:0,items:0,lines:0}),
 statsForInvoices:invoiceNumbers=>{
  const wanted=new Set((invoiceNumbers||[]).map(v=>String(v||'')));
  return PDFJS_DIAGNOSTIC_PAGES.reduce((a,p)=>{if(wanted.has(String(p.invoiceNumber||''))){a.pages++;a.items+=p.items.length;a.lines+=p.reconstructedLines.length}return a},{pages:0,items:0,lines:0});
 },
 itemsForInvoices:(invoiceNumbers,limit=10000)=>{
  const wanted=new Set((invoiceNumbers||[]).map(v=>String(v||''))),out=[],max=Math.max(0,Number(limit)||0);
  if(!wanted.size||!max)return out;
  for(const p of PDFJS_DIAGNOSTIC_PAGES)if(wanted.has(String(p.invoiceNumber||'')))for(const i of p.items){
    out.push({file:p.file,invoiceNumber:p.invoiceNumber,sourceFormat:p.sourceFormat,parserVersion:p.parserVersion,page:p.page,pageWidth:p.pageWidth,pageHeight:p.pageHeight,...i,transform:[...i.transform]});
    if(out.length>=max)return out;
  }
  return out;
 },
 linesForInvoices:(invoiceNumbers,limit=10000)=>{
  const wanted=new Set((invoiceNumbers||[]).map(v=>String(v||''))),out=[],max=Math.max(0,Number(limit)||0);
  if(!wanted.size||!max)return out;
  for(const p of PDFJS_DIAGNOSTIC_PAGES)if(wanted.has(String(p.invoiceNumber||'')))for(let index=0;index<p.reconstructedLines.length;index++){
    out.push({file:p.file,invoiceNumber:p.invoiceNumber,sourceFormat:p.sourceFormat,parserVersion:p.parserVersion,page:p.page,lineIndex:index,text:p.reconstructedLines[index]});
    if(out.length>=max)return out;
  }
  return out;
 }
};
const $=s=>document.querySelector(s);let rows=[],analysisByFile=new WeakMap();
const invoiceIntegrity=()=>window.IBTInvoiceSupersession;
const money=n=>{const amount=invoiceIntegrity()?.number(n);return amount==null?'—':amount.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})};
const optionalSum=(...values)=>{const amounts=values.map(v=>invoiceIntegrity()?.number(v)).filter(v=>v!=null);return amounts.length?amounts.reduce((sum,v)=>sum+v,0):null;};
const finiteNumber=v=>Number.isFinite(Number(v))?Number(v):0;
function summaryOtherValue(r,separateCompensation=false,separateDistributor=false){const hasAccounted=r?.accounted!==null&&r?.accounted!==undefined&&Number.isFinite(Number(r.accounted)),accounted=hasAccounted?Number(r.accounted):null;if(hasAccounted){let outside=finiteNumber(r?.energy)+finiteNumber(r?.power)+finiteNumber(r?.excess)+finiteNumber(r?.reactive)+finiteNumber(r?.tax)+finiteNumber(r?.vat)+finiteNumber(r?.igic);if(separateCompensation)outside+=finiteNumber(r?.compensation);if(separateDistributor)outside+=finiteNumber(r?.distributorCharges);return Math.round((accounted-outside)*100)/100}let value=finiteNumber(r?.other);if(!separateCompensation)value+=finiteNumber(r?.compensation);if(!separateDistributor)value+=finiteNumber(r?.distributorCharges);return Math.round(value*100)/100}
const readingStatusLabel=s=>({actual:'Real confirmada',estimated:'Estimada',no_distributor_reading:'Sin lectura distribuidora',unknown:'No determinada'})[s]||'No determinada';
const semanticPdfText=value=>window.IBTPdfTextNormalizer?.repair?.(value)??String(value??'').replace(/\s+/g,' ').trim();
const normalizePdfData=data=>window.IBTPdfTextNormalizer?.normalizeData?.(data)??data;
function rawLines(items){const p=items.filter(i=>i.str?.trim()).map(i=>({s:i.str.trim(),x:i.transform[4],y:i.transform[5]})).sort((a,b)=>b.y-a.y||a.x-b.x),g=[];for(const q of p){let z=g.find(v=>Math.abs(v.y-q.y)<=2.2);if(!z)g.push(z={y:q.y,a:[]});z.a.push(q)}return g.sort((a,b)=>b.y-a.y).map(z=>z.a.sort((a,b)=>a.x-b.x).map(v=>v.s).join(' ').replace(/\s+/g,' ').trim())}
function lines(items){return rawLines(items).map(semanticPdfText)}
async function pdfData(file,{recordDiagnostics=true,maxPages=Infinity}={}){
 if(recordDiagnostics)clearPdfJsDiagnostic(file?.name||'');
 const task=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())});
 const pages=[],rawPages=[];
 try{
  const pdf=await task.promise;
  if(pdf.numPages>maxPages)throw Error('Demasiadas páginas para la revisión local');
  for(let i=1;i<=pdf.numPages;i++){
   const p=await pdf.getPage(i),c=await p.getTextContent(),viewport=p.getViewport({scale:1});
   if(recordDiagnostics)capturePdfJsPage(file,i,c.items,viewport);
   rawPages.push(c.items);pages.push(lines(c.items));
  }
  return normalizePdfData({pages,rawPages,text:pages.flat().join('\n')});
 }finally{
  // Close the document AND its owned worker, including failed reads.
  await task.destroy();
 }
}
function parseFenie(d,file){
 const parser=window.IBTFenieParser;
 if(!parser?.parse)throw new Error('FENIE parser no cargado');
 return parser.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify});
}
function unsupportedFallback(file){return{unsupported:true,file:file?.name||'',invoiceNumber:'—',company:`No compatible · ${file?.name||'PDF'}`,cups:'',period:'—',tariff:'—',kwh:null,energy:null,power:null,excess:null,reactive:null,compensation:null,social:null,rental:null,integratorAdjustment:null,regularizationReactive:null,other:null,tax:null,vat:null,igic:null,distributorCharges:null,total:null,accounted:null,diff:null,balanced:false,readOk:false,readMessage:'Factura no compatible todavía',readingStatus:'unknown',readingSourceLabel:'',avg:null,opportunity:'Factura no compatible todavía. No se ha interpretado ni guardado ningún dato.',periods:{},contracted:{},maximeters:{},powerDetail:{reliable:false},sourceFormat:'unknown'}}
function isSampolInvoice(d){return /SAMPOL\s+INGENIER[IÍ]A\s+Y\s+OBRAS\s*,?\s*S\.?\s*A\.?/i.test(d?.text||'')}
function parseSampolInvoice(d,file){const parser=window.IBTSampolParser;if(parser?.detect?.(d)){const row=parser.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify});if(row)return row;}const row=unsupportedFallback(file);row.sourceFormat='sampol';row.retailer='SAMPOL ENERGIA';row.readMessage='Variante SAMPOL no compatible o parser no disponible';row.opportunity=row.readMessage;return row;}
function markInvoiceSource(row,format){if(row&&!row.sourceFormat)row.sourceFormat=format;return row}
function parseInvoice(d,file){d=normalizePdfData(d);if(isSampolInvoice(d))return parseSampolInvoice(d,file);const uenergia=window.IBTUenergiaParser;if(uenergia?.detect?.(d))return markInvoiceSource(uenergia.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'uenergia');const iberdrola=window.IBTIberdrolaParser;if(iberdrola?.detect?.(d))return markInvoiceSource(iberdrola.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'iberdrola');const repsol=window.IBTRepsolParser;if(repsol?.detect?.(d))return markInvoiceSource(repsol.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'repsol');const naturgy=window.IBTNaturgyParser;if(naturgy?.detect?.(d))return markInvoiceSource(naturgy.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'naturgy');const sea=window.IBTSeaParser;if(sea?.detect?.(d))return markInvoiceSource(sea.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'sea');const som=window.IBTSomEnergiaParser;if(som?.detect?.(d))return markInvoiceSource(som.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'som-energia');const fenie=window.IBTFenieParser;if(fenie?.detect?.(d))return markInvoiceSource(fenie.parse(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'fenie');const formats=window.IBTInvoiceFormats;if(!formats?.detect){if(/Endesa\s+Energ[ií]a/i.test(d.text))return unsupportedFallback(file);return unsupportedFallback(file)}const format=formats.detect(d.text);if(format==='endesa')return markInvoiceSource(formats.parseEndesa(d,file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify}),'endesa');return formats.unsupportedRow?.(file)||unsupportedFallback(file)}
async function parseInvoiceFile(file,{recordDiagnostics=true,allowOcr=true,maxPages=Infinity}={}){
 const original=await pdfData(file,{recordDiagnostics,maxPages});
 if(isSampolInvoice(original))return parseInvoice(original,file);
 if(window.IBTUenergiaParser?.detect?.(original))return parseInvoice(original,file);if(window.IBTIberdrolaParser?.detect?.(original)||window.IBTRepsolParser?.detect?.(original)||window.IBTNaturgyParser?.detect?.(original)||window.IBTSeaParser?.detect?.(original)||window.IBTSomEnergiaParser?.detect?.(original))return parseInvoice(original,file);
 if(!allowOcr)return parseInvoice(original,file);
 const fallback=window.IBTFenieOcrFallback;
 if(!fallback?.prepare)return parseInvoice(original,file);
 const prepared=await fallback.prepare(file,original,pdfjsLib);
 if(!prepared.attempted)return parseInvoice(original,file);
 if(prepared.error){
  const row=unsupportedFallback(file);row.readMessage='No se pudo leer la primera página escaneada de esta posible factura FENIE';row.opportunity=row.readMessage;row.ocrFallback=true;row.ocrValidated=false;return row;
 }
 const row=parseInvoice(prepared.data,file);row.ocrFallback=true;
 if(row.unsupported){row.readMessage='La primera página se ha leído por OCR, pero el formato FENIE no se ha podido validar';row.opportunity=row.readMessage;row.ocrValidated=false;return row}
 const reason=fallback.criticalReason?.(row)||'';
 if(!fallback.criticalRowOk?.(row)){
  row.readOk=false;row.readMessage=`OCR FENIE requiere revisión: ${reason||'faltan datos críticos'}`;row.ocrValidated=false;return row;
 }
 row.ocrValidated=true;return row;
}
// Shared parser entry point for the simulator. No application invoice rows, no OCR,
 // no diagnostics mutation and no persistence; failed/unknown formats stay unsupported.
 const internalReaderAllowed=()=>{
   const p=window.ibtCurrentProfile;
   return !!p && p.active!==false && ['admin','staff'].includes(p.role);
 };
 const simulatorReads=new WeakMap();
 function simulatorHistoryProof(files,results){
   const actor=window.ibtCurrentProfile?.id,integrity=invoiceIntegrity();
   if(!internalReaderAllowed()||!actor||!integrity||files?.length!==results?.length||!files?.length)return null;
   const byFile=new Map(),batch=[];
   for(let i=0;i<files.length;i++){
     const read=simulatorReads.get(results[i]);
     if(!read||read.actor!==actor||read.file!==files[i])return null;
     const row=structuredClone(read.row);
     byFile.set(read.file,row);
     integrity.addImportRow(batch,row);
   }
   const active=integrity.reconcile(batch).active;
   return (file,parsed)=>internalReaderAllowed()&&window.ibtCurrentProfile.id===actor&&byFile.has(file)
     ?integrity.historySnapshot(active,parsed,byFile.get(file)):null;
 }
 const adminTariffReaderAllowed=()=>{
   const p=window.ibtCurrentProfile;
   return !!p && p.active!==false && p.role==='admin';
 };
 async function privateTariffPages(file){
   if(!adminTariffReaderAllowed())throw Error('Se requiere rol administrador');
   const actor=window.ibtCurrentProfile.id;
   if(!file || typeof file.arrayBuffer!=='function' || !/\.pdf$/i.test(file.name||'') ||
      !Number.isSafeInteger(file.size) || file.size<1 || file.size>12*1024*1024)
     throw Error('PDF no válido o demasiado grande (máximo 12 MB)');
   const task=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())});
   try{
     const doc=await task.promise;
     if(doc.numPages>20)throw Error('Tarifario de más de 20 páginas: revisar por separado');
     const pages=[];
     for(let page=1;page<=doc.numPages;page++){
       if(!adminTariffReaderAllowed()||window.ibtCurrentProfile.id!==actor)throw Error('Sesión de administrador finalizada durante la lectura');
       const {items}=await (await doc.getPage(page)).getTextContent();
       if(items.length>10000)throw Error('Página de tarifario demasiado compleja');
       pages.push(items);
     }
     if(!adminTariffReaderAllowed()||window.ibtCurrentProfile.id!==actor)throw Error('Sesión de administrador finalizada durante la lectura');
     return pages;
   }finally{await task.destroy();}
 }
 window.IBTInvoiceReader=Object.freeze({
  readOnly:async(file)=>{
   if(!internalReaderAllowed())throw Error('Acceso interno requerido');
   if(!file || typeof file.arrayBuffer!=='function' || !/\.pdf$/i.test(file.name||'') ||
      !Number.isSafeInteger(file.size) || file.size<1 || file.size>15*1024*1024)
     throw Error('PDF no válido o demasiado grande (máximo 15 MB)');
   const actor=window.ibtCurrentProfile.id;
   const row=await parseInvoiceFile(file,{recordDiagnostics:false,allowOcr:false,maxPages:25});
   if(!internalReaderAllowed()||window.ibtCurrentProfile.id!==actor)throw Error('Sesión interna finalizada durante la lectura');
   if(!row || typeof row!=='object')throw Error('Parser sin resultado');
   const providers=[window.IBTFenieParser,window.IBTSeaParser,window.IBTUenergiaParser,window.IBTIberdrolaParser,window.IBTRepsolParser,window.IBTNaturgyParser,window.IBTSomEnergiaParser,window.IBTSampolParser];
   const provider=providers.find(p=>p?.parseNormalized&&p.revision&&p.revision===row.parserRevision);
   if(row.readOk&&provider){
     const original=await pdfData(file,{recordDiagnostics:false,maxPages:25});
     if(!internalReaderAllowed()||window.ibtCurrentProfile.id!==actor)throw Error('Sesión interna finalizada durante la lectura');
     const model=provider.parseNormalized(normalizePdfData(original),file,{parserVersion:PARSER_VERSION,readingClassifier:window.IBTReadingStatus?.classify});
     if(model?.validation?.readOk&&model.invoice?.number===row.invoiceNumber&&model.supply?.cups===row.cups)row.simulatorNormalized=model;
   }
   const result=structuredClone(row);
   simulatorReads.set(result,{file,actor,row});
   return result;
  },
  historyProof:simulatorHistoryProof,
  // Private tariff readers reuse PDF.js without affecting invoice parsing.
  previewText:async(file)=>(await privateTariffPages(file)).map((items,i)=>
   '--- Página '+(i+1)+' ---\n'+items.map(item=>String(item?.str||'')).join(' ')).join('\n').slice(0,60000),
  previewTariffPages:privateTariffPages,
 });
 async function process(files){for(const file of [...files]){
   if(!file.name.toLowerCase().endsWith('.pdf'))continue;
   try{
     const r=await parseInvoiceFile(file);
     finalizePdfJsDiagnostic(file.name,r);
     analysisByFile.set(file,r);
     const integrity=invoiceIntegrity();
     if(integrity?.addImportRow)integrity.addImportRow(rows,r);else rows.push(r);
     integrity?.reconcile?.(rows);
   }catch(e){analysisByFile.set(file,null);console.warn('Error leyendo',file.name,e)}
   render();
 }}
function activeRows(){const result=window.IBTInvoiceSupersession?.reconcile?.(rows);return result?.active||rows.filter(r=>!r?.superseded)}
const localMaximeter=(row,id)=>window.IBTHistoryMaximeterEstimates?.fromInvoiceReader(row,id);
function render(){
 const active=activeRows(),visible=[...rows].sort((a,b)=>Number(!!a.superseded)-Number(!!b.superseded)),b=$('#resultsBody');
 b.innerHTML=rows.length?'':'<tr class="empty"><td colspan="16">Aún no hay facturas procesadas.</td></tr>';
 for(const r of visible){
  const tr=document.createElement('tr'),superseded=!!r.superseded,possible=!!r.possibleSupersession;
  const diagnostic=superseded?`Refacturación detectada: sustituida por la factura ${r.supersededBy}. No se suma, no se exporta y no entra en histórico.`:possible?'Posible refacturación: mismo CUPS, periodo y consumo, pero no se puede determinar con seguridad cuál es posterior. Revisar antes de consolidar.':(!r.readOk&&r.readMessage?`Motivo del error: ${r.readMessage}`:r.opportunity);
  const cell=(value,className='',element='')=>{
   const td=document.createElement('td');
   if(className)td.className=className;
   if(element){
    const child=document.createElement(element);
    child.textContent=String(value??'');
    td.appendChild(child);
   }else td.textContent=String(value??'');
   tr.appendChild(td);
   return element?td.firstElementChild:td;
  };
  const statusClass=r.unsupported?'danger':superseded?'review':r.readOk?'ok':'danger';
  const statusLabel=r.unsupported?'No compatible':superseded?'Sustituida':r.readOk?'Correcta':'Error';
  const status=cell(statusLabel,'','span');
  status.className='status '+statusClass;
  status.title=String(superseded?diagnostic:(r.readMessage||''));
  cell(r.company);
  if(r.unsupported){
   for(let i=0;i<13;i++)cell('—');
  }else{
   cell(r.cups||'—');cell(r.period);cell(r.tariff);
   for(const amount of [r.kwh,r.energy,r.power,r.excess,r.reactive])cell(money(amount));
   cell(money(optionalSum(r.other,r.compensation,r.distributorCharges,r.accounted)===null?null:summaryOtherValue(r)));
   cell(money(optionalSum(r.tax,r.vat,r.igic)));
   cell(money(r.total),'','strong');
   const diff=money(r.diff);
   cell(invoiceIntegrity()?.number(r.total)!=null?(r.balanced?'OK':diff==='—'?'—':diff+' €'):'—','','strong');
   cell(money(r.avg));
  }
  cell(window.IBTHistoryMaximeterEstimates?.suspect(localMaximeter(r,'row'))?diagnostic+' · Maxímetro sin confirmar: coincide con la contratada en P1–P6.':diagnostic,'opp');
  b.appendChild(tr)
 }
 const totals=invoiceIntegrity()?.validatedTotals(active);
 $('#statInvoices').textContent=active.length;$('#statOk').textContent=active.filter(r=>r.readOk).length;$('#statReview').textContent=active.filter(r=>!r.readOk).length;
 $('#statKwh').textContent=totals?.kwh==null?'—':money(totals.kwh)+' kWh';$('#statTotal').textContent=totals?.total==null?'—':money(totals.total)+' €';$('#exportExcel').disabled=!active.length
}
const XL={navy:'10233F',blue:'1834B8',green:'27943B',lightGreen:'E7F5E9',orange:'F4B740',lightOrange:'FFF2D7',red:'B42318',lightRed:'FDE9E7',gray:'65758A',light:'F4F7FB',stripe:'EAF0F8',white:'FFFFFF'};const grid={top:{style:'thin',color:{rgb:'D7E0EA'}},bottom:{style:'thin',color:{rgb:'D7E0EA'}},left:{style:'thin',color:{rgb:'D7E0EA'}},right:{style:'thin',color:{rgb:'D7E0EA'}}};
function decorate(ws,title,subtitle,widths,last){ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:last}},{s:{r:1,c:0},e:{r:1,c:last}}];ws.A1={t:'s',v:title,s:{font:{bold:true,color:{rgb:XL.white},sz:18},fill:{fgColor:{rgb:XL.navy}},alignment:{vertical:'center'}}};ws.A2={t:'s',v:subtitle,s:{font:{italic:true,color:{rgb:XL.gray}},fill:{fgColor:{rgb:XL.light}}}};ws['!rows']=[{hpt:40},{hpt:22},{hpt:34}];ws['!cols']=widths.map(w=>({wch:w}));ws['!freeze']={xSplit:0,ySplit:3,topLeftCell:'A4',activePane:'bottomLeft',state:'frozen'};ws['!views']=[{showGridLines:false}];const range=XLSX.utils.decode_range(ws['!ref']);for(let c=0;c<=range.e.c;c++){const x=ws[XLSX.utils.encode_cell({r:2,c})];if(x)x.s={font:{bold:true,color:{rgb:XL.white},sz:10},fill:{fgColor:{rgb:XL.blue}},alignment:{horizontal:'center',vertical:'center',wrapText:true},border:grid}}for(let r=3;r<=range.e.r;r++)for(let c=0;c<=range.e.c;c++){const x=ws[XLSX.utils.encode_cell({r,c})];if(x)x.s={font:{color:{rgb:'1F2937'},sz:9},fill:{fgColor:{rgb:r%2?XL.white:XL.stripe}},alignment:{vertical:'center',wrapText:c===range.e.c},border:grid}}ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:2,c:0},e:{r:range.e.r,c:range.e.c}})}}
function exportExcel(){const exportRows=activeRows();const wb=XLSX.utils.book_new();wb.Props={Comments:`Parser ${PARSER_VERSION}`};const sumH=['Estado','Nº factura','Empresa','CUPS','Periodo','Tarifa','Consumo kWh','Energía €','Potencia €','Excesos €','Reactiva €','Comp. excedentes €','Otros €','Derechos distribuidora €','Imp. electricidad €','IVA €','IGIC €','Total factura €','Cuadre','Coste €/kWh','Qué revisar','Tipo lectura','Origen lectura'],sumR=exportRows.map(r=>[r.unsupported?'NO COMPATIBLE':r.readOk?'CORRECTA':'ERROR',r.invoiceNumber,r.company,r.cups,r.period,r.tariff,r.kwh,r.energy,r.power,r.excess,r.reactive,r.compensation,summaryOtherValue(r,true,true),r.distributorCharges,r.tax,r.vat,r.igic,r.total,r.unsupported?'—':r.balanced?'OK':'REVISAR',r.avg,r.opportunity,readingStatusLabel(r.readingStatus),r.readingSourceLabel||'']),ws=XLSX.utils.aoa_to_sheet([['INSTAL·LACIONS BT · INFORME ENERGÉTICO'],[`Resumen de facturas procesadas · Alpha · Parser ${PARSER_VERSION}`],sumH,...sumR]);decorate(ws,'INSTAL·LACIONS BT · INFORME ENERGÉTICO',`Resumen de facturas procesadas · Parser ${PARSER_VERSION}`,[12,18,28,27,26,10,14,13,13,12,12,16,13,19,16,12,12,15,11,14,42,20,30],22);for(let i=4;i<=exportRows.length+3;i++){const a=ws[`A${i}`];if(a)a.s={font:{bold:true,color:{rgb:exportRows[i-4].readOk?'19742B':XL.red}},fill:{fgColor:{rgb:exportRows[i-4].readOk?XL.lightGreen:XL.lightRed}},alignment:{horizontal:'center'},border:grid};const o=ws[`U${i}`];if(o&&exportRows[i-4].opportunity!=='Sin alertas')o.s={font:{bold:true,color:{rgb:'8B5600'}},fill:{fgColor:{rgb:XL.lightOrange}},alignment:{wrapText:true},border:grid}}XLSX.utils.book_append_sheet(wb,ws,'Resumen');
 const estimateEngine=window.IBTHistoryMaximeterEstimates;
 const localEstimates=estimateEngine?.estimate(exportRows.map(localMaximeter).filter(Boolean));
 const detH=['Nº factura','Empresa','CUPS','Periodo','Tarifa'];for(let p=1;p<=6;p++)detH.push(`P${p} kWh`,`P${p} €`,`P${p} €/kWh`,`P${p} kW contratados`,`P${p} maxímetro kW`);const detR=exportRows.map((r,i)=>{const x=[r.invoiceNumber,r.company,r.cups,r.period,r.tariff];for(let p=1;p<=6;p++){const key=`P${p}`,has=Object.prototype.hasOwnProperty.call(r.periods,key),q=r.periods[key]||{};x.push(has?q.consumption:'',has?q.cost:'',has?q.price:'',Object.prototype.hasOwnProperty.call(r.contracted,key)?r.contracted[key]:'',localEstimates?.has(i)?'':r.maximeters[key]??'')}return x}),wd=XLSX.utils.aoa_to_sheet([['INSTAL·LACIONS BT · DETALLE P1-P6'],['Consumos, precios, potencias contratadas y maxímetros'],detH,...detR]);decorate(wd,'INSTAL·LACIONS BT · DETALLE P1-P6','Consumos, precios, potencias contratadas y maxímetros',[18,27,27,25,10,...Array(30).fill(14)],34);XLSX.utils.book_append_sheet(wb,wd,'Detalle P1-P6');
 if(localEstimates?.size){
   const heading=['Nº factura','CUPS','Periodo','P1','P2','P3','P4','P5','P6'];
   const entries=[...localEstimates].map(([i,estimates])=>{
     const r=exportRows[i];
     return [r.invoiceNumber,r.cups,r.period,...Array.from({length:6},(_,p)=>{
       const e=estimates[p+1];
       return e?e.kw.toLocaleString('es-ES',{maximumFractionDigits:3})+' kW · Estimada ('+e.months+' meses)':'Sin dato';
     })];
   });
   const title='MAXÍMETROS NO CONFIRMADOS',note='Coinciden con la contratada. Media de meses válidos del lote; no son máximos medidos.';
   const wx=XLSX.utils.aoa_to_sheet([[title],[note],heading,...entries]);
   decorate(wx,title,note,[18,27,26,...Array(6).fill(30)],8);
   XLSX.utils.book_append_sheet(wb,wx,'Maxímetros no confirmados');
 }
 const opH=['Nº factura','Empresa','CUPS','Periodo','Total €','Excesos €','Reactiva €','Qué revisar'],opR=exportRows.filter(r=>r.opportunity!=='Sin alertas'||!r.readOk).map(r=>[r.invoiceNumber,r.company,r.cups,r.period,r.total,r.excess,r.reactive,r.opportunity]),wo=XLSX.utils.aoa_to_sheet([['INSTAL·LACIONS BT · PUNTOS A REVISAR'],['Alertas y puntos de revisión detectados'],opH,...opR]);decorate(wo,'INSTAL·LACIONS BT · PUNTOS A REVISAR','Alertas y puntos de revisión detectados',[18,28,27,25,14,14,14,55],7);XLSX.utils.book_append_sheet(wb,wo,'Puntos a revisar');XLSX.writeFile(wb,'Informe_Energetico_Instalacions_BT.xlsx')}
const dz=$('#dropZone'),input=$('#fileInput');$('#pickFiles').onclick=()=>{input.value='';input.click()};input.onchange=e=>{const f=[...e.target.files];input.value='';process(f)};['dragenter','dragover'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add('drag')}));['dragleave','drop'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove('drag')}));dz.addEventListener('drop',e=>process([...e.dataTransfer.files]));$('#exportExcel').onclick=exportExcel;$('#clearData').onclick=()=>{rows=[];analysisByFile=new WeakMap();input.value='';window.IBTParserDiagnostics?.clear?.();render()};render();

// Keep the validation reason beside the status so it cannot disappear beyond
// the horizontal scroll area. Export the same reason instead of an unrelated
// commercial opportunity whenever the row is red.
const diagnosticFor=r=>r.superseded?`Refacturación detectada: sustituida por la factura ${r.supersededBy}. No se suma ni se exporta.`:r.possibleSupersession?'Posible refacturación: revisar antes de consolidar.':!r.readOk&&r.readMessage?`Motivo del error: ${r.readMessage}`:r.opportunity;
function bringDiagnosticForward(){
 const table=$('#resultsBody')?.closest('table'),head=table?.querySelector('thead tr');
 if(head?.lastElementChild&&!head.children[1]?.dataset.validationReason){const cell=head.lastElementChild;cell.dataset.validationReason='1';head.insertBefore(cell,head.children[1]);}
 for(const tr of $('#resultsBody')?.rows||[])if(tr.cells.length===16&&!tr.cells[1]?.dataset.validationReason){const cell=tr.cells[15];cell.dataset.validationReason='1';tr.insertBefore(cell,tr.cells[1]);}
}
new MutationObserver(bringDiagnosticForward).observe($('#resultsBody'),{childList:true});
bringDiagnosticForward();

$('#exportExcel').onclick=()=>{
 const original=rows.map(r=>r.opportunity);
 rows.forEach(r=>{r.opportunity=diagnosticFor(r)});
 try{exportExcel()}finally{rows.forEach((r,i)=>{r.opportunity=original[i]})}
};

// The DOM is presentation only. If a late compatibility/role script leaves it
// inconsistent with the validated in-memory rows, restore it from the source
// of truth instead of letting a stale "No compatible" row survive.
let runtimeRepairQueued=false,runtimeRepairing=false;
function runtimeExpected(){
 const active=activeRows(),visible=[...rows].sort((a,b)=>Number(!!a.superseded)-Number(!!b.superseded));
 return{active,visible,invoices:active.length,ok:active.filter(r=>r.readOk).length,review:active.filter(r=>!r.readOk).length};
}
function runtimeDomInSync(){
 const expected=runtimeExpected(),body=$('#resultsBody'),domRows=[...(body?.querySelectorAll('tr:not(.empty)')||[])];
 if(Number($('#statInvoices')?.textContent||0)!==expected.invoices)return false;
 if(Number($('#statOk')?.textContent||0)!==expected.ok)return false;
 if(Number($('#statReview')?.textContent||0)!==expected.review)return false;
 if(domRows.length!==expected.visible.length)return false;
 for(let i=0;i<expected.visible.length;i++){
  const row=expected.visible[i],tr=domRows[i],badge=tr?.querySelector('.status');
  if(!badge)return false;
  if(row.superseded){if(!badge.classList.contains('review'))return false;continue}
  if(row.readOk){if(!badge.classList.contains('ok'))return false}
  else if(!badge.classList.contains('danger'))return false;
 }
 return true;
}
function refreshRuntimeDom(){
 if(runtimeRepairing)return false;
 runtimeRepairing=true;
 try{render();bringDiagnosticForward();return true}
 finally{runtimeRepairing=false}
}
function scheduleRuntimeDomRepair(){
 if(runtimeRepairQueued||runtimeRepairing)return;
 runtimeRepairQueued=true;
 queueMicrotask(()=>{
  runtimeRepairQueued=false;
  if(!runtimeDomInSync())refreshRuntimeDom();
 });
}
const runtimeBody=$('#resultsBody');
if(runtimeBody)new MutationObserver(scheduleRuntimeDomRepair).observe(runtimeBody,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});
for(const selector of ['#statInvoices','#statOk','#statReview']){
 const el=$(selector);if(el)new MutationObserver(scheduleRuntimeDomRepair).observe(el,{childList:true,subtree:true,characterData:true});
}
window.IBTAnalysisRuntime=Object.freeze({
 revision:'ui-sync-2026.11.12.1',
 historySnapshot:(file,parsed)=>{
  if(!file||!analysisByFile.has(file))return null;
  return invoiceIntegrity()?.historySnapshot(activeRows(),parsed,analysisByFile.get(file))||{matched:false};
 },
 snapshot:()=>({
  rows:rows.map(r=>({invoiceNumber:r.invoiceNumber,company:r.company,cups:r.cups,period:r.period,tariff:r.tariff,total:r.total,readOk:!!r.readOk,unsupported:!!r.unsupported,balanced:!!r.balanced,sourceFormat:r.sourceFormat||'',parserVersion:r.parserVersion||'',parserRevision:r.parserRevision||''})),
  stats:(()=>{const x=runtimeExpected();return{invoices:x.invoices,ok:x.ok,review:x.review,domInSync:runtimeDomInSync()}})(),
  parsers:{sea:!!window.IBTSeaParser,naturgy:!!window.IBTNaturgyParser,fenie:!!window.IBTFenieParser,uenergia:!!window.IBTUenergiaParser,repsol:!!window.IBTRepsolParser,som:!!window.IBTSomEnergiaParser}
 }),
 refresh:refreshRuntimeDom
});
scheduleRuntimeDomRepair();
