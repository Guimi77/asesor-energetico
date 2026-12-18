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

test('SEA capture accepts a cropped PT glyph only in the first position and validates all original quantities',()=>{
 const {seaCapture}=require('../simulator-sips-parser.js');
 const text='Consumo (kWh)\r\n\r\n PT    12500\r\nP2    10000\r\nP3 14000\r\nP4 17000\r\nP5 8000\r\nP6 51700\r\nTotal 113200';
 const expected={access:'3.0TD',energy:[12500,10000,14000,17000,8000,51700],total:113200};
 assert.deepEqual(seaCapture({text,words:[]},{access:expected.access}),expected);
 assert.throws(()=>seaCapture({text:text.replace('12500','12501')},{access:expected.access}),/suma/);
 assert.throws(()=>seaCapture({text:text.replace('12500','l2500')},{access:expected.access}),/todos los periodos/);
 assert.throws(()=>seaCapture({text:text.replace(/ PT [^\r]+\r\n/,'').replace('P4 17000','PT 12500\r\nP4 17000')},{access:expected.access}),/todos los periodos/);
 assert.throws(()=>seaCapture({text:text.replace(/ PT [^\r]+\r\n/,'')+'\r\nLecturas de activa\r\nPT 12500'},{access:expected.access}),/todos los periodos/);
 assert.throws(()=>seaCapture({text:text.replace('P3 14000','P1 14000\r\nP3 14000')},{access:expected.access}),/duplicados/);
});
