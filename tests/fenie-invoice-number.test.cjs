'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fenie=require('../fenie-parser.js');
const read=(...lines)=>fenie.invoiceNumber({pages:[lines],text:lines.join('\n')});
test('invoice header does not take a letter from customer name in an adjacent column',()=>{
 assert.equal(read('Datos Factura Nueva Empresa','Fecha de Factura: 09/10/2026','Factura Nº: 2099100900001'),'2099100900001');
 assert.equal(read('Datos Factura Nueva Empresa'),'');
 const file={pages:[['Datos Factura Nueva Empresa','Factura Nº: TEST-001']]};
 assert.equal(fenie.parse(file).invoiceNumber,'TEST-001');
 assert.equal(fenie.parseNormalized(file).invoice.number,'TEST-001');
});
test('complete Spanish and English labels identify printed invoices and reject ambiguous or missing values',()=>{
 assert.equal(read('Factura N.º: SERIE-001'),'SERIE-001');
 assert.equal(read('N.º de Factura: SERIE-001'),'SERIE-001');
 assert.equal(read('Nº Factura: SINTETICAALFA'),'SINTETICAALFA');
 assert.equal(read('Invoice no. SYNTH-EN-001'),'SYNTH-EN-001');
 assert.equal(read('Invoice number: 12345','Invoice number: 12345'),'12345');
 assert.equal(read('Factura Nº: TEST-001','Factura Nº: TEST-002'),'');
 assert.equal(read('Factura Nº: A','Factura Nº: 09/10/2026'),'');
});
