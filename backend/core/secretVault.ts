import crypto from 'node:crypto';

/**
 * Server-side AES-256-GCM secret vault for encrypting connection passwords and URIs at rest.
 * Reads its key from CONNECTION_SECRET_KEY or JWT_SECRET; falls back to an ephemeral
 * in-memory 256-bit key in local dev (never hardcoded, never exposed to browsers).
 */

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function deriveKey(): Buffer {
  const raw = (process.env.CONNECTION_SECRET_KEY || process.env.JWT_SECRET || '').trim();
  if (!raw) return EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecret(plaintext: string): string {
  const value = String(plaintext ?? '');
  if (!value) return '';
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(envelope: string | undefined | null): string {
  if (!envelope) return '';
  const parts = String(envelope).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret envelope format.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveKey();
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
