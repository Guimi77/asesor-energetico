/* Portable WOLF SIPS summary reader. Never sums the paginated meter-reading table. */
(function(root){
'use strict';
const shapes={'2.0TD':3,'3.0TD':6,'6.1TD':6};
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\u00a0/g,' ');
const retryableCapture=message=>Object.assign(Error(message),{code:'SIPS_OCR_INCOMPLETE'});
const cupsKey=s=>String(s||'').toUpperCase().replace(/\s/g,'').slice(0,20);
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9;
const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
function numeric(s){
 s=String(s??'').trim();
 if(!s)return null;
 if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,6})?$/.test(s))return null;
 const n=Number(s.replace(/\./g,'').replace(',','.'));return finite(n)?n:null;
}
function parse(text){
 const original=String(text||'');if(original.length>150000)throw Error('Texto SIPS demasiado largo.');
 const src=normalize(original),issues=[];
 const start=src.search(/Consumo\s*\(\s*kWh\s*\)/i);
 if(start<0)throw retryableCapture('No se reconoce el resumen Consumo (kWh) de WOLF. No se utilizan las lecturas parciales.');
 const rest=src.slice(start),end=rest.search(/Lecturas?\s+de\s+activa/i);
 const block=end<0?rest:rest.slice(0,end);
 const rows=[...block.matchAll(/\b(P[1-6]|Total)\b\s*[:|\t ]*\s*([\d.,]+)(?=\s|$)/gi)];
 const energy=Array(6).fill(null);let total=null;
 const seen=new Set();for(const m of rows){const k=m[1].toUpperCase();if(seen.has(k))throw Error('Resumen SIPS con periodos duplicados.');seen.add(k);const n=numeric(m[2]);if(k==='TOTAL')total=n;else energy[Number(k[1])-1]=n;}
 const ids=[...src.matchAll(/\bES\s*\d{16}\s*[A-Z]{2}(?:\s*\d[A-Z0-9])?\b/gi)].map(m=>m[0].toUpperCase().replace(/\s/g,''));
 if(new Set(ids.map(cupsKey)).size>1)throw Error('Hay CUPS distintos en la captura.');
 const tariff=src.match(/\b(?:Tarifa\s*[:|\t ]*\s*)?(2\.0TD|3\.0TD|6\.1TD)\b/i)?.[1]?.toUpperCase()||'';
 const last=src.match(/Fecha\s+Ultima\s+Lectura\s*[:|\t ]*\s*(\d{2})\/(\d{2})\/(\d{4})/i);
 if(!ids.length)issues.push('CUPS pendiente de transcripci\u00f3n y revisi\u00f3n.');
 if(!tariff)issues.push('Tarifa pendiente de revisi\u00f3n.');
 if(total===null)issues.push('Total de consumo pendiente.');
 issues.push('La captura no acredita por s\u00ed sola las fechas del consumo anual. Confirma su alcance antes de aplicarlo.');
 return {schema:'ebt-sips-review-v1',parserVersion:'1.0.0',cups:ids[0]||'',access:tariff,energy,total,
   lastReading:last?last[3]+'-'+last[2]+'-'+last[1]:'',issues,source:'wolf_sips',annualConfirmed:false};
}
function review(data,expected={}){
 if(!data||!shapes[data.access])throw Error('Selecciona una tarifa compatible.');
 const cups=String(data.cups||'').toUpperCase().replace(/\s/g,'');
 if(!/^ES\d{16}[A-Z]{2}(?:\d[A-Z0-9])?$/.test(cups))throw Error('Revisa el CUPS de la captura.');
 if(expected.cups&&cupsKey(expected.cups)!==cupsKey(cups))throw Error('El CUPS del SIPS no coincide con la simulaci\u00f3n.');
 if(expected.access&&expected.access!==data.access)throw Error('La tarifa del SIPS no coincide con la simulaci\u00f3n.');
 const count=shapes[data.access];
 if(!Array.isArray(data.energy)||data.energy.length<count||!data.energy.slice(0,count).every(finite))throw Error('Falta el consumo de alg\u00fan periodo. No se reparte el total.');
 if(data.energy.slice(count).some(n=>n!==null&&n!==undefined&&n!==0))throw Error('Hay consumo en periodos no compatibles con la tarifa.');
 const energy=data.energy.slice(0,count),total=energy.reduce((a,b)=>a+b,0);
 if(!finite(data.total)||Math.abs(data.total-total)>.01)throw Error('La suma de los periodos no coincide con el total SIPS.');
 if(data.annualConfirmed!==true)throw Error('Confirma que el resumen corresponde al consumo anual.');
 let period=null;
 if(data.from||data.to){
   if(!date(data.from)||!date(data.to))throw Error('Completa ambas fechas de cobertura o d\u00e9jalas pendientes.');
   const days=Math.round((Date.parse(data.to)-Date.parse(data.from))/86400000)+1;
   if(![365,366].includes(days))throw Error('La cobertura indicada no es de 365/366 d\u00edas.');
   period={from:data.from,to:data.to,days};
 }
 if(data.lastReading&&!date(data.lastReading))throw Error('Fecha de \u00faltima lectura no v\u00e1lida.');
 return {schema:'ebt-annual-consumption-v1',source:'wolf_sips',validationState:'reviewed',annualConfirmed:true,
   cups,access:data.access,energy,total,period,lastReading:data.lastReading||null,
   coverage:period?'dates_reviewed':'annual_scope_confirmed_dates_unknown',parserVersion:'1.0.0',
   reviewedAt:new Date().toISOString()};
}
// Rebuild only the right-hand summary using OCR coordinates. Other columns must not
// attach distributor codes, dates or meter readings to a consumption quantity.
function fromWords(words,fallbackText=''){
 if(!Array.isArray(words))return parse(fallbackText);
 const clean=words.filter(w=>w?.bbox&&String(w.text||'').trim());
 const head=clean.find(w=>/^consumo$/i.test(normalize(w.text)));
 if(!head)return parse(fallbackText);
 const x=head.bbox.x0,y=head.bbox.y1;
 const stop=clean.find(w=>/^lecturas/i.test(normalize(w.text))&&w.bbox.x0>=x-20&&w.bbox.y0>y);
 const bottom=stop?.bbox.y0??Infinity;
 const zone=clean.filter(w=>w.bbox.x0>=x-20&&w.bbox.y0>=y&&w.bbox.y1<bottom);
 const labels=zone.filter(w=>/^(P[1-6]|Total)$/i.test(w.text));
 if(!labels.length)return parse(fallbackText);
 const lines=['Consumo (kWh)'];
 for(const label of labels){
   const cy=(label.bbox.y0+label.bbox.y1)/2;
   const nums=zone.filter(w=>w.bbox.x0>label.bbox.x1&&Math.abs((w.bbox.y0+w.bbox.y1)/2-cy)<Math.max(4,label.bbox.y1-label.bbox.y0)*.7&&/^[\d.,]+$/.test(w.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0);
   if(nums.length)lines.push(label.text+' '+nums[0].text);
 }
 // Identity and tariff may be reviewed manually when recognition is uncertain.
 const meta=normalize(fallbackText).split(/Consumo\s*\(\s*kWh\s*\)/i)[0];
 const cups=[...normalize(fallbackText).matchAll(/\bES\d{16}[A-Z]{2}(?:\d[A-Z0-9])?\b/gi)].map(m=>m[0]);
 const access=normalize(fallbackText).match(/\b(?:2\.0TD|3\.0TD|6\.1TD)\b/i)?.[0]||'';
 return parse(['Consulta SIPS',...cups,'Tarifa '+access,...lines,'Lecturas de activa'].join('\n'));
}
// A cropped SEA screenshot does not normally contain CUPS or dates. The
// caller confirms its annual scope and the currently selected supply.
function seaCapture({text,words},expected={}){
 const count=expected.access==='3.0TD'?6:expected.access==='2.0TD'?3:0;
 if(!count)throw Error('El lector de capturas SEA admite tarifas 2.0TD y 3.0TD.');
 // Lower-case l / upper-case I commonly looks like 1 in the P1 label.
 // Only normalize the label; values must still be explicit digits and sum.
 const labelFix=value=>String(value??'').replace(/\bP[lI|](?=[:\s|]|$)/g,'P1');
 const source=labelFix(text).replace(
   /^([ \t]*Consumo[ \t]*\([ \t]*kWh[ \t]*\)[ \t]*(?:\r?\n[ \t]*)+)PT(?=[ \t]+[\d.,]+[ \t]*(?:\r?\n[ \t]*)+P2[ \t]+[\d.,]+[ \t]*(?:\r?\n|$))/i,
   '$1P1'
 ); // OCR can read P1 as PT. Accept it only as the first labelled row of a cropped summary.

 const tokens=Array.isArray(words)?words.map(w=>({...w,text:labelFix(w.text)})):null;
 let candidate,error;
 for(const run of [()=>fromWords(tokens,source),()=>parse(source)]){
   try{
     const read=run();
     if(read.access&&read.access!==expected.access)throw Error('La tarifa de la captura no coincide con la simulación.');
     if(read.cups&&(!expected.cups||cupsKey(expected.cups)!==cupsKey(read.cups)))throw Error('El CUPS de la captura no coincide con la simulación.');
     if(read.energy.slice(count).some(q=>q!==null&&q!==undefined&&q!==0))throw Error('La captura contiene consumos de seis periodos. Selecciona 3.0TD.');
     const energy=read.energy.slice(0,count);
     if(!energy.every(finite)||!finite(read.total))throw retryableCapture('No se han leído todos los periodos y el total. Recorta el cuadro de consumo y vuelve a probar.');
     if(Math.abs(energy.reduce((sum,q)=>sum+q,0)-read.total)>.01)throw retryableCapture('La suma de los periodos no coincide con el total de la captura.');
     const next={access:expected.access,energy,total:read.total};
     if(candidate&&next.energy.some((q,i)=>q!==candidate.energy[i]))throw Error('La captura admite más de una lectura. Revisa los consumos manualmente.');
     candidate=next;
   }catch(e){if(e.message.includes('más de una lectura')||e.message.includes('CUPS')||e.message.includes('tarifa de la captura')||e.message.includes('seis periodos'))throw e;error=e;}
 }
 if(!candidate)throw error||Error('No se pudo leer el cuadro de consumo de SEA.');
 return candidate;
}
const api=Object.freeze({parse,review,fromWords,seaCapture,numeric,cupsKey});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.EBTSipsParser=api;
})(globalThis);
