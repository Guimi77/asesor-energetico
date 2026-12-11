'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {tariffGroup,retailerGroup,matches} = require('../client-list-filters.js');
const filters = (classification=[],tariff=[],retailer=[]) => ({classification,tariff,retailer});
test('tariffs use exact supported families, never a partial match',()=>{
  for(const [text,expected] of [['2.0TD','2.0'],['2.0','2.0'],[' 3.0 td ','3.0'],['6,1TD','6.1'],['6.1','6.1'],['6.10TD',''],['6.2TD',''],['2.0DHA',''],['',''],[null,'']]) assert.equal(tariffGroup(text),expected,text);
});
test('retailers share the official brand normalizer and preserve missing values',()=>{
  for(const name of ['Fenie Energia','FENIE ENERGIA, S.A.',' FENIE ']) assert.equal(retailerGroup(name),'FENIE');
  for(const name of ['Energia BT','ELECTRICA BT MALLORCA SL','BT Energia','EBT','Servicios Energ\u00e9ticos Avanzados, S.L.']) assert.equal(retailerGroup(name),'BT');
  for(const name of ['Endesa Energia','Naturgy','Som Energia','Servicios Energeticos Avanzados del Mediterraneo SL']) assert.equal(retailerGroup(name),'OTHER');
  for(const name of ['',null,'\u2014','Comercializadora pendiente','Sin dato','Por identificar']) assert.equal(retailerGroup(name),'');
});
test('OR within categories, AND between categories on the same supply',()=>{
  const selected=filters(['AMIGO','FAMILIAR'],['2.0','3.0'],['FENIE','BT']);
  assert.equal(matches({tariff:'2.0TD',retailer:'Fenie Energia'},'AMIGO',selected),true);
  assert.equal(matches({tariff:'3.0TD',retailer:'Energia BT'},'FAMILIAR',selected),true);
  assert.equal(matches({tariff:'6.1TD',retailer:'Fenie Energia'},'AMIGO',selected),false);
  assert.equal(matches({tariff:'2.0TD',retailer:'Endesa'},'AMIGO',selected),false);
  assert.equal(matches({tariff:'2.0TD',retailer:'Fenie Energia'},'ENEMIGO',selected),false);
});
test('missing data is not neutral, a selected tariff or another known retailer',()=>{
  assert.equal(matches({},undefined,filters()),true);
  assert.equal(matches({},undefined,filters(['NEUTRAL'])),false);
  assert.equal(matches({},undefined,filters(['UNCLASSIFIED'])),true);
  assert.equal(matches({},undefined,filters([],['2.0'])),false);
  assert.equal(matches({},undefined,filters([],[],['OTHER'])),false);
  assert.equal(matches({},undefined,filters(['UNCLASSIFIED']),false),false);
  assert.equal(matches({tariff:'2.0TD'},undefined,filters([],['2.0']),false),true);
});
test('view filtering does not change structured supply or selection values',()=>{
  const supply=Object.freeze({tariff:'2.0TD',retailer:'Servicios Energ\u00e9ticos Avanzados, S.L.'});
  const f=Object.freeze({classification:Object.freeze(['AMIGO']),tariff:Object.freeze(['2.0']),retailer:Object.freeze(['BT'])});
  assert.equal(matches(supply,'AMIGO',f),true);
  assert.equal(supply.retailer,'Servicios Energ\u00e9ticos Avanzados, S.L.');
});
