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


test('3.0TD and 6.1TD excess guidance never invents monophase conversion or meter works',()=>{
  for(const tariff of ['3.0TD','6.1TD']){
    const report={rows:[
      {tariff,excess_cost_eur:11,invoice_power_periods:[{contracted_kw:17}],
       invoice_maximeters:[{reliable:true,maximeter_kw:23}]},
      {tariff,excess_cost_eur:2,invoice_power_periods:[{contracted_kw:17}]}
    ]};
    const guidance=actions.supplyExcessGuidance(report);
    assert.match(guidance.requirements.join(' '),/2 de 2 facturas/);
    assert.match(guidance.requirements.join(' '),/23/);
    assert.match(guidance.requirements.join(' '),/en determinados momentos/);
    assert.doesNotMatch(guidance.requirements.join(' '),/pasar de monofásico|medida indirecta|sustitución del equipo/);
    assert.match(guidance.status,/Todavía no se ha decidido/);
  }
});
test('reactive sheet only proposes measured diagnosis, not incompatible equipment solutions',()=>{
  const guidance=actions.supplyReactiveGuidance({rows:[
    {reactive_cost_eur:64.60},{reactive_cost_eur:61.44},{reactive_cost_eur:61.53}
  ]});
  assert.match(guidance.requirements.join(' '),/3 de 3 facturas/);
  assert.match(guidance.requirements.join(' '),/187,57/);
  assert.doesNotMatch(guidance.requirements.join(' '),/instalar una batería|desconectar etapas|filtros/);
  assert.match(guidance.status,/Aún no se ha confirmado/);
});
test('missing technical measurements stay missing instead of becoming physical assumptions',()=>{
  const guidance=actions.supplyExcessGuidance({rows:[{tariff:'6.1TD',excess_cost_eur:7}]});
  assert.match(guidance.requirements.join(' '),/faltan datos para hacer una comparación fiable/);
  assert.doesNotMatch(guidance.requirements.join(' '),/43,65|63 A|monofásico/);
});

test('The client-facing explanations use ordinary language and keep the evidence',()=>{
  const power=actions.supplyExcessGuidance({rows:[{excess_cost_eur:120,tariff:'3.0TD',invoice_power_periods:[{contracted_kw:17}],invoice_maximeters:[{reliable:true,maximeter_kw:51}]}]});
  const reactive=actions.supplyReactiveGuidance({rows:[{reactive_cost_eur:85}]});
  for(const guidance of [power,reactive]){
    assert.equal(guidance.requirements.length,4);
    assert.doesNotMatch([guidance.title,guidance.explanation,...guidance.requirements,guidance.costs,guidance.status].join(' '),
      /\\bCIE\\b|\\bP1-P6\\b|\\bpeaje\\b|\\bcapacitiva\\b|\\binductiva\\b|\\bcompensación\\b|\\bcuarto-horaria\\b/i);
  }
  assert.match(power.requirements.join(' '),/51 kW/);
  assert.match(power.requirements.join(' '),/17 kW/);
  assert.match(reactive.requirements.join(' '),/85,00 €/);
  assert.match(reactive.requirements.join(' '),/Un técnico/);
});
