/* Preparación OFFLINE. Contrato interno, no representa una API de SEA.
 * No incluye transporte, credenciales, almacenamiento, DOM ni llamadas externas.
 * No se carga en producción. La revisión de usuario no sustituye autorización de acceso.
 */
'use strict';
const shapes=Object.freeze({'2.0TD':[2,3],'3.0TD':[6,6],'6.1TD':[6,6]});
const providers=Object.freeze(['sea','fenie']);
const qty=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9;
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const dayMs=86400000;
function cups(v){
 const n=typeof v==='string'?v.toUpperCase().replace(/\s/g,''):'';
 if(!/^ES\d{16}[A-Z]{2}(?:\d[A-Z0-9])?$/.test(n))throw Error('CUPS inválido.');
 return n;
}
function sameCups(a,b){return a.slice(0,20)===b.slice(0,20)&&(a.length===20||b.length===20||a===b);}
function vector(v,n,allowMissing=false){
 if(!Array.isArray(v)||v.length!==n)throw Error('Número de periodos incompatible.');
 const list=Array.from(v);
 if(!list.every(x=>qty(x)||(allowMissing&&x===null)))throw Error('Valor de periodo ausente o inválido.');
 return list;
}
// The server adapter must produce this allowlisted internal format, after authorization.
// No raw provider response, customer identity or financial fields are retained.
function inspect(snapshot,expected){
 if(snapshot?.schema!=='ebt-sips-api-snapshot-v1'||!providers.includes(snapshot.provider))throw Error('Origen no configurado.');
 if(!expected||!providers.includes(expected.provider)||snapshot.provider!==expected.provider)throw Error('Origen no coincide.');
 const id=cups(snapshot.cups),requested=cups(expected.cups);
 if(!sameCups(id,requested))throw Error('CUPS no coincide.');
 const shape=shapes[snapshot.access];
 if(!shape||snapshot.access!==expected.access)throw Error('Tarifa de acceso no coincide.');
 if(snapshot.energyUnit!=='kWh'||snapshot.powerUnit!=='kW')throw Error('Unidades incompatibles.');
 const from=snapshot.from,to=snapshot.to,asOf=snapshot.asOf,today=expected.today;
 if(![from,to,asOf,today].every(dateOK)||from>to||to>asOf||asOf>today)throw Error('Fechas de cobertura o actualización inválidas.');
 const days=(Date.parse(to)-Date.parse(from))/dayMs+1;
 const anniversary=new Date(from+'T00:00:00Z');anniversary.setUTCFullYear(anniversary.getUTCFullYear()+1);
 if(![365,366].includes(days)||Date.parse(to)+dayMs!==anniversary.getTime()||snapshot.complete!==true)throw Error('Cobertura anual incompleta o no acreditada.');
 const energy=vector(snapshot.energy,shape[1]);
 const total=energy.reduce((a,b)=>a+b,0);
 if(!qty(snapshot.total)||Math.abs(total-snapshot.total)>.01)throw Error('Consumo anual no cuadra.');
 const contracted=vector(snapshot.contracted??Array(shape[0]).fill(null),shape[0],true);
 // Contracted power and max demand aren't the same measurement. Never infer one from the other.
 const demanded=vector(snapshot.demanded??Array(shape[0]).fill(null),shape[0],true);
 return {schema:'ebt-sips-api-review-v1',provider:snapshot.provider,cups:id,access:snapshot.access,
   energy,total:snapshot.total,period:{from,to,days},asOf,
   daysSinceCoverage:(Date.parse(today)-Date.parse(to))/dayMs,
   contracted,demanded,validationState:'pending_review'};
}
// Revalidate the original snapshot and the current context on confirmation.
// This only returns data for a future UI integration. It never writes a supply or invoice.
function confirm(snapshot,expected,accepted){
 if(accepted!==true)throw Error('Falta confirmación de los datos.');
 const r=inspect(snapshot,expected);
 return {annualSupplement:{schema:'ebt-annual-consumption-v1',source:'sips_api',provider:r.provider,
   validationState:'reviewed',annualConfirmed:true,cups:r.cups,access:r.access,energy:r.energy,total:r.total,
   period:r.period,coverage:'dates_reviewed',asOf:r.asOf},contracted:r.contracted,demanded:r.demanded};
}
module.exports=Object.freeze({inspect,confirm});
