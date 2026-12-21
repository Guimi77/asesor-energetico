/* Renderer for the public allowlisted model. Never receives the internal quote. */
(function(root){
'use strict';
const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const decimal=(n,d=6)=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
const labelDate=s=>s?s.split('-').reverse().join('/'):'Pendiente';
function render(jsPDF,model,logo=null){
 if(!model||model.schema!=='ebt-client-offer-v1'||!['prices','comparison','invoice_comparison','alta_estimate'].includes(model.kind))throw Error('Modelo p\u00fablico no v\u00e1lido.');
 const invoiceOnly=model.kind==='invoice_comparison',alta=model.kind==='alta_estimate';
 const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
 const teal=[0,107,104],ink=[25,50,50],muted=[80,103,102],pale=[234,245,243],mint=[206,242,235];
 let y=0,page=0;
 const num=(v,d=6)=>v==null?'—':decimal(v,d);
 const qty=v=>v==null?'—':new Intl.NumberFormat('es-ES',{maximumFractionDigits:3}).format(v);
 function text(s,x,top,size=10,bold=false,color=ink,align='left'){doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);doc.text(String(s),x,top,{align});}
 function start(){if(page)doc.addPage();page++;if(logo){const w=Math.min(22.225,17.8*logo.ratio);doc.addImage(logo.data,'JPEG',15,14.5,w,w/logo.ratio);}
 text('ENERGÍA BT / ESTUDIO ENERGÉTICO',44,17.5,8,true,muted);
 text('Tu electricidad, más clara',44,27,24,true,teal);
 text(alta?'Oferta orientativa de alta nueva':invoiceOnly?'Factura de referencia frente a oferta':model.annual?'Comparativa anual de suministro eléctrico':'Comparativa de suministro eléctrico',44,33,10,false,muted);y=44;}
 function need(h){if(y+h>273)start();}
 function paragraph(s,size=9,color=muted){doc.setFont('helvetica','normal');doc.setFontSize(size);const lines=doc.splitTextToSize(String(s),180);need(lines.length*4+2);for(const l of lines){text(l,15,y,size,false,color);y+=4;}y+=2;}
 function heading(s){need(15);text(s,15,y,13,true,teal);y+=5;}
 function row(values,widths,{header=false,shade=false,bold=false}={}){need(7.5);if(header||shade){doc.setFillColor(...(header?teal:pale));doc.rect(15,y,180,7.5,'F');}let x=15;values.forEach((v,i)=>{text(v,i?x+widths[i]-3:x+3,y+5,header?8.3:9.2,header||bold,header?[255,255,255]:ink,i?'right':'left');x+=widths[i];});y+=7.5;}
 start();
 text(model.identity.name||'Suministro eléctrico',15,y,12,true,teal);y+=7;
 if(model.identity.address)paragraph('Suministro · '+model.identity.address);
 paragraph([model.identity.cups?'CUPS '+model.identity.cups:'','Tarifa de acceso '+model.access].filter(Boolean).join(' · '));
 paragraph('Oferta: '+model.offer+' · '+labelDate(model.date)+(model.validUntil?' · Válida hasta '+labelDate(model.validUntil):''));
 const retailer=model.retailer==='Feníe Energía'?'Feníe Energía':'Energía BT';
 if(model.retailer)paragraph('Comercializadora propuesta: '+retailer);
 if(alta){
   heading('Consumo anual estimado: '+qty(model.estimate.consumption)+' kWh');
   paragraph(model.notes[0]);
 }
 const compare=invoiceOnly||model.kind==='comparison',summary=model.annual||model.invoice;
 if(compare){
 y+=6;need(39);
 const cards=[['COSTE ACTUAL',summary.current,invoiceOnly?'Factura de referencia':'Comercializadora actual'],['COSTE PROPUESTO',summary.offered,retailer]];
 if(!invoiceOnly)cards.push([summary.saving<0?'SOBRECOSTE ESTIMADO':'AHORRO ESTIMADO',summary.saving,summary.percent==null?'':num(summary.percent,2)+' %']);
 cards.forEach((c,i)=>{const x=15+i*(invoiceOnly?92:61);doc.setFillColor(...(i===2?mint:[255,255,255]));doc.setDrawColor(193,222,219);doc.rect(x,y,invoiceOnly?88:58,31,i===2?'F':'FD');text(c[0],x+4,y+7,8,true,teal);text(money(c[1]),x+4,y+18,19,true,i?teal:ink);text(c[2],x+4,y+25,8,false,muted);});y+=34;
 if(invoiceOnly)paragraph('Del '+labelDate(model.invoice.from)+' al '+labelDate(model.invoice.to)+' ('+model.invoice.days+' días). Se aplican los precios de la oferta al mismo consumo, potencia y días de la factura.',8);
 else paragraph(model.annual?'Anual estimado ('+model.annual.days+' días) · Potencia y energía antes de impuestos.':'Última factura ('+model.invoice.days+' días) · Potencia y energía antes de impuestos.',8);
 }
 for(const kind of ['power','energy']){
 if(invoiceOnly)need(18+7.5*(model.rates[kind].length+(kind==='energy'?1:0)));
 y+=5;heading(kind==='power'?(alta?'Potencia prevista':'Potencia contratada'):(alta?'Consumo estimado por periodo':'Energía consumida'));
 const unit=kind==='power'?'€/kW/día':'€/kWh';
 const widths=alta?[26,45,57,52]:compare?[36,31.4,57.1,55.5]:[45,135];
 row(alta?['Periodo',kind==='power'?'Potencia (kW)':'Consumo anual (kWh)',retailer+' ('+unit+')','Coste anual (€)']:compare?['Periodo',kind==='power'?'Potencia (kW)':model.annual?'Consumo anual (kWh)':'Consumo periodo (kWh)','Actual ('+unit+')',retailer+' ('+unit+')']:['Periodo',retailer+' ('+unit+')'],widths,{header:true});
 model.rates[kind].forEach((r,i)=>{const d=model.detail?.[kind]?.[i];row(alta?['P'+r.period,qty(d.quantity),num(r.price),money(d.offered)]:compare?['P'+r.period,qty(d?.quantity),num(d?.currentPrice),num(r.price)]:['P'+r.period,num(r.price)],widths,{shade:i%2===1});});
 if(compare&&kind==='energy'){const rows=model.detail.energy,total=rows.reduce((s,r)=>s+r.quantity,0);row(['Total y precio medio',qty(total),total?num(rows.reduce((s,r)=>s+r.current,0)/total):'—',total?num(rows.reduce((s,r)=>s+r.offered,0)/total):'—'],widths,{shade:true,bold:true});}
 }
 if(alta){
   need(45);y+=6;heading('Coste estimado de potencia y energía');
   const widths=[120,60];
   row(['Potencia / año',money(model.estimate.power)],widths);
   row(['Energía / año',money(model.estimate.energy)],widths,{shade:true});
   row(['Total anual estimado ('+model.estimate.days+' días)',money(model.estimate.offered)],widths,{bold:true});
   row(['Media mensual estimada',money(model.estimate.offered/12)],widths,{shade:true});
 }
 if(compare){if(invoiceOnly)need(43);y+=6;heading('Desglose del coste');row(['Concepto','Actual',retailer],[88,46,46],{header:true});
 for(const k of ['power','energy']){const rows=model.detail[k];row([(k==='power'?'Potencia':'Energía')+(model.annual?' anual':' del periodo'),money(rows.reduce((s,r)=>s+r.current,0)),money(rows.reduce((s,r)=>s+r.offered,0))],[88,46,46],{shade:k==='energy'});}
 if(invoiceOnly)row(['Total potencia y energía',money(summary.current),money(summary.offered)],[88,46,46],{shade:true,bold:true});
 if(model.annual){row(['Media mensual de potencia y energía',money(summary.current/12),money(summary.offered/12)],[88,46,46],{shade:true,bold:true});row(['Última factura ('+model.invoice.days+' días)',money(model.invoice.current),money(model.invoice.offered)],[88,46,46]);}}
 y+=4;paragraph('Importes sin IVA, impuesto eléctrico, alquiler de contador ni otros conceptos de factura.',8);
 const pages=doc.internal.getNumberOfPages();for(let p=1;p<=pages;p++){doc.setPage(p);doc.setDrawColor(...teal);doc.line(15,281,195,281);text('Energía BT · ELECTRICA BT MALLORCA S.L. · energia@electricabt.com · 636 078 960',15,286,7,false,muted);}
 doc.setProperties({title:(alta?'Oferta orientativa alta nueva':'Comparativa')+' '+model.identity.cups,author:'ELECTRICA BT MALLORCA SL',subject:'Propuesta comercial'});
 return doc;
}
async function brandLogo(){
 const image=new Image();
 await new Promise((ok,no)=>{image.onload=ok;image.onerror=()=>no(Error('No se pudo cargar el logotipo.'));image.src='assets/logo_triangular_EBT.png';});
 const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
 return {data:canvas.toDataURL('image/jpeg',.95),ratio:canvas.width/canvas.height};
}
async function generate(model,{stillCurrent=()=>true}={}){
 const provider=root.IBTHistoryPdfReport;if(!provider?.ensurePdfLibrary)throw Error('Generador PDF no disponible.');
 const jsPDF=await provider.ensurePdfLibrary();if(!stillCurrent())throw Error('La simulaci\u00f3n cambi\u00f3 durante la preparaci\u00f3n.');
 const logo=await brandLogo();if(!stillCurrent())throw Error('La simulaci\u00f3n cambi\u00f3 durante la preparaci\u00f3n.');
 const doc=render(jsPDF,model,logo);return {blob:doc.output('blob'),name:(model.kind==='alta_estimate'?'Oferta orientativa alta nueva':model.kind==='invoice_comparison'?'Comparativa factura y oferta':'Comparativa')+(model.identity.cups?' '+model.identity.cups.replace(/[^A-Za-z0-9]/g,''):'')+'.pdf'};
}
const api=Object.freeze({render,generate});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTClientOfferPdf=api;
})(globalThis);
