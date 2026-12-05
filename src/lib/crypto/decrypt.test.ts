import assert from 'node:assert/strict';
import test from 'node:test';
import { PBKDF2_ITERATIONS } from './constants';
import { ALG_PBKDF2_AES_GCM, decryptWith, readParams } from './decrypt';
import { encryptContent } from './encrypt';

/**
 * Round-trip the pairing the site relies on: the build encrypts, the browser decrypts. Both halves
 * live in different modules and must agree on algorithm, iteration count and encoding, so a change to
 * either side without the other is exactly what this catches.
 */

test('a payload round-trips through encrypt then decrypt', async () => {
  const plaintext = '# 标题\n\n正文，含中文与 **Markdown**。\n\n```js\nconst a = 1;\n```';
  const { cipher, iv, salt } = await encryptContent(plaintext, 'correct horse battery staple');

  const result = await decryptWith('correct horse battery staple', {
    alg: ALG_PBKDF2_AES_GCM,
    iterations: PBKDF2_ITERATIONS,
    cipher,
    iv,
    salt,
  });

  assert.equal(result.html, plaintext);
});

test('the wrong key yields nothing instead of partial output', async () => {
  const { cipher, iv, salt } = await encryptContent('秘密内容', 'right-key');

  const result = await decryptWith('wrong-key', {
    alg: ALG_PBKDF2_AES_GCM,
    iterations: PBKDF2_ITERATIONS,
    cipher,
    iv,
    salt,
  });

  // AES-GCM authenticates, so a wrong key fails outright rather than returning garbage.
  assert.equal(result.html, null);
  assert.equal(result.unsupported, undefined);
});

test('an unknown algorithm is reported as unsupported, not as a wrong key', async () => {
  const { cipher, iv, salt } = await encryptContent('内容', 'k');

  const result = await decryptWith('k', { alg: 'MADE-UP/ALG', iterations: PBKDF2_ITERATIONS, cipher, iv, salt });

  assert.equal(result.html, null);
  assert.equal(result.unsupported, 'MADE-UP/ALG');
});

test('two encryptions of the same text differ, because the salt and IV are random', async () => {
  const a = await encryptContent('same text', 'k');
  const b = await encryptContent('same text', 'k');
  assert.notEqual(a.cipher, b.cipher);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
});

test('a container without the iteration attribute falls back to the shared default', () => {
  // Containers written by an older build have no `data-iter`; they must still open.
  const params = readParams({ cipher: 'c', iv: 'i', salt: 's' } as DOMStringMap);
  assert.equal(params?.iterations, PBKDF2_ITERATIONS);
  assert.equal(params?.alg, ALG_PBKDF2_AES_GCM);
});

test('a container carrying its own iteration count is honoured', () => {
  const params = readParams({ alg: ALG_PBKDF2_AES_GCM, iter: '250000', cipher: 'c', iv: 'i', salt: 's' } as DOMStringMap);
  assert.equal(params?.iterations, 250_000);
});

test('a container missing cipher, iv or salt is rejected before any work', () => {
  assert.equal(readParams({} as DOMStringMap), null);
  assert.equal(readParams({ cipher: 'c' } as DOMStringMap), null);
  assert.equal(readParams({ cipher: 'c', iv: 'i' } as DOMStringMap), null);
  assert.ok(readParams({ cipher: 'c', iv: 'i', salt: 's' } as DOMStringMap));
});
