/* Portable, data-only inputs for commercial proposals. No prices or identities bundled. */
(function(root){
'use strict';
const shapes={'2.0TD':[2,3],'3.0TD':[6,6],'6.1TD':[6,6]};
const permitted=(access,offer)=>access==='2.0TD'?/^ABF (1P|3P) (15|10|4)$/.test(offer):access==='3.0TD'?['ABF 6P','ABF 1P P0','ABF 6P P0'].includes(offer):access==='6.1TD'&&offer==='ABF 6P P0';
const nonnegative=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e9;
function declaredOffer(access,offer,date,values,{version='Precios introducidos',source='manual',powerUnit='EUR_KW_DAY'}={}){
 if(!permitted(access,offer))throw Error('La propuesta necesita una oferta fija soportada.');
 const [np,ne]=shapes[access];
 const copy=(kind,n)=>Array.from({length:n},(_,i)=>nonnegative(values?.[kind]?.[i])?values[kind][i]:null);
 return {access,offer,asOf:date,version,sourceType:'declared',source,powerUnit,energyUnit:'EUR_KWH',
   verified:false,active:false,power:copy('power',np),energy:copy('energy',ne)};
}
function referenceFromHtml(text){
 if(typeof text!=='string'||text.length>1024*1024)throw Error('HTML de referencia no admitido (máximo 1 MB).');
 // Read only the three known data declarations. Never evaluate JavaScript, create
 // an iframe, append source HTML, load external URLs or execute embedded handlers.
 const object=name=>{
   const re=new RegExp('(?:^|\\n)\\s*const\\s+'+name+'\\s*=\\s*\\{([\\s\\S]*?)\\n\\s*\\};','g');
   const found=[...text.matchAll(re)];
   if(found.length!==1)throw Error('Formato HTML no soportado: '+name);
   return found[0][1].trim();
 };
 const list=(text,n)=>{
   const parts=text.split(',').map(s=>s.trim()).filter((s,i,a)=>s!==''||i<a.length-1);
   if(parts.length!==n||parts.some(s=>! /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)))throw Error('Precios incompletos o expresión no admitida.');
   const out=parts.map(Number);if(!out.every(nonnegative))throw Error('Precio fuera de rango.');return out;
 };
 const each=(body,re,fn)=>{
   let end=0,count=0;
   for(const m of body.matchAll(re)){
     if(!/^[\s,]*$/.test(body.slice(end,m.index)))throw Error('Expresión no admitida en los precios.');
     fn(m);end=m.index+m[0].length;count++;
   }
   if(!count||! /^[\s,]*$/.test(body.slice(end)))throw Error('Datos de oferta no reconocidos.');
 };
 const powers={},out=[];
 each(object('powerPrices20'),/(15|10|4)\s*:\s*\[([^\]]+)\]/g,m=>{
   if(powers[m[1]])throw Error('Potencia duplicada.');powers[m[1]]=list(m[2],2);
 });
 if(Object.keys(powers).length!==3)throw Error('Variantes de potencia incompletas.');
 const seen=new Set();
 each(object('offerPrices20'),/"(ABF (?:1P|3P) (15|10|4))"\s*:\s*\{\s*power\s*:\s*powerPrices20\[(15|10|4)\]\s*,\s*energy\s*:\s*\[([^\]]+)\]\s*,?\s*\}/g,m=>{
   if(m[2]!==m[3]||seen.has(m[1]))throw Error('Variante de oferta incoherente.');seen.add(m[1]);
   const energy=list(m[4],3);
   if(m[1].startsWith('ABF 1P')&&energy.some(n=>n!==energy[0]))throw Error('La oferta 1P no tiene un precio único.');
   out.push({access:'2.0TD',offer:m[1],power:[...powers[m[3]]],energy,powerUnit:'EUR_KW_YEAR'});
 });
 if(out.length!==6)throw Error('Ofertas 2.0TD incompletas.');
 each(object('offerPrices30'),/"(ABF 6P)"\s*:\s*\{\s*power\s*:\s*\[([^\]]+)\]\s*,\s*energy\s*:\s*\[([^\]]+)\]\s*,?\s*\}/g,m=>{
   out.push({access:'3.0TD',offer:m[1],power:list(m[2],6),energy:list(m[3],6),powerUnit:'EUR_KW_YEAR'});
 });
 if(out.length!==7)throw Error('Ofertas 3.0TD incompletas.');
 return out;
}
const api=Object.freeze({declaredOffer,referenceFromHtml});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTOfferInput=api;
})(globalThis);
