import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_KEY_REF, hasKeyRef, keyRefToEnvName, MissingKeyError, resolveKey } from './keys';

// ── environment variable naming ─────────────────────────────────────────────

test('a reference becomes an upper-case variable name', () => {
  assert.equal(keyRefToEnvName('someone'), 'BLOGIFY_KEY_SOMEONE');
  assert.equal(keyRefToEnvName('someone-diary'), 'BLOGIFY_KEY_SOMEONE_DIARY');
  assert.equal(keyRefToEnvName('  Spaced Ref '), 'BLOGIFY_KEY_SPACED_REF');
});

test('hyphens, dots and spaces all collapse to the same variable', () => {
  // The point is that `a-b`, `a.b` and `a b` are one key, so a typo in frontmatter still finds it.
  const expected = 'BLOGIFY_KEY_A_B';
  for (const ref of ['a-b', 'a.b', 'a b', 'a__b']) {
    assert.equal(keyRefToEnvName(ref), expected, ref);
  }
});

// ── resolution ──────────────────────────────────────────────────────────────

test('an exact reference resolves to its own key', () => {
  const env = { BLOGIFY_KEY_SOMEONE: 'secret-1', BLOGIFY_KEY_DEFAULT: 'fallback' };
  const resolved = resolveKey('someone', env);
  assert.equal(resolved.key, 'secret-1');
  assert.equal(resolved.source, 'BLOGIFY_KEY_SOMEONE');
});

test('a missing reference falls back to the default key', () => {
  const env = { BLOGIFY_KEY_DEFAULT: 'fallback' };
  const resolved = resolveKey('unknown-ref', env);
  assert.equal(resolved.key, 'fallback');
  assert.equal(resolved.source, 'BLOGIFY_KEY_DEFAULT');
});

test('an absent reference uses the default key directly', () => {
  const resolved = resolveKey(undefined, { BLOGIFY_KEY_DEFAULT: 'fallback' });
  assert.equal(resolved.key, 'fallback');
  assert.equal(resolved.source, keyRefToEnvName(DEFAULT_KEY_REF));
});

test('nothing available raises with the reference and the variable name', () => {
  assert.throws(
    () => resolveKey('someone', {}),
    (error: unknown) => {
      assert.ok(error instanceof MissingKeyError);
      assert.equal(error.ref, 'someone');
      assert.equal(error.envName, 'BLOGIFY_KEY_SOMEONE');
      // The message has to name the variable, or the author cannot act on it.
      assert.match(error.message, /BLOGIFY_KEY_SOMEONE/);
      return true;
    },
  );
});

test('a blank or whitespace-only value is not a key', () => {
  assert.throws(() => resolveKey('someone', { BLOGIFY_KEY_SOMEONE: '   ' }), MissingKeyError);
  assert.throws(() => resolveKey('someone', { BLOGIFY_KEY_SOMEONE: '' }), MissingKeyError);
});

test('the key value is never trimmed, because whitespace could be part of it', () => {
  const resolved = resolveKey('someone', { BLOGIFY_KEY_SOMEONE: ' pass phrase ' });
  assert.equal(resolved.key, ' pass phrase ');
});

// ── the cheap "is this encrypted" check ────────────────────────────────────

test('encryption is detected from either flag without touching the environment', () => {
  assert.equal(hasKeyRef({ keyRef: 'a' }), true);
  assert.equal(hasKeyRef({ encrypted: true }), true);
  assert.equal(hasKeyRef({ encrypted: true, keyRef: 'a' }), true);
  assert.equal(hasKeyRef({}), false);
  assert.equal(hasKeyRef(undefined), false);
});
