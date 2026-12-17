'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const test=require('node:test');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

test('HTML entrypoints prohibit inline event handlers and authorize only their exact inline scripts',()=>{
 for(const page of ['index.html','404.html','registro-completado.html']){
  const html=read(page);
  const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1];
  assert.ok(csp,page);
  const script= csp.split(';').find(d=>d.trim().startsWith('script-src '));
  assert.doesNotMatch(script,/'unsafe-inline'|'unsafe-eval'/);
  assert.match(csp,/script-src-attr 'none'/);
  assert.match(csp,/object-src 'none'/);
  for(const [,body] of html.matchAll(/<script\b[^>]*>(.*?)<\/script>/gis)){
   if(body.trim())assert.ok(script.includes("'sha256-"+crypto.createHash('sha256').update(body).digest('base64')+"'"),page);
  }
 }
});

test('static CDN scripts carry pinned versions and integrity metadata',()=>{
 const html=read('index.html');
 const scripts=Array.from(html.matchAll(/<script src="https:\/\/[^>]+>/g),r=>r[0]);
 assert.equal(scripts.length,4);
 for(const script of scripts){
  assert.match(script,/@\d+\.\d+\.\d+\//);
  assert.match(script,/integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous"/);
 }
 assert.match(read('auth.js'),/@supabase\/supabase-js@\d+\.\d+\.\d+\/\+esm/);
 assert.match(read('fenie-ocr-fallback.js'),/script\.integrity='sha384-[A-Za-z0-9+/]{64}'/);
 assert.match(read('history-pdf-report.js'),/const PDF_CDN_INTEGRITY='sha384-[A-Za-z0-9+/]{64}'/);
});
