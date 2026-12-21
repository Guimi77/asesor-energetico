'use strict';

const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..');
const origin='https://auth-startup.test';
const files=new Set(['index.html','styles.css','auth.css','bt-action-theme.css','auth-startup.js','i18n.js','auth.js','maintenance.js','assets/energia-bt-inferior.jpg']);

async function setup(browser,language,{sdkBlock=false,startupBlock=false,width=1200,reducedMotion="no-preference"}={}){
 const ctx=await browser.newContext({viewport:{width,height:800},reducedMotion});
 let releaseStartup;
 const startup=new Promise(resolve=>{releaseStartup=resolve;});
 let releaseSdk;
 const sdk=new Promise(resolve=>{releaseSdk=resolve;});
 await ctx.addInitScript(lang=>{
   localStorage.setItem('ibt.language',lang);
   const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
   const q=window.authFixture={session:defer(),profile:defer(),maintenance:defer(),reads:0};
   q.client={
     auth:{
       getSession(){q.reads++;return q.session.promise;},
       onAuthStateChange(fn){q.authEvent=fn;},
       async updateUser(){return {error:null};},
       async signInWithPassword(){q.session.promise=Promise.resolve({data:{session:{user:{id:'manual'}}}});return {error:null};},
       async signOut(){return {error:null};}
     },
     from(table){
       return {select(){return {eq(){return {maybeSingle:()=>q[table==='profiles'?'profile':'maintenance'].promise};}};}};
     }
   };
 },language);
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url()),f=u.pathname.slice(1)||'index.html';
   if(u.origin===origin&&f==='auth-startup.js'&&startupBlock)await startup;
   if(u.origin===origin&&files.has(f))return r.fulfill({path:path.join(root,f)});
   if(u.origin==='https://cdn.jsdelivr.net'&&u.pathname.includes('/@supabase/supabase-js@')){
     if(sdkBlock&&!(await sdk))return r.abort();
     return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>window.authFixture.client;'});
   }
   return r.abort();
 });
 const p=await ctx.newPage();
 await p.goto(origin+'/',{waitUntil:sdkBlock||startupBlock?'commit':'domcontentloaded'});
 return {ctx,p,releaseSdk,releaseStartup};
}
const status=p=>p.locator('#authStartupStatus');
const spinner=p=>p.locator('.auth-startup-progress');
async function pending(p,expected){
 await status(p).waitFor({state:'visible'});
 assert.equal(await status(p).textContent(),expected);
 assert.equal(await p.locator('#loginForm').isVisible(),false);
 assert.equal(await p.locator('.app-shell').isVisible(),false);
}
const settle=(p,key,result)=>p.evaluate(({key,result})=>authFixture[key].resolve(result),{key,result});
const session={user:{id:'synthetic',email:'synthetic@example.com'}};
const profile={id:'synthetic',role:'client',active:true,display_name:'Test client'};
(async()=>{
 const browser=await chromium.launch();
 try{
   {
     const {ctx,p,releaseSdk,releaseStartup}=await setup(browser,'ca',{sdkBlock:true,startupBlock:true,width:360});
     // A slow copy of the local translation script must not paint Spanish first.
     await p.locator('.auth-startup-indicator').waitFor();
     assert.equal(await status(p).isVisible(),false);
     assert.equal(await spinner(p).isVisible(),false);
     assert.equal(await status(p).textContent(),'');
     assert.equal(await p.locator('#loginForm').isVisible(),false);
     releaseStartup();
     await pending(p,'Carregant…');
     assert.equal(await p.locator('.auth-startup-indicator').isVisible(),false);
     assert.equal(await spinner(p).isVisible(),true);
     assert.equal(await spinner(p).getAttribute('aria-hidden'),'true');
     assert.equal(await spinner(p).evaluate(el=>getComputedStyle(el).animationName),'auth-startup-spin');
     assert.equal(await spinner(p).evaluate(async el=>{
       const before=getComputedStyle(el).transform;
       for(let i=0;i<5;i++){
         await new Promise(resolve=>requestAnimationFrame(resolve));
         if(getComputedStyle(el).transform!==before)return true;
       }
       return false;
     }),true);
     releaseSdk(true);
     await ctx.close();
   }
   {
     const {ctx,p,releaseSdk}=await setup(browser,'ca',{sdkBlock:true,width:360});
     // The first loading frame is localized before the SDK has downloaded.
     await pending(p,'Carregant…');
     releaseSdk(true);await p.waitForLoadState('domcontentloaded');assert.equal(await p.evaluate(()=>!!authFixture.authEvent&&!!IBTI18n),true);
     await p.locator('#languageSelect').selectOption('en');
     await pending(p,'Loading…');
     await p.evaluate(s=>authFixture.authEvent('INITIAL_SESSION',s),session);
     await settle(p,'session',{data:{session}});
     await pending(p,'Loading…');
     await settle(p,'profile',{data:profile,error:null});
     await pending(p,'Loading…');
     await settle(p,'maintenance',{data:{maintenance_mode:false},error:null});
     await p.locator('body.auth-signed-in').waitFor();
     assert.equal(await p.locator('#authGate').isVisible(),false);
     assert.equal(await spinner(p).isVisible(),false);
     assert.equal(await p.evaluate(()=>authFixture.reads),1,'duplicate startup auth events must not start another session check');
     await ctx.close();
   }
   {
     const {ctx,p}=await setup(browser,'es');
     await pending(p,'Cargando…');
     await settle(p,'session',{data:{session:null}});
     await pending(p,'Cargando…');
     await settle(p,'maintenance',{data:{maintenance_mode:false},error:null});
     await p.locator('#loginForm').waitFor();
     assert.equal(await status(p).isVisible(),false);
     await p.locator('#showSignup').click();
     await p.locator('#signupForm').waitFor();
     await p.locator('#showLogin').click();
     await p.locator('#loginEmail').fill('reader@example.com');
     await p.locator('#loginPassword').fill('test-only');
     await settle(p,'profile',{data:{...profile,id:'manual'},error:null});
     await p.locator('#loginForm button[type=submit]').click();
     await p.locator('body.auth-signed-in').waitFor();
     await ctx.close();
   }
   {
     const {ctx,p}=await setup(browser,'en');
     await pending(p,'Loading…');
     await settle(p,'session',{data:{session:null}});
     await settle(p,'maintenance',{data:{maintenance_mode:true},error:null});
     await p.locator('#maintenancePanel').waitFor();
     assert.equal(await p.locator('#loginForm').isVisible(),false);
     await p.locator('#maintenanceAdminLogin').click();
     await p.locator('#loginForm').waitFor();
     await ctx.close();
   }
   {
     const {ctx,p}=await setup(browser,'es');
     await pending(p,'Cargando…');
     await settle(p,'session',{data:{session}});
     await settle(p,'profile',{data:profile,error:null});
     await p.evaluate(s=>authFixture.authEvent('PASSWORD_RECOVERY',s),session);
     await p.locator('#recoveryForm').waitFor();
     await settle(p,'maintenance',{data:{maintenance_mode:false},error:null});
     assert.equal(await p.locator('#recoveryForm').isVisible(),true);
     assert.equal(await p.locator('#loginForm').isVisible(),false);
     await ctx.close();
   }
   {
     const {ctx,p}=await setup(browser,'en');
     await settle(p,'session',{data:{session:null},error:{name:'AuthApiError',code:'refresh_token_not_found'}});
     await settle(p,'maintenance',{data:{maintenance_mode:false},error:null});
     await p.locator('#loginForm').waitFor();
     assert.equal(await status(p).isVisible(),false);
     await ctx.close();
   }
   {
     const {ctx,p}=await setup(browser,'en');
     await settle(p,'session',{data:{session:null},error:{name:'AuthRetryableFetchError'}});
     await p.getByRole('button',{name:'Retry',exact:true}).waitFor();
     await pending(p,'Could not check your session.');
     await ctx.close();
   }
   {
     const {ctx,p,releaseSdk}=await setup(browser,'ca',{sdkBlock:true,width:360});
     await pending(p,'Carregant…');
     releaseSdk(false);
     await p.locator('#authStartupRetry').waitFor();
     await pending(p,'No s’ha pogut comprovar la sessió.');
     assert.equal(await spinner(p).isVisible(),false);
     await ctx.close();
   }
   {
     const {ctx,p,releaseSdk}=await setup(browser,'es',{sdkBlock:true,width:320,reducedMotion:'reduce'});
     await pending(p,'Cargando…');
     assert.equal(await spinner(p).isVisible(),true);
     assert.equal(await spinner(p).evaluate(el=>getComputedStyle(el).animationName),'none');
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
     releaseSdk(true);
     await ctx.close();
   }
   console.log('PASS pending startup, saved session, manual sign-in, three languages, maintenance, recovery and connection errors.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
