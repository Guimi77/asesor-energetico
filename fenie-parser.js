(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.IBTFenieParser=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const REVISION='fenie-2026.12.14.1';
  const RETAILER='FENIE ENERGIA';

  const money=n=>(Number(n)||0).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2});
  const round2=n=>Math.round((Number(n)||0)*100)/100;
  const num=s=>{if(s==null)return 0;let x=String(s).replace(/\s/g,'').replace(/\./g,'').replace(',','.').replace(/[^0-9.-]/g,'');return Number(x)||0};
  const euros=s=>[...String(s||'').matchAll(/(-?[\d.]+,\d{2})\s*€/g)].map(m=>num(m[1]));
  const lastEuro=s=>{const a=euros(s);return a.length?a.at(-1):0};
  const find=(a,re)=>a.find(x=>re.test(x))||'';

  function textOf(value){
    if(typeof value==='string')return value;
    if(value?.text)return String(value.text);
    if(Array.isArray(value?.pages))return value.pages.flat().join('\n');
    return '';
  }

  function detect(value){
    const s=textOf(value);
    if(/Endesa\s+Energ[ií]a/i.test(s)||/\bP\d{2}CON\d{6,}\b/i.test(s))return false;
    return /FENIE\s+ENERG[IÍ]A/i.test(s)
      || (/Raz[oó]n\s+Social\s*:/i.test(s)
        && /Periodo\s+Facturaci[oó]n\s*:/i.test(s)
        && /T[eé]rmino\s+(?:de\s+)?potencia/i.test(s));
  }

  function section(a,start,ends){
    const i=a.findIndex(x=>start.test(x));
    if(i<0)return[];
    let j=a.length;
    for(let k=i+1;k<a.length;k++)if(ends.some(r=>r.test(a[k]))){j=k;break}
    return a.slice(i,j);
  }

  function prow(a,p){
    return a.find(x=>new RegExp(`^\\s*P${p}:?\\b`,'i').test(x))||'';
  }

  function sectionTotal(a){
    let n=0;
    for(let p=1;p<=6;p++){
      const ev=euros(prow(a,p));
      if(!ev.length)continue;
      n+=p===1&&ev.length>=2?ev.at(-2):ev.at(-1);
    }
    return round2(n);
  }

  function powerSectionDetails(a,expectedPeriods=0){
    const text=(a||[]).join('\n');
    const expression=/([\d.,]+)\s*kW\s*[x×]\s*(\d+)\s*(?:d[ií]as?|days?)\s*=\s*(-?[\d.]+,\d{2})\s*€(?!\s*\/)/gi;
    const entries=[...text.matchAll(expression)].map(m=>({contractedKw:num(m[1]),days:Number(m[2]),amount:num(m[3])}));
    const sum=round2(entries.reduce((s,e)=>s+e.amount,0));
    const remaining=text.replace(expression,'');
    const subtotals=[...remaining.matchAll(/(-?[\d.]+,\d{2})\s*€(?!\s*\/)/g)].map(m=>num(m[1]));
    const labels=[...text.matchAll(/\bP([1-6])\s*:/g)].map(m=>Number(m[1])),uniqueLabels=[...new Set(labels)];
    const expected=Number(expectedPeriods)||0;
    const complete=entries.length>0&&(expected?entries.length===expected:entries.length===uniqueLabels.length);
    const printedTotal=subtotals.length===1?subtotals[0]:null;
    const roundingBound=(entries.length+1)*0.005+0.000001;
    const agrees=printedTotal==null||Math.abs(printedTotal-sum)<=roundingBound;
    const reliable=complete&&subtotals.length<=1&&agrees;
    return {value:reliable&&printedTotal!=null?printedTotal:sum,sum,printedTotal,entries,reliable,
      message:!complete?'Potencia: faltan importes individuales':subtotals.length>1?'Potencia: subtotal ambiguo':!agrees?'Potencia: subtotal y periodos no coinciden':''};
  }

  function maximeters(items){
    const out={};
    if(!items?.length)return out;
    const anchor=items.find(i=>/(?:Max[ií]metro|Maximeter)\s*\(kW\)/i.test(String(i.str||'')));
    if(!anchor)return out;
    const ay=anchor.transform?.[5],ax=anchor.transform?.[4]??0;
    if(!Number.isFinite(ay))return out;
    let vals=items
      .filter(i=>i!==anchor&&Math.abs((i.transform?.[5]??9999)-ay)<=3.2&&(i.transform?.[4]??0)>ax&&/^\s*-?[\d.]+,\d{2}\s*$/.test(String(i.str||'')))
      .sort((a,b)=>(a.transform?.[4]??0)-(b.transform?.[4]??0))
      .map(i=>num(i.str));
    if(vals.length<2)return out;
    vals=vals.slice(0,6);
    for(let p=1;p<=vals.length;p++)out[`P${p}`]=vals[p-1];
    out._reliable=true;
    return out;
  }

  // Only invoice-line amounts (two decimals, at the end) are monetary effects.
  // The four-decimal value in parentheses describes the original calculation and
  // must never be substituted when the billed amount is missing.
  function regularizationLines(a){
    const items=[],errors=[];
    const re=/^\s*Regularizaci[oó]n\s+(Consumo|Reactiva)\b/i;
    for(const source of a||[]){
      const m=String(source).match(re);if(!m)continue;
      const label=m[1].toLowerCase()==='consumo'?'consumption':'reactive';
      const trailing=String(source).match(/(?:^|\s)([+\-−]?\d[\d.]*,\d{2})\s*€\s*\.?\s*$/);
      if(!trailing){errors.push('Regularización '+label+': importe final no identificable');continue}
      const signed=trailing[1].replace('−','-');
      const amount=num(signed);
      const range=String(source).match(/(?:Periodo|Period)\s+(?:del\s+)?(\d{2}[\/-]\d{2}[\/-]\d{4})\s+(?:al|a|to|-)\s+(\d{2}[\/-]\d{2}[\/-]\d{4})/i);
      if(!range){errors.push('Regularización '+label+': periodo afectado no identificable');continue}
      items.push({
        concept:label==='consumption'?'Regularización Consumo':'Regularización Reactiva',
        category:label==='consumption'?'consumption_regularization':'reactive_adjustment',
        amount_eur:amount,
        direction:amount>0?'charge':amount<0?'credit':'neutral',
        affected_period:{start:range[1].replace(/-/g,'/'),end:range[2].replace(/-/g,'/')},
        source_text:String(source),
        status:'extracted'
      });
    }
    return {items,errors};
  }

  // Read only the explicit credit in the billing block. A missing, positive or
  // ambiguous amount must not be inferred from the invoice balance or taxes.
  // Shared with the temporary legacy history reader to avoid a second rule.
  function guaranteeRefundLines(a){
    const lines=Array.isArray(a)?a:[],end=lines.findIndex(line=>/(?:TOTAL FACTURA|TOTAL INVOICED)/i.test(line)),
      billing=end<0?lines:lines.slice(0,end),
      matches=billing.map((line,index)=>({line:String(line),index}))
        .filter(x=>/^\s*Devoluci[o\u00f3]n\s+de\s+Garant[i\u00ed]as?\b/i.test(x.line));
    const empty={items:[],amountEur:null,status:'not_present',errors:[]};
    if(!matches.length)return empty;
    const invalid=message=>({...empty,status:'unreliable',errors:['Devoluci\u00f3n de garant\u00edas: '+message],source_text:matches.map(x=>x.line).join('\n')});
    if(matches.length!==1)return invalid('varias l\u00edneas; importe ambiguo');
    let source=matches[0].line;
    const next=String(billing[matches[0].index+1]||'');
    // PDF extraction may put the signed amount on the immediately following
    // line. Do not cross another concept or collect a number from the total.
    if(!/\u20ac/.test(source)&&/^\s*[+\-\u2212]?\s*(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}\s*\u20ac\s*$/.test(next))source+='\n'+next;
    const m=source.match(/(?:^|\s)([+\-\u2212]?\s*(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})\s*\u20ac\s*$/);
    if(!m||/\u20ac|[+\-\u2212]\s*$/.test(source.slice(0,m.index)))return invalid('importe final no identificable');
    const amount=num(m[1].replace('\u2212','-'));
    if(!Number.isFinite(amount)||!Number.isSafeInteger(Math.round(amount*100)))return invalid('importe fuera de rango');
    if(amount>0)return invalid('se esperaba un abono con signo negativo');
    const legal=(source.match(/Real\s+Decreto\s+\d+\s*\/\s*\d{4}/i)||[])[0]||null;
    return {items:[{concept:'Devoluci\u00f3n de garant\u00edas',category:'guarantee_refund',amount_eur:amount,
      direction:amount<0?'credit':'neutral',legal_reference:legal,source_text:source,status:'extracted'}],
      amountEur:amount,status:'extracted',errors:[]};
  }

  // Require a complete invoice-number label. A customer in the right column
  // can share the heading's line (e.g. "Datos Factura Nueva Empresa").
  // Bare "Factura N" without punctuation must never consume the next letter.
  function invoiceNumber(d){
    const first=d?.pages?.[0]||[];
    const lines=first.length?first:String(d?.text||'').split(/\r?\n/);
    const label=/(?:^|\s)(?:Factura\s+n(?:úm(?:ero)?\.?|\.\s*[º°]|[º°]|o\.?|(?=\s*:))|(?:n(?:\.\s*)?[º°]|n[uú]mero|no\.)\s+(?:de\s+)?factura|invoice\s+(?:no\.?|number))(?=\s|:)\s*:?\s*([A-Z0-9][A-Z0-9._\/-]*)(?=\s|$)/i;
    const matches=new Map();
    for(const line of lines){
      const token=String(line).match(label)?.[1];
      if(!token||/^[A-Z]$/i.test(token)||/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(token))continue;
      matches.set(token.toUpperCase(),token);
    }
    return matches.size===1?matches.values().next().value:'';
  }

  function parse(d,file,options={}){
    const a=d?.pages?.[0]||[],text=String(d?.text||a.join('\n')),
      companyLine=find(a,/(?:Raz[oó]n Social|Company Name)\s*:/i),
      company=(companyLine.match(/(?:Raz[oó]n Social|Company Name)\s*:\s*(.+)$/i)||[])[1]?.trim()||'',
      number=invoiceNumber(d)||'Por identificar',
      cups=((find(a,/(?:CUPS|CUPS code)\s*:/i).match(/ES[A-Z0-9]{16,24}/i)||text.match(/ES[A-Z0-9]{16,24}/i)||[])[0])||'',
      tariff=((find(a,/(?:Tarifa|Tariff)\s*:/i).match(/(2\.0TD|3\.0TD|6\.1TD|6\.2TD|6\.3TD|6\.4TD)/i)||text.match(/(2\.0TD|3\.0TD|6\.1TD|6\.2TD|6\.3TD|6\.4TD)/i)||[])[1])||'—',
      period=((find(a,/(?:Periodo Facturaci[oó]n|Invoicing Period)\s*:/i).match(/\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}(?:\s*\(\d+\s*(?:d[ií]as|days)\))?/i)||[])[0])||'Por identificar',
      total=lastEuro(find(a,/(?:TOTAL FACTURA|TOTAL INVOICED)/i));

    const es=section(a,/(?:T[eé]rmino (?:de )?energ[ií]a(?: variable)?|Variable energy term)/i,[/(?:T[eé]rmino de potencia|Power Term)/i]),periods={};
    let kwh=0;
    for(let p=1;p<=6;p++){
      const l=prow(es,p);
      if(!l)continue;
      const km=l.match(/([\d.]+,\d{2})\s*kWh/i),consumption=km?num(km[1]):0,ev=euros(l),cost=ev.length?(ev.length>1?ev.at(-2):ev[0]):0,
        pr=[...l.matchAll(/([\d.,]+)\s*€\/kWh/gi)].map(m=>num(m[1]));
      periods[`P${p}`]={consumption,cost,price:pr.at(-1)||0};
      kwh+=consumption;
    }
    const energy=round2(Object.values(periods).reduce((s,x)=>s+x.cost,0));

    const ps=section(a,/(?:T[eé]rmino de potencia|Power Term)/i,[/(?:Excesos? de Potencia|Excesses? of Power)/i,/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i]),contracted={};
    for(let p=1;p<=6;p++){
      const l=prow(ps,p),m=l.match(/([\d.]+,\d{3})\s*kW/i);
      if(m)contracted[`P${p}`]=num(m[1]);
    }
    const expectedPowerPeriods=/^2\.0TD$/i.test(tariff)?2:/^(?:3\.0TD|6\.[1-4]TD)$/i.test(tariff)?6:0,
      powerDetail=powerSectionDetails(ps,expectedPowerPeriods);
    if(powerDetail.reliable&&expectedPowerPeriods&&powerDetail.entries.length===expectedPowerPeriods)
      for(let p=1;p<=expectedPowerPeriods;p++)if(contracted[`P${p}`]==null)contracted[`P${p}`]=powerDetail.entries[p-1].contractedKw;

    const power=powerDetail.value,
      excess=sectionTotal(section(a,/(?:Excesos? de Potencia|Excesses? of Power)/i,[/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i])),
      reactive=sectionTotal(section(a,/(?:Energ[ií]a reactiva|Reactive Energy)/i,[/Compensaci[oó]n Excedente/i,/Regularizaci[oó]n/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i])),
      mx=maximeters(d?.rawPages?.[1]||[]);

    let compensation=lastEuro(find(a,/Compensaci[oó]n Excedente/i));
    if(compensation>0)compensation=-compensation;
    if(!compensation){
      const m=text.match(/Compensaci[oó]n Excedente[^\n]*?(-?[\d.]+,\d{2})\s*€/i);
      if(m)compensation=num(m[1])>0?-num(m[1]):num(m[1]);
    }

    const social=lastEuro(find(a,/(?:Bono social|Rates reduction)/i)),
      tax=lastEuro(find(a,/(?:Impuesto electricidad|Electricity tax)/i)),
      rental=lastEuro(find(a,/(?:Alquiler Equipo medida|Metering Equipment lease)/i)),
      billingFeeLine=find(a,/(?:Cuota Facturaci[oó]n Indexado|Indexed Billing (?:Fee|Charge))/i),
      billingFee=lastEuro(billingFeeLine),
      discountLines=a.filter(l=>/^\s*Descuento\b/i.test(l)),
      discounts=round2(discountLines.reduce((sum,line)=>sum+lastEuro(line),0));

    let integratorAdjustment=0;
    const ii=a.findIndex(l=>/Ajuste por Integrador/i.test(l));
    if(ii>=0){
      const v=euros(a.slice(ii,ii+5).join(' ')),neg=v.find(x=>x<0);
      integratorAdjustment=neg??(v.length===1?v[0]:0);
    }

    const guaranteeRefundDetail=guaranteeRefundLines(a),
      regularization=regularizationLines(a),
      regularizationConsumption=round2(regularization.items.filter(x=>x.category==='consumption_regularization').reduce((v,x)=>v+x.amount_eur,0)),
      regularizationReactive=round2(regularization.items.filter(x=>x.category==='reactive_adjustment').reduce((v,x)=>v+x.amount_eur,0));
    const vat=round2(a.filter(l=>/^\s*(?:IVA|VAT|VAC)\b/i.test(l)).reduce((s,l)=>s+lastEuro(l),0)),
      igic=round2(a.filter(l=>/^\s*IGIC\b/i.test(l)).reduce((s,l)=>s+lastEuro(l),0));

    let db='';
    const rightsRe=/(?:Derechos (?:de )?(?:Verificaci[oó]n|Extensi[oó]n|Acceso|Enganche|Actuaci[oó]n Equipos) Distribuidora|Distributor (?:Verification|Extension|Access|Connection|Equipment Action) Fees)/i,
      di=a.findIndex(l=>rightsRe.test(l));
    if(di>=0)for(let i=di;i<Math.min(a.length,di+6);i++){
      if(i>di&&/^(?:Bono social|Rates reduction|Impuesto electricidad|Electricity tax|Alquiler Equipo|Metering Equipment lease|IVA\b|VAT\b|VAC\b|IGIC\b|TOTAL FACTURA|TOTAL INVOICED)/i.test(a[i]))break;
      db+=' '+a[i];
    }

    const dv=euros(db),distributorCharges=dv.length?Math.max(...dv):0,
      other=round2(social+rental+billingFee+discounts+integratorAdjustment+regularizationConsumption+regularizationReactive+(guaranteeRefundDetail.amountEur??0)),
      accounted=round2(energy+power+excess+reactive+compensation+other+tax+vat+igic+distributorCharges),
      diff=round2(total-accounted),
      balanced=total!==0&&Math.abs(diff)<=.05&&regularization.errors.length===0&&guaranteeRefundDetail.errors.length===0,
      missing=[];

    if(!company)missing.push('empresa');
    if(!cups)missing.push('CUPS');
    if(period==='Por identificar')missing.push('periodo');
    if(!total)missing.push('total');
    if(!powerDetail.reliable)missing.push(powerDetail.message);
    missing.push(...regularization.errors,...guaranteeRefundDetail.errors);

    const readOk=balanced&&!missing.length,alerts=[];
    if(excess>0)alerts.push(`Exceso de potencia: ${money(excess)} €`);
    if(reactive>0)alerts.push(`Reactiva: ${money(reactive)} €`);

    const usable=mx._reliable?Object.keys(mx).filter(k=>/^P\d$/.test(k)&&(contracted[k]||0)>0):[];
    if(usable.length){
      const mc=Math.max(...usable.map(k=>contracted[k])),md=Math.max(...usable.map(k=>mx[k])),ratio=mc?md/mc:1;
      if(mc>=10&&md>0&&ratio<=.5)alerts.push(`Posible potencia sobredimensionada: ${money(mc)} kW contratados / maxímetro máx. ${money(md)} kW (${Math.round(ratio*100)}%). Validar con histórico`);
    }else{
      const c=Object.values(contracted);
      if(c.length&&Math.max(...c)>=50)alerts.push(`Potencia contratada elevada (${money(Math.max(...c))} kW): revisar maxímetros e histórico`);
    }

    const reading=options.readingClassifier?.(text)||{status:'unknown',sourceLabel:null};

    return {
      file:file?.name||'',
      invoiceNumber:number,
      company:company||'Por identificar',
      cups,
      period,
      tariff,
      kwh,
      energy,
      power,
      excess,
      reactive,
      compensation,
      social,
      rental,
      billingFee,
      discounts,
      integratorAdjustment,
      regularizationReactive,
      regularizationConsumption,
      regularizations:regularization.items,
      guaranteeRefund:guaranteeRefundDetail.amountEur,
      guaranteeRefundDetail,
      other,
      tax,
      vat,
      igic,
      distributorCharges,
      distributorDescription:db.trim(),
      total,
      accounted,
      diff,
      balanced,
      readOk,
      readMessage:missing.length?`Falta ${missing.join(', ')}`:balanced?'Lectura correcta':`Descuadre: ${money(diff)} €`,
      readingStatus:reading.status||'unknown',
      readingSourceLabel:reading.sourceLabel||'',
      avg:kwh?total/kwh:0,
      opportunity:alerts.length?alerts.join(' · '):'Sin alertas',
      periods,
      contracted,
      maximeters:mx,
      parserVersion:options.parserVersion||REVISION,
      parserRevision:REVISION,
      powerDetail
    };
  }


  const norm=v=>String(v??'').trim();
  const clean=v=>norm(v).replace(/\s+/g,' ');
  const afterLabel=(line,re)=>norm(String(line||'').replace(re,'').replace(/^\s*:?\s*/,''));
  const dateIn=line=>((String(line||'').match(/\d{2}\/\d{2}\/\d{4}/)||[])[0])||'';
  const isoDate=value=>{const m=norm(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:''};
  const parseBillingPeriod=value=>{const m=norm(value).match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})(?:\s*\((\d+)\s*(?:d[ií]as|days)\))?/i);return m?{start:isoDate(m[1]),end:isoDate(m[2]),days:m[3]?Number(m[3]):null}:{start:'',end:'',days:null}};
  const sourceStatus=(value,present=true)=>value!==''&&value!=null?'extracted':present?'unreliable':'not_present';

  function powerPriceRows(a){
    const re=/([\d.,]+)\s*€\s*\/\s*kW\s*(?:d[ií]a|day)/gi;
    return (a||[]).map(line=>[...String(line||'').matchAll(re)].map(m=>num(m[1]))).filter(values=>values.length>=4);
  }

  function excessRows(a){
    const out=[];
    for(let p=1;p<=6;p++){
      const line=prow(a,p);if(!line)continue;
      const m=line.match(/P[1-6]:?\s*([\d.,-]+)\s*[x×]\s*([\d.,-]+)\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
      if(m)out.push({period:p,excess_kw:num(m[1]),unit_price:num(m[2]),amount_eur:num(m[3])});
    }
    return out;
  }

  function reactiveRows(a){
    const out=[];
    for(let p=1;p<=6;p++){
      const line=prow(a,p);if(!line)continue;
      let m=line.match(/P[1-6]:?\s*([\d.,-]+)\s*kVArh\s+([\d.,-]+)\s+([\d.,-]+)\s*kVArh\s*[x×]\s*([\d.,-]+)\s*€\s*\/\s*kVArh\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
      if(m){out.push({period:p,reactive_kvarh:num(m[1]),consumption_kvarh:num(m[1]),cos_phi:num(m[2]),excess_kvarh:num(m[3]),unit_price_eur_kvarh:num(m[4]),amount_eur:num(m[5])});continue}
      m=line.match(/P[1-6]:?[\s\S]*?([\d.,-]+)\s*kVArh\s*[x×]\s*([\d.,-]+)\s*€\s*\/\s*kVArh\s*=\s*(-?[\d.]+,\d{2})\s*€/i);
      if(m)out.push({period:p,reactive_kvarh:null,consumption_kvarh:null,cos_phi:null,excess_kvarh:num(m[1]),unit_price_eur_kvarh:num(m[2]),amount_eur:num(m[3])});
    }
    return out;
  }

  function taxRows(a){
    const out=[];
    for(const line of a||[]){
      if(!/^\s*(IVA|IGIC|VAT|VAC)\b/i.test(line))continue;
      const rawType=((line.match(/^\s*(IVA|IGIC|VAT|VAC)\b/i)||[])[1]||'').toUpperCase(),
        type=rawType==='IGIC'?'IGIC':'IVA',
        label=(line.match(/^\s*((?:IVA|IGIC|VAT|VAC)(?:\s+(?:Reducido|Normal))?)/i)||[])[1]||type,
        rate=(line.match(/([\d.,]+)\s*%/)||[])[1],
        base=(line.match(/s\/\s*(-?[\d.]+,\d{2})/i)||[])[1];
      out.push({tax_type:type,label:norm(label),rate_pct:rate?num(rate):null,taxable_base_eur:base?num(base):null,amount_eur:lastEuro(line)});
    }
    return out;
  }

  function rightsDetail(a,total){
    const signal=/(?:Derechos (?:de )?(Verificaci[oó]n|Extensi[oó]n|Acceso|Enganche|Actuaci[oó]n Equipos) Distribuidora|Distributor (Verification|Extension|Access|Connection|Equipment Action) Fees)/ig,
      block=[];let active=false;
    for(const line of a||[]){
      signal.lastIndex=0;
      if(signal.test(line)){active=true;block.push(line);continue}
      if(active){if(/^(?:Impuesto electricidad|Electricity tax|Alquiler Equipo|Metering Equipment lease|IVA\b|VAT\b|VAC\b|IGIC\b|TOTAL FACTURA|TOTAL INVOICED)/i.test(line))break;block.push(line)}
    }
    const text=clean(block.join(' '));
    if(!text)return {text:'',items:[],status:'not_present',residual:0};
    signal.lastIndex=0;
    const matches=[...text.matchAll(signal)],items=[];
    for(let i=0;i<matches.length;i++){
      const m=matches[i],start=m.index??0,end=i+1<matches.length?(matches[i+1].index??text.length):text.length,
        segment=text.slice(start,end),amountMatch=segment.match(/\((-?[\d.]+,\d{2})\s*€\)/i);
      if(!amountMatch)continue;
      const legal=(segment.match(/\(([^\)]*(?:R\.D\.|Art\.|Article)[^\)]*)\)/i)||[])[1]||null,
        english=m[2]||'',englishMap={Verification:'Verificación',Extension:'Extensión',Access:'Acceso',Connection:'Enganche','Equipment Action':'Actuación Equipos'},
        label=m[1]||(englishMap[english]||english||'no identificado');
      items.push({concept:`Derechos ${label} Distribuidora`,amount_eur:num(amountMatch[1]),category:'distributor_right',legal_reference:legal,source_text:segment.slice(0,220)});
    }
    if(!items.length&&matches.length===1&&Number(total)!==0){
      const segment=text.slice(matches[0].index??0),legal=(segment.match(/\(([^\)]*(?:R\.D\.|Art\.|Article)[^\)]*)\)/i)||[])[1]||null,
        english=matches[0][2]||'',englishMap={Verification:'Verificación',Extension:'Extensión',Access:'Acceso',Connection:'Enganche','Equipment Action':'Actuación Equipos'},
        label=matches[0][1]||(englishMap[english]||english||'no identificado');
      items.push({concept:`Derechos ${label} Distribuidora`,amount_eur:Number(total),category:'distributor_right',legal_reference:legal,source_text:segment.slice(0,220)});
    }
    const known=round2(items.reduce((sum,item)=>sum+Number(item.amount_eur||0),0)),residual=round2(Number(total||0)-known);
    if(Math.abs(residual)>.05){
      items.push({concept:'Derecho distribuidora no identificado',amount_eur:residual,category:'distributor_right_unidentified',legal_reference:null,source_text:text.slice(0,220)});
      return {text,items,status:'needs_review',residual};
    }
    return {text,items,status:items.length?'extracted':'needs_review',residual:0};
  }

  function parseNormalized(d,file,options={}){
    const row=parse(d,file,options),a=d?.pages?.[0]||[],text=String(d?.text||a.join('\n')),
      billingFeeLine=find(a,/(?:Cuota Facturaci[oó]n Indexado|Indexed Billing (?:Fee|Charge))/i),
      discountLines=a.filter(l=>/^\s*Descuento\b/i.test(l)),
      period=parseBillingPeriod(row.period),tariff=norm(row.tariff),
      holderLine=find(a,/(?:Raz[oó]n Social|Company Name)\s*:/i),taxIdLine=find(a,/(?:NIF\s*\/\s*CIF|Tax ID)\s*:/i),
      addressLine=find(a,/(?:Dir\.\s*Suministro|Address of Supply)\s*:/i),accessLine=find(a,/(?:Contrato Acceso|Access Contract)\b/i),
      holderName=afterLabel(holderLine,/.*?(?:Raz[oó]n Social|Company Name)\s*:/i),
      holderTaxId=afterLabel(taxIdLine,/.*?(?:NIF\s*\/\s*CIF|Tax ID)\s*:/i).split(/\s+/)[0]||'',
      supplyAddress=afterLabel(addressLine,/.*?(?:Dir\.\s*Suministro|Address of Supply)\s*:/i),
      accessContract=((afterLabel(accessLine,/.*?(?:Contrato Acceso|Access Contract)\s*:?\s*/i).match(/[A-Z0-9._-]+/i)||[])[0])||'',
      issueDate=isoDate(dateIn(find(a,/(?:Fecha de Factura|Date of invoice)\s*:/i))),
      contract=((text.match(/\b(CO-\d{4}-[A-Z0-9._-]+)\b/i)||[])[1])||'',
      contractType=afterLabel(find(a,/(?:Tipo Contrato|Type of contract)\s*:/i),/.*?(?:Tipo Contrato|Type of contract)\s*:/i),
      contractEndDate=isoDate(dateIn(find(a,/(?:Fecha fin del contrato de suministro|End date of supply contract)\s*:/i))),
      meterLine=find(a,/(?:Alquiler Equipo medida.*N[º°o.]?\s*Contador|Metering Equipment lease.*Meter\s*N[º°o.]?)/i),
      meterNumber=((meterLine.match(/(?:N[º°o.]?\s*Contador|Meter\s*N[º°o.]?)\s*([A-Z0-9._-]+)/i)||[])[1])||'',
      distributor=afterLabel(find(a,/(?:Empresa Distribuidora|Distribution Company)\b/i),/.*?(?:Empresa Distribuidora|Distribution Company)\s*:?\s*/i);

    const es=section(a,/(?:T[eé]rmino (?:de )?energ[ií]a(?: variable)?|Variable energy term)/i,[/(?:T[eé]rmino de potencia|Power Term)/i]),
      energyPeriods=[];let energyPricesReliable=true;
    for(let p=1;p<=6;p++){
      const l=prow(es,p);if(!l)continue;
      const km=l.match(/([\d.]+,\d{2})\s*kWh/i),consumption=km?num(km[1]):0,ev=euros(l),cost=ev.length?(ev.length>1?ev.at(-2):ev[0]):0,
        pr=[...l.matchAll(/([\d.,]+)\s*€\s*\/\s*kWh/gi)].map(m=>num(m[1]));
      if(pr.length<4)energyPricesReliable=false;
      energyPeriods.push({period:p,consumption_kwh:consumption,energy_cost_eur:cost,unit_price_eur_kwh:pr.at(-1)||null,toll_price_eur_kwh:pr[0]??null,charges_price_eur_kwh:pr[1]??null,retailer_price_eur_kwh:pr[2]??null});
    }

    const ps=section(a,/(?:T[eé]rmino de potencia|Power Term)/i,[/(?:Excesos? de Potencia|Excesses? of Power)/i,/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i]),
      expectedPowerPeriods=/^2\.0TD$/i.test(tariff)?2:/^(?:3\.0TD|6\.[1-4]TD)$/i.test(tariff)?6:0,
      priceRows=powerPriceRows(ps),powerEntries=row.powerDetail?.entries||[];
    let powerPricesReliable=!!row.powerDetail?.reliable&&priceRows.length>=powerEntries.length;
    const powerPeriods=row.powerDetail?.reliable?powerEntries.map((entry,i)=>{
      const pr=priceRows[i]||[];if(pr.length<4)powerPricesReliable=false;
      return {period:expectedPowerPeriods?i+1:i+1,contracted_kw:entry.contractedKw,billed_power_eur:entry.amount,unit_price_eur_kw_day:pr.at(-1)??null,toll_price_eur_kw_day:pr[0]??null,charges_price_eur_kw_day:pr[1]??null,retailer_price_eur_kw_day:pr[2]??null};
    }):[];

    const excessSection=section(a,/(?:Excesos? de Potencia|Excesses? of Power)/i,[/(?:Energ[ií]a reactiva|Reactive Energy)/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i]),
      reactiveSection=section(a,/(?:Energ[ií]a reactiva|Reactive Energy)/i,[/Compensaci[oó]n Excedente/i,/Regularizaci[oó]n/i,/(?:Bono social|Rates reduction)/i,/(?:Impuesto electricidad|Electricity tax)/i]),
      excessPeriods=excessRows(excessSection),reactivePeriods=reactiveRows(reactiveSection),
      maximeterRows=Object.keys(row.maximeters||{}).filter(k=>/^P\d$/.test(k)).map(k=>({period:Number(k.slice(1)),maximeter_kw:row.maximeters[k],reliable:!!row.maximeters._reliable,source:'FENIE · tabla maxímetro'})),
      taxes=taxRows(a),rights=rightsDetail(a,row.distributorCharges),
      adjustments=[];

    if(row.billingFee)adjustments.push({concept:'Cuota Facturación Indexado',amount_eur:row.billingFee,category:'billing_fee',source_text:billingFeeLine});
    if(row.discounts)adjustments.push({concept:'Descuento FENIE',amount_eur:row.discounts,category:'discount',source_text:discountLines.join(' | ')});
    if(row.integratorAdjustment)adjustments.push({concept:'Ajuste por Integrador',amount_eur:row.integratorAdjustment,category:'adjustment'});
    adjustments.push(...(row.regularizations||[]),...row.guaranteeRefundDetail.items);

    const reactiveApplicable=!/^2\.0TD$/i.test(tariff),
      completeness={
        version:options.completenessVersion||'energy-1',
        invoice_number:sourceStatus(row.invoiceNumber),cups:sourceStatus(row.cups),billing_period:sourceStatus(period.start&&period.end),issue_date:sourceStatus(issueDate),
        holder_name:sourceStatus(holderName),holder_tax_id:sourceStatus(holderTaxId),supply_address:sourceStatus(supplyAddress),access_contract_number:sourceStatus(accessContract),
        contract_number:sourceStatus(contract),contract_type:sourceStatus(contractType,!!find(a,/(?:Tipo Contrato|Type of contract)\s*:/i)),contract_end_date:sourceStatus(contractEndDate),meter_number:sourceStatus(meterNumber),
        tariff:sourceStatus(tariff),distributor:sourceStatus(distributor),energy_periods:energyPeriods.length?'extracted':'unreliable',energy_price_components:energyPricesReliable?'extracted':'unreliable',
        power_periods:row.powerDetail?.reliable?'extracted':'unreliable',power_price_components:powerPricesReliable?'extracted':'unreliable',maximeters:row.maximeters?._reliable?'extracted':'unreliable',
        excess_detail:excessSection.length?(excessPeriods.length?'extracted':'unreliable'):'not_present',
        reactive_detail:reactiveSection.length?(reactivePeriods.length?'extracted':'unreliable'):(reactiveApplicable?'unreliable':'not_applicable'),
        compensation:find(a,/Compensaci[oó]n Excedente/i)?'extracted':'not_present',social_bonus:find(a,/(?:Bono social|Rates reduction)/i)?'extracted':'unreliable',
        billing_fee:billingFeeLine?'extracted':'not_present',discounts:discountLines.length?'extracted':'not_present',
        meter_rental:find(a,/(?:Alquiler Equipo medida|Metering Equipment lease)/i)?'extracted':'unreliable',electricity_tax:find(a,/(?:Impuesto electricidad|Electricity tax)/i)?'extracted':'unreliable',
        tax_lines:taxes.length?'extracted':'unreliable',distributor_rights:rights.status,
        integrator_adjustment:find(a,/Ajuste por Integrador/i)?'extracted':'not_present',reactive_regularization:find(a,/Regularizaci[oó]n\s+Reactiva/i)?(row.regularizations?.some(x=>x.category==='reactive_adjustment')?'extracted':'unreliable'):'not_present',
        consumption_regularization:find(a,/Regularizaci[oó]n\s+Consumo/i)?(row.regularizations?.some(x=>x.category==='consumption_regularization')?'extracted':'unreliable'):'not_present',
        guarantee_refund:row.guaranteeRefundDetail.status
      },
      assessment=Object.values(completeness).some(v=>v==='unreliable'||v==='needs_review')?'needs_review':'complete';

    return {
      modelVersion:'ibt-energy-invoice-1',
      parser:{id:'fenie',version:row.parserVersion,revision:row.parserRevision},
      invoice:{number:row.invoiceNumber,issueDate,billing:{text:row.period,start:period.start,end:period.end,days:period.days},tariff},
      parties:{holder:{name:holderName,taxId:holderTaxId},retailer:RETAILER,distributor,supplyAddress},
      supply:{cups:row.cups,address:supplyAddress},
      contract:{number:contract,accessNumber:accessContract,type:contractType,endDate:contractEndDate,meterNumber},
      energy:{totalKwh:row.kwh,totalEur:row.energy,periods:energyPeriods},
      power:{totalEur:row.power,periods:powerPeriods,maximeters:maximeterRows,reliable:!!row.powerDetail?.reliable},
      excess:{totalEur:row.excess,periods:excessPeriods},
      reactive:{totalEur:row.reactive,periods:reactivePeriods},
      costs:{
        guaranteeRefundEur:row.guaranteeRefund,compensationEur:row.compensation,socialBonusEur:row.social,billingFeeEur:row.billingFee,discountsEur:row.discounts,meterRentalEur:row.rental,electricityTaxEur:row.tax,
        vatEur:row.vat,igicEur:row.igic,distributorChargesEur:row.distributorCharges,otherEur:row.other,totalEur:row.total,accountedEur:row.accounted,differenceEur:row.diff
      },
      taxLines:taxes,
      distributorRights:rights.items,
      adjustments,
      regularizations:row.regularizations||[],
      reading:{status:row.readingStatus,sourceLabel:row.readingSourceLabel},
      validation:{balanced:row.balanced,readOk:row.readOk,message:row.readMessage,completeness,assessment}
    };
  }

  return Object.freeze({
    detect,
    parse,
    parseNormalized,
    invoiceNumber,
    powerSectionDetails,
    guaranteeRefundLines,
    revision:REVISION,
    retailer:RETAILER
  });
});
