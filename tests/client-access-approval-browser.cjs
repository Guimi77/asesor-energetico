'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.EBT_CHROMIUM_PATH||undefined});
 let passed=0;
 try {
  const page=await browser.newPage({bypassCSP:true});
  const html=read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'').replace(/<img\b[^>]*>/gi,'')+'<style>.hidden{display:none!important}.auth-gate{display:none}</style>';
  await page.route('**/*',r=>r.request().url()==='http://localhost/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  if(process.env.EBT_BROWSER_MEMORY_ONLY==='1')await page.setContent(html);
  else await page.goto('http://localhost/');
  await page.evaluate(()=>{
   window.calls=[];window.notices=[];window.alert=s=>window.notices.push(s);
   window.reply='pending';window.hold=null;
   const target='22222222-2222-4222-8222-222222222222',client='33333333-3333-4333-8333-333333333333';
   window.synthetic={auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}}),signOut:async()=>({})},
    functions:{invoke:async(name,{body})=>{
     window.calls.push({name,body});if(window.reply==='hold')await new Promise(r=>window.hold=r);
     const ok=window.reply==='success';
     const data={ok,approved:ok,state:ok?'approved':'email_confirmed_access_pending',request_id:body.request_id,user:{id:target},client:{id:client}};
     return ok?{data}:{data:null,error:{context:new Response(JSON.stringify(data),{status:503})}};
    }},
    from(table){return{select(){return this},eq(){return this},order(){return this},
      then(resolve){return Promise.resolve({data:table==='profiles'?[{id:target,role:'client',active:false,display_name:'Synthetic Target'}]:table==='clients'?[{id:client,name:'Synthetic Client',status:'active'}]:[],error:null}).then(resolve);}}}
   };
   for(const name of ['applyMaintenanceGate','renderMaintenanceAdmin','saveMaintenanceSettings','hideMaintenance'])window[name]=async()=>{};
   for(const name of ['adminDataManagement','clientArchiveIntegrated']){const script=document.createElement('script');script.dataset[name]='1';document.head.appendChild(script);}
  });
  await page.addScriptTag({content:read('client-access-approval.js')});
  if(process.env.EBT_BROWSER_MEMORY_ONLY==='1')await page.evaluate(()=>{
    // Opaque in-memory documents lack secure-context randomUUID; inject a test port only.
    const create=window.IBTClientAccessApproval.create;let n=0;
    window.IBTClientAccessApproval=Object.freeze({create:options=>create({...options,
      uuid:()=> '90000000-0000-4000-8000-'+String(++n).padStart(12,'0')})});
  });
  await page.addScriptTag({content:read('auth.js').replace(/^import[^\n]*\n/,'const createClient=()=>window.synthetic;\n').replace("new URL('./',window.location.href)","new URL('./','http://localhost/')")+
   '\nwindow.approvalTest={renderUsers,setProfile(p){currentProfile=p;window.ibtCurrentProfile=p;enforceRoleAccess(p);}};'});
  await page.evaluate(async()=>{window.approvalTest.setProfile({id:'11111111-1111-4111-8111-111111111111',role:'admin',active:true});document.getElementById('usersView').classList.remove('hidden');await window.approvalTest.renderUsers();});
  await page.selectOption('.user-client-assign','33333333-3333-4333-8333-333333333333');
  await page.waitForFunction(()=>window.notices.length===1);
  assert.match(await page.evaluate(()=>window.notices[0]),/Correo confirmado/);passed++;
  await page.evaluate(()=>window.reply='success');
  await page.selectOption('.user-client-assign','33333333-3333-4333-8333-333333333333');
  await page.waitForFunction(()=>window.calls.length===2);
  const ids=await page.evaluate(()=>window.calls.map(c=>c.body.request_id));assert.equal(ids[0],ids[1]);passed++;
  assert.equal(await page.evaluate(()=>window.notices.length),1);passed++;
  await page.evaluate(async()=>{window.reply='hold';await window.approvalTest.renderUsers();});
  await page.selectOption('.user-client-assign','33333333-3333-4333-8333-333333333333');
  await page.waitForFunction(()=>typeof window.hold==='function');
  await page.evaluate(()=>{window.approvalTest.setProfile({id:'44444444-4444-4444-8444-444444444444',role:'client',active:true});document.getElementById('usersBody').innerHTML='';window.hold();});
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#usersBody').textContent(),'');assert.equal(await page.evaluate(()=>window.notices.length),1);passed++;
  assert.equal(await page.locator('#usersView').isVisible(),false);passed++;
  console.log(JSON.stringify({nativeAuthScenarios:5,passed,synthetic:true,network:'blocked',memoryOnly:process.env.EBT_BROWSER_MEMORY_ONLY==='1'}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
