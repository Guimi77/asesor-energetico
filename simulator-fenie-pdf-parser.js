/* Parse individual PDF pages, excluding indexed offers and tax-inclusive tables. */
(function(root){
'use strict';
const catalog=typeof module!=='undefined'&&module.exports?require('./simulator-fenie-catalog.js'):root.EBTFenieCatalog;
const aliases=[
['FIJO ENERGÉTICO 1P','Fijo Energético 1P'],['FIJO ENERGÉTICO 3P','Fijo Energético 3P'],['FIJO UNIPRECIO','Fijo Uniprecio'],['FIJO 3P','Fijo 3P'],['MEGAVATIO 3.0TD ENERGÉTICO COMERCIAL','Energético Comercial'],['MEGAVATIO 3.0TD ENERGÉTICO DESCANSO','Energético Descanso'],['MEGAVATIO 3.0TD ENERGÉTICO','Energético Estable'],['MEGAVATIO 3.0TDVE PREMIUM','Premium'],['3.0TD PLUS','Plus'],['3.0TD PREMIUM','Premium'],['MEGAVATIO 3.0TD','Megavatio']];
function parsePage(raw){
 const text=String(raw).normalize('NFC').replace(/\s+/g,' ').trim();
 const header=text.split(/Oferta válida hasta/i)[0];
 if(!/Feníe Energía/i.test(text))throw Error('Documento Feníe no reconocido');
 const access=header.match(/Suministro Electricidad (2\.0TD|3\.0TDVE|3\.0TD)\b/i)?.[1].toUpperCase();
 if(!access)throw Error('Tarifa de acceso no reconocida');
 if(/\bINDEX(?:ADO|ADA)?\b/i.test(header))return null;
 const upper=header.toUpperCase();
 const alias=aliases.find(([label])=>upper.includes(label));
 const product=catalog.products.find(p=>p.access===access&&p.name===alias?.[1]);
 if(!product)throw Error('Producto fijo no reconocido');
 const expiry=text.match(/Oferta válida hasta[^\d]*(\d{2})\/(\d{2})\/(\d{4})/i);
 if(!expiry)throw Error('Vigencia no acreditada');
 const until=expiry[3]+'-'+expiry[2]+'-'+expiry[1];
 if(!Number.isFinite(Date.parse(until))||new Date(until).toISOString().slice(0,10)!==until)throw Error('Fecha inválida');
 const extract=(unit,count,single=false)=>{
 const re=new RegExp('(P[1-6]\\s+)?(\\d+[,.]\\d{1,8})\\s*'+unit,'gi');
 const matches=[...header.matchAll(re)];
 if(matches.length!==count)throw Error('Número de precios inesperado');
 if(single)return [Number(matches[0][2].replace(',','.'))];
 const result=Array(count).fill(null);
 for(const m of matches){
 const i=Number(m[1]?.trim().slice(1))-1;
 if(!Number.isInteger(i)||i<0||i>=count||result[i]!==null)throw Error('Periodo ambiguo');
 result[i]=Number(m[2].replace(',','.'));
 }
 return result;
 };
 const np=access==='2.0TD'?2:6,ne=product.mode==='single'?1:product.mode==='commercial'?2:access==='2.0TD'?3:6;
 const power=extract('€/kW\\s*día',np),energy=extract('€/kWh',ne,ne===1);
 return {...catalog.normalizePrices(product,power,energy),until,sourceType:'pdf',verified:false,active:false};
}
function parsePages(pages){
 if(!Array.isArray(pages)||!pages.length)throw Error('Se requieren páginas separadas');
 const offers=[],issues=[],seen=new Set();
 pages.forEach((page,i)=>{try{const offer=parsePage(page);if(!offer)return;if(seen.has(offer.offer))throw Error('Oferta duplicada');seen.add(offer.offer);offers.push({...offer,page:i+1});}catch(e){issues.push({page:i+1,message:e.message});}});
 for(const product of catalog.products){if(!seen.has(product.id))issues.push({page:null,message:'Oferta ausente: '+product.id});}
 return {offers,issues,complete:issues.length===0&&offers.length===catalog.products.length};
}
const api=Object.freeze({parsePage,parsePages});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTFeniePdfParser=api;
})(globalThis);
