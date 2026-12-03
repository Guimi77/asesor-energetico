/* Reglas informativas de actuaciones técnicas. Sin dependencias del navegador ni de persistencia.
 * Ninguna advertencia implica que la actuación esté confirmada para un CUPS.
 * La documentación de distribuidora y el estado real de la instalación prevalecen.
 */
(function(root){
'use strict';
const numeric = value => value === null || value === undefined || value === '' ||
  typeof value === 'boolean' || !Number.isFinite(Number(value)) ? null : Number(value);
function powerChange(currentKw, proposedKw, installation = {}) {
  const current = numeric(currentKw), proposed = numeric(proposedKw);
  if(current === null || proposed === null || current < 0 || proposed <= current)
    return {status:'not_assessed',requirements:[],notice:'No existe una propuesta de aumento validada. No se puede determinar la necesidad de obras.'};
  const requirements = [];
  if(current <= 15 && proposed > 15) requirements.push('Comprobar el cambio de peaje 2.0TD a 3.0TD y la adecuación del equipo de medida; valorar las fases y la tensión disponibles.');
  if(installation.phase === 'monofasico' && proposed > 15)
    requirements.push('Comprobar con la distribuidora si es necesaria la conversión a trifásico y la adaptación de derivación, protecciones y cuadro.');
  if(installation.meter === 'directa' && installation.voltage === '400/230' && proposed > 43.648)
    requirements.push('Revisar el paso a medida indirecta según intensidad máxima y especificaciones de distribuidora: módulo, transformadores de intensidad y protecciones.');
  else if(proposed > 43.648)
    requirements.push('Verificar intensidad admisible y tipo de medida; el umbral de medida indirecta depende de tensión, contador y normas de distribuidora.');
  if(current <= 50 && proposed > 50)requirements.push('Comprobar requisitos del punto de medida tipo 3 y la compatibilidad del equipo instalado.');
  if(installation.cieMaxKw != null && numeric(installation.cieMaxKw) !== null && proposed > numeric(installation.cieMaxKw))
    requirements.push('La potencia propuesta supera el máximo documentado en el CIE: revisar instalación y documentación antes de tramitar.');
  return {status:'requires_review',requirements,
    notice:'La necesidad de actuación presencial, derechos, proyecto o nuevo CIE depende de contador, tensión, acometida, protecciones, antigüedad y capacidad acreditada. No presupuestar sin inspección.'};
}
function excessGuidance() {
  return {
    title:'Si se plantea aumentar la potencia',
    explanation:'Primero comparar puntas medidas, curva de carga, potencia P1-P6, término fijo y cargos por excesos. Un exceso facturado no justifica por sí solo ampliar.',
    requirements:[
      'Verificar potencia máxima autorizada en CIE, tensión, fases, contador, fusibles, derivación individual y capacidad de acometida.',
      'Si se requiere pasar de monofásico a trifásico, prever posible sustitución del equipo y adaptación de cableado, cuadro y protecciones.',
      'Si la intensidad supera la permitida para medida directa, revisar posible medida indirecta (transformadores de intensidad, módulo y protecciones). En trifásica 400/230 V, 63 A equivalen aproximadamente a 43,65 kW; verificar norma vigente de distribuidora.',
      'Al superar 15 kW o 50 kW pueden cambiar peaje o categoría de medida; esto no acredita por sí solo una obra obligatoria.'
    ],
    costs:'Diferenciar derechos regulados, trabajo del instalador, nuevos equipos, documentación y posible expediente de distribuidora. Sin inspección no hay presupuesto ni ahorro garantizado.',
    status:'Actuaciones condicionadas a estudio técnico; no se ha aprobado un aumento.'
  };
}
function reactiveGuidance() {
  return {
    title:'Si se plantea corregir la energía reactiva',
    explanation:'Identificar mediante desglose por periodos y medición si la penalización es inductiva o capacitiva; el importe de factura no permite concluir la causa.',
    requirements:[
      'Reactiva inductiva: estudiar si procede instalar o ajustar una batería automática de condensadores, con cálculo de kVAr, protecciones, maniobra y espacio en cuadro.',
      'Reactiva capacitiva: revisar y regular o desconectar etapas de compensación existentes; añadir condensadores sin diagnóstico puede agravar el problema.',
      'Con armónicos o riesgo de resonancia, comprobar necesidad de reactancias de rechazo o filtros antes del dimensionado.',
      'Verificar montaje por instalador habilitado, legalización o documentación exigible según alcance y comprobar resultados tras la actuación.'
    ],
    costs:'Considerar medición previa, ingeniería o instalador, equipos, montaje, mantenimiento y seguimiento de facturación. No calcular retorno sin datos técnicos suficientes.',
    status:'La necesidad de instalación o sustitución de equipos está pendiente de medición.'
  };
}

/* Customer-specific report guidance. All facts come from validated historical
 * rows; tariff is not proof of actual phases, metering or CIE capacity.
 * Never propose a physical modification without a documented trigger. */
function supplyExcessGuidance(data = {}) {
  const rows=Array.isArray(data.rows)?data.rows:[];
  const charged=rows.filter(r=>(numeric(r.excess_cost_eur)??0)>0);
  const tariffs=[...new Set(rows.map(r=>String(r.tariff||'').trim()).filter(Boolean))];
  const powers=rows.flatMap(r=>Array.isArray(r.invoice_power_periods)?r.invoice_power_periods:[])
    .map(p=>numeric(p.contracted_kw)).filter(p=>p!==null&&p>0);
  const measured=rows.flatMap(r=>Array.isArray(r.invoice_maximeters)?r.invoice_maximeters:[])
    .filter(p=>p.reliable===true).map(p=>numeric(p.maximeter_kw)).filter(p=>p!==null&&p>=0);
  const requirements=[];
  if(charged.length)
    requirements.push('Se han facturado excesos en '+charged.length+' de '+rows.length+' facturas: identificar periodos tarifarios y fechas de los cargos antes de valorar cambios.');
  if(powers.length&&measured.length)
    requirements.push('Contrastar máximos medidos (hasta '+Math.max(...measured).toLocaleString('es-ES')+' kW) con potencias contratadas P1-P6 (máximo informado '+Math.max(...powers).toLocaleString('es-ES')+' kW). Los máximos globales no sustituyen la comparación por periodo.');
  else requirements.push('Solicitar curva cuarto-horaria y detalle fiable de máximos y potencias P1-P6: el histórico no permite una comparación técnica completa.');
  requirements.push('Simular primero ajustes de potencia por periodo frente a su nuevo término fijo y los excesos observados. No se propone todavía un aumento.');
  // A 3.0TD/6.xTD tariff is not evidence that a conversion of phases is needed.
  // CIE, phases, meter and electrical works require independent verified data.
  if(tariffs.length)
    requirements.push('Peaje observado: '+tariffs.join(', ')+'. Solo si la simulación justifica un cambio, contrastar CIE, tensión, fases reales y capacidad autorizada antes de tramitarlo.');
  else requirements.push('Confirmar el peaje y las condiciones técnicas reales antes de iniciar cualquier solicitud de cambio.');
  return {
    title:'Excesos detectados: revisión de potencia',
    explanation:'Los cargos acreditan un coste, no la necesidad de ampliar potencia ni de intervenir la instalación.',
    requirements, costs:'No hay una actuación de obra acreditada. Si el estudio concluye que es necesaria, presupuestar por separado derechos, documentación y trabajos realmente identificados.',
    status:'Pendiente: curva de carga, simulación económica y verificación técnica. No se presupone conversión de fases ni cambio de contador.'
  };
}
function supplyReactiveGuidance(data = {}) {
  const rows=Array.isArray(data.rows)?data.rows:[];
  const charged=rows.filter(r=>(numeric(r.reactive_cost_eur)??0)>0);
  const costs=charged.reduce((sum,r)=>sum+Number(r.reactive_cost_eur),0);
  const requirements=[
    'Se registran cargos por reactiva en '+charged.length+' de '+rows.length+' facturas (total '+costs.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €). Identificar los periodos en que se producen.',
    'Solicitar desglose medido y factor de potencia para determinar si el origen es inductivo o capacitivo. Los importes por sí solos no identifican el tipo.',
    'Comprobar en el suministro si existe compensación instalada y medir su funcionamiento antes de decidir entre ajuste, reparación o dimensionado de equipos.',
    'Solo con diagnóstico acreditado definir una actuación concreta y comparar el coste con los cargos registrados.'
  ];
  return {
    title:'Reactiva facturada: diagnóstico de compensación',
    explanation:'Hay cargos observados, pero no constan mediciones suficientes para afirmar qué equipos deben instalarse o sustituirse.',
    requirements,
    costs:'Presupuestar únicamente la medición o intervención que resulte justificada, incluyendo mantenimiento y seguimiento posterior. No calcular retorno sin datos técnicos.',
    status:'Pendiente: clasificar el tipo de reactiva y verificar la instalación real. No se recomienda instalar condensadores sin medir.'
  };
}

const api=Object.freeze({powerChange,excessGuidance,reactiveGuidance,supplyExcessGuidance,supplyReactiveGuidance});
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.IBTTechnicalFieldActions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
