// Portable encrypted backup core. No browser APIs, Supabase SDK or user data.
import { randomBytes, scryptSync, createCipheriv, createDecipheriv, createHash } from 'node:crypto';

const MAGIC=Buffer.from('BTINV001');
export const FORMAT_VERSION=1;
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export const newSalt=()=>randomBytes(16);
export function deriveKey(passphrase,salt){
  if(typeof passphrase!=='string'||passphrase.length<16)
    throw Error('A long backup passphrase is required (16+ characters)');
  if(!Buffer.isBuffer(salt)||salt.length!==16)throw Error('Invalid archive salt');
  return scryptSync(passphrase,salt,32,{N:16384,r:8,p:1,maxmem:64*1024*1024});
}
export function encryptBytes(input,key,associatedName){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(associatedName,'utf8'));
  const encrypted=Buffer.concat([cipher.update(input),cipher.final()]);
  return Buffer.concat([MAGIC,iv,cipher.getAuthTag(),encrypted]);
}
export function decryptBytes(blob,key,associatedName){
  if(blob.length<36||!blob.subarray(0,8).equals(MAGIC))
    throw Error('Not a supported BT encrypted backup file');
  const decipher=createDecipheriv('aes-256-gcm',key,blob.subarray(8,20));
  decipher.setAAD(Buffer.from(associatedName,'utf8'));
  decipher.setAuthTag(blob.subarray(20,36));
  return Buffer.concat([decipher.update(blob.subarray(36)),decipher.final()]);
}
export function objectToken(path){
  if(typeof path!=='string'||!(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{64}\.pdf$/.test(path)))
    throw Error('Invalid private invoice Storage path');
  return sha256(Buffer.from(path,'utf8'));
}
