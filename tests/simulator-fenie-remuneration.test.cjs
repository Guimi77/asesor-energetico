'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const catalog=require('../simulator-fenie-catalog');
const {annualRemuneration}=require('../simulator-fenie-scenario');
const fixed=catalog.products.filter(catalog.separateRemuneration);
test('Feníe fixed 3.0 remuneration uses 12 months and only eligible annual consumption',()=>{
  const reference={kind:'product',monthly:1.5,min:2.5,max:2.5};
  for(const product of fixed){
    assert.deepEqual(annualRemuneration(product,reference,4000),{fixed:18,consumption:10,total:28});
    assert.deepEqual(annualRemuneration(product,reference,0),{fixed:18,consumption:0,total:18});
    for(const kwh of [null,undefined,NaN,-1,'4000'])assert.equal(annualRemuneration(product,reference,kwh),null);
    for(const invalid of [null,{...reference,monthly:null},{...reference,max:8},{...reference,kind:'family_range'}])
      assert.equal(annualRemuneration(product,invalid,4000),null);
  }
  assert.equal(annualRemuneration(catalog.products[0],reference,4000),null);
});
