// Two locks. seal(): anyone can lock a report with the public key here; only the holder of the
// private key, which is never in this repository, can open it. lockBox(): a value only a holder of
// the same secret can read or change.
import {
  constants, createCipheriv, createDecipheriv, createPublicKey, hkdfSync, privateDecrypt, publicEncrypt, randomBytes,
} from 'node:crypto';

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };

function encrypt(key, text) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64') };
}

function decrypt(key, box) {
  const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'), { authTagLength: 16 });
  cipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([cipher.update(Buffer.from(box.body, 'base64')), cipher.final()]).toString('utf8');
}

// Encryption keeps the length, and a longer report says more was found: spaces fill it to a round size.
const ROUND = 8 * 1024 * 1024;
export function seal(publicPem, report) {
  const text = report + ' '.repeat(ROUND - (Buffer.byteLength(report) % ROUND));
  const key = randomBytes(32);
  const wrapped = publicEncrypt({ key: createPublicKey(publicPem), ...OAEP }, key).toString('base64');
  return JSON.stringify({ v: 1, key: wrapped, ...encrypt(key, text) });
}

export function unseal(privatePem, sealed) {
  const box = JSON.parse(sealed);
  return decrypt(privateDecrypt({ key: privatePem, ...OAEP }, Buffer.from(box.key, 'base64')), box).trimEnd();
}

export function lockBox(secret) {
  const key = Buffer.from(hkdfSync('sha256', secret, 'claude.prop', 'deep-review count v1', 32));
  return {
    lock: (value) => JSON.stringify(encrypt(key, JSON.stringify(value))),
    open: (text) => JSON.parse(decrypt(key, JSON.parse(text))),
  };
}
