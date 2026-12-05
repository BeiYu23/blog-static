/**
 * Browser-side decryption.
 *
 * The parameters a decryption needs — algorithm, iteration count, salt, IV — arrive with the
 * ciphertext (see `rehype-encrypted-post.ts`), so this module never assumes a default that a past
 * build happened to use. `data-alg` is what selects the routine; an unknown value is reported rather
 * than guessed at, because a wrong guess shows the reader "wrong password" for a correct one.
 *
 * Security limitations, unchanged by the above: the ciphertext and salt are public, so password
 * strength is the only thing standing between a reader and the plaintext; PBKDF2 raises the cost of
 * an offline attack but cannot substitute for a strong key.
 */

import { PBKDF2_ITERATIONS } from './constants';

/** Algorithm ids understood by this client. Keep in step with the build-side writer. */
export const ALG_PBKDF2_AES_GCM = 'PBKDF2-SHA256/AES-256-GCM';

export interface DecryptParams {
  alg: string;
  iterations: number;
  cipher: string;
  iv: string;
  salt: string;
}

/** Convert Uint8Array to a fresh ArrayBuffer (fixes TS strict typing with crypto.subtle) */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(password: string, salt: ArrayBuffer, iterations: number): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
}

/**
 * Read the decryption parameters off a container element.
 *
 * `iterations` falls back to the shared constant when the attribute is absent, which is what a
 * container produced by an older build will look like.
 */
export function readParams(dataset: DOMStringMap): DecryptParams | null {
  const { alg, cipher, iv, salt } = dataset;
  if (!cipher || !iv || !salt) return null;

  const parsed = Number.parseInt(dataset.iter ?? '', 10);
  return {
    alg: alg || ALG_PBKDF2_AES_GCM,
    iterations: Number.isFinite(parsed) && parsed > 0 ? parsed : PBKDF2_ITERATIONS,
    cipher,
    iv,
    salt,
  };
}

export interface DecryptOutcome {
  /** Plaintext on success, `null` when the key did not fit. */
  html: string | null;
  /** Set when the container asks for something this client cannot do. */
  unsupported?: string;
}

/**
 * Decrypt one container.
 *
 * Separated from the component so the same routine serves whole-post encryption and inline blocks;
 * both receive containers with identical attributes.
 */
export async function decryptWith(password: string, params: DecryptParams): Promise<DecryptOutcome> {
  if (params.alg !== ALG_PBKDF2_AES_GCM) {
    return { html: null, unsupported: params.alg };
  }

  try {
    const cipherBuf = toArrayBuffer(fromBase64(params.cipher));
    const ivBuf = toArrayBuffer(fromBase64(params.iv));
    const saltBuf = toArrayBuffer(fromBase64(params.salt));
    const key = await deriveKey(password, saltBuf, params.iterations);

    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, cipherBuf);
    return { html: new TextDecoder().decode(decrypted) };
  } catch {
    return { html: null };
  }
}

/** Convenience wrapper for callers that already hold the four base64 fields. */
export async function decryptContent(cipher: string, iv: string, salt: string, password: string): Promise<string | null> {
  const result = await decryptWith(password, { alg: ALG_PBKDF2_AES_GCM, iterations: PBKDF2_ITERATIONS, cipher, iv, salt });
  return result.html;
}
