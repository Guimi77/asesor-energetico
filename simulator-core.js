/* Pure EBT simulation engine. Prices: power EUR/kW/year, energy EUR/kWh. */
(function(root){
"use strict";
const periods={"2.0TD":[2,3],"3.0TD":[6,6],"6.1TD":[6,6]};
const valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
function calculate(input,tariff){
 const shape=periods[input.access];
 if(!shape) throw Error("Tarifa no soportada");
 if(!tariff||tariff.access!==input.access||tariff.offer!==input.offer||!tariff.version||!tariff.verified||!tariff.from||!input.date||input.date<tariff.from||(tariff.until&&input.date>tariff.until)) throw Error("Pendiente de tarifario");
 const days=input.days;
 if(!Number.isInteger(days)||days<=0) throw Error("Periodo pendiente de revisión");
 const result={version:tariff.version,days,power:[],energy:[],current:0,proposed:0,commission:0};
 for(const [index,kind] of ["power","energy"].entries()){
  const rows=input[kind],prices=tariff[kind];
  if(!Array.isArray(rows)||rows.length!==shape[index]||!Array.isArray(prices)||prices.length!==shape[index]) throw Error("Periodos incompletos");
  rows.forEach((row,i)=>{
   const base=prices[i],{quantity,fee,currentCost}=row;
   if(![base,quantity,fee].every(valid)||(!input.newSupply&&!valid(currentCost))) throw Error("Datos pendientes: "+kind+" P"+(i+1));
   const factor=kind==="power"?days/365:1;
   const feeRate=kind==="power"?fee:fee/1000;
   const proposed=quantity*(base+feeRate)*factor;
   const commission=quantity*feeRate*factor;
   result[kind].push({period:i+1,quantity,base,fee,proposed,commission,currentCost:input.newSupply?null:currentCost});
   result.proposed+=proposed;result.commission+=commission;
   if(!input.newSupply)result.current+=currentCost;
  });
 }
 if(input.newSupply)result.current=null;
 result.difference=result.current===null?null:result.current-result.proposed;
 result.authorizationRequired=["2.0TD","3.0TD"].includes(input.access)&&valid(input.annualConsumption)&&input.annualConsumption>30000;
 return result;
}
const api={calculate,periods};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.EBTSimulatorCore=api;
})(globalThis);
