/* Presentation-only estimates for the known Feníe 3.0TD full-match pattern. */
((root)=>{
'use strict';
const DAY=86400000,minimumMonths=3;
const number=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))?Number(v):null;
const day=s=>{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
  const ms=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s?ms:null;
};
const iso=ms=>new Date(ms).toISOString().slice(0,10);
function yearBefore(s){
  const ms=day(s);
  if(ms===null)return null;
  const d=new Date(ms),month=d.getUTCMonth();
  d.setUTCFullYear(d.getUTCFullYear()-1);
  if(d.getUTCMonth()!==month)d.setUTCDate(0);
  return iso(d.getTime());
}
const active=r=>r?.validation_status==='valid'&&!r.superseded_by&&r.tariff==='3.0TD';
const fenie=e=>e?.reliable===true&&typeof e.source==='string'&&/^F[ÉE]NIE\s*[·-]\s*tabla max[íi]metro$/iu.test(e.source.trim());
function byPeriod(entries,field,requireSource=false){
  if(!Array.isArray(entries))return null;
  const map=new Map();
  for(const entry of entries){
    const p=number(entry?.period),kw=number(entry?.[field]);
    if(!Number.isInteger(p)||p<1||p>6||map.has(p))return null;
    if(kw!==null&&kw>=0&&(!requireSource||fenie(entry)))map.set(p,kw);
    else map.set(p,null);
  }
  return map;
}
function suspect(r){
  if(!active(r))return false;
  const c=byPeriod(r.invoice_power_periods,'contracted_kw');
  const m=byPeriod(r.invoice_maximeters,'maximeter_kw',true);
  if(c?.size!==6||m?.size!==6)return false;
  return [...c].every(([p,kw])=>kw>=.01&&m.get(p)>=.01&&
    Math.round(100*kw)===Math.round(100*m.get(p)));
}
function references(rows){
  const scopes=new Map();
  for(const r of rows){
    if(!active(r)||r.id==null||r.id===''||!r.supply_id)continue;
    const start=day(r.billing_start),end=day(r.billing_end);
    if(start===null||end===null||end<start)continue;
    if(!scopes.has(r.supply_id))scopes.set(r.supply_id,new Map());
    const group=scopes.get(r.supply_id);
    if(group.has(r.id))continue;
    const m=byPeriod(r.invoice_maximeters,'maximeter_kw',true);
    const duration=(end-start)/DAY+1;
    const usable=duration>=27&&duration<=35&&r.reading_status!=='estimated'&&
      r.reading_status!=='no_distributor_reading'&&!suspect(r)&&m!==null;
    group.set(r.id,{start,end,month:iso(start+Math.floor((end-start)/2)).slice(0,7),m:usable?m:null});
  }
  return scopes;
}
function estimate(records,evidence=[]){
  const out=new Map(), targets=records.filter(suspect);
  if(!targets.length)return out;
  const scopes=references([...records,...evidence]);
  for(const r of targets){
    const from=day(yearBefore(r.billing_start)),end=day(r.billing_start);
    const bounds=from!==null&&end!==null?[...scopes.get(r.supply_id)?.values()||[]].filter(x=>x.end>=from&&x.start<end):[];
    const monthly=bounds.filter(a=>a.m&&a.start>=from&&a.end<end&&
      !bounds.some(b=>a!==b&&a.start<b.end&&b.start<a.end));
    const estimateByPeriod={};
    for(let p=1;p<=6;p++){
      const values=new Map(),duplicateMonths=new Set();
      for(const row of monthly){
        const kw=row.m.get(p);
        if(kw===null||kw===undefined||kw<=0)continue;
        if(values.has(row.month))duplicateMonths.add(row.month);
        else values.set(row.month,kw);
      }
      duplicateMonths.forEach(m=>values.delete(m));
      const n=values.size;
      estimateByPeriod[p]=n>=minimumMonths?{kw:[...values.values()].reduce((a,b)=>a+b,0)/n,months:n}:null;
    }
    out.set(r.id,estimateByPeriod);
  }
  return out;
}
// Use for analytics and technical actions. An estimate is never a measured peak.
const withoutSuspect=records=>records.map(r=>suspect(r)?{...r,invoice_maximeters:[]}:r);
function fromInvoiceReader(row,id){
  if(row?.sourceFormat!=='fenie'||row.tariff!=='3.0TD'||row.readOk!==true||row.balanced!==true||
     row.unsupported||row.superseded||row.possibleSupersession)return null;
  const cups=String(row.cups??'').trim().toUpperCase();
  const match=String(row.period??'').match(/(\d{2})\/(\d{2})\/(\d{4})\s*[-–]\s*(\d{2})\/(\d{2})\/(\d{4})/);
  const start=row.billingStart||(match?[match[3],match[2],match[1]].join('-'):null);
  const end=row.billingEnd||(match?[match[6],match[5],match[4]].join('-'):null);
  const periods=(group,field,extra)=>Object.keys(group||{}).filter(key=>/^P[1-6]$/.test(key))
    .map(key=>({period:Number(key.slice(1)),[field]:group[key],...extra}));
  return {id,supply_id:/^ES[A-Z0-9]{18}(?:[A-Z0-9]{2})?$/.test(cups)?cups.slice(0,20):null,
    tariff:row.tariff,billing_start:start,billing_end:end,validation_status:'valid',reading_status:row.readingStatus,
    invoice_power_periods:periods(row.contracted,'contracted_kw',{}),
    invoice_maximeters:periods(row.maximeters,'maximeter_kw',{reliable:row.maximeters?._reliable===true,source:'FENIE · tabla maxímetro'})};
}
const api=Object.freeze({suspect,estimate,withoutSuspect,fromInvoiceReader,yearBefore,minimumMonths});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.IBTHistoryMaximeterEstimates=api;
})(globalThis);
