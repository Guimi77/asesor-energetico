/* Approved indicative alta profiles. Neither the profile nor its split is evidence. */
(function(root){
'use strict';
const shares=Object.freeze({
 '2.0TD':Object.freeze([753,687,1278]),
 '3.0TD':Object.freeze([274,293,172,184,80,854]),
 '6.1TD':Object.freeze([217,236,123,128,58,697])
}); // CNMC RAP/DE/009/26, I.12 (Baleares, forecast 2026).
const homeShares=Object.freeze([26,28,46]); // IDAE Mediterranean residential curve, rounded.
const profiles=Object.freeze({
 homeLow:'Vivienda, bajo consumo',homeHigh:'Vivienda, alto consumo',
 businessLow:'Negocio, bajo consumo',businessHigh:'Negocio, alto consumo',storage:'Almacén/trastero'
});
const annualMaximum=1e9;
const valid=(v,max=annualMaximum)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
function rule(access,profile){
 if(!Object.hasOwn(shares,access)||!Object.hasOwn(profiles,profile))return {kind:'unsupported'};
 if(access==='2.0TD'&&(profile==='homeLow'||profile==='homeHigh'||profile==='storage'))
  return {kind:'preset',total:{homeLow:2000,homeHigh:5000,storage:170}[profile]};
 if(access!=='6.1TD'&&(profile==='businessLow'||profile==='businessHigh'))
  return {kind:'power',hours:access==='2.0TD'?(profile==='businessLow'?800:1200):(profile==='businessLow'?1000:2400)};
 return {kind:'manual'};
}
function distribute(value,weights){
 const cents=Math.round(value*100),weight=weights.reduce((a,b)=>a+b,0);
 const parts=weights.map((w,i)=>({i,units:Math.floor(cents*w/weight),rem:(cents*w)%weight}));
 const leftover=cents-parts.reduce((a,p)=>a+p.units,0);
 parts.slice().sort((a,b)=>b.rem-a.rem||a.i-b.i).slice(0,leftover).forEach(p=>p.units++);
 return {total:cents/100,energy:parts.map(p=>p.units/100)};
}
function estimate({access,profile,method='profile',total,load,hours,powers=[],period=null}={}){
 const choice=rule(access,profile);
 if(choice.kind==='unsupported')return {ok:false,reason:'Elige una finalidad y una tarifa compatible.'};
 const n=access==='2.0TD'?2:6;
 if(powers.some(v=>v!==null&&(!valid(v)||(access==='2.0TD'&&v>15)))||
    (n===6&&powers.some((v,i)=>i>0&&valid(v)&&valid(powers[i-1])&&v<powers[i-1]))||
    (access==='3.0TD'&&powers.length===n&&Array.from(powers).every(v=>valid(v))&&Math.max(...powers)<=15))
   return {ok:false,reason:'Revisa las potencias contratadas para la tarifa elegida.'};
 let value,reference=null;
 if(method==='total'){
   if(!valid(total))return {ok:false,reason:'Introduce el consumo previsto en kWh/año.'};
   value=total;
 }else if(method==='load'){
   if(!valid(load)||!valid(hours,8760))return {ok:false,reason:'Indica la carga media en uso y sus horas al año (0–8.760).'};
   value=load*hours;
 }else if(method!=='profile'||choice.kind==='manual'){
   return {ok:false,reason:'Indica el consumo anual o estima con carga y horas. No hay un valor automático para este perfil.'};
 }else if(choice.kind==='preset'){
   value=choice.total;
 }else{
   if(powers.length!==n||!Array.from(powers).every(v=>valid(v)))return {ok:false,reason:'Completa la potencia contratada de todos los periodos.'};
   if(powers.every(v=>v===powers[0]))reference={kw:powers[0],period:null};
   else if(Number.isInteger(period)&&period>=0&&period<n)reference={kw:powers[period],period:period+1};
   else return {ok:false,reason:'Elige explícitamente la potencia de referencia: los kW no se suman.'};
   if(!reference.kw)return {ok:false,reason:'La potencia de referencia debe ser mayor que cero.'};
   value=reference.kw*choice.hours;
 }
 if(!valid(value))return {ok:false,reason:'El consumo anual estimado está fuera de rango.'};
 const home=access==='2.0TD'&&(profile==='homeLow'||profile==='homeHigh');
 return {ok:true,...distribute(value,home?homeShares:shares[access]),reference,hours:method==='profile'?choice.hours??null:null,split:home?'idae':'cnmc'};
}
const api=Object.freeze({profiles,rule,estimate});
if(typeof module==='object'&&module.exports)module.exports=api;else root.EBTAltaEstimate=api;
})(globalThis);
