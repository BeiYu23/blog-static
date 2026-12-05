import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COVER_MODE, normalizeCoverMode, normalizeCoverPool, pickPoolCover, resolveCategoryCover } from './cover-pool';

const POOL = ['/img/images/1.webp', '/img/images/2.webp', '/img/images/3.webp', '/img/images/4.webp'];

// ── mode parsing ─────────────────────────────────────────────────────────────

test('the three modes are recognised, case and padding tolerant', () => {
  assert.equal(normalizeCoverMode('fixed'), 'fixed');
  assert.equal(normalizeCoverMode('POST'), 'post');
  assert.equal(normalizeCoverMode('  random '), 'random');
});

test('anything else falls back to post, the mode that follows the content', () => {
  assert.equal(DEFAULT_COVER_MODE, 'post');
  for (const value of ['auto', '', null, undefined, 42, 'fixedd']) {
    assert.equal(normalizeCoverMode(value), 'post');
  }
});

// ── pool parsing ─────────────────────────────────────────────────────────────

test('the pool keeps site paths and remote URLs, drops typos and duplicates', () => {
  const pool = normalizeCoverPool([
    '/img/images/1.webp',
    'https://cdn.example.com/a.png',
    'img/images/2.webp',
    '',
    '   ',
    42,
    null,
    '/img/images/1.webp',
  ]);
  assert.deepEqual(pool, ['/img/images/1.webp', 'https://cdn.example.com/a.png']);
});

test('a non-list pool is empty so callers can fall through', () => {
  assert.deepEqual(normalizeCoverPool('not a list'), []);
  assert.deepEqual(normalizeCoverPool(undefined), []);
});

// ── the three modes ──────────────────────────────────────────────────────────

test('fixed uses exactly the configured image', () => {
  const result = resolveCategoryCover({
    mode: 'fixed',
    image: '/img/images/9.webp',
    postCovers: ['/img/images/2.webp'],
    pool: POOL,
    seed: 'life',
  });
  assert.equal(result.image, '/img/images/9.webp');
});

test('fixed with no image reports the problem instead of borrowing another source', () => {
  const result = resolveCategoryCover({ mode: 'fixed', image: '   ', postCovers: ['/x.webp'], pool: POOL, seed: 'life' });
  assert.equal(result.image, undefined);
  assert.equal(result.missing, 'fixed-without-image');
});

test('post uses the newest post cover, skipping posts without one', () => {
  const result = resolveCategoryCover({
    mode: 'post',
    postCovers: [undefined, '', '/img/cover/7.webp', '/img/cover/8.webp'],
    pool: POOL,
    seed: 'life',
  });
  assert.equal(result.image, '/img/cover/7.webp');
});

test('post with no usable cover reports it rather than falling back to the pool', () => {
  const result = resolveCategoryCover({ mode: 'post', postCovers: [undefined, '  '], pool: POOL, seed: 'life' });
  assert.equal(result.image, undefined);
  assert.equal(result.missing, 'post-without-cover');
});

test('random draws from the pool and is stable for one seed', () => {
  const first = resolveCategoryCover({ mode: 'random', postCovers: [], pool: POOL, seed: 'note/front-end' });
  assert.ok(first.image && POOL.includes(first.image));
  for (let i = 0; i < 5; i++) {
    assert.equal(
      resolveCategoryCover({ mode: 'random', postCovers: [], pool: POOL, seed: 'note/front-end' }).image,
      first.image,
    );
  }
});

test('random with an empty pool reports it', () => {
  const result = resolveCategoryCover({ mode: 'random', postCovers: ['/x.webp'], pool: [], seed: 'life' });
  assert.equal(result.image, undefined);
  assert.equal(result.missing, 'empty-pool');
});

// ── spread ───────────────────────────────────────────────────────────────────

test('different seeds spread across the pool', () => {
  const seeds = ['life', 'note', 'note/front-end', 'tools', 'weekly', 'someone'];
  const picked = new Set(seeds.map((seed) => pickPoolCover(POOL, seed)));
  assert.ok(picked.size > 1, `expected more than one distinct cover, got ${[...picked].join(', ')}`);
});

test('a single-entry pool always returns that entry', () => {
  assert.equal(pickPoolCover(['/only.webp'], 'anything'), '/only.webp');
});
