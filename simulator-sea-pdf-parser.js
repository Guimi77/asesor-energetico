/* Portable SEA agent-table parser. Input: local PDF.js text. No network or storage. */
(function(root){
'use strict';
const VERSION='sea-agent-tables-v2';
const MONTHS=['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
const LEGACY_EXPECTED=['2.0TD|ABF 1P 15','2.0TD|ABF 3P 15','2.0TD|ABF 1P 10','2.0TD|ABF 3P 10','2.0TD|ABF 1P 4','2.0TD|ABF 3P 4','2.0TD|ABI','3.0TD|ABF 6P','3.0TD|ABI','6.1TD|ABI'];
const MODERN_EXPECTED=[...LEGACY_EXPECTED.filter(key=>key!=='3.0TD|ABF 6P'),'3.0TD|ABF 1P P0','3.0TD|ABF 6P P0','6.1TD|ABF 6P P0'];
const LEGACY_LIMIT=/\bCONSUMOS O AGRUPACIONES DE CONSUMOS DE HASTA 30 MWH\s*\/\s*ANO\b/;
const GLOBAL_LIMIT=/\bTODAS LAS TARIFAS SON VALIDAS PARA CONSUMOS O AGRUPACIONES DE CONSUMOS DE HASTA 100 MWH\s*\/\s*ANO\b/g;
const normalized=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim().toUpperCase();
function parse(text){
 if(typeof text!=='string'||!text.trim()||text.length>60000)throw Error('Texto del tarifario ausente o demasiado largo.');
 const full=normalized(text);
 const headers=[...full.matchAll(/TARIFAS BASE AGENTES\s*-\s*([A-Z]+)\s+(20\d{2})\b/g)];
 if(headers.length!==1||!full.includes('PENINSULA / BALEARES')||!full.includes('SERVICIOS ENERGETICOS AVANZADOS'))
   throw Error('Formato de tarifario SEA no reconocido. No se han importado precios.');
 const month=MONTHS.indexOf(headers[0][1])+1;
 if(!month)throw Error('Mes del documento no reconocido.');
 const version=headers[0][2]+'-'+String(month).padStart(2,'0');
 // The annex contains formulas, not fixed energy prices. Never parse its constants as prices.
 let body=full.split(/\bANEXO\s+I\b/)[0].trim();
 const modernLimit=[...body.matchAll(GLOBAL_LIMIT)];
 const modern=modernLimit.length===1;
 if(modernLimit.length>1||(modern&&LEGACY_LIMIT.test(body)))
   throw Error('Condiciones comerciales ambiguas.');
 if(modern){
   const condition=modernLimit[0];
   if(body.slice(condition.index+condition[0].length).trim())
     throw Error('Condición general fuera de lugar.');
   body=body.slice(0,condition.index).trim();
 }else if(!LEGACY_LIMIT.test(body)||version==='2027-01'){
   throw Error('Condición comercial no reconocida: revisar el formato del documento.');
 }
 const expected=modern?MODERN_EXPECTED:LEGACY_EXPECTED;
 const labels=[...body.matchAll(/\b(\d\.\dTD)\s+(AB[A-Z](?:\s+\dP(?:\s+(?:P\d+|\d+))?)?)\b/g)];
 const seen=new Set(),offers=[];
 for(let k=0;k<labels.length;k++){
   const label=labels[k],access=label[1],offer=label[2],key=access+'|'+offer;
   if(!expected.includes(key)||seen.has(key))throw Error('Oferta desconocida o duplicada: '+key);
   seen.add(key);
   let tail=body.slice(label.index+label[0].length,labels[k+1]?.index??body.length).trim();
   const consume=pattern=>{const m=pattern.exec(tail);if(!m)throw Error('Fila o unidad no reconocida en '+key);tail=tail.slice(m[0].length).trim();};
   const prices=(n)=>{
     const values=[],printed=[];
     for(let i=0;i<n;i++){
       const m=/^(\d+[,.]\d{6})(?=\s|$)\s*/.exec(tail);
       if(!m)throw Error('Precio pendiente o mal alineado en '+key+' P'+(i+1));
       const value=Number(m[1].replace(',','.'));
       if(!Number.isFinite(value)||value<0||value>10000)throw Error('Precio fuera de rango en '+key);
       values.push(value);printed.push(m[1]);tail=tail.slice(m[0].length).trim();
     }
     return {values,printed};
   };
   const np=access==='2.0TD'?2:6,ne=access==='2.0TD'?3:6;
   consume(/^POTENCIA\s*\u20ac\s*\/\s*KW\s*\/\s*ANO\s+/);
   const annual=prices(np);
   consume(/^POTENCIA\s*\u20ac\s*\/\s*KW\s*\/\s*DIA\s+/);
   const daily=prices(np);
   consume(/^ENERGIA\s*\u20ac\s*\/\s*KWH\s+/);
   let energy;
   if(offer==='ABI'){consume(/^FORMULA INDEXADA\b/);energy={values:Array(ne).fill(null),printed:[]};}
   else energy=prices(ne);
   // Only the known footer or the next access-table header may follow a complete row.
   if(tail&&!/^(?:SERVICIOS ENERGETICOS AVANZADOS|(?:2\.0|3\.0|6\.1)TD\s+TARIFA\s+CONCEPTO\b|--- PAGINA \d+ ---)/.test(tail))
     throw Error('Contenido adicional o columnas ambiguas en '+key);
   if(annual.values.some((n,i)=>Math.abs(n/365-daily.values[i])>0.000000505))
     throw Error('Potencia anual y diaria incoherentes en '+key);
   if(offer.startsWith('ABF 1P')&&energy.values.some(n=>n!==energy.values[0]))
     throw Error('La oferta 1P no contiene un precio unico en '+key);
   const pages=[...body.slice(0,label.index).matchAll(/--- PAGINA (\d+) ---/g)];
   offers.push({access,offer,kind:offer==='ABI'?'indexed':'fixed',powerAnnual:annual.values,
     powerDaily:daily.values,energy:energy.values,printed:{annual:annual.printed,daily:daily.printed,energy:energy.printed},
     page:pages.length?Number(pages.at(-1)[1]):null,
     powerUnit:'EUR_KW_DAY',energyUnit:'EUR_KWH',validationState:'pending_review'});
 }
 if(expected.some(key=>!seen.has(key)))throw Error('Tablas incompletas: faltan ofertas del formato SEA soportado.');
 for(const variant of [15,10,4]){
   const a=offers.find(o=>o.offer==='ABF 1P '+variant),b=offers.find(o=>o.offer==='ABF 3P '+variant);
   if(JSON.stringify(a.powerAnnual)!==JSON.stringify(b.powerAnnual)||JSON.stringify(a.powerDaily)!==JSON.stringify(b.powerDaily))
     throw Error('Potencias distintas entre ofertas 1P y 3P de la misma variante.');
 }
 const conditions=(modern?['2.0TD','3.0TD','6.1TD']:['3.0TD']).map(access=>
   ({access,annualKwhMax:modern?100000:30000,includesGroups:true}));
 return {parser:modern?VERSION:'sea-agent-tables-v1',documentMonth:version,documentDate:null,effectiveFrom:null,effectiveUntil:null,
   offers,conditions,
   warnings:['El documento indica mes y ano, no un dia de vigencia: completarlo tras comprobarlo.',
     'Las tres ofertas ABI contienen formula indexada, no un precio fijo de energia.']};
}
const api=Object.freeze({parse,version:VERSION});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTSeaPdfParser=api;
})(globalThis);
