/* Renderer for the public allowlisted model. Never receives the internal quote. */
(function(root){
'use strict';
const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const decimal=(n,d=6)=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
const labelDate=s=>s?s.split('-').reverse().join('/'):'Pendiente';
function render(jsPDF,model,logo=null){
 if(!model||model.schema!=='ebt-client-offer-v1'||!['prices','comparison'].includes(model.kind))throw Error('Modelo p\u00fablico no v\u00e1lido.');
 const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
 const teal=[7,86,91],ink=[23,46,49],muted=[78,102,105],line=[219,231,230];
 let y=0,page=0;
 function text(s,x,top,size=10,bold=false,color=ink){doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);doc.text(String(s),x,top);}
 function start(){if(page)doc.addPage();page++;doc.setFillColor(...teal);doc.rect(0,0,210,8,'F');
   if(logo){doc.addImage(logo.data,'JPEG',148,13,48,Math.min(22,48/logo.ratio));}
   text('ENERGIA BT',14,21,10,true,teal);text(model.kind==='comparison'?'COMPARATIVA CON AHORRO':'COMPARATIVA SIN AHORRO',14,33,18,true);
   text('Fecha: '+labelDate(model.date)+(model.validUntil?'  |  V\u00e1lida hasta: '+labelDate(model.validUntil):''),14,41,9,false,muted);y=49;
 }
 function need(h){if(y+h>267)start();}
 function paragraph(s,size=9,color=muted){doc.setFont('helvetica','normal');doc.setFontSize(size);const lines=doc.splitTextToSize(String(s),180);need(lines.length*4.4+3);lines.forEach(s=>{text(s,14,y,size,false,color);y+=4.4;});y+=3;}
 function heading(s){need(15);doc.setFillColor(...teal);doc.roundedRect(14,y,182,8,1,1,'F');text(s,17,y+5.6,10,true,[255,255,255]);y+=12;}
 function row(values,widths,options={}){
   doc.setFont('helvetica',options.bold?'bold':'normal');doc.setFontSize(9);
   const wrapped=values.map((s,i)=>doc.splitTextToSize(String(s),widths[i]-6)),height=Math.max(8,...wrapped.map(a=>a.length*4.2+4));need(height);
   if(options.fill){doc.setFillColor(237,245,244);doc.rect(14,y,182,height,'F');}
   let x=14;for(let i=0;i<values.length;i++){wrapped[i].forEach((s,j)=>text(s,x+3,y+5+j*4.2,9,!!options.bold,options.color||ink));x+=widths[i];}
   doc.setDrawColor(...line);doc.line(14,y+height,196,y+height);y+=height;
 }
 start();
 paragraph([model.identity.name,model.identity.cups?'CUPS: '+model.identity.cups:'',model.identity.address].filter(Boolean).join('\n'));
 paragraph('Tarifa de acceso: '+model.access+'  |  Oferta: '+model.offer,10,ink);
 heading('Precios finales ofertados');
 row(['Periodo','Potencia (EUR/kW/d\u00eda)','Energ\u00eda (EUR/kWh)'],[28,77,77],{bold:true,fill:true});
 const n=Math.max(model.rates.power.length,model.rates.energy.length);
 for(let i=0;i<n;i++)row(['P'+(i+1),model.rates.power[i]?decimal(model.rates.power[i].price):'No corresponde',model.rates.energy[i]?decimal(model.rates.energy[i].price):'No corresponde'],[28,77,77]);
 y+=6;
 if(model.kind==='comparison'){
   heading('Comparaci\u00f3n econ\u00f3mica');
   row(['Base de comparaci\u00f3n','Coste actual','Con la oferta','Ahorro / sobrecoste'],[65,37,37,43],{bold:true,fill:true});
   if(model.annual)row(['Anual estimado ('+model.annual.days+' d\u00edas)',money(model.annual.current),money(model.annual.offered),money(model.annual.saving)],[65,37,37,43],{bold:true});
   row(['\u00daltima factura ('+model.invoice.days+' d\u00edas)',money(model.invoice.current),money(model.invoice.offered),money(model.invoice.saving)],[65,37,37,43],{bold:true});
   y+=6;
   paragraph('Factura de referencia: '+model.invoice.number+' | '+labelDate(model.invoice.from)+' a '+labelDate(model.invoice.to)+'. Consumo: '+decimal(model.invoice.totalKwh,2)+' kWh.');
   if(model.annual)paragraph('Consumo anual: '+decimal(model.annual.consumption.total,2)+' kWh. Fuente: '+model.annual.consumption.source+'.'+(model.annual.consumption.period?' Cobertura: '+labelDate(model.annual.consumption.period.from)+' a '+labelDate(model.annual.consumption.period.to)+'.':''));
   if(model.annual)paragraph(model.annual.method);paragraph(model.invoice.method);
 }
 if(model.priceState==='pending_commercial_review')paragraph('Oferta preparada con precios declarados, pendiente de validaci\u00f3n comercial.',9,[154,74,25]);
 paragraph(model.scope);
 model.notes.forEach(n=>paragraph(n,8));
 const pages=doc.internal.getNumberOfPages();
 for(let p=1;p<=pages;p++){doc.setPage(p);doc.setDrawColor(...line);doc.line(14,278,196,278);text('ELECTRICA BT MALLORCA SL',14,284,8,true,teal);text(p+' / '+pages,182,284,8,false,muted);}
 doc.setProperties({title:model.kind==='prices'?'Oferta de precios Energia BT':'Comparativa de oferta Energia BT',author:'ELECTRICA BT MALLORCA SL',subject:'Propuesta comercial'});
 return doc;
}
async function brandLogo(){
 const image=new Image();image.src='assets/energia-bt-lateral.jpg';
 await new Promise((ok,no)=>{image.onload=ok;image.onerror=()=>no(Error('No se pudo cargar el logotipo.'));});
 const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;canvas.getContext('2d').drawImage(image,0,0);
 return {data:canvas.toDataURL('image/jpeg',.95),ratio:canvas.width/canvas.height};
}
async function generate(model,{stillCurrent=()=>true}={}){
 const provider=root.IBTHistoryPdfReport;if(!provider?.ensurePdfLibrary)throw Error('Generador PDF no disponible.');
 const jsPDF=await provider.ensurePdfLibrary();if(!stillCurrent())throw Error('La simulaci\u00f3n cambi\u00f3 durante la preparaci\u00f3n.');
 const logo=await brandLogo();if(!stillCurrent())throw Error('La simulaci\u00f3n cambi\u00f3 durante la preparaci\u00f3n.');
 const doc=render(jsPDF,model,logo);return {blob:doc.output('blob'),name:(model.kind==='prices'?'Oferta_precios_EBT_':'Comparativa_EBT_')+model.date+'.pdf'};
}
const api=Object.freeze({render,generate});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTClientOfferPdf=api;
})(globalThis);
