'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const parser=require('../simulator-sea-pdf-parser.js');
const legacy=require('./helpers/sea-tariff-synthetic.cjs');

const fmt=n=>n.toFixed(6).replace('.',',');
const line=(access,offer,annual,energy)=>[
 access+' '+offer,
 'Potencia €/kW/año '+annual.map(fmt).join(' '),
 'Potencia €/kW/día '+annual.map(n=>fmt(n/365)).join(' '),
 'Energía €/kWh '+(energy?energy.map(fmt).join(' '):'Fórmula Indexada')
].join('\n');
const marker='Todas las tarifas son válidas para consumos o agrupaciones de consumos de hasta 100\nMWh/año';

function modern(){
 const rows=legacy().offers.slice(0,7);
 const synthetic={annual:[79,57,38,33,24,17],energy:[.81,.78,.74,.71,.65,.63]};
 const a=(access,offer,energy)=>({access,offer,annual:synthetic.annual,energy});
 rows.push(a('3.0TD','ABF 1P P0',Array(6).fill(.77)),a('3.0TD','ABF 6P P0',synthetic.energy),
  a('3.0TD','ABI'),a('6.1TD','ABF 6P P0',synthetic.energy),a('6.1TD','ABI'));
 const header=access=>access+' Tarifa Concepto P1 P2 P3'+(access==='2.0TD'?'':' P4 P5 P6');
 const render=(arr)=>arr.map(r=>line(r.access,r.offer,r.annual,r.energy)).join('\n');
 const text=['--- Página 1 ---','TARIFAS BASE AGENTES - ENERO 2027','PENÍNSULA / BALEARES',header('2.0TD'),
  render(rows.slice(0,7)),'SERVICIOS ENERGÉTICOS AVANZADOS','--- Página 2 ---',header('3.0TD'),
  render(rows.slice(7,10)),header('6.1TD'),render(rows.slice(10)),marker,'ANEXO I','Fórmula indexada. CF 0,990000'
 ].join('\n');
 return {text,rows};
}

test('modern agent sheet keeps all twelve rows, each exact tariff name and original period rates',()=>{
 const s=modern(),r=parser.parse(s.text);
 assert.equal(r.parser,parser.version);
 assert.equal(r.documentMonth,'2027-01');
 assert.deepEqual([r.documentDate,r.effectiveFrom,r.effectiveUntil],[null,null,null]);
 assert.equal(r.offers.length,12);assert.equal(r.offers.filter(o=>o.kind==='fixed').length,9);
 assert.deepEqual(r.conditions,['2.0TD','3.0TD','6.1TD'].map(access=>({access,annualKwhMax:100000,includesGroups:true})));
 for(const [i,p] of r.offers.entries()){
  const expected=s.rows[i];
  assert.equal(p.access,expected.access);assert.equal(p.offer,expected.offer);
  assert.deepEqual(p.powerAnnual,expected.annual);assert.deepEqual(p.powerDaily,expected.annual.map(n=>Number((n/365).toFixed(6))));
  assert.deepEqual(p.energy,expected.energy??Array(expected.access==='2.0TD'?3:6).fill(null));
  assert.equal(p.page,i<7?1:2);
 }
});

test('missing, mis-scoped, conflicting or lookalike consumption limits fail closed',()=>{
 const {text}=modern();
 for(const altered of [
   text.replace(marker,''),text.replace('100\nMWh','99\nMWh'),
   text.replace('Todas las tarifas','Solo las tarifas'),text.replace(marker,marker+' '+marker),
   text.replace(marker,marker+' Consumos o agrupaciones de consumos de hasta 30 MWh/año'),
   text.replace(marker,'').replace('ANEXO I','ANEXO I '+marker),
   text.replace(marker,marker+' Comentario no acreditado')
 ])assert.throws(()=>parser.parse(altered),/Condici[oó]n/i);
});

test('new fixed rows require exact products, complete periods and one uniform price for 1P P0',()=>{
 const {text,rows}=modern();
 assert.throws(()=>parser.parse(text.replace('3.0TD ABF 1P P0','3.0TD ABF 1P P1')),/desconocida/);
 assert.throws(()=>parser.parse(text.replace('3.0TD ABF 6P P0','3.0TD ABF 1P P0')),/duplicada/);
 assert.throws(()=>parser.parse(text.replace('0,770000 0,770000','0,770000 0,790000')),/precio unico/);
 const missing=rows[10];
 assert.throws(()=>parser.parse(text.replace(line(missing.access,missing.offer,missing.annual,missing.energy),'')),/faltan ofertas/);
});

test('legacy November document keeps only the specific 3.0TD limit',()=>{
 const old=parser.parse(legacy().text);
 assert.equal(old.offers.length,10);
 assert.deepEqual(old.conditions,[{access:'3.0TD',annualKwhMax:30000,includesGroups:true}]);
 assert.equal(old.parser,'sea-agent-tables-v1');
});
