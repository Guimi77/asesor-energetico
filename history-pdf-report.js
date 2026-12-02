(function(root){
'use strict';
const numeric=v=>v===null||v===undefined||v===''||typeof v==='boolean'||!Number.isFinite(Number(v))?null:Number(v);
const text=v=>String(v??'').trim();
const eur=v=>numeric(v)===null?'No disponible':numeric(v).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const fmt=(v,d=0)=>numeric(v)===null?'No disponible':numeric(v).toLocaleString('es-ES',{maximumFractionDigits:d});
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const dateLabel=s=>{const [y,m,d]=String(s||'').split('-');return d&&m&&y?d+'/'+m+'/'+y:String(s||'');};
function startOfWindow(last){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(last))throw Error('Fecha final del histórico no válida.');
  const d=new Date(last+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-12);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);
}
function monthIndex(value){const s=String(value||'').slice(0,7);return /^\d{4}-\d{2}$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:null;}
function coverageCheck(rows,now=new Date()){
  if(!rows.length)return {ok:false,reason:'No existen facturas validadas para este suministro.'};
  const latest=rows.map(r=>r.billing_end).sort().at(-1);
  const lastDate=new Date(latest+'T00:00:00Z');
  const current=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
  if(!Number.isFinite(lastDate.getTime())||lastDate>current)return {ok:false,reason:'La fecha del último periodo facturado no es fiable.'};
  // Give the most recent invoice up to 60 days to arrive, including the billing delay.
  if((current-lastDate)/86400000>60)return {ok:false,reason:'La última factura es del '+dateLabel(latest)+'. Actualiza el histórico antes de generar el informe.'};
  const endMonth=monthIndex(latest);
  const covered=new Set(rows.map(r=>monthIndex(r.billing_end)));
  const missing=[];for(let i=0;i<6;i++)if(!covered.has(endMonth-i))missing.push(endMonth-i);
  if(missing.length)return {ok:false,reason:'Faltan '+missing.length+' de los últimos 6 meses consecutivos de facturación. Actualiza el histórico.'};
  return {ok:true,monthsCovered:covered.size};
}
function reportData(input,options={}){
  if(!root.IBTHistoryClientExport?.selection)throw Error('No está disponible la selección validada del histórico.');
  const scope=root.IBTHistoryClientExport.selection(input),supplies=[];
  for(const g of scope.groups)for(const supply of g.supplies.values()){
    const all=g.records.filter(r=>r.supply_id===supply.id);
    if(!all.length)continue;
    const end=[...all].map(r=>r.billing_end).sort().at(-1);
    const from=startOfWindow(end);
    // Never prorate, because the period-level invoice data cannot be split reliably.
    const rows=all.filter(r=>r.billing_start>=from&&r.billing_end<=end);
    const coverage=coverageCheck(rows,options.now||new Date());
    if(!coverage.ok)throw Error('CUPS '+supply.cups+': '+coverage.reason);
    const monthsCovered=new Set(rows.map(r=>r.billing_end.slice(0,7)));
    const nsum=key=>rows.every(r=>numeric(r[key])!==null)?rows.reduce((s,r)=>s+Number(r[key]),0):null;
    const charge=key=>rows.every(r=>numeric(r[key])!==null)?rows.reduce((s,r)=>s+Number(r[key]),0):null;
    const reactive=charge('reactive_cost_eur'),excess=charge('excess_cost_eur');
    const data={client:scope.client,holder:g.holder,supply,cups:supply.cups,rows,from,to:end,monthsCovered:monthsCovered.size,
      kwh:nsum('consumption_kwh'),total:nsum('total_eur'),reactive,excess,
      alerts:[]};
    if(excess!==null&&excess>0)data.alerts.push({kind:'excess',title:'Excesos de potencia',amount:excess,
      why:'Se han registrado cargos por excesos de potencia. Debe revisarse la demanda medida frente a la potencia contratada por periodo.',
      action:'Solicitar curva cuarto-horaria, localizar puntas y simular potencias P1-P6 junto con el coste fijo antes de modificar el contrato.'});
    if(reactive!==null&&reactive>0)data.alerts.push({kind:'reactive',title:'Energía reactiva',amount:reactive,
      why:'Existen cargos por energía reactiva. La factura por sí sola no determina qué equipos los originan.',
      action:'Comprobar el factor de potencia y la medición por periodos. Revisar la compensación existente y dimensionar correcciones solo tras medir.'});
    supplies.push(data);
  }
  if(!supplies.length)throw Error('No hay suministros con datos validados para generar el informe.');
  return supplies;
}
function chartRows(rows,kind){
  return rows.map(r=>{
    let value=null;
    if(kind==='kwh')value=numeric(r.consumption_kwh);
    if(kind==='total')value=numeric(r.total_eur);
    if(kind==='price'){const e=numeric(r.energy_cost_eur),k=numeric(r.consumption_kwh);value=e!==null&&k>0?e/k:null;}
    if(kind==='unit'){const e=numeric(r.total_eur),k=numeric(r.consumption_kwh);value=e!==null&&k>0?e/k:null;}
    if(kind==='excess')value=numeric(r.excess_cost_eur);
    if(kind==='reactive')value=numeric(r.reactive_cost_eur);
    if(kind==='power'){
      const m=(r.invoice_maximeters||[]).filter(v=>v.reliable===true).map(v=>numeric(v.maximeter_kw)).filter(v=>v!==null);
      value=m.length?Math.max(...m):null;
    }
    const [y,m]=r.billing_end.slice(0,7).split('-');
    const label=(months[Number(m)-1]||m)+' '+y.slice(-2);
    return {label,value};
  });
}
function buildChart(doc,x,y,w,h,rows,kind,title,color){
  doc.setDrawColor(224,233,233);doc.roundedRect(x,y,w,h,3,3);
  doc.setFont('helvetica','bold');doc.setFontSize(10);doc.setTextColor(33,62,70);doc.text(title,x+7,y+9);
  const pts=chartRows(rows,kind),values=pts.map(p=>p.value).filter(v=>v!==null);
  if(!values.length){doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text('Datos insuficientes para mostrar la gráfica',x+8,y+28);return;}
  const ymax=Math.max(...values,0)*1.12||1;
  const left=x+17,bottom=y+h-17,top=y+18,cw=w-27,ch=bottom-top;
  doc.setDrawColor(232,237,239);for(let i=0;i<4;i++){const gy=bottom-ch*i/3;doc.line(left,gy,left+cw,gy);}
  doc.setFont('helvetica','normal');doc.setFontSize(6);doc.setTextColor(110,123,128);
  const sw=cw/pts.length;
  pts.forEach((p,i)=>{
    const xx=left+i*sw+sw/2;
    if(p.value!==null){
      if(kind==='price'||kind==='unit'||kind==='power'){
        const yy=bottom-p.value/ymax*ch;doc.setFillColor(...color);doc.circle(xx,yy,1.4,'F');
        if(i>0&&pts[i-1].value!==null){const py=bottom-pts[i-1].value/ymax*ch;doc.setDrawColor(...color);doc.line(xx-sw,py,xx,yy);}
      }else{doc.setFillColor(...color);doc.rect(xx-Math.min(sw*.3,4),bottom-p.value/ymax*ch,Math.min(sw*.6,8),p.value/ymax*ch,'F');}
    }
    if(pts.length<=15)doc.text(p.label,xx,bottom+5,{align:'center',maxWidth:sw+2});
  });
}
async function brandLogo(){
  try{const img=new Image();img.crossOrigin='anonymous';img.src='assets/energia-bt-inferior.jpg';
    await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;});const c=document.createElement('canvas');
    c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);
    return {data:c.toDataURL('image/jpeg',.9),ratio:c.width/c.height};
  }catch{return null;}
}
function newPage(doc,data,logo,section){
  doc.addPage();const width=210;
  if(logo){const w=49,h=Math.min(18,w/logo.ratio);doc.addImage(logo.data,'JPEG',13,9,w,h);}
  else{doc.setFont('helvetica','bold');doc.setFontSize(17);doc.setTextColor(0,165,146);doc.text('Energía BT',14,20);}
  doc.setFont('helvetica','bold');doc.setFontSize(9);doc.setTextColor(15,118,108);doc.text('ELECTRICA BT MALLORCA S.L.',196,15,{align:'right'});
  doc.setFontSize(8);doc.text('ASESORAMIENTO ENERGÉTICO',196,20,{align:'right'});
  doc.setDrawColor(0,179,156);doc.setLineWidth(.7);doc.line(13,31,197,31);
  doc.setFontSize(8);doc.setTextColor(15,125,114);doc.text(section.toUpperCase(),14,39);
}
function footer(doc,data){
  const n=doc.internal.getNumberOfPages();doc.setDrawColor(224,232,231);doc.line(13,280,197,280);
  doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(0,148,132);doc.text('Energía BT',14,286);
  doc.setFont('helvetica','normal');doc.setTextColor(96,111,116);doc.text('La confianza de siempre, ahora en tu factura.',35,286);
  doc.text('636 078 960 · energia@electricabt.com',14,291);
  doc.text('Informe privado · '+text(data.cups)+' · '+n,196,291,{align:'right'});
}
function header(doc,title,subtitle){
  doc.setFont('helvetica','bold');doc.setFontSize(21);doc.setTextColor(25,57,65);
  doc.text(title,14,51);doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(100,115,119);
  doc.text(subtitle,14,59,{maxWidth:182});
}
function paragraph(doc,str,x,y,maxWidth=180,fontSize=10){
  doc.setFont('helvetica','normal');doc.setFontSize(fontSize);doc.setTextColor(42,65,70);
  const lines=doc.splitTextToSize(str,maxWidth);doc.text(lines,x,y);return y+lines.length*fontSize*.48+4;
}
function kpi(doc,label,value,x,y){
  doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setTextColor(91,106,108);doc.text(label,x,y);
  doc.setFontSize(13);doc.setTextColor(28,66,73);doc.text(String(value),x,y+9,{maxWidth:43});
}
function renderSupply(jsPDF,data,logo){
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
  newPage(doc,data,logo,'Informe energético / suministro'); // first addPage produces a blank first sheet; remove below
  doc.deletePage(1);
  header(doc,'Diagnóstico de facturación',dateLabel(data.from)+' a '+dateLabel(data.to)+' · Últimos 12 meses hasta el cierre');
  doc.setFillColor(240,249,247);doc.roundedRect(13,66,184,30,3,3,'F');
  doc.setFont('helvetica','bold');doc.setFontSize(12);doc.setTextColor(26,65,71);
  doc.text(text(data.holder?.legal_name||data.client?.name||'Cliente'),18,75,{maxWidth:173});
  doc.setFontSize(10);doc.text(text(data.cups),18,84);
  doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text(text(data.supply.address||''),18,91,{maxWidth:172});
  kpi(doc,'CONSUMO',data.kwh===null?'Sin dato':fmt(data.kwh,2)+' kWh',15,109);
  kpi(doc,'TOTAL FACTURADO',eur(data.total),64,109);
  kpi(doc,'EXCESOS',eur(data.excess),113,109);
  kpi(doc,'REACTIVA',eur(data.reactive),159,109);
  doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(0,145,131);doc.text('ALERTAS Y ASPECTOS A REVISAR',14,147);
  let y=159;
  for(const a of data.alerts){doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(28,65,72);
    doc.text(a.title+' · '+eur(a.amount),16,y);y=paragraph(doc,a.why,16,y+7,176,9)+7;}
  if(!data.alerts.length)y=paragraph(doc,'No se han detectado cargos positivos de excesos o reactiva con los campos disponibles. Esto no equivale a certificar que la instalación no presenta incidencias.',16,y,175,9);
  doc.setFont('helvetica','bold');doc.setTextColor(0,145,131);doc.setFontSize(11);doc.text('OBSERVACIONES SOBRE LOS DATOS',14,Math.max(215,y+6));
  paragraph(doc,data.rows.length+' facturas completas incluidas. '+data.monthsCovered+' meses de cierre representados. Facturas que cruzan el límite inicial del periodo no se prorratean.',14,Math.max(223,y+14),181,9);
  paragraph(doc,'Los importes son cargos facturados, no ahorros garantizados. No se proponen cambios automáticos sin validación técnica y contractual.',14,263,178,8);
  footer(doc,data);
  newPage(doc,data,logo,'Gráficas del informe');header(doc,'Evolución del suministro','Datos por periodo facturado, sin prorrateo ni meses inventados');
  buildChart(doc,13,66,184,45,data.rows,'kwh','Consumo por factura (kWh)',[0,179,158]);
  buildChart(doc,13,116,184,45,data.rows,'total','Gasto total facturado (€)',[43,112,127]);
  buildChart(doc,13,166,184,45,data.rows,'price','Precio medio de energía (€/kWh)',[10,146,136]);
  buildChart(doc,13,216,184,45,data.rows,'unit','Coste efectivo (€/kWh)',[205,128,40]);
  footer(doc,data);
  for(let i=0;i<data.alerts.length;i++){
    const a=data.alerts[i];newPage(doc,data,logo,'Alerta '+(i+1)+' · Revisión técnica');
    header(doc,a.title,'Concepto facturado durante el periodo seleccionado');
    doc.setFillColor(251,246,236);doc.roundedRect(13,67,184,21,3,3,'F');
    doc.setTextColor(160,77,65);doc.setFont('helvetica','bold');doc.setFontSize(17);doc.text(eur(a.amount),19,81);
    buildChart(doc,13,99,184,72,data.rows,a.kind,a.title+' facturados (€ por periodo)',a.kind==='excess'?[209,128,39]:[0,179,158]);
    if(a.kind==='excess')buildChart(doc,13,177,184,36,data.rows,'power','Máximo fiable registrado (kW)',[0,149,139]);
    let ty=a.kind==='excess'?220:181;
    doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(0,143,130);doc.text('¿Qué significa?',15,ty);
    ty=paragraph(doc,a.why,15,ty+8,177,9);
    doc.setFont('helvetica','bold');doc.setFontSize(11);doc.setTextColor(0,143,130);doc.text('Qué debemos comprobar',15,ty+3);
    paragraph(doc,a.action,15,ty+10,177,8);
    footer(doc,data);
  }
  return doc;
}
const PDF_CDN_SOURCES=Object.freeze([
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://unpkg.com/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js'
]);
let pdfLoadPromise=null;
function loadScript(src){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;script.async=true;script.crossOrigin='anonymous';
    script.onload=()=>root.jspdf?.jsPDF?resolve(root.jspdf.jsPDF):reject(Error('jsPDF no está disponible tras cargar '+new URL(src).hostname));
    script.onerror=()=>reject(Error('No se pudo cargar '+new URL(src).hostname));
    (document.head||document.body).appendChild(script);
  });
}
async function ensurePdfLibrary(){
  if(root.jspdf?.jsPDF)return root.jspdf.jsPDF;
  if(pdfLoadPromise)return pdfLoadPromise;
  pdfLoadPromise=(async()=>{
    for(const src of PDF_CDN_SOURCES){
      try{return await loadScript(src);}catch(error){if(root.jspdf?.jsPDF)return root.jspdf.jsPDF;}
    }
    throw Error('No se puede cargar el generador PDF desde las fuentes disponibles. Comprueba la conexión o el bloqueo de scripts externos del navegador.');
  })();
  try{return await pdfLoadPromise;}finally{pdfLoadPromise=null;}
}
async function exportSelection(input,options={}){
  const jsPDF=await ensurePdfLibrary();
  const reports=reportData(input),logo=await brandLogo(),files=[];
  for(const r of reports){
    if(options.stillCurrent&&!options.stillCurrent())throw Error('La selección ha cambiado: vuelve a generar los informes.');
    const doc=renderSupply(jsPDF,r,logo);
    files.push({name:'ENERGIA_BT_'+text(r.cups).replace(/[^a-zA-Z0-9]/g,'')+'_12_MESES.pdf',blob:doc.output('blob')});
  }
  if(options.stillCurrent&&!options.stillCurrent())throw Error('La selección ha cambiado: vuelve a generar los informes.');
  if(files.length===1){const url=URL.createObjectURL(files[0].blob),a=document.createElement('a');a.href=url;a.download=files[0].name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  else{if(!root.JSZip)throw Error('Falta el compresor ZIP.');const zip=new root.JSZip();files.forEach(f=>zip.file(f.name,f.blob));const blob=await zip.generateAsync({type:'blob'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ENERGIA_BT_INFORMES_12_MESES.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  return {files:files.length,records:reports.reduce((n,r)=>n+r.rows.length,0)};
}
const api=Object.freeze({startOfWindow,coverageCheck,reportData,chartRows,ensurePdfLibrary,exportSelection});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.IBTHistoryPdfReport=api;
})(typeof globalThis!=='undefined'?globalThis:this);
