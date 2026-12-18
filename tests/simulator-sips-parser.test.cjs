'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');

test('SEA capture accepts a cropped 2.0TD summary and never infers missing values',()=>{
 const {seaCapture}=require('../simulator-sips-parser.js');
 const text='Consumo (kWh)\nPl 1.234,5\nP2 200\nP3 400\nTotal 1.834,5';
 assert.deepEqual(seaCapture({text},{access:'2.0TD'}),{access:'2.0TD',energy:[1234.5,200,400],total:1834.5});
 assert.throws(()=>seaCapture({text:text.replace('P2 200\n','')},{access:'2.0TD'}),/todos los periodos/);
 assert.throws(()=>seaCapture({text:text.replace('1.834,5','2000')},{access:'2.0TD'}),/suma/);
 assert.throws(()=>seaCapture({text:'Lecturas de activa\nP1 1234\nP2 200\nP3 400\nTotal 1834'},{access:'2.0TD'}),/resumen/);
});
test('SEA capture does not truncate a six-period offer or mix supplies',()=>{
 const {seaCapture}=require('../simulator-sips-parser.js');
 const text='Consumo (kWh)\nP1 101\nP2 200\nP3 300\nP4 400\nP5 500\nP6 600\nTotal 2101';
 assert.deepEqual(seaCapture({text},{access:'3.0TD'}).energy,[101,200,300,400,500,600]);
 assert.throws(()=>seaCapture({text},{access:'2.0TD'}),/seis periodos/);
 assert.throws(()=>seaCapture({text:'ES0000000000000001AA0F\n'+text},{cups:'ES0000000000000002AA0F',access:'3.0TD'}),/CUPS/);
});
