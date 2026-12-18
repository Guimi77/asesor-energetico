'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const integrity=require('../invoice-supersession.js');
const read=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
const cups='ES0000000000000001AA0F';
const file={name:'synthetic.pdf',size:1024};
const x={cups,tariff:'2.0TD',retailer:'FENIE',invoiceNumber:'TEST-ENERGY-1',period:{start:'2026-10-01',end:'2026-10-31',days:30},kwh:123,energy:12,power:4,excess:0,reactive:0,total:16,powerReliable:true,holderName:'Titular ficticio',assessment:'complete'};
const valid={matched:true,readOk:true,balanced:true,kwh:123,energy:12,power:4,excess:0,reactive:0,total:16};
const session={id:'synthetic-staff',role:'staff',active:true};
const signal=class{constructor(type,options){this.type=type;this.detail=options?.detail;}};
function setup({row=x,proof=valid,mode='inserted',matches=[{id:'supply-1',cups_key:cups}],archive='stored'}={}){
 const calls=[],events=[],archives=[];
 const db={
   from(table){assert.equal(table,'supplies');return {select:()=>({like:(key,value)=>{calls.push({name:'lookup',key,value});return {limit:async()=>({data:matches,error:null})};}})};},
   async rpc(name,{p_payload}){
     calls.push({name,payload:p_payload});
     return {data:{ok:true,mode},error:null};
   }
 };
 const context=vm.createContext({window:{ibtCurrentProfile:{...session},ibtSupabase:db,addEventListener(){},dispatchEvent:event=>events.push(event),
    IBTInvoiceDocuments:{archive:async (...args)=>{archives.push(args);return {status:archive};}},
    IBTInvoiceReader:{historyProof:()=>proof?()=>proof:null}},
   document:{querySelector:()=>null}, pdfjsLib:{GlobalWorkerOptions:{}},CustomEvent:signal,console:{warn(){}},setTimeout});
 vm.runInContext(read('xtra-history.js').replace(/^import[^\n]+\n/,'')+
   '\nreadPdf=async()=>({text:""});extractHistory=()=>globalThis.testRow;waitForMainRow=async()=>{throw Error("Uses wrong reader");};',context);
 context.testRow=row;
 return {api:context.window.XtraHistory,context,calls,events,archives};
}
const transfer=(h,options)=>h.api.ingestSimulator([file],[{}],{supplyId:'supply-1',...options});

test('simulator sends only a proven same-supply invoice through the existing history and archive path',async()=>{
 const h=setup(),r=await transfer(h);
 assert.equal(r[0].kind,'inserted');assert.equal(r[0].archive,'stored');
 assert.deepEqual(h.calls.map(x=>x.name),['lookup','upsert_xtra_energy_history_v3','enrich_xtra_invoice_completeness','enrich_xtra_invoice_reading_status']);
 assert.equal(h.calls[0].value,'ES0000000000000001AA%');
 assert.equal(h.calls[1].payload.source_holder_name,null,'automatic simulation import cannot trigger provisional customer creation');
 assert.equal(h.calls[2].payload.source_holder_name,'Titular ficticio');
 assert.equal(h.archives[0][0],file);
 assert.equal(h.events.find(e=>e.type==='xtra-history-updated').detail.saved,1);
});
test('failed reading, failed cross-check, archived/no account and unknown or ambiguous supplies do not write',async()=>{
 for(const opt of [{row:{...x,powerReliable:false}},{proof:{...valid,readOk:false}},{proof:{...valid,balanced:false}},
   {proof:{...valid,kwh:100}},{proof:{...valid,blocked:true}},{proof:null}, {matches:[]},
   {matches:[{id:'wrong',cups_key:cups}]},{matches:[{id:'supply-1',cups_key:cups},{id:'supply-2',cups_key:cups}]}]){
   const h=setup(opt),r=await transfer(h);
   assert.equal(r[0].kind,'omitted');assert.equal(h.calls.some(c=>c.name.startsWith('upsert')),false);assert.equal(h.archives.length,0);
 }
 for(const change of [{role:'client'},{active:false},{id:null}]){
   const h=setup();Object.assign(h.context.window.ibtCurrentProfile,change);
   assert.equal((await transfer(h))[0].kind,'omitted');assert.equal(h.calls.length,0);
 }
});
test('duplicates, replacements, unknown write modes and archive failure are reported separately',async()=>{
 for(const [mode,kind] of [['existing_unchanged','duplicate'],['superseded_input_ignored','duplicate'],['new_unknown_mode','unconfirmed'],['existing_refreshed','updated']]){
   const h=setup({mode,archive:'error'}),r=(await transfer(h))[0];
   assert.equal(r.kind,kind);assert.equal(r.mode,mode);assert.equal(h.events.some(e=>e.type==='xtra-history-updated'),kind==='updated');
   assert.equal(h.archives.length,['existing_refreshed','existing_unchanged'].includes(mode)?1:0);
   if(kind==='updated')assert.equal(r.archive,'error');
 }
});
test('a replaced selection or changed account while awaiting the central lookup prevents writing',async()=>{
 for(const kind of ['selection','account']){
   const h=setup();let active=true;
   const lookup=h.context.window.ibtSupabase.from;
   h.context.window.ibtSupabase.from=(...args)=>{
     if(kind==='selection')active=false;
     else h.context.window.ibtCurrentProfile={...session,id:'synthetic-other'};
     return lookup(...args);
   };
   const r=(await transfer(h,{stillCurrent:()=>active}))[0];
   assert.equal(r.reason,'simulator_context_changed');assert.equal(h.calls.length,1);assert.equal(h.archives.length,0);
 }
});
test('proof requires the exact parsed File, original parser result and active account',()=>{
 const s=read('app.js'),start=s.indexOf(' const simulatorReads=new WeakMap();'),end=s.indexOf(' const adminTariffReaderAllowed',start);
 assert.ok(start>=0&&end>start);
 const context=vm.createContext({window:{ibtCurrentProfile:{...session}},structuredClone,internalReaderAllowed:()=>true,invoiceIntegrity:()=>integrity});
 vm.runInContext(s.slice(start,end)+'\nglobalThis.proof=simulatorHistoryProof;globalThis.remember=(result,entry)=>simulatorReads.set(result,entry);',context);
 const root={...x,readOk:true,balanced:true,sourceFormat:'fenie',period:'2026-10-01 - 2026-10-31'},result={...root};
 context.remember(result,{file,actor:session.id,row:root});
 assert.equal(context.proof([{...file}],[result]),null);
 assert.equal(context.proof([file],[{...result}]),null);
 const proof=context.proof([file],[result]);assert.equal(proof(file,x).matched,true);
 assert.equal(proof(file,{...x,invoiceNumber:'TEST-WRONG'}).matched,false);
 context.window.ibtCurrentProfile.id='different';
 assert.equal(context.proof([file],[result]),null);assert.equal(proof(file,x),null);
});
