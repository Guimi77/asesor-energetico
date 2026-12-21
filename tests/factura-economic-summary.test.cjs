'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');

test('Facturas muestra y exporta todos los conceptos estructurados que quedan fuera de las columnas principales',()=>{
  assert.match(app,/function summaryOtherValue\(r,separateCompensation=false,separateDistributor=false\)/);
  assert.match(app,/money\(optionalSum\(r\.other,r\.compensation,r\.distributorCharges,r\.accounted\)===null\?null:summaryOtherValue\(r\)\)/);
  assert.match(app,/r\.compensation,summaryOtherValue\(r,true,true\),r\.distributorCharges/);
  const begin=app.indexOf('const finiteNumber='),end=app.indexOf('const readingStatusLabel=');
  assert.ok(begin>=0&&end>begin);
  const ctx=vm.createContext({});vm.runInContext(app.slice(begin,end)+';this.summary=summaryOtherValue;',ctx);
  const summary=ctx.summary;
  const row={energy:100,power:20,excess:5,reactive:2,tax:6,vat:28,igic:0,other:3,compensation:-4,distributorCharges:7,accounted:170};
  const before=JSON.stringify(row);
  assert.equal(summary(row),9);assert.equal(summary(row,true,true),6);
  assert.equal(100+20+5+2+6+28+summary(row),170);
  assert.equal(100+20+5+2+6+28+summary(row,true,true)-4+7,170);
  for(const accounted of [null,undefined,NaN])assert.equal(summary({...row,accounted}),6);
  assert.equal(summary({...row,accounted:null},true,true),3);
  assert.equal(summary({accounted:0,energy:0,other:99}),0);
  assert.equal(summary({accounted:0,energy:5}),-5);
  assert.equal(summary({accounted:-170,energy:-100,power:-20,excess:-5,reactive:-2,tax:-6,vat:-28}),-9);
  assert.equal(JSON.stringify(row),before,'Display/export must not mutate historical data');
});
