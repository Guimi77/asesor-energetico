'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const actions=require('../technical-field-actions.js');

test('An absent or invalid increase never authorizes field works',()=>{
  for(const [a,b] of [[null,50],[30,null],[50,40],['',55],[40,40]]){
    const result=actions.powerChange(a,b,{meter:'directa',voltage:'400/230'});
    assert.equal(result.status,'not_assessed');
    assert.equal(result.requirements.length,0);
  }
});
test('Direct metering threshold is conditioned on known voltage and equipment',()=>{
  const direct=actions.powerChange(40,48,{meter:'directa',voltage:'400/230'});
  assert(direct.requirements.some(x=>x.includes('medida indirecta')));
  const unknown=actions.powerChange(40,48,{});
  assert(unknown.requirements.some(x=>x.includes('Verificar intensidad')));
  assert(!unknown.requirements.some(x=>x.includes('Revisar el paso a medida indirecta')));
});
test('Phase, tariff and technical documentation are non-automatic review conditions',()=>{
  const result=actions.powerChange(14,52,{phase:'monofasico',meter:'directa',voltage:'400/230',cieMaxKw:30});
  for(const phrase of ['trifásico','2.0TD','tipo 3','CIE'])
    assert(result.requirements.some(x=>x.includes(phrase)),phrase);
  assert.match(result.notice,/No presupuestar/);
});
test('Excess guidance never prescribes an increase without load analysis',()=>{
  const info=actions.excessGuidance();
  assert.match(info.explanation,/Un exceso facturado no justifica/);
  assert.match(info.costs,/Sin inspección/);
});
test('Reactive guidance distinguishes inductive, capacitive and harmonics',()=>{
  const info=actions.reactiveGuidance();
  assert(info.requirements.some(x=>/inductiva/.test(x)));
  assert(info.requirements.some(x=>/capacitiva/.test(x)));
  assert(info.requirements.some(x=>/armónicos/.test(x)));
  assert.match(info.status,/pendiente de medición/);
});
