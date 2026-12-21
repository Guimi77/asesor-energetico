const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require(process.env.EBT_PLAYWRIGHT_MODULE||'playwright');
const user='00000000-0000-4000-8000-000000000033';
const sid='00000000-0000-4000-8000-000000000044';
const key='ibt-energy-master-v1';
const archive='ibt-energy-master-legacy-archive-v1';
const auth='sb-rxvowuswudutuaajkcky-auth-token';
const local={cups:'ES0000000000000001AA0F',holder:'TITULAR SIMULADO', holderId:user,status:'ACTIVO', city:'PRIVADO-LOCAL',postalCode:'10101', iban:'NO-VER-BANCO', email:'NO-VER-EMAIL'};
const old={cups:'ES0000000000000009AA0W',holder:'ARCHIVO SIMULADO',holderId:user,status:'ARCHIVADO',address:'NO-VER-SIN-CANDIDATO'};
const central={id:sid,cups:local.cups,holder_id:user,status:'active',city:'PRIVADO-CENTRAL',postal_code:'20202'};
const srv=http.createServer(async(req,res)=>{
  const name=req.url.split('?')[0];
  if (!['/revisar-copia-local.html','/revisar-maestro-central.js'].includes(name)) {res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':'text/javascript'});
  res.end(await fs.readFile(path.join(__dirname,'..',name.slice(1))));
});
(async()=>{
  await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+srv.address().port;
  const browser=await chromium.launch({executablePath:process.env.EBT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const ctx=await browser.newContext();
    await ctx.addInitScript(({key,archive,auth,local,old})=>{
      if(!localStorage.getItem(auth)) {
        localStorage.setItem(auth,JSON.stringify({access_token:'fake-token'}));
        localStorage.setItem(key,JSON.stringify([local]));
        localStorage.setItem(archive,JSON.stringify([old]));
      }
    },{key,archive,auth,local,old});
    let role='admin', active=true, extraNetwork=[], calls=[], pause=false, unblock;
    await ctx.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin===origin) return r.continue();
      if(url.origin!=='https://rxvowuswudutuaajkcky.supabase.co') {extraNetwork.push(req.url());return r.abort();}
      assert.equal(req.method(),'GET');
      assert.equal(req.postData(),null);
      assert.equal(req.headers().authorization,'Bearer fake-token');
      assert.doesNotMatch(req.url(),/ES000|PRIVADO|TITULAR|10101|20202|NO-VER/);
      const path=url.pathname.split('/').pop();
      calls.push(path);
      let body=[];
      if(path==='user') body={id:user};
      if(path==='profiles') {
        if(pause) await new Promise(resolve=>unblock=resolve);
        body=[{id:user,role,active}];
      }
      if(path==='supplies'&&!url.searchParams.has('id')) body=[central];
      if(path==='holders'&&!url.searchParams.has('id')) body=[{id:user,legal_name:local.holder}];
      return r.fulfill({status:200,json:body,headers:{'access-control-allow-origin':origin}});
    });
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    let dialogs=0;
    page.on('dialog',d=>{dialogs++;return d.dismiss();});
    await page.goto(origin+'/revisar-copia-local.html');
    assert.equal(calls.length,0);
    const cmp=page.locator('#compare'), reveal=page.locator('#reveal-cases'), list=page.locator('#case-list'), hide=page.locator('#hide-cases');
    const confirmPane=page.locator('#confirm-cases'), accept=page.locator('#accept-cases');
    const open=async()=>{await reveal.click(); await accept.click();};
    await cmp.click();
    await reveal.waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/ES000|PRIVADO|NO-VER/);
    const before=calls.length;
    await reveal.click();
    assert.equal(await confirmPane.isVisible(),true);
    assert.equal(calls.length,before);
    await page.locator('#cancel-cases').click();
    assert.equal(await confirmPane.isVisible(),false);
    assert.equal(calls.length,before);
    await reveal.click();
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    assert.equal(await confirmPane.isVisible(),false);
    assert.equal(calls.length,before);
    await open();
    await hide.waitFor();
    const revealed=await list.innerText();
    assert.match(revealed,/PRIVADO-LOCAL.*PRIVADO-CENTRAL/);
    assert.match(revealed,/20202/);
    assert.match(revealed,/Archivo local.*ES0000000000000009AA0W/);
    assert.match(revealed,/No visible desde esta cuenta/);
    assert.doesNotMatch(revealed,/NO-VER|TITULAR|ARCHIVO SIMULADO/);
    await hide.click();
    assert.equal(await list.innerText(),'');
    await open();
    await hide.waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    assert.equal(await list.innerText(),'');
    await open();
    await hide.waitFor();
    await page.evaluate(key=>window.dispatchEvent(new StorageEvent('storage',{key})),key);
    assert.equal(await list.innerText(),'');
    assert.equal(await reveal.isVisible(),false);
    await cmp.click();
    await reveal.waitFor();
    role='staff';
    let marker=calls.length;
    await open();
    await page.getByText(/Solo una cuenta/).waitFor();
    assert.equal(await list.innerText(),'');
    assert.deepEqual(calls.slice(marker),['user','profiles']);
    await cmp.click();
    await page.getByText(/Cotejo terminado/).waitFor();
    assert.equal(await reveal.isVisible(),false);
    role='admin';
    await cmp.click();
    await reveal.waitFor();
    pause=true;
    await open();
    for(let i=0;i<50&&!unblock;i++)await page.waitForTimeout(20);
    assert.ok(unblock,'inline confirmation led to second access check');
    await page.evaluate(auth=>{
      localStorage.setItem(auth,JSON.stringify({access_token:'next-token'}));
      window.dispatchEvent(new StorageEvent('storage',{key:auth}));
    },auth);
    pause=false;unblock();
    await page.getByText(/copias cambiaron/).waitFor();
    assert.equal(await list.innerText(),'');
    assert.equal(await reveal.isVisible(),false);
    assert.deepEqual(extraNetwork,[]);
    assert.deepEqual(errors,[]);
    assert.equal(dialogs,0);
    console.log('Chromium synthetic browser scenarios passed: default counts, dismissal, exact detail, hide, blur, local-scope change, revoked/admin/staff paths, session change during reveal, no external traffic.');
  } finally {await browser.close();srv.close();}
})().catch(err=>{console.error(err);srv.close();process.exitCode=1;});
