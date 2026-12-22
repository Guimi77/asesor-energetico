/* Local internal contract sheet; only receives explicitly selected fields. */
(function(root){
'use strict';
const textValue=value=>typeof value==='string'?value.replace(/\s+/gu,' ').trim():'';
function titleParts(identity){
  return [textValue(identity?.name)||'Cliente pendiente',textValue(identity?.address)||'Dirección pendiente',
    textValue(identity?.cups)||'CUPS pendiente'];
}
function filename(identity){
  const limit=(s,n)=>Array.from(s.replace(/[<>:"/\\|?*\u0000-\u001f]/gu,' ').replace(/\s+/gu,' ').trim()).slice(0,n).join('');
  return titleParts(identity).map((part,i)=>limit(part,i===2?24:60)).join(' - ')+'.pdf';
}
function render(jsPDF,{identity,lines}){
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
  const title=titleParts(identity).join(' - ');
  doc.setProperties({title,author:'ELECTRICA BT MALLORCA SL',subject:'Datos de contratación'});
  const teal=[0,107,104],ink=[25,50,50];
  let y=0;
  function text(line,size,bold,color){
    doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);
    for(const entry of doc.splitTextToSize(line,180)){
      if(y>274){doc.addPage();y=20;}
      doc.text(entry,15,y);y+=size>=14?7:4.7;
    }
  }
  y=18;text('ENERGÍA BT / DATOS DE CONTRATACIÓN',9,true,teal);y+=3;
  text(title,15,true,ink);y+=5;
  for(const line of lines){
    if(!line){y+=3;continue;}
    const header=['DATOS SUMINISTRO:','POTENCIA','ENERGÍA','DATOS CLIENTE:'].includes(line);
    if(header)y+=2;
    text(line,header?11:9.5,header,header?teal:ink);
  }
  const pages=doc.internal.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setDrawColor(...teal);doc.line(15,281,195,281);
    doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(...ink);
    doc.text('Documento de trabajo para contratación. No tramita ni confirma un contrato.',15,286);
  }
  return doc;
}
const api=Object.freeze({render,filename});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTContractDataPdf=api;
})(globalThis);
