/* EBT simulation domain engine. No DOM, storage, network or commercial data. */
(function (root) {
"use strict";
const periods = Object.freeze({"2.0TD":[2,3],"3.0TD":[6,6],"6.1TD":[6,6]});
const valid = n => typeof n === "number" && Number.isFinite(n) && n >= 0;
const dateOK = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s+"T00:00:00Z").toISOString().slice(0,10) === s;
function checkTariff(input, tariff) {
 if (!tariff || tariff.access !== input.access || tariff.offer !== input.offer ||
     !tariff.version || tariff.verified !== true || tariff.active === false ||
     !dateOK(tariff.from) || !dateOK(input.date) ||
     (tariff.until != null && (!dateOK(tariff.until) || tariff.until < tariff.from)) ||
     input.date < tariff.from || (tariff.until && input.date > tariff.until))
   throw Error("Pendiente de tarifario");
 if (!["EUR_KW_DAY","EUR_KW_YEAR"].includes(tariff.powerUnit || "EUR_KW_YEAR"))
   throw Error("Unidad de potencia del tarifario desconocida");
 if (tariff.energyUnit && tariff.energyUnit !== "EUR_KWH")
   throw Error("Unidad de energía del tarifario desconocida");
}
function calculate(input, tariff) {
 if (!input || !Object.hasOwn(periods,input.access)) throw Error("Tarifa no soportada");
 checkTariff(input, tariff);
 const shape=periods[input.access],days=input.days;
 if (!Number.isInteger(days) || days<=0 || days>1096) throw Error("Periodo pendiente de revisión");
 if (input.annualConsumption != null && !valid(input.annualConsumption))
   throw Error("Consumo anual pendiente de revisión");
 if (input.offer === "ABI" || input.offerType === "indexed" || tariff.indexed === true)
   throw Error("Faltan componentes reales del contrato indexado");
 const result={version:tariff.version,days,power:[],energy:[],current:input.newSupply?null:0,proposed:0,commission:0};
 for (const [index,kind] of ["power","energy"].entries()) {
   const rows=input[kind],prices=tariff[kind];
   if (!Array.isArray(rows) || rows.length!==shape[index] ||
       !Array.isArray(prices) || prices.length!==shape[index]) throw Error("Periodos incompletos");
   rows.forEach((row,i)=>{
     if (!row || typeof row !== "object") throw Error("Datos pendientes: "+kind+" P"+(i+1));
     const {quantity,fee,currentCost}=row,base=prices[i];
     if (![base,quantity,fee].every(valid) || (!input.newSupply&&!valid(currentCost)))
       throw Error("Datos pendientes: "+kind+" P"+(i+1));
     // Official SEA power prices are EUR/kW/day. Legacy synthetic tariffs without
     // powerUnit keep EUR/kW/year for backward compatibility only.
     const baseFactor=kind==="power" ? (tariff.powerUnit==="EUR_KW_DAY"?days:days/365):1;
     const commissionFactor=kind==="power"?days/365:1/1000;
     const proposed=quantity*base*baseFactor+quantity*fee*commissionFactor;
     const commission=quantity*fee*commissionFactor;
     result[kind].push({period:i+1,quantity,base,fee,proposed,commission,currentCost:input.newSupply?null:currentCost});
     result.proposed+=proposed;
     result.commission+=commission;
     if (!input.newSupply) result.current+=currentCost;
   });
 }
 if (input.access==="2.0TD" && /^ABF 1P (15|10|4)$/.test(input.offer)) {
   if (result.energy.some(row=>row.fee!==result.energy[0].fee))
     throw Error("FEE de energía ABF 1P debe ser único para P1-P3");
   if (tariff.energy.some(price=>price!==tariff.energy[0]))
     throw Error("Precio base ABF 1P debe ser único para P1-P3");
 }
 result.difference=result.current===null?null:result.current-result.proposed;
 result.authorizationRequired=["2.0TD","3.0TD"].includes(input.access)&&valid(input.annualConsumption)&&input.annualConsumption>30000;
 return result;
}
function selectTariff(tariffs, access, offer, date) {
 if (!Array.isArray(tariffs)||!dateOK(date)) return null;
 const matches=tariffs.filter(t=>t&&t.access===access&&t.offer===offer&&t.verified===true&&t.active===true &&
   dateOK(t.from)&&t.from<=date&&(!t.until||(dateOK(t.until)&&t.until>=date)));
 matches.sort((a,b)=>b.from.localeCompare(a.from) || String(b.version).localeCompare(String(a.version)));
 return matches[0]||null;
}
const api=Object.freeze({calculate,periods,selectTariff});
if (typeof module!=="undefined"&&module.exports) module.exports=api;
else root.EBTSimulatorCore=api;
})(globalThis);
