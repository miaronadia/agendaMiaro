/**
 * Chiffrement authentifié côté client basé sur l'API standard Web Crypto
 * (aucune dépendance tierce non auditée) :
 * - Sauvegardes ZIP : PBKDF2-SHA256 (250 000 itérations, sel aléatoire 128 bits)
 *   + AES-256-GCM (IV aléatoire 96 bits + tag d'intégrité 128 bits).
 * - Code PIN : PBKDF2-SHA256 (150 000 itérations, sel aléatoire 128 bits),
 *   jamais stocké en clair.
 */

const MAGIC_HEADER = new Uint8Array([0x41, 0x4d, 0x45, 0x4e, 0x43, 0x31]); // "AMENC1"
const HEADER_LEN = MAGIC_HEADER.length; // 6
const ITERATIONS_LEN = 4; // uint32 big-endian
const SALT_LEN = 16;
const IV_LEN = 12;
const MIN_ENCRYPTED_LEN = HEADER_LEN + ITERATIONS_LEN + SALT_LEN + IV_LEN + 16;

export const DEFAULT_BACKUP_KDF_ITERATIONS = 250_000;
export const DEFAULT_PIN_KDF_ITERATIONS = 150_000;

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Le chiffrement Web Crypto n’est pas disponible sur cet appareil.');
  }
  return c.subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Format hexadécimal invalide.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(password)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export function isEncryptedBackupBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < HEADER_LEN) return false;
  for (let i = 0; i < HEADER_LEN; i++) {
    if (bytes[i] !== MAGIC_HEADER[i]) return false;
  }
  return true;
}

export async function encryptBackupBytes(
  plainBytes: Uint8Array,
  password: string,
  iterations = DEFAULT_BACKUP_KDF_ITERATIONS,
): Promise<Uint8Array> {
  if (!password || password.length < 4) {
    throw new Error('Choisis un mot de passe d’au moins 4 caractères (8+ recommandé).');
  }
  const subtle = getSubtle();
  const salt = getRandomBytes(SALT_LEN);
  const iv = getRandomBytes(IV_LEN);
  const key = await deriveAesKey(password, salt, iterations, ['encrypt']);

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plainBytes),
  );
  const cipherBytes = new Uint8Array(cipherBuf);

  const out = new Uint8Array(HEADER_LEN + ITERATIONS_LEN + SALT_LEN + IV_LEN + cipherBytes.byteLength);
  let offset = 0;
  out.set(MAGIC_HEADER, offset);
  offset += HEADER_LEN;

  const view = new DataView(out.buffer);
  view.setUint32(offset, iterations, false);
  offset += ITERATIONS_LEN;

  out.set(salt, offset);
  offset += SALT_LEN;

  out.set(iv, offset);
  offset += IV_LEN;

  out.set(cipherBytes, offset);
  return out;
}

export async function decryptBackupBytes(
  encryptedBytes: Uint8Array,
  password: string,
): Promise<Uint8Array> {
  if (!isEncryptedBackupBytes(encryptedBytes) || encryptedBytes.byteLength < MIN_ENCRYPTED_LEN) {
    throw new Error('Fichier chiffré invalide ou corrompu.');
  }
  if (!password) {
    throw new Error('Le mot de passe est obligatoire pour ouvrir cette sauvegarde chiffrée.');
  }

  const view = new DataView(
    encryptedBytes.buffer,
    encryptedBytes.byteOffset,
    encryptedBytes.byteLength,
  );
  let offset = HEADER_LEN;
  const iterations = view.getUint32(offset, false);
  offset += ITERATIONS_LEN;

  if (iterations < 10_000 || iterations > 2_000_000) {
    throw new Error('Paramètres de chiffrement non reconnus.');
  }

  const salt = encryptedBytes.slice(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = encryptedBytes.slice(offset, offset + IV_LEN);
  offset += IV_LEN;
  const cipherBytes = encryptedBytes.slice(offset);

  const subtle = getSubtle();
  const key = await deriveAesKey(password, salt, iterations, ['decrypt']);

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes),
    );
    return new Uint8Array(plainBuf);
  } catch {
    throw new Error('Mot de passe incorrect ou archive chiffrée modifiée/corrompue.');
  }
}

export function getPasswordStrengthHint(password: string): {
  label: string;
  score: 0 | 1 | 2 | 3;
} {
  if (!password) return { label: 'Saisis un mot de passe', score: 0 };
  if (password.length < 6) return { label: 'Court (8+ caractères recommandé)', score: 1 };
  let variety = 0;
  if (/[a-z]/.test(password)) variety += 1;
  if (/[A-Z]/.test(password)) variety += 1;
  if (/\d/.test(password)) variety += 1;
  if (/[^a-zA-Z0-9]/.test(password)) variety += 1;
  if (password.length >= 12 && variety >= 2) return { label: 'Fort', score: 3 };
  if (password.length >= 8 && variety >= 2) return { label: 'Correct', score: 2 };
  return { label: 'Moyen (ajoute chiffres ou symboles)', score: 1 };
}

export function validatePinFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin.trim());
}

export async function hashPin(
  pin: string,
  existingSaltHex?: string,
  iterations = DEFAULT_PIN_KDF_ITERATIONS,
): Promise<{ hashHex: string; saltHex: string; iterations: number }> {
  const clean = pin.trim();
  if (!validatePinFormat(clean)) {
    throw new Error('Le code PIN doit contenir entre 4 et 8 chiffres.');
  }
  const subtle = getSubtle();
  const salt = existingSaltHex ? hexToBytes(existingSaltHex) : getRandomBytes(SALT_LEN);
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(clean)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return {
    hashHex: bytesToHex(new Uint8Array(bits)),
    saltHex: bytesToHex(salt),
    iterations,
  };
}

export async function verifyPin(
  pin: string,
  saltHex: string,
  expectedHashHex: string,
  iterations = DEFAULT_PIN_KDF_ITERATIONS,
): Promise<boolean> {
  if (!validatePinFormat(pin) || !saltHex || !expectedHashHex) return false;
  try {
    const { hashHex } = await hashPin(pin, saltHex, iterations);
    return timingSafeEqualHex(hashHex, expectedHashHex);
  } catch {
    return false;
  }
}
