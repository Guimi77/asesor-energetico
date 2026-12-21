'use strict';
// Synthetic values only. Deliberately different from every commercial document.
module.exports=function synthetic(){
 const offers=[];
 for(const variant of [15,10,4])for(const kind of ['1P','3P'])offers.push({access:'2.0TD',offer:'ABF '+kind+' '+variant,
   annual:[40+variant,12+variant],energy:kind==='1P'?[.18,.18,.18]:[.25,.18,.11]});
 offers.push({access:'2.0TD',offer:'ABI',annual:[32,6]},
 {access:'3.0TD',offer:'ABF 6P',annual:[22,12,8,6,4,2],energy:[.26,.24,.22,.20,.18,.16]},
 {access:'3.0TD',offer:'ABI',annual:[21,11,7,5,3,1]},
 {access:'6.1TD',offer:'ABI',annual:[31,16,9,7,4,2]});
 const fmt=v=>v.toFixed(6).replace('.',',');
 const rows=offers.map(o=>o.access+' '+o.offer+'\nPotencia \u20ac/kW/a\u00f1o '+o.annual.map(fmt).join(' ')+
 '\nPotencia \u20ac/kW/d\u00eda '+o.annual.map(n=>fmt(n/365)).join(' ')+
 '\nEnerg\u00eda \u20ac/kWh '+(o.energy?o.energy.map(fmt).join(' '):'F\u00f3rmula Indexada'));
 return {offers,text:'--- P\u00e1gina 1 ---\nTARIFAS BASE AGENTES - NOVIEMBRE 2026\nPEN\u00cdNSULA / BALEARES\n'+rows.slice(0,7).join('\n')+
 '\nSERVICIOS ENERG\u00c9TICOS AVANZADOS\n--- P\u00e1gina 2 ---\n3.0TD\nTarifas v\u00e1lidas para consumos o agrupaciones de consumos de hasta 30 MWh/a\u00f1o\n'+rows.slice(7,9).join('\n')+
 '\n6.1TD Tarifa Concepto P1 P2 P3 P4 P5 P6\n'+rows[9]+'\nSERVICIOS ENERG\u00c9TICOS AVANZADOS\nANEXO I\nFormula indexada. CF 0,010000'};
};
