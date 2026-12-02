import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {encryptBytes,decryptBytes,deriveKey,newSalt,objectToken} from '../scripts/private-invoice-backup-crypto.mjs';
const binary=Buffer.from('%PDF-1.4\n% synthetic-only backup fixture\n');
const sha=createHash('sha256').update(binary).digest('hex');
const objectPath='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/'+sha+'.pdf';
const fakeKey='synthetic_service_role_key_that_is_not_a_credential';
const passphrase='Synthetic backup passphrase used only in CI 2026';
function runCli(mode,target,env){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['scripts/private-invoice-backup.mjs',mode,target],{
      cwd:resolvePath,env:{...process.env,...env},stdio:['ignore','pipe','pipe']
    });
    let out='',err='';
    child.stdout.on('data',d=>out+=d);
    child.stderr.on('data',d=>err+=d);
    child.on('error',reject);
    child.on('close',code=>resolve({code,out,err}));
  });
}
const resolvePath=resolve('.');
test('AES-GCM archive rejects tampering and swapped object identities',()=>{
  const key=deriveKey(passphrase,newSalt());
  const encrypted=encryptBytes(binary,key,'owner-A');
  assert.deepEqual(decryptBytes(encrypted,key,'owner-A'),binary);
  assert.throws(()=>decryptBytes(encrypted,key,'owner-B'));
  const modified=Buffer.from(encrypted);
  modified[modified.length-1]^=1;
  assert.throws(()=>decryptBytes(modified,key,'owner-A'));
  assert.throws(()=>deriveKey('short',newSalt()));
  assert.match(objectToken(objectPath),/^[a-f0-9]{64}$/);
});
test('encrypted backup HTTP export and offline recovery check use only synthetic data',async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),'bt-archive-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=join(dir,'encrypted-only');
  const registrations=[];
  const server=createServer(async(req,res)=>{
    if(req.headers.authorization!=='Bearer '+fakeKey||req.headers.apikey!==fakeKey){
      res.writeHead(401).end();return;
    }
    if(req.method==='POST' && req.url==='/rest/v1/rpc/admin_register_verified_invoice_backup_v1'){
      const chunks=[];
      for await (const chunk of req)chunks.push(chunk);
      const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.match(payload.p_archive_sha256,/^[a-f0-9]{64}$/);
      assert.equal(payload.p_documents.length,1);
      const doc=payload.p_documents[0];
      assert.equal(doc.object_path,objectPath);
      assert.equal(doc.sha256,sha);
      assert.equal(doc.size_bytes,binary.length);
      assert.ok(!JSON.stringify(payload).includes('synthetic-name.pdf'),'No plaintext customer name transmitted');
      registrations.push(payload);
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify({ok:true,registered:payload.p_documents.length}));
      return;
    }
    if(req.url.startsWith('/rest/v1/invoice_documents')){
      res.setHeader('content-type','application/json');
      res.end(JSON.stringify([{invoice_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        client_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',object_path:objectPath,
        sha256:sha,size_bytes:binary.length,original_filename:'synthetic-name.pdf',
        created_at:'2026-10-10T00:00:00Z'}]));
      return;
    }
    if(req.url.startsWith('/storage/v1/object/authenticated/invoice-originals/')){
      res.setHeader('content-type','application/pdf');res.end(binary);return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  const env={SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:fakeKey,
    BT_INVOICE_BACKUP_PASSPHRASE:passphrase};
  const exportResult=await runCli('backup',output,env);
  assert.equal(exportResult.code,0,exportResult.err);
  assert.match(exportResult.out,/1 PDF/);
  const files=await readdir(output);
  assert.equal(files.length,3);
  assert.ok(files.includes('manifest.btenc'));
  assert.ok(files.includes('info.json'));
  assert.ok(files.some(n=>n.endsWith('.btenc')&&n!=='manifest.btenc'));
  const encryptedFile=await readFile(join(output,objectToken(objectPath)+'.btenc'));
  assert.ok(!encryptedFile.includes(binary),'Plaintext PDF must never be present on disk');
  const metadata=await readFile(join(output,'info.json'),'utf8');
  assert.ok(!metadata.includes('synthetic-name.pdf'),'Manifest names must be encrypted');
  const offline=await runCli('verify',output,{BT_INVOICE_BACKUP_PASSPHRASE:passphrase});
  assert.equal(offline.code,0,offline.err);
  assert.match(offline.out,/1 PDFs/);
  const proof=await runCli('register',output,env);
  assert.equal(proof.code,0,proof.err);
  assert.match(proof.out,/proof registered: 1 PDF originals/);
  assert.equal(registrations.length,1,'Verified encrypted backup must register a receipt');
  const sameArchive=registrations[0].p_archive_sha256;
  assert.equal(sameArchive,createHash('sha256').update(await readFile(join(output,'manifest.btenc'))).digest('hex'));

  const invalid=await runCli('verify',output,{BT_INVOICE_BACKUP_PASSPHRASE:'Wrong synthetic passphrase of sufficient length'});
  assert.notEqual(invalid.code,0);
  const tampered=Buffer.from(encryptedFile);
  tampered[tampered.length-1]^=1;
  await writeFile(join(output,objectToken(objectPath)+'.btenc'),tampered);
  const broken=await runCli('verify',output,{BT_INVOICE_BACKUP_PASSPHRASE:passphrase});
  assert.notEqual(broken.code,0,'Modified encrypted PDF must fail integrity verification');
});
