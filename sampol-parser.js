(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.IBTSampolParser=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  // Pure, staged parser. Runtime routing is intentionally not enabled here.
  const REVISION='sampol-2026.12.10.1';
  const RETAILER='SAMPOL ENERGIA';
  const LEGAL_NAME='SAMPOL INGENIERIA Y OBRAS, S.A.';
  const N='([+-]?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,\\d+)?)';
  const D='(\\d{2}/\\d{2}/\\d{4})';
  const EUR='\\s*\u20ac';
  const MONEY_TOLERANCE=.02;
  const DAY=86400000;
  const clean=v=>String(v??'').replace(/[\t\u00a0 ]+/g,' ').trim();
  const round2=n=>n==null?null:Math.round((n+Number.EPSILON)*100)/100;
  const near=(a,b,t=MONEY_TOLERANCE)=>a!=null&&b!=null&&Math.abs(a-b)<=t+1e-9;
  const sum=values=>values.length&&values.every(Number.isFinite)?round2(values.reduce((a,b)=>a+b,0)):null;
  function number(value){
    const s=clean(value);
    if(!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/.test(s))return null;
    const n=Number(s.replace(/\./g,'').replace(',','.'));
    return Number.isFinite(n)?n:null;
  }
  function iso(value){
    const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value||'');
    if(!m)return '';
    const y=Number(m[3]),mo=Number(m[2]),d=Number(m[1]);
    if(y<1900||y>9999)return '';
    const date=new Date(Date.UTC(y,mo-1,d));
    return date.getUTCFullYear()===y&&date.getUTCMonth()===mo-1&&date.getUTCDate()===d
      ?m[3]+'-'+m[2]+'-'+m[1]:'';
  }
  function recordsOf(input){
    const pages=Array.isArray(input?.pages)&&input.pages.length?input.pages:
      [String(typeof input==='string'?input:input?.text??'').split(/\r?\n/)];
    return pages.flatMap((page,p)=>(Array.isArray(page)?page:String(page).split(/\r?\n/))
      .map((text,i)=>({text:clean(text),page:p+1,line:i+1})).filter(r=>r.text));
  }
  const origin=r=>r?{page:r.page,line:r.line,text:r.text}:null;
  const joined=records=>records.map(r=>r.text).join('\n');
  function tariffOf(text){
    const m=/Peajes\s+TD[^\n]*?:\s*([^\s]+)/i.exec(text);
    return m?m[1].toUpperCase():'';
  }
  function detect(input){
    const text=joined(recordsOf(input));
    return /SAMPOL\s+INGENIER[I\u00cd]A\s+Y\s+OBRAS\s*,?\s*S\.?\s*A\.?/i.test(text)
      && /Datos de su factura/i.test(text)
      && /Datos del punto de suministro/i.test(text)
      && /Desglose de su factura/i.test(text)
      && tariffOf(text)==='2.0TD';
  }
  function parse(input,file,options={}){
    const records=recordsOf(input),text=joined(records);
    if(!detect(input))return null;
    const issues=[],provenance={};
    const issue=(code,message,field='',severity='error',record=null)=>{
      issues.push({code,severity,field,message,source:origin(record)});
    };
    const find=re=>records.find(r=>re.test(r.text));
    const get=(re,field)=>{
      const r=find(re),m=r?.text.match(re);
      if(field)provenance[field]=origin(r);
      return m?.[1]?.trim()||'';
    };
    const required=(value,field)=>{
      if(value==null||value==='')issue('missing_field','Falta '+field,field);
      return value;
    };
    const check=(ok,code,message,field='',record=null)=>{
      if(!ok)issue(code,message,field,'error',record);
      return !!ok;
    };
    const unique=(re,field)=>check(records.filter(r=>re.test(r.text)).length===1,
      'ambiguous_section','Se esperaba una sola secci\u00f3n: '+field,field);
    unique(/^Datos de su factura$/i,'cabecera');
    unique(/^Desglose de su factura$/i,'desglose');
    unique(/\bN[\u00ba\u00b0o.]\s*Factura\s*:/i,'numero de factura');
    unique(/\bCUPS\s*:/i,'CUPS');
    unique(/^Titular\s*:/i,'titular');
    const unsupported=find(/\b(?:rectificativa|autoconsumo|compensaci[o\u00f3]n|regularizaci[o\u00f3]n|excesos? de potencia|energ[i\u00ed]a capacitiva)\b/i);
    if(unsupported)issue('unsupported_variant','Variante SAMPOL todav\u00eda no soportada','formato','error',unsupported);

    const invoiceNumber=required(get(/\bN[\u00ba\u00b0o.]\s*Factura\s*:\s*([A-Z0-9][A-Z0-9._/-]*)/i,'invoiceNumber'),'invoiceNumber');
    const company=required(get(/^Titular\s*:\s*(.+?)(?=\s+Forma de pago\s*:|$)/i,'company'),'company');
    const taxId=required(get(/^NIF\s*:\s*([A-Z0-9-]+)/i,'taxId'),'taxId');
    const cups=required(get(/\bCUPS\s*:\s*(ES[0-9A-Z]+)/i,'cups').toUpperCase(),'cups');
    check(/^ES\d{16}[A-Z]{2}(?:\d[A-Z])?$/.test(cups),'cups_format','CUPS ilegible o con formato no soportado','cups');
    const supplyAddress=required(get(/^Direcci[o\u00f3]n del suministro\s*:\s*(.+)$/i,'supplyAddress'),'supplyAddress');
    const place=/\b(\d{5})\s+(.+?)\s*\(([^)]+)\)\s*$/.exec(supplyAddress);
    const contract=get(/\bN[\u00ba\u00b0o.]\s*Contrato\s*:\s*([A-Z0-9-]+)/i,'contract');
    const accessContract=get(/Contrato de Acceso\s*:\s*([A-Z0-9-]+)/i,'accessContract');
    const distributor=get(/^Distribuidora\s*:\s*(.+)$/i,'distributor');
    const meterNumber=get(/\bContador\s*:\s*(\d+)/i,'meterNumber');
    const renewalDate=get(/Fecha Fin contrato\s*:\s*(\d{2}\/\d{2}\/\d{4})/i,'renewalDate');
    const issueDate=required(get(/Emitida\s*:\s*(\d{2}\/\d{2}\/\d{4})/i,'issueDate'),'issueDate');
    check(!!iso(issueDate),'invalid_issue_date','Fecha de emisi\u00f3n no v\u00e1lida','issueDate');
    if(renewalDate)check(!!iso(renewalDate),'invalid_renewal_date','Fin de contrato no v\u00e1lido','renewalDate');
    const periodRecord=find(/^Periodo consumo\s*:/i);
    const pm=periodRecord?.text.match(new RegExp('Periodo consumo\\s*:\\s*'+D+'\\s*-\\s*'+D,'i'));
    const start=iso(pm?.[1]),end=iso(pm?.[2]);
    const dateDays=start&&end?(Date.parse(end)-Date.parse(start))/DAY:null;
    check(dateDays!=null&&dateDays>0,'invalid_period','Periodo de consumo no v\u00e1lido','billingPeriod',periodRecord);
    provenance.billingPeriod=origin(periodRecord);

    const begin=records.findIndex(r=>/^Desglose de su factura$/i.test(r.text));
    const finish=records.findIndex((r,i)=>i>begin&&/^TOTAL IMPORTE FACTURA\b/i.test(r.text));
    const detail=finish>begin?records.slice(begin+1,finish+1):[];
    check(detail.length>0,'missing_detail','Desglose econ\u00f3mico incompleto','detail');
    const used=new Set();
    function amount(re,field,scope=detail){
      const matches=scope.filter(r=>re.test(r.text));
      if(matches.length!==1){issue('missing_or_duplicate_amount','Importe ausente o duplicado: '+field,field);return null;}
      const r=matches[0],values=[...r.text.matchAll(new RegExp(N+EUR,'g'))];
      used.add(r);provenance[field]=origin(r);
      const value=number(values.at(-1)?.[1]);
      required(value,field);return value;
    }
    const power=amount(/^T[e\u00e9]rmino de Potencia Contratada\b/i,'power');
    const energy=amount(/^T[e\u00e9]rmino de Energ[i\u00ed]a Activa\b/i,'energy');
    const social=amount(/^Bono Social\b/i,'social');
    const tax=amount(/^Impuesto de Electricidad\b/i,'tax');
    const vat=amount(/^IVA\s*:/i,'vat');
    const total=amount(/^TOTAL IMPORTE FACTURA\b/i,'total');
    const rentalHeader=detail.findIndex(r=>/^Alquiler de contador$/i.test(r.text));
    const rentalRecord=rentalHeader>=0?detail[rentalHeader+1]:null;
    const rm=rentalRecord?.text.match(new RegExp('^(\\d+)\\s+d[i\u00ed]as\\s*[*x\u00d7]\\s*'+N+'\\s*\u20ac/d[i\u00ed]a\\s*'+N+EUR+'$','i'));
    const rental=rm?number(rm[3]):null;
    if(rm){used.add(rentalRecord);used.add(detail[rentalHeader]);}
    required(rental,'rental');provenance.rental=origin(rentalRecord);
    const rentalReliable=check(!!rm&&Number(rm[1])===dateDays&&near(Number(rm[1])*number(rm[2]),rental),
      'rental_mismatch','Alquiler: revisar d\u00edas, precio e importe','rental',rentalRecord);

    const powerRows=[],energyRows=[],included=[];
    const powerRe=new RegExp('^P([1-6])\\s+'+N+'\\s*kW\\s*[*x\u00d7]\\s*'+N+'\\s*\u20ac/kW\\s*[*x\u00d7]\\s*\\((\\d+)\\)\\s*d[i\u00ed]as\\s*\\('+D+'\\s+a\\s+'+D+'\\)\\s*'+N+EUR+'$','i');
    const energyRe=new RegExp('^P([1-6])\\s+'+N+'\\s*kWh\\s*[*x\u00d7]\\s*'+N+'\\s*\u20ac/kWh\\s*\\('+D+'\\s+a\\s+'+D+'\\)\\s*'+N+EUR+'$','i');
    const includedRe=new RegExp('^P([1-6])\\s+'+N+'\\s*(kWh|kW)\\s*[*x\u00d7]\\s*\\('+N+'\\s*\u20ac/(?:kWh|kW)\\s*\\+\\s*'+N+'\\s*\u20ac/(?:kWh|kW)\\)\\s*(?:[*x\u00d7]\\s*\\((\\d+)\\)\\s*d[i\u00ed]as\\s*)?\\('+D+'\\s+a\\s+'+D+'\\)\\s*'+N+EUR+'$','i');
    let section='',inIncluded=false;
    for(const r of detail){
      if(/^SAMPOL INGENIER[I\u00cd]A Y OBRAS/i.test(r.text)&&/Sociedad inscrita en el Registro Mercantil/i.test(r.text)&&!/[\u20ac]|kWh?/i.test(r.text)){used.add(r);continue;}
      if(/^T[e\u00e9]rmino de Potencia/i.test(r.text)){section='power';inIncluded=false;}
      if(/^T[e\u00e9]rmino de Energ[i\u00ed]a/i.test(r.text)){section='energy';inIncluded=false;}
      if(/^De los cuales peajes y cargos\s*:/i.test(r.text)){inIncluded=true;used.add(r);continue;}
      if(/^Bono Social\b/i.test(r.text)){section='charges';inIncluded=false;}
      let m;
      if(!inIncluded&&section==='power'&&(m=r.text.match(powerRe))){
        const row={period:Number(m[1]),contractedKw:number(m[2]),price:number(m[3]),priceUnit:'EUR/kW/day',days:Number(m[4]),start:iso(m[5]),end:iso(m[6]),amount:number(m[7]),source:origin(r)};
        powerRows.push(row);used.add(r);
      }else if(!inIncluded&&section==='energy'&&(m=r.text.match(energyRe))){
        energyRows.push({period:Number(m[1]),consumption:number(m[2]),price:number(m[3]),cost:number(m[6]),start:iso(m[4]),end:iso(m[5]),source:origin(r)});used.add(r);
      }else if(inIncluded&&(m=r.text.match(includedRe))){
        included.push({type:section,period:Number(m[1]),quantity:number(m[2]),unit:m[3],tollPrice:number(m[4]),chargePrice:number(m[5]),days:m[6]?Number(m[6]):null,start:iso(m[7]),end:iso(m[8]),amount:number(m[9]),included:true,source:origin(r)});used.add(r);
      }
    }
    // Never balance an unrecognised charge by putting the residual in "other".
    for(const r of detail)if(!used.has(r))issue('unknown_detail_line','L\u00ednea del desglose no soportada','detail','error',r);
    const expected=(rows,periods)=>rows.length===periods.length&&periods.every(p=>rows.filter(r=>r.period===p).length===1);
    const intervalOk=r=>r.start===start&&r.end===end&&!!r.start&&!!r.end;
    const powerReliable=check(expected(powerRows,[1,2])&&powerRows.every(r=>intervalOk(r)&&r.days===dateDays&&r.contractedKw>=0&&r.price>=0&&near(r.contractedKw*r.days*r.price,r.amount))&&near(sum(powerRows.map(r=>r.amount)),power),
      'power_mismatch','Potencia: detalle, f\u00f3rmulas, fechas o total incoherentes','power');
    const energyReliable=check(expected(energyRows,[1,2,3])&&energyRows.every(r=>intervalOk(r)&&r.consumption>=0&&r.price>=0&&near(r.consumption*r.price,r.cost))&&near(sum(energyRows.map(r=>r.cost)),energy),
      'energy_mismatch','Energ\u00eda: detalle, f\u00f3rmulas, fechas o total incoherentes','energy');
    const includedReliable=check(included.length===5&&['power','energy'].every(type=>expected(included.filter(r=>r.type===type),type==='power'?[1,2]:[1,2,3]))&&included.every(r=>{
      const row=(r.type==='power'?powerRows:energyRows).find(v=>v.period===r.period);
      return row&&intervalOk(r)&&r.unit===(r.type==='power'?'kW':'kWh')&&near(r.quantity,r.type==='power'?row.contractedKw:row.consumption,.001)
        &&(r.type!=='power'||r.days===dateDays)&&near(r.quantity*(r.tollPrice+r.chargePrice)*(r.type==='power'?r.days:1),r.amount);
    }),'included_breakdown_mismatch','Desglose incluido de peajes y cargos incompleto o incoherente','regulatedBreakdown');

    const contracted={};
    const contractPower=get(/Potencia Contratada\s*:\s*(.+)$/i,'contracted');
    for(const m of contractPower.matchAll(new RegExp('P([1-6])\\s*:\\s*'+N+'\\s*kW','gi'))){
      const key='P'+m[1];
      if(Object.hasOwn(contracted,key))issue('duplicate_contracted_period','Potencia contratada duplicada',key);
      contracted[key]=number(m[2]);
    }
    check(Object.keys(contracted).length===2&&powerRows.every(r=>near(contracted['P'+r.period],r.contractedKw,.001)),
      'contracted_mismatch','Potencias contratadas y facturadas no coinciden','contracted');
    const kwh=number(get(new RegExp('Tu consumo en el periodo facturado ha sido\\s*'+N+'\\s*kWh','i'),'kwh'));
    const consumptionReliable=check(near(sum(energyRows.map(r=>r.consumption)),kwh,.001),'consumption_mismatch','El consumo total no coincide con P1-P3','kwh');

    const summaryStart=records.findIndex(r=>/^Resumen de su factura$/i.test(r.text));
    const summaryEnd=records.findIndex((r,i)=>i>summaryStart&&/^Datos del contrato$/i.test(r.text));
    const summary=summaryStart>=0&&summaryEnd>summaryStart?records.slice(summaryStart+1,summaryEnd):[];
    let summaryReliable=true;
    for(const [re,field,value] of [[/^Potencia contratada\s/i,'power',power],[/^Energ[i\u00ed]a consumida\s/i,'energy',energy],[/^Alquileres\/Servicios\s/i,'rental',rental],[/^Bono Social\s/i,'social',social],[/^Impuesto El[e\u00e9]ctrico/i,'tax',tax],[/^IVA\s*\(/i,'vat',vat],[/^TOTAL IMPORTE FACTURA/i,'total',total]]){
      const v=amount(re,'summary.'+field,summary);
      if(!check(near(v,value),'summary_mismatch','Resumen y desglose difieren: '+field,field))summaryReliable=false;
    }
    for(const r of summary)if(r.text.includes('\u20ac')&&!used.has(r))issue('unknown_summary_line','Concepto del resumen no soportado','summary','error',r);
    const headerTotal=amount(/^IMPORTE FACTURA\s*:/i,'headerTotal',records);
    check(near(headerTotal,total),'header_total_mismatch','El total de cabecera no coincide','total');

    const taxRecord=detail.find(r=>/^Impuesto de Electricidad/i.test(r.text));
    const vatRecord=detail.find(r=>/^IVA\s*:/i.test(r.text));
    const taxFormula=new RegExp('\\('+N+'\\s*%\\s*s/\\s*'+N+EUR+'\\)','i');
    const tm=taxRecord?.text.match(taxFormula),vm=vatRecord?.text.match(taxFormula);
    const taxRate=number(tm?.[1]),taxBase=number(tm?.[2]),vatRate=number(vm?.[1]),vatBase=number(vm?.[2]);
    const taxReliable=check(taxRate!=null&&taxRate>=0&&near(sum([power,energy,social]),taxBase)&&near(taxBase*taxRate/100,tax),
      'tax_mismatch','Base o cuota del impuesto el\u00e9ctrico incoherente','tax',taxRecord);
    const vatReliable=check(vatRate!=null&&vatRate>=0&&near(sum([power,energy,social,tax,rental]),vatBase)&&near(vatBase*vatRate/100,vat),
      'vat_mismatch','Base o cuota del IVA incoherente','vat',vatRecord);
    check([power,energy,social,rental,tax,vat,total].every(v=>v!=null&&v>=0),'unsupported_signed_amount','Importes negativos o ausentes en una variante no soportada','financials');
    const accounted=sum([power,energy,social,rental,tax,vat]);
    const diff=accounted==null||total==null?null:round2(total-accounted);
    const balanced=check(near(accounted,total),'economic_mismatch','El total no cuadra con los conceptos le\u00eddos','total');

    function matrix(label,unit){
      const startIndex=records.findIndex(r=>label.test(r.text));
      if(startIndex<0)return{rows:[],consumption:null};
      const part=[];
      for(let i=startIndex;i<records.length;i++){
        if(i>startIndex&&/^(?:Cons\. (?:Activa|Reactiva)|Max[i\u00ed]metro|SAMPOL INGENIER)/i.test(records[i].text))break;
        part.push(records[i]);
      }
      const rows=[];
      for(const r of part){
        const m=r.text.match(new RegExp(D+'\\s+(REAL|ESTIMADA)\\s+(.+)$','i'));
        if(!m)continue;
        const tokens=m[3].split(/\s+/),values=tokens.slice(0,6).map(number);
        if(tokens.length<6||tokens.length>7||!values.every(Number.isFinite))continue;
        rows.push({date:iso(m[1]),type:m[2].toUpperCase(),values,meter:tokens[6]||'',source:origin(r)});
      }
      const consumptionLine=part.find(r=>new RegExp('^Cons\\. '+unit+'\\s','i').test(r.text));
      const tokens=consumptionLine?.text.replace(new RegExp('^Cons\\. '+unit+'\\s*','i'),'').split(/\s+/)||[];
      const values=tokens.length===6?tokens.map(number):null;
      return{rows,consumption:values?.every(Number.isFinite)?values:null,source:origin(consumptionLine)};
    }
    const active=matrix(/^Cons\. Activa\s*\(kWh\)/i,'kWh');
    const reactiveReadings=matrix(/^Cons\. Reactiva\s*\(kVArh\)/i,'kVArh');
    const readingsReliable=check(active.rows.length===2&&active.rows[0].date===start&&active.rows[1].date===end&&active.consumption!=null
      &&active.rows.every(r=>r.values.every(v=>v>=0)&&(!r.meter||r.meter===meterNumber))
      &&active.consumption.every((v,i)=>near(active.rows[1].values[i]-active.rows[0].values[i],v,.001))
      &&energyRows.every(r=>near(active.consumption[r.period-1],r.consumption,.001))
      &&active.consumption.slice(3).every(v=>v===0),
      'readings_mismatch','Lecturas activas incompletas o inconsistentes','readings.active');
    const reactivePresent=!!find(/^Cons\. Reactiva\s*\(kVArh\)/i);
    if(reactivePresent)check(reactiveReadings.rows.length===2&&reactiveReadings.rows[0].date===start&&reactiveReadings.rows[1].date===end&&reactiveReadings.consumption!=null
      &&reactiveReadings.rows.every(r=>r.values.every(v=>v>=0)&&(!r.meter||r.meter===meterNumber))
      &&reactiveReadings.consumption.every((v,i)=>v>=0&&near(reactiveReadings.rows[1].values[i]-reactiveReadings.rows[0].values[i],v,.001)),
      'reactive_readings_mismatch','Lecturas de reactiva inconsistentes','readings.reactive');
    else issue('missing_reactive_readings','No consta detalle de lecturas de reactiva','readings.reactive','warning');

    const maximeters={};
    if(records.filter(r=>/^Max[i\u00ed]metro\s*\(kW\)/i.test(r.text)).length>1)issue('duplicate_maximeters','Varios maximetros mensuales sin soporte','maximeters');
    const maxRecord=find(/^Max[i\u00ed]metro\s*\(kW\)/i);
    const mm=maxRecord?.text.match(new RegExp('^Max[i\u00ed]metro\\s*\\(kW\\)\\s*'+D+'\\s+(.+)$','i'));
    if(mm){
      const tokens=mm[2].split(/\s+/),values=tokens.slice(0,6).map(number);
      if(check(iso(mm[1])===end&&tokens.length>=6&&tokens.length<=7&&values.every(v=>Number.isFinite(v)&&v>=0)
        &&values.slice(2).every(v=>v===0)&&(!tokens[6]||tokens[6]===meterNumber),
        'maximeter_mismatch','Max\u00edmetro mensual no v\u00e1lido','maximeters',maxRecord)){
        maximeters.P1=values[0];maximeters.P2=values[1];maximeters._reliable=true;maximeters._date=iso(mm[1]);
        provenance.maximeters=origin(maxRecord);
      }
    }else issue('missing_maximeters','No consta un max\u00edmetro mensual legible','maximeters','warning');
    const annualIndex=records.findIndex(r=>/Las potencias m[a\u00e1]ximas.*[u\u00fa]ltimo a[\u00f1n]o/i.test(r.text));
    if(annualIndex>=0){
      const block=records.slice(annualIndex,annualIndex+4);
      const annual={};
      for(const r of block){
        for(const m of r.text.matchAll(new RegExp('\\bP([12])\\s+'+N,'g')))annual['P'+m[1]]=number(m[2]);
      }
      if(Object.keys(annual).length===2&&Object.values(annual).every(v=>v>=0)){maximeters._annualMax=annual;provenance.annualMax=block.map(origin);}
      else issue('missing_annual_max','M\u00e1ximos anuales incompletos','maximeters._annualMax','warning');
    }
    const candidates=summary.filter(r=>!r.text.includes('\u20ac')&&/\bS\.?\s*L\.?\s*$/i.test(r.text));
    const recipient=candidates.length===1?candidates[0].text:'';
    const nameKey=s=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(recipient&&nameKey(recipient)!==nameKey(company))issue('recipient_holder_difference','Destinatario y titular contractual difieren; se conserva el titular sin corregirlo','company','warning',candidates[0]);
    const periods={};
    for(const r of energyRows)periods['P'+r.period]={consumption:r.consumption,price:r.price,cost:r.cost};
    const errors=issues.filter(i=>i.severity==='error');
    const readOk=errors.length===0;
    const readingStatus=readingsReliable?(active.rows.some(r=>r.type==='ESTIMADA')?'estimated':'actual'):'unknown';
    return{
      file:file?.name||'',invoiceNumber,company,taxId,cups,recipient,
      period:pm?pm[1]+' - '+pm[2]+(dateDays>0?' ('+dateDays+' d\u00edas)':''):'Por identificar',tariff:'2.0TD',
      issueDate,billingStart:start,billingEnd:end,billingDays:powerRows.length?powerRows[0].days:null,
      kwh,energy,power,social,rental,tax,vat,total,other:sum([social,rental]),accounted,diff,balanced,readOk,
      excess:null,reactive:null,compensation:null,igic:null,discounts:null,serviceTotal:null,distributorCharges:null,
      integratorAdjustment:null,regularizationReactive:null,paymentTotal:total,
      avg:kwh>0&&total!=null?total/kwh:null,
      readMessage:readOk?'Lectura correcta':'Revisar: '+errors.map(i=>i.message).join('; '),
      needsReview:issues.length>0,issues,
      readingStatus,readingSourceLabel:readingsReliable?'Tabla de lecturas SAMPOL':'',
      opportunity:'Sin recomendaciones autom\u00e1ticas en el parser',periods,contracted,maximeters,
      powerDetail:{entries:powerRows,sum:sum(powerRows.map(r=>r.amount)),printedTotal:power,reliable:powerReliable},
      energyDetail:energyRows,energyPricingMode:'period_rates',readings:{active,reactive:reactiveReadings},
      regulatedBreakdown:{included:true,entries:included},
      sourceFormat:'sampol',parserRevision:REVISION,parserVersion:options.parserVersion||'',
      retailer:RETAILER,supplier:RETAILER,commercializer:RETAILER,retailerLegalName:LEGAL_NAME,
      supplyAddress,supplyCity:place?.[2]||'',supplyProvince:place?.[3]||'',postalCode:place?.[1]||'',
      contract,contractNumber:contract,accessContract,distributor,meterNumber,renewalDate,
      contractType:get(/Tipo contrato\s*:\s*(.+)$/i),
      validation:{power:powerReliable,energyCost:energyReliable,consumptionPeriods:consumptionReliable,
        includedBreakdown:includedReliable,summary:summaryReliable,rental:rentalReliable,electricityTax:taxReliable,
        vat:vatReliable,economicBalance:balanced,readings:readingsReliable,taxRate,taxBase,vatRate,vatBase},
      completeness:{identity:!!(company&&taxId&&cups&&invoiceNumber),economic:readOk,
        monthlyMaximeters:!!maximeters._reliable,annualMaximeters:!!maximeters._annualMax},
      provenance
    };
  }
  return Object.freeze({detect,parse,revision:REVISION,_test:Object.freeze({number,iso})});
});
