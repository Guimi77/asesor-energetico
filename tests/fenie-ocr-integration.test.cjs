'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
test('fallback loads before the main parser and Tesseract stays lazy',()=>{
  const html=read('index.html');
  assert.ok(html.indexOf('fenie-ocr-fallback.js')<html.indexOf('app.js'));
  assert.ok(!/tesseract(?:\.min)?\.js/i.test(html));
});
test('main parser only routes individual PDF processing through guarded fallback',()=>{
  const app=read('app.js');
  assert.match(app,/async function parseInvoiceFile\(file[,)]/);
  assert.match(app,/fallback\.prepare\(file,original,pdfjsLib\)/);
  assert.match(app,/criticalRowOk/);
  assert.match(app,/const r=await parseInvoiceFile\(file\)/);
  assert.match(app,/function parseFenie\(/);
  assert.match(app,/formats\.parseEndesa/);
});
test('historical persistence reuses the same fallback and keeps crosscheck gate',()=>{
  const history=read('xtra-history.js');
  assert.match(history,/fallback\.prepare\(file,source,pdfjsLib\)/);
  assert.match(history,/crosscheck_failed/);
  assert.match(history,/ui\.matched===true&&ui\.readOk===true&&ui\.balanced===true/);
});

// Exercise the actual entry point, not its optional-argument spelling.
function parserHarness({recognized=false,prepared={attempted:false},critical=true,unsupported=false}={}){
  const app=read('app.js'),start=app.indexOf('async function parseInvoiceFile('),end=app.indexOf('// Shared parser entry point');
  assert.ok(start>=0&&end>start);
  const calls=[],original={kind:'original'};
  const ctx={window:{IBTUenergiaParser:{detect:()=>recognized},IBTFenieOcrFallback:{prepare:async(...args)=>{calls.push({fallback:args});return prepared;},criticalRowOk:()=>critical,criticalReason:()=>'Synthetic gap'}},pdfjsLib:{},
    isSampolInvoice:()=>false,pdfData:async(file,opts)=>{calls.push({file,opts});return original;},
    parseInvoice:data=>({readOk:true,source:data?.kind||'ocr',unsupported}),unsupportedFallback:()=>({unsupported:true,readOk:false})};
  const vm=require('node:vm');vm.createContext(ctx);vm.runInContext(app.slice(start,end),ctx);
  return {run:ctx.parseInvoiceFile,calls,original};
}
test('individual PDF defaults retain guarded fallback; read-only disables OCR and diagnostics',async()=>{
  const p=parserHarness(),file={name:'synthetic.pdf'};const r=await p.run(file);
  assert.equal(r.source,'original');assert.equal(p.calls.filter(c=>c.fallback).length,1);
  assert.equal(p.calls[0].opts.recordDiagnostics,true);assert.equal(p.calls[1].fallback[0],file);
  assert.equal(p.calls[1].fallback[1],p.original);
  const local=parserHarness();await local.run(file,{allowOcr:false,recordDiagnostics:false,maxPages:25});
  assert.equal(local.calls.some(c=>c.fallback),false);assert.equal(local.calls[0].opts.recordDiagnostics,false);assert.equal(local.calls[0].opts.maxPages,25);
  assert.match(read('app.js'),/parseInvoiceFile\(file,\{recordDiagnostics:false,allowOcr:false,maxPages:25\}\)/);
});
test('known formats bypass OCR and failed fallback validation stays closed',async()=>{
  const known=parserHarness({recognized:true});await known.run({});assert.equal(known.calls.some(c=>c.fallback),false);
  for(const options of [{prepared:{attempted:true,error:true}},{prepared:{attempted:true,data:{}},critical:false},{prepared:{attempted:true,data:{}},unsupported:true}]){
    const row=await parserHarness(options).run({});assert.equal(row.ocrValidated,false);assert.ok(row.readOk===false||row.unsupported===true);
  }
  const valid=await parserHarness({prepared:{attempted:true,data:{kind:'ocr'}}}).run({});assert.equal(valid.ocrValidated,true);assert.equal(valid.source,'ocr');
});
