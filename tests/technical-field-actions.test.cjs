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


test('3.0TD and 6.1TD evidence uses the matching invoice period, never the global maxima',()=>{
  for(const tariff of ['3.0TD','6.1TD']){
    const report={supply:{address:'Lugar de prueba, 46190 RIBA-ROJA (VALENCIA)'},rows:[
      {tariff,billing_start:'2026-02-01',billing_end:'2026-02-28',excess_cost_eur:11,
       invoice_power_periods:[{period:1,contracted_kw:17},{period:2,contracted_kw:60}],
       invoice_maximeters:[{period:1,reliable:true,maximeter_kw:23},{period:2,reliable:true,maximeter_kw:50}],
       invoice_excesses:[{period:1,amount_eur:11}]},
      {tariff,billing_start:'2026-02-01',billing_end:'2026-02-28',excess_cost_eur:2,
       invoice_power_periods:[{period:1,contracted_kw:17}],
       invoice_excesses:[{period:1,amount_eur:2}]}
    ]};
    const guidance=actions.supplyExcessGuidance(report),full=guidance.requirements.join(' ');
    assert.match(full,/2 de 2 facturas/);
    assert.match(full,/P1/);
    assert.match(full,/13 €/);
    assert.match(full,/23 kW frente a 17 kW/);
    assert.doesNotMatch(full,/50 kW frente a 17 kW/);
    assert.match(full,/09:00-14:00/);
    assert.doesNotMatch(full,/pasar de monofásico|medida indirecta|sustitución del equipo/);
    assert.match(guidance.status,/momento exacto/);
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
  assert.match(guidance.requirements.join(' '),/no identifica con suficiente seguridad/);
  assert.doesNotMatch(guidance.requirements.join(' '),/43,65|63 A|monofásico/);
});

test('The client-facing explanations use ordinary language and keep the evidence',()=>{
  const power=actions.supplyExcessGuidance({rows:[{excess_cost_eur:120,tariff:'3.0TD',invoice_power_periods:[{contracted_kw:17}],invoice_maximeters:[{reliable:true,maximeter_kw:51}]}]});
  const reactive=actions.supplyReactiveGuidance({rows:[{reactive_cost_eur:85}]});
  for(const guidance of [power,reactive]){
    assert.ok(guidance.requirements.length>=3);
    assert.doesNotMatch([guidance.title,guidance.explanation,...guidance.requirements,guidance.costs,guidance.status].join(' '),
      /\bCIE\b|\bP1-P6\b|\bpeaje\b|\bcapacitiva\b|\binductiva\b|\bcompensación\b|\bcuarto-horaria\b/i);
  }
  assert.match(power.requirements.join(' '),/no identifica con suficiente seguridad/);
  assert.match(reactive.requirements.join(' '),/85,00 €/);
  assert.match(reactive.requirements.join(' '),/Un técnico/);
});

test('The territory changes P1 and P2 clock windows for same high season',()=>{
  const months=[{year:2026,month:7}];
  assert.match(actions.periodHours(1,'peninsula',months),/09:00-14:00/);
  assert.match(actions.periodHours(1,'baleares',months),/10:00-15:00/);
  assert.match(actions.periodHours(1,'canarias',months),/10:00-15:00/);
  assert.match(actions.periodHours(3,'canarias',months),/08:00-10:00/);
  assert.equal(actions.periodHours(3,'peninsula',months),null);
  assert.match(actions.periodHours(6,'canarias',months),/festivos nacionales/);
});
test('Regional seasons differ: P1 in July in all zones, but in February only on peninsula',()=>{
  const feb=[{year:2026,month:2}];
  assert.match(actions.periodHours(1,'peninsula',feb),/09:00-14:00/);
  assert.equal(actions.periodHours(1,'baleares',feb),null);
  assert.equal(actions.periodHours(1,'canarias',feb),null);
  assert.match(actions.periodHours(3,'baleares',feb),/10:00-15:00/);
  assert.match(actions.periodHours(2,'canarias',feb),/10:00-15:00/);
});
test('Address province and postal code resolve zone; uncertain addresses fail closed',()=>{
  assert.equal(actions.territoryFromSupply({address:'ARCS 24, 46940 MANISES (VALENCIA)'}),'peninsula');
  assert.equal(actions.territoryFromSupply({address:'Calle de prueba 07005 PALMA'}),'baleares');
  assert.equal(actions.territoryFromSupply({address:'Calle de prueba 35001 LAS PALMAS'}),'canarias');
  assert.equal(actions.territoryFromSupply({address:'Calle de prueba 38004 SANTA CRUZ DE TENERIFE'}),'canarias');
  assert.equal(actions.territoryFromSupply({address:'desconocido',cups:'CUPS-SINTETICO-SIN-PATRON-REAL'}),null);
});
test('Real reliable measurement without period-specific billed amounts is never called a billed charge',()=>{
  const report={supply:{address:'ARCS 24 (VALENCIA)'},rows:[{
    tariff:'3.0TD',billing_start:'2026-07-01',billing_end:'2026-07-31',
    excess_cost_eur:237.37,
    invoice_power_periods:[{period:1,contracted_kw:17.32}],
    invoice_maximeters:[{period:1,maximeter_kw:50.64,reliable:true}]
  }]};
  const text=actions.supplyExcessGuidance(report).requirements.join(' ');
  assert.match(text,/P1/);
  assert.match(text,/50,64 kW frente a 17,32 kW/);
  assert.match(text,/no consta un importe de recargo asignado a ese periodo/);
  assert.doesNotMatch(text,/P1 constan 237,37 €/);
});
test('Distinct invoices and periods cannot be crossed to invent a per-period overrun',()=>{
 const rows=[
  {tariff:'3.0TD',billing_start:'2026-07-01',billing_end:'2026-07-31',excess_cost_eur:2,invoice_maximeters:[{period:1,reliable:true,maximeter_kw:50}]},
  {tariff:'3.0TD',billing_start:'2026-08-01',billing_end:'2026-08-31',excess_cost_eur:2,invoice_power_periods:[{period:1,contracted_kw:17}]}
 ];
 assert.equal(actions.supplyPowerPeriodEvidence({rows,supply:{address:'MANISES (VALENCIA)'}}).findings.length,0);
});

test('A 70-to-95 kW scenario calls for checking existing indirect metering, not automatic medium voltage',()=>{
 const guidance=actions.supplyExcessGuidance({
   supply:{address:'Lugar de prueba (VALENCIA)'},
   rows:[{
     tariff:'3.0TD',billing_start:'2026-08-01',billing_end:'2026-08-31',
     excess_cost_eur:82.28,
     invoice_power_periods:[{period:3,contracted_kw:70}],
     invoice_maximeters:[{period:3,maximeter_kw:94.67,reliable:true}],
     invoice_excesses:[{period:3,amount_eur:82.28}]
   }]
 });
 const explanation=guidance.requirements.join(' ');
 assert.match(explanation,/94,67 kW/);
 assert.match(explanation,/70 kW/);
 assert.match(explanation,/contador, los transformadores de medida/);
 assert.match(explanation,/No significa que haya que pasar a media tensión/);
 assert.match(explanation,/Si el estudio recomienda/);
});
test('A lower measured peak does not invent a meter replacement requirement',()=>{
 const guidance=actions.supplyExcessGuidance({rows:[{
   tariff:'3.0TD',billing_start:'2026-08-01',billing_end:'2026-08-31',
   invoice_power_periods:[{period:3,contracted_kw:70}],
   invoice_maximeters:[{period:3,maximeter_kw:80,reliable:true}]
 }]});
 assert.doesNotMatch(guidance.requirements.join(' '),/transformadores de medida|media tensión/);
});
