#!/usr/bin/env node
// Run only on an authorized, encrypted workstation. Never in a public CI job.
// No source PDFs or backup passphrases are written to GitHub or stdout.
import { readFile,writeFile,mkdir,readdir,stat } from 'node:fs/promises';
import { resolve,isAbsolute,join } from 'node:path';
import { newSalt,deriveKey,encryptBytes,decryptBytes,objectToken,sha256,FORMAT_VERSION } from './private-invoice-backup-crypto.mjs';
import { Buffer } from 'node:buffer';

process.umask(0o077);
const BUCKET='invoice-originals';
const PASS=process.env.BT_INVOICE_BACKUP_PASSPHRASE;
const mode=process.argv[2], target=process.argv[3];
if(!['backup','verify','register'].includes(mode)||!target||!isAbsolute(target)){
  throw Error('Usage: node scripts/private-invoice-backup.mjs backup|verify|register /absolute/secure/path');
}
const dir=resolve(target);
const HEADERS=(secret)=>({apikey:secret,Authorization:'Bearer '+secret});
const fileName=entry=>objectToken(entry.object_path)+'.btenc';
function getKey(salt){
  return deriveKey(PASS,Buffer.from(salt,'hex'));
}
function assertLocalUrl(url){
  if(!url)throw Error('Missing SUPABASE_URL');
  const u=new URL(url);
  const local=['localhost','127.0.0.1'].includes(u.hostname);
  if(u.protocol!=='https:'&&!local)
    throw Error('Backup requires HTTPS (except localhost)');
  return u.origin;
}
async function request(url,secret){
  const res=await fetch(url,{headers:HEADERS(secret),redirect:'error'});
  if(!res.ok)throw Error('Supabase API request failed with HTTP '+res.status);
  return res;
}
async function backup(){
  const url=assertLocalUrl(process.env.SUPABASE_URL);
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret||secret.length<32)throw Error('Missing service-role credentials (never put these in the frontend)');
  const salt=newSalt();
  const key=getKey(salt.toString('hex'));
  // An existing directory is never overwritten, even if it looks empty.
  await mkdir(dir,{recursive:false,mode:0o700});
  const entries=[];
  for(let offset=0;;offset+=500){
    const select='invoice_id,client_id,sha256,object_path,original_filename,size_bytes,created_at';
    const endpoint=url+'/rest/v1/invoice_documents?select='+encodeURIComponent(select)+
      '&order=created_at.asc,id.asc&limit=500&offset='+offset;
    const metadata=await (await request(endpoint,secret)).json();
    if(!Array.isArray(metadata))throw Error('Invalid invoice metadata response');
    for(const entry of metadata){
      const token=objectToken(entry.object_path);
      const encoded=entry.object_path.split('/').map(encodeURIComponent).join('/');
      const bytes=Buffer.from(await (await request(
        url+'/storage/v1/object/authenticated/'+BUCKET+'/'+encoded,secret
      )).arrayBuffer());
      if(bytes.length!==entry.size_bytes||sha256(bytes)!==entry.sha256){
        throw Error('Backup aborted: stored PDF does not match signed invoice metadata');
      }
      await writeFile(join(dir,token+'.btenc'),encryptBytes(bytes,key,token),{
        flag:'wx',mode:0o600
      });
      entries.push(entry);
    }
    if(metadata.length<500)break;
  }
  const manifest={format:FORMAT_VERSION,bucket:BUCKET,source:url,
    created_at:new Date().toISOString(),documents:entries};
  await writeFile(join(dir,'manifest.btenc'),
    encryptBytes(Buffer.from(JSON.stringify(manifest)),key,'manifest'),{flag:'wx',mode:0o600});
  await writeFile(join(dir,'info.json'),JSON.stringify({
    format:FORMAT_VERSION,algorithm:'aes-256-gcm',kdf:'scrypt',
    salt:salt.toString('hex'),file_count:entries.length
  }),{flag:'wx',mode:0o600});
  process.stdout.write('Encrypted backup completed: '+entries.length+' PDF documents.\n');
}
async function verify(){
  const info=JSON.parse(await readFile(join(dir,'info.json'),'utf8'));
  if(info.format!==FORMAT_VERSION||info.algorithm!=='aes-256-gcm'||info.kdf!=='scrypt')
    throw Error('Unknown encrypted backup format');
  const key=getKey(info.salt);
  const data=decryptBytes(await readFile(join(dir,'manifest.btenc')),key,'manifest');
  const manifest=JSON.parse(data.toString('utf8'));
  if(manifest.format!==FORMAT_VERSION||manifest.bucket!==BUCKET||
      !Array.isArray(manifest.documents)||manifest.documents.length!==info.file_count){
    throw Error('Encrypted manifest is inconsistent');
  }
  const seen=new Set();
  for(const entry of manifest.documents){
    const token=objectToken(entry.object_path);
    if(seen.has(token))throw Error('Duplicate object token in encrypted backup');
    seen.add(token);
    const bytes=decryptBytes(await readFile(join(dir,fileName(entry))),key,token);
    if(bytes.length!==entry.size_bytes||sha256(bytes)!==entry.sha256){
      throw Error('Encrypted backup content failed SHA-256 integrity verification');
    }
  }
  const actual=(await readdir(dir)).filter(n=>n.endsWith('.btenc')&&n!=='manifest.btenc');
  if(actual.length!==seen.size)throw Error('Backup contains missing or unexpected encrypted objects');
  const directory=await stat(dir);
  if(!directory.isDirectory())throw Error('Not a backup directory');
  if(mode==='verify') process.stdout.write('Encrypted backup verified and restorable in memory: '+seen.size+' PDFs.\n');
  return manifest;
}
// Register only externally encrypted and VERIFIED originals as removable.
// This is an administrative local-machine operation, not a browser or CI
// operation against real clients. No PDF bytes or customer filenames leave
// the backup workstation in this request, only hashes/paths already stored
// in the same Supabase project.
async function register(){
  const manifest=await verify(); // full AES-GCM and SHA-256 verification first
  const url=assertLocalUrl(process.env.SUPABASE_URL);
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret||secret.length<32)throw Error('Missing privileged service credentials');
  if(manifest.source!==url)throw Error('Backup belongs to a different source Supabase project');
  if(manifest.documents.length===0) {
    process.stdout.write('No archived PDFs to register as protected.\n');
    return;
  }
  const archiveHash=sha256(await readFile(join(dir,'manifest.btenc')));
  let registered=0;
  for(let offset=0;offset<manifest.documents.length;offset+=200){
    const documents=manifest.documents.slice(offset,offset+200)
      .map(d=>({object_path:d.object_path,sha256:d.sha256,size_bytes:d.size_bytes}));
    const response=await fetch(url+'/rest/v1/rpc/admin_register_verified_invoice_backup_v1',{
      method:'POST',headers:{...HEADERS(secret),'Content-Type':'application/json'},
      redirect:'error',body:JSON.stringify({
        p_archive_sha256:archiveHash,p_documents:documents
      })
    });
    if(!response.ok)throw Error('Backup proof registration failed with HTTP '+response.status);
    const result=await response.json();
    if(result?.ok!==true||result.registered!==documents.length)
      throw Error('Backup proof registration not confirmed');
    registered+=result.registered;
  }
  process.stdout.write('Encrypted backup proof registered: '+registered+' PDF originals.\n');
}

(mode==='backup'?backup():mode==='register'?register():verify()).catch(e=>{
  console.error('Private invoice backup did not complete:',e.message);
  process.exitCode=1;
});
