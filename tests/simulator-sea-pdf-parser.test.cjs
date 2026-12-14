'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const parser=require('../simulator-sea-pdf-parser.js'),fixture=require('./helpers/sea-tariff-synthetic.cjs');
test('all ten offers retain distinct daily and annual power, period energy and page provenance',()=>{
 const s=fixture(),r=parser.parse(s.text);assert.equal(r.offers.length,10);assert.equal(r.offers.filter(o=>o.kind==='fixed').length,7);
 for(let i=0;i<10;i++){assert.deepEqual(r.offers[i].powerAnnual,s.offers[i].annual);assert.deepEqual(r.offers[i].energy,s.offers[i].energy||Array(i<7?3:6).fill(null));assert.equal(r.offers[i].page,i<7?1:2);}
 assert.equal(r.documentDate,null);assert.equal(r.effectiveFrom,null);assert.equal(r.documentMonth,'2026-11');assert.equal(r.conditions[0].includesGroups,true);
});
test('flat PDF.js whitespace and decimal points preserve data',()=>{const s=fixture();assert.deepEqual(parser.parse(s.text.replace(/\s+/g,' ')).offers,parser.parse(s.text).offers);assert.deepEqual(parser.parse(s.text.replace(/,(\d{6})/g,'.$1')).offers.map(o=>o.energy),parser.parse(s.text).offers.map(o=>o.energy));});
test('missing, negative, malformed and extra price cells fail closed',()=>{
 const s=fixture().text;for(const value of ['', '-55,000000','55,00000','55,000000 66,000000','55.000,000000'])assert.throws(()=>parser.parse(s.replace('55,000000',value)));
});
test('power year/day consistency is checked without replacing either source value',()=>{assert.throws(()=>parser.parse(fixture().text.replace('0,150685','0,990000')),/incoherentes/);});
test('single-price energy must actually match',()=>{assert.throws(()=>parser.parse(fixture().text.replace('0,180000 0,180000 0,180000','0,180000 0,190000 0,180000')),/precio unico/);});
test('duplicated, unsupported or absent offers never silently enter a catalog',()=>{
 for(const [a,b] of [['ABF 3P 15','ABF 1P 15'],['ABF 3P 15','ABF 9P 15'],['3.0TD ABF 6P','3.0TD ABC 6P']])assert.throws(()=>parser.parse(fixture().text.replace(a,b)));
 assert.throws(()=>parser.parse(fixture().text.slice(0,fixture().text.indexOf('6.1TD'))));
});
test('unknown month, region, commercial condition and unrelated PDFs are rejected',()=>{
 const s=fixture().text;for(const [a,b] of [['NOVIEMBRE','OTHER'],['PEN\u00cdNSULA / BALEARES','CANARIAS'],['30 MWh','60 MWh'],['TARIFAS BASE AGENTES','FACTURA']])assert.throws(()=>parser.parse(s.replace(a,b)));
 assert.throws(()=>parser.parse(''));assert.throws(()=>parser.parse('x'.repeat(60001)));
});
test('fixed energy is never inferred from an indexed formula or annex constant',()=>{const r=parser.parse(fixture().text);assert.ok(r.offers.filter(o=>o.kind==='indexed').every(o=>o.energy.every(v=>v===null)));assert.throws(()=>parser.parse(fixture().text.replace('F\u00f3rmula Indexada','0,010000')));});
