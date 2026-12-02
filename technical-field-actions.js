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
const api=Object.freeze({powerChange,excessGuidance,reactiveGuidance});
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.IBTTechnicalFieldActions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
