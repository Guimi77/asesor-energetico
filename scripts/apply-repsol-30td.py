from pathlib import Path
import re
import hashlib

root=Path(__file__).resolve().parents[1]
expected={
 'repsol-parser.js':'257369fda731238b0e3461c44535e2188258a6fc',
 'xtra-history.js':'a782759c83ebe8de06ee4b3323ea975774e38d54',
 'index.html':'84b91db4e4f406ef0549299fdd1e8b6525ff7026',
 'auth-bootstrap.js':'07e7a3fb4f979ee862d081a94f9df9b4592bb73a',
 '.github/workflows/parser-regression.yml':'fa438f357130fa6146dbc72844fa48ce30ee7af1',
 'scripts/repsol-30td.fragment.txt':'86b39fe2328cd4b92d0fbbd1c9c9f5572f34fcd2',
 'tests/repsol-30td.test.cjs':'7c72f0256e20bfd769e6c34d7253ff26fa19b9d2'
}
def blob_sha(data):
 return hashlib.sha1(b'blob '+str(len(data)).encode()+bytes([0])+data).hexdigest()
for name,sha in expected.items():
 data=(root/name).read_bytes()
 if blob_sha(data)!=sha: raise RuntimeError('Source changed: '+name)

def replace_once(text,old,new):
 if text.count(old)!=1: raise RuntimeError('Ambiguous patch anchor: '+old[:100])
 return text.replace(old,new,1)

s=(root/'repsol-parser.js').read_text(encoding='utf-8')
s=replace_once(s,"const REVISION='repsol-2026.12.09.2';","const REVISION='repsol-2026.12.22.1';")
s=replace_once(s,"    if(/FACTURACI", "    if(tariffOf(text)==='3.0TD'&&/RESUMEN\\s+FACTURA/i.test(text)&&/DETALLE\\s+FACTURA/i.test(text)&&/DATOS\\s+DEL\\s+CLIENTE\\s+Y\\s+DEL\\s+PUNTO\\s+DE\\s+SUMINISTRO/i.test(text))return'legacy-30td';\n    if(/FACTURACI")
fn=(root/'scripts/repsol-30td.fragment.txt').read_text()
fn=re.sub(r'\\u([0-9a-fA-F]{4})',lambda m:chr(int(m[1],16)),fn)
s=replace_once(s,'  function parse(d,file,options={}){',fn+'  function parse(d,file,options={}){')
a="    const mode=variant({text}),identity=parseIdentity(pages,mode),meta=parseContractMeta(pages,mode),period=parsePeriod(text),fin=mode==='legacy'?parseLegacyFinancials(pages):parseModernFinancials(pages);\n    const consumption=parseConsumption(pages,mode,fin.kwh),powerDetail=parsePower(pages,mode,fin.power,meta.tariff),contracted=parseContracted(pages,mode,powerDetail.contracted),maximeters=parseMaximeters(pages);\n    const periods=applyEnergyRate(consumption.periods,fin.rate);"
b="""    const mode=variant({text}),identityMode=mode==='legacy-30td'?'legacy':mode;
    const identity=parseIdentity(pages,identityMode),meta=parseContractMeta(pages,identityMode),period=parsePeriod(text);
    const six=mode==='legacy-30td'?parseLegacy30(pages,period):null;
    const fin=six?six.fin:mode==='legacy'?parseLegacyFinancials(pages):parseModernFinancials(pages);
    const consumption=six?six.consumption:parseConsumption(pages,mode,fin.kwh),powerDetail=six?six.powerDetail:parsePower(pages,mode,fin.power,meta.tariff);
    const contracted=six?six.contracted:parseContracted(pages,mode,powerDetail.contracted),maximeters=six?six.maximeters:parseMaximeters(pages);
    const periods=six?six.periods:applyEnergyRate(consumption.periods,fin.rate);"""
s=replace_once(s,a,b)
s=replace_once(s,'const energyCostReliable=fin.energy!=null&&','const energyCostReliable=six?six.energyReliable:fin.energy!=null&&')
s=replace_once(s,'(fin.power||0)+(fin.energy||0)+(fin.other||0)', '(fin.power||0)+(fin.energy||0)+(fin.excess||0)+(fin.other||0)')
s=replace_once(s,'    const missing=[];', "    const missing=six?[...six.issues]:[];\n    if(mode==='unknown')missing.push('formato Repsol no soportado');")
s=replace_once(s,"missing.push('consumo P1-P3 no cuadra con el total')","missing.push(six?'consumo P1-P6 no cuadra con el detalle':'consumo P1-P3 no cuadra con el total')")
s=replace_once(s,'if(mxKeys.length){','if(mxKeys.length&&(!six||maximeters._source===\'annual_max_demand\')){')
s=replace_once(s,'power:fin.power,excess:0,reactive:0','power:fin.power,excess:six?fin.excess:0,reactive:0')
s=replace_once(s,"energyPricingMode:fin.rate!=null?'single_rate':'source_total'", "energyPricingMode:six?'per_period':fin.rate!=null?'single_rate':'source_total'")
s=replace_once(s,'economicBalance:balanced}\n', "economicBalance:balanced,...(six?{excess:six.excessDetail.reliable,sourceComplete:six.issues.length===0}:{})},\n      ...(six?{energyDetail:six.energyDetail,excessDetail:six.excessDetail,reactivePeriods:six.reactivePeriods,reactiveUnit:'kVArh',issues:six.issues}: {})\n")
if hashlib.sha256(s.encode()).hexdigest()!='45d755290698e394cc1ed36a54e8ee38a80e04bbc455f0346a62f1a35a5fcbc7':
 raise RuntimeError('Parser differs from locally validated implementation')
outputs={'repsol-parser.js':s}

history=(root/'xtra-history.js').read_text(encoding='utf-8')
start=history.index('function extractRepsol(d,file){')
end=history.index('function extractNaturgy(',start)
block=history[start:end]
block=replace_once(block,"source:'REPSOL \u00b7 m\u00e1xima demandada anual'","source:mx._source==='billing_period_registered_power'?'REPSOL \u00b7 potencia registrada del periodo':'REPSOL \u00b7 m\u00e1xima demandada anual'")
block=replace_once(block,'const capacitiveMeasurements=row.capacitivePeriods||{};',
 'const excessPeriods=(row.excessDetail?.entries||[]).map(entry=>({period:Number(entry.period),excess_kw:Number(entry.excessKw),unit_price:Number(entry.price)*Number(entry.days),unit_price_eur_kw_day:Number(entry.price),days:Number(entry.days),amount_eur:Number(entry.amount)}));\nconst capacitiveMeasurements=row.capacitivePeriods||{};')
block=replace_once(block,'maximeterRows,excessPeriods:[],reactivePeriods:[],taxLines','maximeterRows,excessPeriods,reactivePeriods,taxLines')
block=replace_once(block,'completeness,assessment};',"completeness,assessment,...(row.sourceVariant==='legacy-30td'?{parserVersion:row.parserRevision}: {})};")
outputs['xtra-history.js']=history[:start]+block+history[end:]

def cache_token(text,filename,content):
 pattern='('+re.escape(filename)+r'\?v=)[^\s\"\'<>]+'
 result,count=re.subn(pattern,lambda m:m[1]+blob_sha(content.encode())[:12],text)
 if count!=1: raise RuntimeError('Ambiguous cache reference: '+filename)
 return result
bootstrap=(root/'auth-bootstrap.js').read_text(encoding='utf-8')
outputs['auth-bootstrap.js']=cache_token(bootstrap,'xtra-history.js',outputs['xtra-history.js'])
html=(root/'index.html').read_text(encoding='utf-8')
for filename in ['repsol-parser.js','auth-bootstrap.js']:
 html=cache_token(html,filename,outputs[filename])
outputs['index.html']=html
workflow=(root/'.github/workflows/parser-regression.yml').read_text(encoding='utf-8')
outputs['.github/workflows/parser-regression.yml']=replace_once(workflow,'tests/repsol-parser.test.cjs ','tests/repsol-parser.test.cjs tests/repsol-30td.test.cjs ')
for name,content in outputs.items():
 (root/name).write_text(content,encoding='utf-8')
 print(name,hashlib.sha256(content.encode()).hexdigest())
