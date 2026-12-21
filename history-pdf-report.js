(function(root){
'use strict';
const maxEngine=root.IBTHistoryMaximeterEstimates||(typeof module!=='undefined'&&module.exports?require('./history-maximeter-estimates.js'):null);
const numeric=v=>v===null||v===undefined||v===''||typeof v==='boolean'||!Number.isFinite(Number(v))?null:Number(v);
const text=v=>String(v??'').trim();
const eur=v=>numeric(v)===null?'No disponible':numeric(v).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const fmt=(v,d=0)=>numeric(v)===null?'No disponible':numeric(v).toLocaleString('es-ES',{maximumFractionDigits:d});
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const dateLabel=s=>{const [y,m,d]=String(s||'').split('-');return d&&m&&y?d+'/'+m+'/'+y:String(s||'');};
function reportData(input){
  if(!root.IBTHistoryClientExport?.selection)throw Error('No está disponible la selección validada del histórico.');
  const scope=root.IBTHistoryClientExport.selection(input),supplies=[];
  for(const g of scope.groups)for(const supply of g.supplies.values()){
    const all=g.records.filter(r=>r.supply_id===supply.id);
    if(!all.length)continue;
    // The shared validated selection already applies the user's date filters by overlap.
    // Preserve every eligible invoice, including bimonthly periods and historical gaps.
    // Never cut or prorate an invoice at the requested filter boundary.
    const rows=all;
    const from=rows.reduce((min,r)=>r.billing_start<min?r.billing_start:min,rows[0].billing_start);
    const to=rows.reduce((max,r)=>r.billing_end>max?r.billing_end:max,rows[0].billing_end);
    const monthsCovered=new Set(rows.map(r=>r.billing_end.slice(0,7)));
    const requestedFrom=scope.from||'';
    const requestedTo=scope.to||'';
    const nsum=key=>rows.every(r=>numeric(r[key])!==null)?rows.reduce((s,r)=>s+Number(r[key]),0):null;
    const charge=key=>rows.every(r=>numeric(r[key])!==null)?rows.reduce((s,r)=>s+Number(r[key]),0):null;
    const reactive=charge('reactive_cost_eur'),excess=charge('excess_cost_eur');
    const data={client:scope.client,holder:g.holder,supply,cups:supply.cups,rows,from,to,requestedFrom,requestedTo,monthsCovered:monthsCovered.size,
      kwh:nsum('consumption_kwh'),total:nsum('total_eur'),reactive,excess,
      alerts:[],maximeterEstimates:maxEngine?.estimate(rows,g.maximeterEvidence)};
    if(excess!==null&&excess>0)data.alerts.push({kind:'excess',title:'Excesos de potencia',amount:excess,
      why:'La factura incluye recargos por momentos en los que se usa mucha electricidad a la vez.',
      action:'Revisaremos a qué horas se producen los recargos y calcularemos si conviene ajustar la potencia contratada o repartir mejor el uso de los equipos.'});
    if(reactive!==null&&reactive>0)data.alerts.push({kind:'reactive',title:'Energía reactiva',amount:reactive,
      why:'Hay un recargo adicional que podría estar relacionado con el funcionamiento de los equipos eléctricos.',
      action:'Un técnico comprobará qué origina el recargo y si existe algún equipo para corregirlo. Solo después se valorará una solución.'});
    const engine=root.IBTHistoryRecommendations ||
      (typeof require==='function'?require('./history-recommendations.js'):null);
    if(!engine?.build)throw Error('Falta el núcleo común de recomendaciones; no se puede evaluar la potencia.');
    const signal=engine.build({records:maxEngine?.withoutSuspect(rows)??rows,supplies:[supply]}).items
      .find(item=>item.type==='power' && item.supplyId===supply.id);
    if(signal)data.alerts.push({kind:'oversized-power',title:'Posible potencia sobredimensionada',
      amount:null,signal,why:signal.evidence,action:signal.action});
    supplies.push(data);
  }
  if(!supplies.length)throw Error('No hay suministros con datos validados para generar el informe.');
  return supplies;
}

function chartRows(rows,kind){
  const countByMonth=new Map();
  for(const r of rows){const key=r.billing_end.slice(0,7);countByMonth.set(key,(countByMonth.get(key)||0)+1);}
  return rows.map(r=>{
    const n=k=>numeric(r[k]);
    let value=null;
    if(kind==='kwh')value=n('consumption_kwh');
    if(kind==='total')value=n('total_eur');
    if(kind==='price')value=n('energy_cost_eur')!==null&&n('consumption_kwh')>0?n('energy_cost_eur')/n('consumption_kwh'):null;
    if(kind==='unit')value=n('total_eur')!==null&&n('consumption_kwh')>0?n('total_eur')/n('consumption_kwh'):null;
    if(kind==='excess')value=n('excess_cost_eur');
    if(kind==='reactive')value=n('reactive_cost_eur');
    if(kind==='power'){
      const reliable=(maxEngine?.suspect(r)?[]:r.invoice_maximeters||[]).filter(x=>x.reliable===true).map(x=>numeric(x.maximeter_kw)).filter(x=>x!==null);
      value=reliable.length?Math.max(...reliable):null;
    }
    if(kind==='contract'){
      const power=(r.invoice_power_periods||[]).map(x=>numeric(x.contracted_kw)).filter(x=>x!==null&&x>0);
      value=power.length?Math.max(...power):null;
    }
    const parts=r.billing_end.slice(0,7).split('-'),month=months[Number(parts[1])-1]||parts[1];
    const label=(countByMonth.get(r.billing_end.slice(0,7))>1?r.billing_end.slice(8,10)+' ':'')+month+' '+parts[0].slice(2);
    return {label,value,invoice:r.invoice_number};
  });
}
const BRAND={teal:[0,158,143],dark:[27,56,63],muted:[91,112,117],line:[217,230,229],light:[239,248,247],cream:[255,246,233],orange:[209,125,38],red:[190,80,68],blue:[51,113,132]};
function rgb(doc,color,mode='text'){if(mode==='fill')doc.setFillColor(...color);else if(mode==='stroke')doc.setDrawColor(...color);else doc.setTextColor(...color);}
function rect(doc,x,y,w,h,fill=BRAND.light,border=BRAND.line,r=3){
  rgb(doc,fill,'fill');rgb(doc,border,'stroke');doc.setLineWidth(.25);doc.roundedRect(x,y,w,h,r,r,'FD');
}
function txt(doc,value,x,y,size=9,color=BRAND.dark,bold=false,options={}){
  doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);rgb(doc,color);
  doc.text(String(value??''),x,y,options);
}
function wrapped(doc,value,x,y,width=174,size=9,color=BRAND.dark,weight=false,leading=1.28){
  doc.setFont('helvetica',weight?'bold':'normal');doc.setFontSize(size);rgb(doc,color);
  const lines=doc.splitTextToSize(String(value??''),width);
  doc.text(lines,x,y,{lineHeightFactor:leading});
  return y+lines.length*size*.352778*leading;
}
function compactMoney(value){return numeric(value)===null?'No disponible':Number(value).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';}
function fmtShort(value,dec=0){return numeric(value)===null?'No disponible':Number(value).toLocaleString('es-ES',{minimumFractionDigits:dec,maximumFractionDigits:dec});}
function maxValue(rows,key){const vals=chartRows(rows,key).map(x=>x.value).filter(x=>x!==null);return vals.length?Math.max(...vals):null;}
function chargeCount(rows,key){return rows.filter(r=>numeric(r[key])!==null&&Number(r[key])>0).length;}
function maxInvoice(rows,key){return rows.filter(r=>numeric(r[key])!==null).sort((a,b)=>Number(b[key])-Number(a[key]))[0]||null;}
function subtitleCoverage(data){
  return data.rows.length+' facturas validadas · '+data.monthsCovered+' meses con cierre · Sin prorrateo';
}
async function brandLogo(){
  try{
    const img=new Image();img.src='assets/energia-bt-inferior.jpg';
    await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;});
    if(!img.naturalWidth||!img.naturalHeight)throw Error('logo vacío');
    // The existing source is a square, vertically stacked brand mark. Crop its
    // real symbol and original wordmark separately to reproduce the horizontal
    // official reference without distorting either of them.
    const source=document.createElement('canvas');
    source.width=img.naturalWidth;source.height=img.naturalHeight;
    const ctx=source.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,0);
    const pixels=ctx.getImageData(0,0,source.width,source.height).data;
    function cropBand(from,to){
      let minX=source.width,minY=source.height,maxX=-1,maxY=-1;
      for(let y=from;y<to;y++)for(let x=0;x<source.width;x++){
        const i=(y*source.width+x)*4;
        if(pixels[i+3]>20&&(pixels[i]<235||pixels[i+1]<235||pixels[i+2]<235)){
          minX=Math.min(minX,x);maxX=Math.max(maxX,x);
          minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        }
      }
      if(maxX<minX||maxY<minY)throw Error('Componente del logo no localizado');
      const inset=7,x=Math.max(0,minX-inset),y=Math.max(0,minY-inset);
      const w=Math.min(source.width-x,maxX-minX+1+inset*2);
      const h=Math.min(source.height-y,maxY-minY+1+inset*2);
      const part=document.createElement('canvas');part.width=w;part.height=h;
      part.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);
      return {data:part.toDataURL('image/png'),ratio:w/h};
    }
    const symbolEnd=Math.floor(source.height*.75);
    const wordmarkStart=Math.floor(source.height*.77);
    return {symbol:cropBand(0,symbolEnd),wordmark:cropBand(wordmarkStart,source.height)};
  }catch{return null;}
}
function pageShell(doc,data,logo,section){
  // jsPDF opens its first page automatically; never create/delete a dummy page.
  if(doc.internal.getNumberOfPages()>1||doc.__btStarted)doc.addPage();
  doc.__btStarted=true;
  if(logo?.symbol&&logo?.wordmark){
    const symbolW=19,symbolH=symbolW/logo.symbol.ratio;
    const wordW=42,wordH=wordW/logo.wordmark.ratio;
    doc.addImage(logo.symbol.data,'PNG',13,10+(19-symbolH)/2,symbolW,symbolH);
    doc.addImage(logo.wordmark.data,'PNG',33,10+(19-wordH)/2,wordW,wordH);
  }else if(logo?.data&&logo?.ratio){
    const w=55,h=w/logo.ratio;doc.addImage(logo.data,'JPEG',13,10+(19-h)/2,w,h);
  }else txt(doc,'Energía BT',14,21,17,BRAND.teal,true);
  txt(doc,'ELECTRICA BT MALLORCA S.L.',196,15,8,BRAND.muted,false,{align:'right'});
  txt(doc,'ASESORAMIENTO ENERGÉTICO',196,21,8,BRAND.teal,true,{align:'right'});
  rgb(doc,BRAND.teal,'stroke');doc.setLineWidth(.65);doc.line(13,36,197,36);
  txt(doc,section.toUpperCase(),14,44,8.5,BRAND.teal,true);
}
function footer(doc,data,section){
  rgb(doc,BRAND.line,'stroke');doc.setLineWidth(.3);doc.line(13,278,197,278);
  txt(doc,'Energía BT',14,285,8,BRAND.teal,true);
  txt(doc,'La confianza de siempre, ahora en tu factura.',37,285,7.6,BRAND.muted);
  txt(doc,'636 078 960 · energia@electricabt.com',14,291,7.3,BRAND.muted);
  const number=String(doc.internal.getNumberOfPages()).padStart(2,'0');
  txt(doc,'INFORME / '+section.toUpperCase()+' · '+number,196,285,7.2,BRAND.muted,false,{align:'right'});
  txt(doc,'Informe privado para '+String(data.holder?.legal_name||data.client?.name||'cliente'),196,291,7.2,BRAND.muted,false,{align:'right',maxWidth:100});
}
function heading(doc,title,subtitle){
  txt(doc,title,14,54,20,BRAND.dark,true);
  wrapped(doc,subtitle,14,61,181,9,BRAND.muted);
}
function chart(doc,{x=13,y,w=184,h=43,title,rows,kind,color=BRAND.teal,other=null,otherColor=BRAND.orange,unit='',labelValues=false}){
  rect(doc,x,y,w,h,[255,255,255],BRAND.line,3.2);
  txt(doc,title,x+17,y+9,9,BRAND.dark,true);
  const series=chartRows(rows,kind),second=other?chartRows(rows,other):null;
  const values=series.map(p=>p.value).concat(second?second.map(p=>p.value):[]).filter(v=>v!==null);
  if(!values.length){txt(doc,'No existen medidas fiables suficientes para representar esta gráfica',x+13,y+24,8,BRAND.muted);return;}
  const ymax=Math.max(kind==='price'||kind==='unit'?0.01:1,...values)*1.12;
  const left=x+26,right=x+w-10,top=y+(second?21:15),bottom=y+h-12;
  const height=Math.max(2,bottom-top),width=right-left;
  txt(doc,(ymax/1).toLocaleString('es-ES',{maximumFractionDigits:unit==='€/kWh'?3:0}),left-3,top+1,6.1,BRAND.muted,false,{align:'right'});
  txt(doc,(ymax/2).toLocaleString('es-ES',{maximumFractionDigits:unit==='€/kWh'?3:0}),left-3,top+height/2+1,6.1,BRAND.muted,false,{align:'right'});
  txt(doc,'0',left-3,bottom+1,6.1,BRAND.muted,false,{align:'right'});
  rgb(doc,[229,235,236],'stroke');doc.setLineWidth(.18);
  for(let i=0;i<3;i++){const py=top+height*i/2;doc.line(left,py,right,py);}
  const sw=width/Math.max(1,series.length),isLine=kind==='price'||kind==='unit'||kind==='power'||kind==='contract'||!!other;
  const px=i=>left+sw*(i+.5),py=v=>bottom-v/ymax*height;
  if(isLine){
    const drawLine=(points,stroke,dash=false)=>{
      rgb(doc,stroke,'stroke');rgb(doc,stroke,'fill');doc.setLineWidth(.65);
      if(dash)doc.setLineDashPattern([1.5,1.3],0);
      for(let i=1;i<points.length;i++)if(points[i-1].value!==null&&points[i].value!==null)doc.line(px(i-1),py(points[i-1].value),px(i),py(points[i].value));
      doc.setLineDashPattern([],0);
      points.forEach((p,i)=>{if(p.value!==null&&!dash)doc.circle(px(i),py(p.value),.75,'F');});
    };
    drawLine(series,color);if(second)drawLine(second,otherColor,true);
  }else series.forEach((p,i)=>{if(p.value===null)return;rgb(doc,color,'fill');const bw=Math.min(8,sw*.58);doc.rect(px(i)-bw/2,py(p.value),bw,bottom-py(p.value),'F');});
  series.forEach((p,i)=>{if(series.length>16&&i%2)return;txt(doc,p.label,px(i),bottom+5.0,5.5,BRAND.muted,false,{align:'center',maxWidth:sw+2});});
  if(labelValues){
    const peak=Math.max(...values),i=series.findIndex(p=>p.value===peak);
    if(i>=0)txt(doc,fmtShort(peak,2)+(unit==='€'?' €':unit==='kW'?' kW':''),px(i),Math.max(top+2,py(peak)-2),6.2,BRAND.dark,true,{align:'center'});
  }
  if(second){
    rgb(doc,color,'stroke');doc.setLineWidth(.5);doc.line(x+25,y+14,x+31,y+14);
    txt(doc,'Máximo fiable',x+33,y+14.7,6.3,BRAND.muted);
    rgb(doc,otherColor,'stroke');doc.setLineDashPattern([1,1],0);doc.line(x+77,y+14,x+83,y+14);doc.setLineDashPattern([],0);
    txt(doc,'Potencia contratada',x+85,y+14.7,6.3,BRAND.muted);
  }
}
function infoBand(doc,amount,detail){
  rect(doc,13,67,184,17,BRAND.cream,BRAND.line,2.7);
  txt(doc,amount,18,78,15.5,BRAND.red,true);
  txt(doc,detail,192,78,8,BRAND.dark,false,{align:'right',maxWidth:102});
}
function twoColumns(doc,leftTitle,leftText,rightTitle,rightText,y){
  txt(doc,leftTitle,14,y,10,BRAND.teal,true);
  txt(doc,rightTitle,108,y,10,BRAND.teal,true);
  const l=wrapped(doc,leftText,14,y+8,85,9,BRAND.dark);
  const r=wrapped(doc,rightText,108,y+8,86,9,BRAND.dark);
  return Math.max(l,r);
}
function supplyPowerIdentity(supply){
  // Contractual values come from the supply master, never from historical invoices.
  // Empty fields are omitted, not converted to zero or guessed.
  const source=supply?.contracted_power_kw;
  const powers=source&&typeof source==='object'&&!Array.isArray(source)?source:{};
  const periods=[1,2,3,4,5,6].map(period=>{
    const value=numeric(powers['P'+period]);
    return value!==null&&value>0?{period,value}:null;
  }).filter(Boolean);
  const maximum=numeric(supply?.max_contractable_power_kw);
  return {periods,maximum:maximum!==null&&maximum>0?maximum:null};
}
function renderSummary(doc,data,logo){
  pageShell(doc,data,logo,'Informe energético / suministro');
  heading(doc,'Diagnóstico de facturación','Elaborado el '+new Date().toLocaleDateString('es-ES')+' · Datos hasta el '+dateLabel(data.to));
  // The actual invoice period may extend past the requested dates; totals always use complete invoices.
  const scopeLabel=(data.requestedFrom||data.requestedTo)
    ?'Filtro solicitado: '+(data.requestedFrom?dateLabel(data.requestedFrom):'inicio del histórico')+' a '+(data.requestedTo?dateLabel(data.requestedTo):'fin del histórico')+'. Facturas coincidentes completas, sin prorrateo.'
    :'Histórico completo disponible: todas las facturas validadas, sin límite de meses.';
  rect(doc,13,67,184,36,BRAND.light,BRAND.light);
  txt(doc,data.holder?.legal_name||data.client?.name||'Cliente',18,75,11.3,BRAND.dark,true,{maxWidth:160});
  wrapped(doc,data.supply?.address||'Dirección no disponible',18,81.8,112,7.6,BRAND.teal,true,1.08);
  txt(doc,data.cups,18,90,8,BRAND.dark);
  txt(doc,String(data.rows.at(-1)?.tariff||'Tarifa no disponible'),192,83,8,BRAND.dark,false,{align:'right'});
  txt(doc,dateLabel(data.from)+' – '+dateLabel(data.to),192,90,7.3,BRAND.muted,false,{align:'right'});
  const contractPower=supplyPowerIdentity(data.supply);
  if(contractPower.periods.length){
    const labels=contractPower.periods.map(p=>'P'+p.period+': '+fmt(p.value,3));
    txt(doc,'Potencias contratadas (kW): '+labels.slice(0,3).join(' · '),18,96.2,7.1,BRAND.dark,false,{maxWidth:110});
    if(labels.length>3)txt(doc,labels.slice(3).join(' · '),18,100.3,7.1,BRAND.dark,false,{maxWidth:110});
  }
  if(contractPower.maximum!==null){
    txt(doc,'Máx. contratable: '+fmt(contractPower.maximum,3)+' kW',192,98.4,7.1,BRAND.dark,false,{align:'right',maxWidth:62});
  }
  txt(doc,'INDICADORES DEL PERIODO',14,108,9,BRAND.teal,true);
  const metrics=[
    ['CONSUMO',data.kwh===null?'No disponible':fmtShort(data.kwh,2)+' kWh','Sin prorrateo'],
    ['TOTAL FACTURADO',compactMoney(data.total),'Incluidos impuestos'],
    ['EXCESOS DE POTENCIA',compactMoney(data.excess),'Concepto facturado'],
    ['ENERGÍA REACTIVA',compactMoney(data.reactive),'Concepto facturado']
  ];
  metrics.forEach((m,i)=>{
    const x=13+i*46.7;rect(doc,x,113,43.5,32,i>1?BRAND.cream:BRAND.light);
    txt(doc,m[0],x+3.4,119,7.2,BRAND.muted,true,{maxWidth:37});
    txt(doc,m[1],x+3.4,131,11.7,i>1?BRAND.red:BRAND.dark,true,{maxWidth:37});
    txt(doc,m[2],x+3.4,140,6.5,BRAND.muted);
  });
  txt(doc,'ALERTAS Y ASPECTOS A REVISAR',14,154,9,BRAND.teal,true);
  let y=160;
  for(const a of data.alerts.slice(0,3)){
    const isPower=a.kind==='oversized-power';
    rect(doc,13,y,184,20,isPower?BRAND.light:BRAND.cream,BRAND.line,2.5);
    rgb(doc,isPower?BRAND.teal:BRAND.orange,'fill');doc.rect(13,y,1.2,20,'F');
    txt(doc,isPower?'REVISIÓN TÉCNICA · POTENCIA':('PRIORIDAD ALTA · '+(a.kind==='excess'?'EXCESOS':'REACTIVA')),17,y+5,7.2,isPower?BRAND.teal:BRAND.orange,true);
    txt(doc,isPower?'Posible potencia contratada superior a la demanda observada'
      :a.kind==='excess'?'Recargos por usar demasiada potencia a la vez'
      :'Recargos adicionales relacionados con los equipos',17,y+11.5,8.7,BRAND.dark,true);
    const count=chargeCount(data.rows,a.kind==='excess'?'excess_cost_eur':'reactive_cost_eur');
    const summary=isPower
      ?'Señal conservadora con maxímetros fiables. Revisar antes de modificar el contrato.'
      :count+' de '+data.rows.length+' facturas incluyen este coste. Revisión técnica necesaria.';
    wrapped(doc,summary,17,y+17.1,174,7,BRAND.dark);
    y+=22;
  }
  if(!data.alerts.length)wrapped(doc,'No se han identificado cargos positivos validados de excesos ni reactiva. No equivale a certificar que la instalación no presenta incidencias.',16,170,174,9);
  const stepsY=226;
  txt(doc,'PRÓXIMOS PASOS PROPUESTOS',14,stepsY,9,BRAND.teal,true);
  rect(doc,13,stepsY+5,184,30,[255,255,255],BRAND.line);
  const steps=data.alerts.length?data.alerts.slice(0,2).map(x=>x.action):['Revisar la continuidad del histórico y verificar la facturación de los periodos incluidos.'];
  steps.forEach((line,i)=>{
    const sy=stepsY+14+i*12;
    txt(doc,String(i+1).padStart(2,'0'),18,sy,11,BRAND.teal,true);
    wrapped(doc,line,30,sy,160,7.5,BRAND.dark);
  });
  wrapped(doc,scopeLabel,14,264,181,7.0,BRAND.muted);
  txt(doc,'Alcance: '+subtitleCoverage(data)+'. Cargos facturados, no ahorros previstos.',14,278,7,BRAND.muted);
  footer(doc,data,'Resumen');
}
function renderEvolution(doc,data,logo){
  pageShell(doc,data,logo,'Gráficas del informe');
  heading(doc,'Evolución del suministro','Cuatro indicadores reconstruidos de las facturas validadas del histórico.');
  const layouts=[
    {kind:'kwh',title:'Consumo por mes o periodo (kWh)',color:BRAND.teal},
    {kind:'total',title:'Gasto total facturado (€)',color:BRAND.blue},
    {kind:'price',title:'Precio medio del término de energía (€/kWh)',color:BRAND.teal,unit:'€/kWh'},
    {kind:'unit',title:'Coste total efectivo (€/kWh)',color:BRAND.orange,unit:'€/kWh'}
  ];
  layouts.forEach((p,i)=>chart(doc,{x:13,y:69+i*48.8,w:184,h:45,rows:data.rows,...p}));
  txt(doc,subtitleCoverage(data)+'.',14,268,7.6,BRAND.muted);
  footer(doc,data,'Evolución');
}
function renderExcess(doc,data,logo){
  const key='excess_cost_eur',count=chargeCount(data.rows,key),peak=maxInvoice(data.rows,key);
  const measured=maxValue(data.rows,'power'),contract=maxValue(data.rows,'contract');
  pageShell(doc,data,logo,'Alerta 01 · Prioridad alta');
  heading(doc,'Excesos de potencia','Recargos por usar demasiada potencia en ciertos momentos. '+data.rows.length+' facturas revisadas.');
  infoBand(doc,compactMoney(data.excess),count+' de '+data.rows.length+' facturas con cargos');
  chart(doc,{x:13,y:89,w:184,h:69,rows:data.rows,kind:'excess',title:'Excesos de potencia facturados (€ por periodo)',color:BRAND.orange,unit:'€',labelValues:true});
  chart(doc,{x:13,y:163,w:184,h:56,rows:data.rows,kind:'power',other:'contract',title:'Punta máxima registrada y potencia contratada (kW)',color:BRAND.teal,otherColor:BRAND.orange,unit:'kW'});
  const evidence='El recargo aparece en '+count+' de '+data.rows.length+' facturas. '+(measured===null?'Faltan datos fiables sobre los momentos de mayor uso.':'El mayor uso registrado fue de '+fmtShort(measured,2)+' kW.')+(contract===null?' Falta comprobar la potencia del contrato.':' La potencia máxima indicada en el contrato es de '+fmtShort(contract,2)+' kW.');
  twoColumns(doc,'¿Qué hemos visto?',evidence+' Para saber cuándo ocurre hay que revisar cada horario; la factura no identifica qué equipo lo provoca.','¿Qué vamos a hacer?','Revisar los horarios con recargos y calcular qué costaría ajustar el contrato o repartir mejor el uso de los equipos. No se cambiará nada sin comprobarlo.',228);
  txt(doc,'Dato relevante: '+(peak?'Mayor cargo: '+compactMoney(peak[key])+' ('+dateLabel(peak.billing_end)+'). ':'')+'Importe facturado, no ahorro previsto.',14,267,7.3,BRAND.muted,false,{maxWidth:181});
  footer(doc,data,'Excesos');
}
function renderReactive(doc,data,logo){
  const key='reactive_cost_eur',count=chargeCount(data.rows,key),peak=maxInvoice(data.rows,key);
  pageShell(doc,data,logo,'Alerta '+(data.alerts.some(a=>a.kind==='excess')?'02':'01')+' · Prioridad alta');
  heading(doc,'Energía reactiva','Un recargo adicional de la factura que conviene investigar antes de comprar o cambiar equipos.');
  infoBand(doc,compactMoney(data.reactive),count+' de '+data.rows.length+' facturas con importe positivo');
  chart(doc,{x:13,y:90,w:184,h:78,rows:data.rows,kind:'reactive',title:'Energía reactiva facturada (€ por periodo)',color:BRAND.teal,unit:'€',labelValues:true});
  const evidence='Se registran cargos en '+count+' de '+data.rows.length+' facturas. '+(peak?'El mayor importe es '+compactMoney(peak[key])+' en el periodo terminado el '+dateLabel(peak.billing_end)+'. ':'')+'La factura no permite identificar por sí sola el origen exacto.';
  twoColumns(doc,'¿Qué hemos visto?',evidence+' Puede estar relacionado con el funcionamiento de los equipos eléctricos, pero no sabemos cuál lo provoca.','¿Qué vamos a hacer?','Pedir a un técnico que mida la instalación y revise si ya hay algún aparato que evite este recargo. Después valoraremos si conviene ajustar o reparar algo.',176);
  txt(doc,'Evaluación económica',14,229,8.5,BRAND.teal,true);
  wrapped(doc,'Antes de gastar dinero, compararemos el coste de la solución con los recargos actuales. Sin medir no podemos prometer ningún ahorro.',14,236,181,8.1);
  rect(doc,13,250,184,19,BRAND.light,BRAND.line,2.5);
  txt(doc,'CRITERIO DE ACTUACIÓN',17,256,7.8,BRAND.teal,true);
  wrapped(doc,'Primero comprobar el origen · Después valorar opciones · Finalmente revisar las próximas facturas.',17,262,175,7.6);
  footer(doc,data,'Reactiva');
}
// One technical sheet per detected alert: retain the original graph and alert layout.
function renderTechnicalRequirements(doc,data,logo,kind){
  const rules=root.IBTTechnicalFieldActions || (typeof require==='function'?require('./technical-field-actions.js'):null);
  if(!rules)throw Error('Falta el núcleo de actuaciones técnicas; no se puede generar un informe incompleto.');
  const guidance=kind==='excess'?rules.supplyExcessGuidance({...data,rows:maxEngine?.withoutSuspect(data.rows)??data.rows}):rules.supplyReactiveGuidance(data);
  const section=kind==='excess'?'Requisitos potencia':'Requisitos reactiva';
  const textHeight=(value,width,size,leading=1.28)=>{
    doc.setFont('helvetica','normal');
    doc.setFontSize(size);
    return doc.splitTextToSize(String(value??''),width).length*size*.352778*leading;
  };
  const pageEnd=258; // 267: disclaimer; 278: fixed corporate footer
  const finishPage=()=>{
    txt(doc,'Las facturas indican qué se ha cobrado, pero no permiten saber qué obras o reparaciones hacen falta.',14,268,7.2,BRAND.muted,false,{maxWidth:180});
    footer(doc,data,section);
  };
  pageShell(doc,data,logo,kind==='excess'?'Requisitos · Potencia':'Requisitos · Reactiva');
  heading(doc,'Qué podemos hacer para reducir estos recargos',kind==='excess'
    ?'Pasos para comprobar si conviene cambiar la potencia contratada'
    :'Pasos para averiguar el origen del recargo por energía reactiva');
  rect(doc,13,72,184,30,BRAND.light,BRAND.line);
  txt(doc,guidance.title,18,80,10,BRAND.teal,true);
  wrapped(doc,guidance.explanation,18,87,173,8.5,BRAND.dark);
  txt(doc,'QUÉ VAMOS A COMPROBAR Y EN QUÉ ORDEN',14,113,9,BRAND.teal,true);
  let y=123;
  function nextPage(){
    finishPage();
    pageShell(doc,data,logo,kind==='excess'?'Requisitos · Potencia (continuación)':'Requisitos · Reactiva (continuación)');
    txt(doc,'Qué podemos hacer para reducir estos recargos',14,58,14,BRAND.dark,true);
    txt(doc,'CONTINUACIÓN · QUÉ VAMOS A COMPROBAR',14,72,9,BRAND.teal,true);
    y=84;
  }
  function ensureSpace(height){
    if(y+height>pageEnd)nextPage();
  }
  guidance.requirements.forEach((item,index)=>{
    const height=Math.max(19,textHeight(item,160,8.5)+9);
    ensureSpace(height);
    txt(doc,String(index+1).padStart(2,'0'),16,y,8.5,BRAND.orange,true);
    wrapped(doc,item,30,y,160,8.5,BRAND.dark);
    y+=height;
  });
  const costHeight=9+8+textHeight(guidance.costs,181,8.5)+11;
  const statusHeight=Math.max(25,14+textHeight(guidance.status,175,8)+5);
  // Keep the spending decision and pending checks together on one page.
  y+=4;
  ensureSpace(costHeight+statusHeight+7);
  txt(doc,'ANTES DE GASTAR DINERO',14,y,9,BRAND.teal,true);
  y=wrapped(doc,guidance.costs,14,y+8,181,8.5,BRAND.dark)+10;
  rect(doc,13,y,184,statusHeight,BRAND.cream,BRAND.line);
  txt(doc,'QUÉ FALTA POR CONFIRMAR',17,y+7,8,BRAND.orange,true);
  wrapped(doc,guidance.status,17,y+14,175,8,BRAND.dark);
  finishPage();
}
function renderPowerOversizing(doc,data,logo){
  const alert=data.alerts.find(a=>a.kind==='oversized-power');
  if(!alert)return;
  const signal=alert.signal;
  if(!signal?.measurements?.length)return;
  pageShell(doc,data,logo,'Revisión · Potencia contratada');
  heading(doc,'Posible potencia sobredimensionada','Señal para revisión técnica, no propuesta automática de reducción ni ahorro garantizado.');
  rect(doc,13,67,184,34,BRAND.light,BRAND.line);
  wrapped(doc,signal.evidence,18,76,173,8.5,BRAND.dark);
  txt(doc,'CONTRATADA FRENTE A MÁXIMO OBSERVADO',14,113,9,BRAND.teal,true);
  rect(doc,13,119,184,9,BRAND.dark,BRAND.dark,1);
  txt(doc,'PERIODO',17,125,7.3,[255,255,255],true);
  txt(doc,'CONTRATADA',53,125,7.3,[255,255,255],true);
  txt(doc,'MAX. FIABLE',101,125,7.3,[255,255,255],true);
  txt(doc,'USO MÁXIMO',155,125,7.3,[255,255,255],true);
  let y=134;
  for(const row of signal.measurements){
    rect(doc,13,y-5,184,11,BRAND.light,BRAND.line,1);
    txt(doc,'P'+row.period,17,y+2,8.4,BRAND.dark,true);
    txt(doc,fmtShort(row.contracted,3)+' kW',53,y+2,8.2,BRAND.dark);
    txt(doc,fmtShort(row.maximum,3)+' kW',101,y+2,8.2,BRAND.dark);
    txt(doc,fmtShort(row.ratio*100,1)+' %',155,y+2,8.2,BRAND.dark,true);
    y+=12;
  }
  const actionY=Math.max(202,y+6);
  txt(doc,'QUÉ CONVIENE REVISAR',14,actionY,9,BRAND.teal,true);
  const endAction=wrapped(doc,signal.action,14,actionY+8,181,8.2,BRAND.dark);
  const caveatY=Math.max(endAction+7,230);
  if(caveatY<257)wrapped(doc,'Criterio interno, no umbral legal. Sin propuesta de kW ni ahorro calculado. Revisar estacionalidad, curva de carga y coste contractual antes de decidir.',14,caveatY,181,7.4,BRAND.muted);
  footer(doc,data,'Revisión potencia');
}
function renderMaximeterEstimates(doc,data,logo){
  const affected=data.rows.filter(r=>data.maximeterEstimates?.has(r.id));
  for(let offset=0;offset<affected.length;offset+=12){
    pageShell(doc,data,logo,'Histórico · Maxímetros');
    heading(doc,'Maxímetros no confirmados','Estimaciones orientativas, no picos reales ni base para cambiar la potencia.');
    wrapped(doc,'En estas facturas, los máximos coinciden con la potencia contratada en todos los periodos. No se muestran como medidas. Se usa la media de máximos válidos de al menos tres meses anteriores comparables del mismo suministro y periodo.',14,65,181,8.5,BRAND.dark);
    const x=p=>50+24*p;
    rect(doc,13,91,184,9,BRAND.dark,BRAND.dark,1);
    txt(doc,'FIN DE FACTURA',16,97,7.2,[255,255,255],true);
    for(let p=1;p<=6;p++)txt(doc,'P'+p+' · kW',x(p-1),97,7,[255,255,255],true);
    affected.slice(offset,offset+12).forEach((row,i)=>{
      const y=108+i*12, estimate=data.maximeterEstimates.get(row.id);
      if(i%2===0)rect(doc,13,y-5,184,11,BRAND.light,BRAND.line,1);
      txt(doc,dateLabel(row.billing_end),16,y,7.3,BRAND.dark);
      for(let p=1;p<=6;p++){
        const e=estimate[p];
        txt(doc,e?fmtShort(e.kw,3):'Sin dato',x(p-1),y,7.5,BRAND.dark);
        if(e)txt(doc,e.months+' meses',x(p-1),y+3.4,6.6,BRAND.muted);
      }
    });
    footer(doc,data,'Maxímetros no confirmados');
  }
}
function renderSupply(jsPDF,data,logo){
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
  renderSummary(doc,data,logo);
  renderEvolution(doc,data,logo);
  if(data.alerts.some(a=>a.kind==='excess'))renderExcess(doc,data,logo);
  if(data.alerts.some(a=>a.kind==='reactive'))renderReactive(doc,data,logo);
  if(data.alerts.some(a=>a.kind==='oversized-power'))renderPowerOversizing(doc,data,logo);
  if(data.alerts.some(a=>a.kind==='excess'))renderTechnicalRequirements(doc,data,logo,'excess');
  if(data.alerts.some(a=>a.kind==='reactive'))renderTechnicalRequirements(doc,data,logo,'reactive');
  if(data.maximeterEstimates?.size)renderMaximeterEstimates(doc,data,logo);
  doc.setProperties({title:'Informe energético · '+data.cups,subject:'Informe de facturación por suministro',author:'ELECTRICA BT MALLORCA S.L.'});
  return doc;
}
const PDF_CDN_SOURCES=Object.freeze([
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://unpkg.com/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js'
]);
const PDF_CDN_INTEGRITY='sha384-en/ztfPSRkGfME4KIm05joYXynqzUgbsG5nMrj/xEFAHXkeZfO3yMK8QQ+mP7p1/';
let pdfLoadPromise=null;
function loadScript(src){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;script.integrity=PDF_CDN_INTEGRITY;script.async=true;script.crossOrigin='anonymous';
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
function periodFileSuffix(data) {
  const day=value=>String(value||'').replace(/-/g,'');
  return (data.requestedFrom||data.requestedTo?'SELECCION_':'HISTORICO_')+day(data.requestedFrom||data.from)+'_'+day(data.requestedTo||data.to);
}
async function exportSelection(input,options={}){
  const jsPDF=await ensurePdfLibrary();
  const reports=reportData(input),logo=await brandLogo(),files=[];
  for(const r of reports){
    if(options.stillCurrent&&!options.stillCurrent())throw Error('La selección ha cambiado: vuelve a generar los informes.');
    const doc=renderSupply(jsPDF,r,logo);
    files.push({name:'ENERGIA_BT_'+text(r.cups).replace(/[^a-zA-Z0-9]/g,'')+'_'+periodFileSuffix(r)+'.pdf',blob:doc.output('blob')});
  }
  if(options.stillCurrent&&!options.stillCurrent())throw Error('La selección ha cambiado: vuelve a generar los informes.');
  if(files.length===1){const url=URL.createObjectURL(files[0].blob),a=document.createElement('a');a.href=url;a.download=files[0].name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  else{if(!root.JSZip)throw Error('Falta el compresor ZIP.');const zip=new root.JSZip();files.forEach(f=>zip.file(f.name,f.blob));const blob=await zip.generateAsync({type:'blob'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ENERGIA_BT_INFORMES_'+(input.from||input.to?'PERIODO_SELECCIONADO':'HISTORICO_COMPLETO')+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  return {files:files.length,records:reports.reduce((n,r)=>n+r.rows.length,0)};
}
const api=Object.freeze({reportData,chartRows,renderSupply,ensurePdfLibrary,exportSelection});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.IBTHistoryPdfReport=api;
})(typeof globalThis!=='undefined'?globalThis:this);
