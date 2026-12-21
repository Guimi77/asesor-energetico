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
// Tariff calendar: CNMC Circular 3/2020, art. 7, consolidated 06/02/2025.
// Power-period windows depend on territory, season and day type. A monthly
// maximum proves its tariff period, never the exact hour of the event.
const PENINSULAR_PROVINCES=[
  'ALAVA','ARABA','ALBACETE','ALICANTE','ALACANT','ALMERIA','ASTURIAS',
  'AVILA','BADAJOZ','BARCELONA','BURGOS','CACERES','CADIZ','CANTABRIA',
  'CASTELLON','CASTELLO','CIUDAD REAL','CORDOBA','CUENCA','GIRONA',
  'GRANADA','GUADALAJARA','GIPUZKOA','GUIPUZCOA','HUELVA','HUESCA',
  'JAEN','LA CORUNA','A CORUNA','LEON','LLEIDA','LUGO','MADRID','MALAGA',
  'MURCIA','NAVARRA','OURENSE','ORENSE','PALENCIA','PONTEVEDRA','LA RIOJA',
  'SALAMANCA','SEGOVIA','SEVILLA','SORIA','TARRAGONA','TERUEL','TOLEDO',
  'VALENCIA','VALENCIA','VALLADOLID','VIZCAYA','BIZKAIA','ZAMORA','ZARAGOZA'
];
const normText=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function territoryFromSupply(supply={}){
  const explicit=normText(supply.tariff_zone||supply.electricity_zone||supply.territory);
  if(['PENINSULA','PENINSULAR'].includes(explicit))return 'peninsula';
  if(['BALEARES','ILLES BALEARS'].includes(explicit))return 'baleares';
  if(['CANARIAS','CANARY ISLANDS'].includes(explicit))return 'canarias';
  const address=normText(supply.address);
  // Province in parenthesis is the strongest available address cue.
  const province=(address.match(/\(([^()]*)\)\s*$/)||[])[1];
  if(province){
    if(['ILLES BALEARS','BALEARES'].includes(province))return 'baleares';
    if(['LAS PALMAS','SANTA CRUZ DE TENERIFE'].includes(province))return 'canarias';
    if(PENINSULAR_PROVINCES.includes(province))return 'peninsula';
  }
  if(/\b(ILLES BALEARS|BALEARES|MALLORCA|MENORCA|IBIZA|EIVISSA|FORMENTERA)\b/.test(address))return 'baleares';
  if(/\b(CANARIAS|TENERIFE|GRAN CANARIA|LANZAROTE|FUERTEVENTURA|LA GOMERA|EL HIERRO)\b/.test(address))return 'canarias';
  // Postal codes identify the province when there is no explicit province name.
  const postcode=address.match(/(?:^|[\s,])([0-4]\d|50)(\d{3})(?=[\s,]|$)/);
  if(postcode){
    const provinceCode=Number(postcode[1]);
    if(provinceCode===7)return 'baleares';
    if(provinceCode===35||provinceCode===38)return 'canarias';
    if(provinceCode>=1&&provinceCode<=50)return 'peninsula';
  }
  // If the province is not accredited, never guess from a CUPS prefix.
  return null;
}
const HIGH={peninsula:[1,2,7,12],baleares:[6,7,8,9],canarias:[7,8,9,10]};
const MIDHIGH={peninsula:[3,11],baleares:[5,10],canarias:[11,12]};
const MID={peninsula:[6,8,9],baleares:[1,2,12],canarias:[1,2,3]};
function season(zone,month){
  if(HIGH[zone]?.includes(month))return 'A';
  if(MIDHIGH[zone]?.includes(month))return 'B';
  if(MID[zone]?.includes(month))return 'B1';
  return 'C';
}
const TIMEBLOCKS={
  peninsula:{early:'09:00-14:00 y 18:00-22:00',shoulder:'08:00-09:00, 14:00-18:00 y 22:00-24:00'},
  baleares:{early:'10:00-15:00 y 18:00-22:00',shoulder:'08:00-10:00, 15:00-18:00 y 22:00-24:00'},
  canarias:{early:'10:00-15:00 y 18:00-22:00',shoulder:'08:00-10:00, 15:00-18:00 y 22:00-24:00'}
};
// Values are the P-number for each daytime band in working days per season.
const DAY_PERIODS={
  peninsula:{A:[1,2],B:[2,3],B1:[3,4],C:[4,5]},
  baleares:{A:[1,2],B:[2,3],B1:[3,4],C:[4,5]},
  canarias:{A:[1,3],B:[2,3],B1:[2,4],C:[4,5]}
};
const MONTHS_ES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
function invoiceMonths(row){
  const a=String(row.billing_start||''),b=String(row.billing_end||'');
  if(!/^\d{4}-\d\d-\d\d$/.test(a)||!/^\d{4}-\d\d-\d\d$/.test(b)||a>b)return [];
  let y=Number(a.slice(0,4)),m=Number(a.slice(5,7));const ey=Number(b.slice(0,4)),em=Number(b.slice(5,7)),out=[];
  // Bound suspicious spans; never expand unverified history indefinitely.
  for(let n=0;n<36&&(y<ey||(y===ey&&m<=em));n++){
    out.push({year:y,month:m});m++;if(m>12){m=1;y++;}
  }
  return out;
}
function periodHours(period,zone,months){
  if(!zone||!DAY_PERIODS[zone]||!Number.isInteger(period)||period<1||period>6)return null;
  const byWindow=new Map();
  for(const {month} of months){
    const type=season(zone,month),bands=DAY_PERIODS[zone][type];
    const windows=[];
    if(period===6)windows.push('00:00-08:00');
    if(period===bands[0])windows.push(TIMEBLOCKS[zone].early);
    if(period===bands[1])windows.push(TIMEBLOCKS[zone].shoulder);
    if(!windows.length)continue;
    const label=windows.join(' y ');
    if(!byWindow.has(label))byWindow.set(label,new Set());
    byWindow.get(label).add(month);
  }
  if(!byWindow.size)return null;
  const descriptions=[...byWindow].map(([hours,monthSet])=>
    [...monthSet].sort((a,b)=>a-b).map(m=>MONTHS_ES[m-1]).join(', ')+': '+hours);
  if(period===6)descriptions.push('sábados, domingos y festivos nacionales aplicables: todo el día');
  return descriptions.join('; ');
}
function supplyPowerPeriodEvidence(data={}){
  const rows=Array.isArray(data.rows)?data.rows:[];
  const zone=territoryFromSupply(data.supply),periods=new Map();
  for(const row of rows){
    if(!/^([36]\.\d+TD)$/i.test(String(row.tariff||'').replace(/\s+/g,'')))continue;
    const contract=new Map(),meter=new Map(),charges=new Map();
    for(const entry of row.invoice_power_periods||[]){
      const p=Number(entry.period),value=numeric(entry.contracted_kw);
      if(Number.isInteger(p)&&p>=1&&p<=6&&value!==null&&value>0)contract.set(p,value);
    }
    for(const entry of row.invoice_maximeters||[]){
      const p=Number(entry.period),value=numeric(entry.maximeter_kw);
      if(entry.reliable===true&&Number.isInteger(p)&&p>=1&&p<=6&&value!==null&&value>=0)meter.set(p,Math.max(value,meter.get(p)??0));
    }
    for(const entry of row.invoice_excesses||[]){
      const p=Number(entry.period),value=numeric(entry.amount_eur);
      if(Number.isInteger(p)&&p>=1&&p<=6&&value!==null&&value>0)charges.set(p,(charges.get(p)||0)+value);
    }
    for(const p of new Set([...contract.keys(),...meter.keys(),...charges.keys()])){
      if(!periods.has(p))periods.set(p,{period:p,charges:0,chargedInvoices:0,maxMeasured:null,contracted:null,exceedingInvoices:0,months:[]});
      const stat=periods.get(p),charged=charges.get(p)||0,measured=meter.get(p),agreed=contract.get(p);
      if(charged>0){stat.charges+=charged;stat.chargedInvoices++;}
      if(measured!==undefined&&agreed!==undefined&&measured>agreed){
        stat.exceedingInvoices++;
        if(stat.maxMeasured===null||measured>stat.maxMeasured){stat.maxMeasured=measured;stat.contracted=agreed;}
      }
      if(charged>0||(measured!==undefined&&agreed!==undefined&&measured>agreed))stat.months.push(...invoiceMonths(row));
    }
  }
  const findings=[...periods.values()].filter(x=>x.charges>0||x.exceedingInvoices>0)
    .sort((a,b)=>b.charges-a.charges||b.exceedingInvoices-a.exceedingInvoices||a.period-b.period);
  return {zone,findings:findings.map(x=>({...x,hours:periodHours(x.period,zone,x.months)}))};
}

function supplyExcessGuidance(data = {}) {
  const rows=Array.isArray(data.rows)?data.rows:[];
  const charged=rows.filter(r=>(numeric(r.excess_cost_eur)??0)>0);
  const evidence=supplyPowerPeriodEvidence(data);
  const fmt=v=>v.toLocaleString('es-ES',{maximumFractionDigits:2});
  const requirements=[
    'En '+charged.length+' de '+rows.length+' facturas se ha pagado un recargo por usar mucha potencia en determinados momentos.'
  ];
  if(evidence.findings.length){
    const shown=evidence.findings.slice(0,2);
    for(const finding of shown){
      const p='P'+finding.period;
      let description=finding.charges>0
        ? 'En '+p+' constan '+fmt(finding.charges)+' € de recargos desglosados en '+finding.chargedInvoices+' facturas.'
        : 'En '+p+' hay medidas fiables por encima de la potencia contratada, aunque no consta un importe de recargo asignado a ese periodo.';
      if(finding.maxMeasured!==null&&finding.contracted!==null)
        description+=' En una misma factura se midieron '+fmt(finding.maxMeasured)+' kW frente a '+fmt(finding.contracted)+' kW contratados.';
      description+=finding.hours
        ? ' En los meses revisados, el horario de '+p+' es '+finding.hours+'. Este horario no indica la hora exacta del pico.'
        : ' El horario exacto de este periodo no puede asignarse sin confirmar la zona y las fechas.';
      requirements.push(description);
    }
    if(evidence.findings.length>2)
      requirements.push('También hay indicios en otros '+(evidence.findings.length-2)+' periodos. Se revisarán en el detalle del histórico.');
  }else{
    requirements.push('El histórico no identifica con suficiente seguridad en qué periodo ocurrió el exceso. Pediremos el desglose por horario; el máximo global no sirve para adjudicar un recargo a P1, P2 o P3.');
  }
  // Peaks are observed demand, not a confirmed new contracted-power proposal.
  // Existing low-voltage indirect metering must be checked, not automatically replaced
  // or reclassified as medium voltage at an arbitrary 90 kW threshold.
  const possibleLargeChange=evidence.findings
    .filter(x=>x.maxMeasured!==null&&x.contracted!==null&&x.maxMeasured>=90&&x.maxMeasured>x.contracted)
    .sort((a,b)=>b.maxMeasured-a.maxMeasured)[0];
  if(possibleLargeChange){
    requirements.push('Si el estudio recomienda contratar una potencia cercana a '+
      fmt(possibleLargeChange.maxMeasured)+' kW (ahora constan '+
      fmt(possibleLargeChange.contracted)+' kW en ese horario), habrá que comprobar con la distribuidora si se puede ampliar el suministro en baja tensión y si el contador, los transformadores de medida y la instalación actual admiten ese cambio. No significa que haya que pasar a media tensión ni sustituir el contador automáticamente.');
  }
  requirements.push('Compararemos los recargos de cada horario con lo que costaría ajustar la potencia contratada o repartir mejor el funcionamiento de los equipos.');
  requirements.push('Antes de cambiar el contrato o hacer trabajos, comprobaremos cuál es la opción más económica y si la instalación la permite.');
  return {
    title:'Recargos por usar demasiada potencia a la vez',
    explanation:'Usamos los periodos y las medidas guardados en las facturas, no los valores resumidos de una gráfica.',
    requirements, costs:'Compararemos los recargos reales con el coste de cada opción. Cualquier trabajo necesario se presupuestará por separado.',
    status:evidence.findings.length
      ? 'Identificados los periodos que muestran recargos o medidas superiores a lo contratado. Falta confirmar el momento exacto del pico con el registro del contador.'
      : 'No se puede identificar el periodo con seguridad a partir de los datos disponibles. Falta el desglose de las medidas por horario.'
  };
}
function supplyReactiveGuidance(data = {}) {
  const rows=Array.isArray(data.rows)?data.rows:[];
  const charged=rows.filter(r=>(numeric(r.reactive_cost_eur)??0)>0);
  const costs=charged.reduce((sum,r)=>sum+Number(r.reactive_cost_eur),0);
  const amount=costs.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2});
  return {
    title:'Hay otro recargo en la factura que debemos revisar',
    explanation:'Este cobro adicional puede estar relacionado con el funcionamiento de algunos equipos eléctricos. Las facturas no permiten saber qué lo causa.',
    requirements:[
      'El recargo aparece en '+charged.length+' de '+rows.length+' facturas: en total, '+amount+' € durante el periodo revisado.',
      'Un técnico tendrá que medir la instalación y averiguar de dónde viene el problema. No se puede identificar el equipo responsable solo con las facturas.',
      'También comprobará si ya hay algún aparato que corrija este tipo de recargo y si funciona correctamente.',
      'Con el resultado podremos decidir si conviene ajustar, reparar o instalar algo. Antes compararemos cuánto cuesta con lo que se podría evitar pagar.'
    ],
    costs:'No recomendamos comprar ni instalar aparatos sin saber la causa. Cualquier propuesta deberá indicar el trabajo necesario y su precio.',
    status:'Pendiente de mediciones y revisión técnica. Aún no se ha confirmado ninguna reparación ni se puede prometer un ahorro.'
  };
}

const api=Object.freeze({powerChange,excessGuidance,reactiveGuidance,supplyExcessGuidance,supplyReactiveGuidance,supplyPowerPeriodEvidence,periodHours,territoryFromSupply});
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.IBTTechnicalFieldActions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
