'use strict';
// One-shot transport of exact locally tested edits. Removed by its own scoped workflow.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const hash=s=>{const b=Buffer.from(s);return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const expected={
 'auth.js':['329983e6162ec77f16edcad392997abcdb14b96a','4816f9c6699da9763593944dc0e6f0e608e8bd55'],
 'index.html':['df52f83aa742428cbeda4185e5329dc978c53709','573dbcb6790ec4190b17ee72c32d455d56ed0adf'],
 'supabase/functions/admin-data-lifecycle/index.ts':['53a2952838769586b82252a91125f0967849b73c','397505099bc208ba9a974dc3d90c610b907438cb'],
};
const source={};for(const [f,[before]] of Object.entries(expected)){source[f]=fs.readFileSync(f,'utf8');assert.equal(hash(source[f]),before,f+' changed before patch');}
let s=source['auth.js'];
s=s.replace("let lastAccessKey='';", "let lastAccessKey='';\nconst clientApproval = window.IBTClientAccessApproval?.create({\n  invoke: body => supabase.functions.invoke('admin-data-lifecycle', {body}),\n  profile: () => currentProfile,\n});");
s=s.replace('  lastAccessKey=accessKey;', '  lastAccessKey=accessKey;\n  clientApproval?.reset();');
const start=s.indexOf("    const {data,error}=await supabase.functions.invoke('admin-data-lifecycle'",s.indexOf("body.querySelectorAll('.user-client-assign')"));
const end=s.indexOf('    await renderUsers();',start);assert(start>=0&&end>start);
s=s.slice(0,start)+`    if(!clientApproval){alert('No se pudo cargar el control de aprobaciones. Recarga la aplicaci\\u00f3n.');e.target.disabled=false;return;}
    const result=await clientApproval.approve(userId,clientId);
    if(result.stale||result.busy)return;
    if(!result.ok)alert(result.message);
`+s.slice(end);
s=s.replace("  if(!body||currentProfile?.role!=='admin')return;", "  if(!body||currentProfile?.role!=='admin'||currentProfile.active!==true)return;\n  const accessKey=lastAccessKey, actorId=currentProfile.id;");
s=s.replace('  if(pErr||lErr||cErr){', "  if(accessKey!==lastAccessKey||currentProfile?.id!==actorId||currentProfile?.role!=='admin'||currentProfile.active!==true)return;\n  if(pErr||lErr||cErr){");
source['auth.js']=s;
s=source['supabase/functions/admin-data-lifecycle/index.ts'];
s=s.replace('import "jsr:@supabase/functions-js/edge-runtime.d.ts";', 'import "jsr:@supabase/functions-js/edge-runtime.d.ts";\nimport { runClientAccessApproval } from "./approval.ts";');
s=s.replace('callerProfile.active === false','callerProfile.active !== true');
const a=s.indexOf('      const { data: target, error: targetError }',s.indexOf('if (action === "approve_user")'));
const b=s.indexOf('\n    if (action === "update_holder")',a);assert(a>=0&&b>a);
s=s.slice(0,a)+`      // Older deployed clients lack a request ID; keep rollout compatible.
      // New clients retain it across retries, including a lost HTTP response.
      const requestId = body?.request_id ?? crypto.randomUUID();
      if (!validUuid(requestId)) return json({ error: "invalid_request_id" }, 400);
      const result = await runClientAccessApproval({
        rpc: async (name, args) => await userClient.rpc(name, args),
        confirmEmail: async (userId) => {
          const { error } = await admin.auth.admin.updateUserById(userId, { email_confirm: true });
          if (error) throw error;
        },
      }, requestId, id, clientId);
      return json(result.body, result.status);
    }
`+s.slice(b);
source['supabase/functions/admin-data-lifecycle/index.ts']=s;
s=source['index.html'];
const helperHash=hash(fs.readFileSync('client-access-approval.js','utf8')).slice(0,12);
s=s.replace('<script type="module" src="auth.js?', '<script src="client-access-approval.js?v='+helperHash+'"></script><script type="module" src="auth.js?');
s=s.replace(/auth\.js\?v=[^"\s]+/g,'auth.js?v='+hash(source['auth.js']).slice(0,12));
source['index.html']=s;
for(const [f,text] of Object.entries(source)){assert.equal(hash(text),expected[f][1],f+' output differs from local review');fs.writeFileSync(f,text);}
console.log('Three source edits match the locally tested Git blob hashes.');
