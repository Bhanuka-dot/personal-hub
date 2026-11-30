/* Vault encryption. Web Crypto only (Safari 15 OK, needs https or localhost).
   - One random 256-bit data key (DEK) encrypts every vault record and file with AES-GCM.
   - The DEK is stored wrapped twice: by a key from the 6-digit PIN and by a key from the recovery code
     (both PBKDF2-SHA256, random salt, iterations calibrated per device).
   - A wrong PIN = AES-GCM authentication failure. No PIN hash is stored.
   - Binary values are stored as base64 strings so backups stay plain JSON. */
const subtle = window.crypto && window.crypto.subtle;
const te = new TextEncoder(), td = new TextDecoder();

export const cryptoOk = () => !!(subtle && window.isSecureContext !== false);
export const rand = n => window.crypto.getRandomValues(new Uint8Array(n));

export function b64(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

async function kdf(secret, salt, iter) {
  const base = await subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, bytes) {
  const iv = rand(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return { iv: b64(iv), ct: b64(ct) };
}
async function open(key, box) {
  return subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
}
const importDek = raw => subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

/* ~700 ms on this device, clamped so a vault made on a fast Mac still opens on an iPhone 7 */
export async function calibrate() {
  const t0 = performance.now();
  await kdf('000000', rand(16), 50000);
  const dt = Math.max(1, performance.now() - t0);
  return Math.min(600000, Math.max(150000, Math.round(50000 * 700 / dt / 1000) * 1000));
}

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
export function newRecoveryCode() {
  const r = rand(20); let s = '';
  for (let i = 0; i < 20; i++) { s += ALPHA[r[i] % ALPHA.length]; if (i % 5 === 4 && i < 19) s += '-'; }
  return s;
}
export const normRecovery = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* returns { meta (to store), dek (CryptoKey), recovery (show once) } */
export async function createVault(pin, iterOverride) {
  const iter = iterOverride || await calibrate();
  const raw = rand(32), salt = rand(16), recSalt = rand(16), recovery = newRecoveryCode();
  const pinWrap = await seal(await kdf(pin, salt, iter), raw);
  const recWrap = await seal(await kdf(normRecovery(recovery), recSalt, iter), raw);
  const dek = await importDek(raw);
  raw.fill(0);
  const recEnc = await seal(dek, te.encode(recovery));
  const keyId = b64(rand(9));
  return { meta: { v: 1, keyId, iter, salt: b64(salt), recSalt: b64(recSalt), pinWrap, recWrap, recEnc }, dek, recovery };
}

async function rawWith(meta, secret, which) {
  const key = await kdf(secret, unb64(which === 'pin' ? meta.salt : meta.recSalt), meta.iter);
  try { return new Uint8Array(await open(key, which === 'pin' ? meta.pinWrap : meta.recWrap)); } catch (e) { return null; }
}
export async function unlockPin(meta, pin) {
  const raw = await rawWith(meta, pin, 'pin'); if (!raw) return null;
  const k = await importDek(raw); raw.fill(0); return k;
}
/* new PIN from old PIN or from the recovery code; returns {meta, dek} or null */
export async function rewrapPin(meta, secret, which, newPin) {
  const raw = await rawWith(meta, which === 'pin' ? secret : normRecovery(secret), which); if (!raw) return null;
  const salt = rand(16);
  const pinWrap = await seal(await kdf(newPin, salt, meta.iter), raw);
  const dek = await importDek(raw); raw.fill(0);
  return { meta: Object.assign({}, meta, { salt: b64(salt), pinWrap }), dek };
}
export async function readRecovery(meta, dek) { return td.decode(await open(dek, meta.recEnc)); }

export const encJson = async (dek, obj) => seal(dek, te.encode(JSON.stringify(obj)));
export const decJson = async (dek, box) => JSON.parse(td.decode(await open(dek, box)));
export const encBytes = (dek, buf) => seal(dek, buf);
export const decBytes = (dek, box) => open(dek, box);
