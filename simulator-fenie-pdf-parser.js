/* Feníe's PDF stores labels, figures and units in separate text objects.
   Reconstruct cells from PDF.js coordinates, never from content-stream order. */
(function(root){
'use strict';
const catalog=typeof module!=='undefined'&&module.exports?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const aliases=[
 ['FIJO ENERGÉTICO 1P','Fijo Energético 1P'],['FIJO ENERGÉTICO 3P','Fijo Energético 3P'],
 ['FIJO UNIPRECIO','Fijo Uniprecio'],['FIJO 3P','Fijo 3P'],
 ['3.0TDVE PREMIUM','Premium'],['3.0TD PLUS','Plus'],['3.0TD PREMIUM','Premium'],
 ['MEGAVATIO 3.0TD ENERGÉTICO','Energético Estable'],['MEGAVATIO 3.0TD','Megavatio']
];
const clean=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
const numeric='\\d+[,.]\\d{1,8}';
const unitRx=/^€\s*\/\s*kW(\s*día|h)$/iu;
const tokenRx=new RegExp('^(?:(P[1-6])\\s*:?\\s*)?('+numeric+')?(?:\\s*(€\\s*/\\s*kW(?:\\s*día|h)))?$','iu');
const indexRx=/\bINDEX(?:ADO|ADA)?\b/iu;

function cells(items){
 if(!Array.isArray(items))throw Error('Se requieren coordenadas PDF.js');
 return items.flatMap(o=>{
  if(typeof o?.str!=='string'||!Number.isFinite(o.transform?.[4])||!Number.isFinite(o.transform?.[5]))return [];
  const text=clean(o.str);if(!text)return [];
  const [,b,c]=o.transform;
  return [{x:o.transform[4],y:o.transform[5],text,flat:Math.abs(b||0)<0.1&&Math.abs(c||0)<0.1}];
 });
}

function parsePage(items){
 const all=cells(items).filter(c=>c.flat);
 if(!/Feníe Energía/iu.test(all.map(c=>c.text).join(' ')))throw Error('Documento Feníe no reconocido');
 const header=all.filter(c=>/^Suministro Electricidad (2\.0TD|3\.0TDVE|3\.0TD)\b/iu.test(c.text));
 if(header.length!==1)throw Error('Tarifa de acceso no reconocida o ambigua');
 const access=header[0].text.match(/(2\.0TD|3\.0TDVE|3\.0TD)\b/iu)[0].toUpperCase();
 const footer=all.filter(c=>/^Oferta válida hasta\b/iu.test(c.text));
 if(footer.length!==1)throw Error('Vigencia no acreditada');
 const head=all.filter(c=>c.y>footer[0].y+8).sort((a,b)=>b.y-a.y||a.x-b.x);
 const heading=head.filter(c=>c.y>=header[0].y-115).map(c=>c.text).join(' ');
 if(indexRx.test(heading))return null;
 const upper=heading.toUpperCase();
 let name;
 if(access==='3.0TD'&&/PARA PYMES/u.test(upper)){
  const plans=[['COMERCIAL','Energético Comercial'],['ESTABLE','Energético Estable'],['DESCANSO','Energético Descanso']]
    .filter(([label])=>new RegExp('\\bPLAN '+label+'\\b','u').test(upper));
  if(plans.length!==1)throw Error('Plan comercial no reconocido o ambiguo');
  name=plans[0][1];
 }else name=aliases.find(([label])=>upper.includes(label))?.[1];
 const product=catalog.products.find(p=>p.access===access&&p.name===name);
 if(!product)throw Error('Producto fijo no reconocido');
 const dates=all.filter(c=>Math.abs(c.y-footer[0].y)<4&&c.x>=footer[0].x)
   .flatMap(c=>[...c.text.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)]);
 if(dates.length!==1)throw Error('Vigencia no acreditada');
 const [,dd,mm,yyyy]=dates[0],until=yyyy+'-'+mm+'-'+dd;
 if(!Number.isFinite(Date.parse(until))||new Date(until).toISOString().slice(0,10)!==until)throw Error('Fecha inválida');

 const tokens=head.flatMap(c=>{
  const m=c.text.match(tokenRx);
  return m&&(m[1]||m[2]||m[3])?[{...c,period:m[1],number:m[2],unit:m[3]}]:[];
 });
 const left=(t, predicate,limit)=>tokens.filter(c=>c.x<t.x && t.x-c.x<=limit&&Math.abs(t.y-c.y)<=4&&predicate(c))
   .sort((a,b)=>b.x-a.x||Math.abs(t.y-a.y)-Math.abs(t.y-b.y))[0];
 function extract(kind,count,single=false){
  const found=tokens.filter(t=>t.unit&&unitRx.test(t.unit)&&(kind==='power'?/día$/iu.test(t.unit):/h$/iu.test(t.unit)));
  if(found.length!==count)throw Error('Número de precios de '+(kind==='power'?'potencia':'energía')+' inesperado');
  const result=Array(count).fill(null),used=new Set();
  for(const t of found){
   const value=t.number?t:left(t,c=>!!c.number&&!c.unit,90);
   if(!value||used.has(value))throw Error('Celda de precio no reconocida o ambigua');
   used.add(value);
   const p=value.period||(!single&&left(value,c=>!!c.period&&!c.number&&!c.unit,60)?.period);
   const i=single?0:Number(p?.slice(1))-1;
   if(!Number.isInteger(i)||i<0||i>=count||result[i]!==null)throw Error('Periodo ambiguo');
   result[i]=Number(value.number.replace(',','.'));
  }
  return result;
 }
 const np=access==='2.0TD'?2:6,ne=product.mode==='single'?1:product.mode==='commercial'?2:access==='2.0TD'?3:6;
 const power=extract('power',np),energy=extract('energy',ne,ne===1);
 return {...catalog.normalizePrices(product,power,energy),until,sourceType:'pdf',verified:false,active:false};
}
function parsePages(pages){
 if(!Array.isArray(pages)||!pages.length)throw Error('Se requieren páginas separadas');
 const offers=[],issues=[],seen=new Set();let indexedCount=0;
 pages.forEach((page,i)=>{
  try{
   const offer=parsePage(page);if(!offer){indexedCount++;return;}
   if(seen.has(offer.offer))throw Error('Oferta duplicada');
   seen.add(offer.offer);offers.push({...offer,page:i+1});
  }catch(e){issues.push({page:i+1,message:e.message});}
 });
 for(const product of catalog.products){if(!seen.has(product.id))issues.push({page:null,message:'Oferta ausente: '+product.id});}
 return {offers,issues,indexedCount,complete:issues.length===0&&offers.length===catalog.products.length};
}
const api=Object.freeze({parsePage,parsePages});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTFeniePdfParser=api;
})(globalThis);
