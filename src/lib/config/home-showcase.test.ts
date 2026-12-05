import assert from 'node:assert/strict';
import test from 'node:test';
import { HOME_SHOWCASE_DEFAULTS, normalizeHomeShowcaseConfig } from './home-showcase';

test('an absent section resolves to empty lists and the default category', () => {
  assert.deepEqual(normalizeHomeShowcaseConfig(undefined), HOME_SHOWCASE_DEFAULTS);
  assert.deepEqual(normalizeHomeShowcaseConfig(null), HOME_SHOWCASE_DEFAULTS);
  assert.deepEqual(normalizeHomeShowcaseConfig({}), HOME_SHOWCASE_DEFAULTS);
  assert.equal(HOME_SHOWCASE_DEFAULTS.someoneCategory, '某人');
});

test('lists keep their order and drop blanks and duplicates', () => {
  const resolved = normalizeHomeShowcaseConfig({
    news: ['  站点上线  ', '', '   ', '站点上线', '横板改版'],
    techStack: ['Astro', 'astro ', 'TypeScript'],
  });
  assert.deepEqual(resolved.news, ['站点上线', '横板改版']);
  // Case is preserved on purpose: 'Astro' and 'astro ' are the same label after trimming, so the
  // second is dropped, but a genuinely different label is kept as written.
  assert.deepEqual(resolved.techStack, ['Astro', 'TypeScript']);
});

test('non-list values and non-string entries fall back per field', () => {
  const resolved = normalizeHomeShowcaseConfig({
    news: 'one line',
    techStack: [1, null, 'Vite', {}],
  } as never);
  assert.deepEqual(resolved.news, []);
  assert.deepEqual(resolved.techStack, ['Vite']);
});

test('the promoted category name is trimmed and cannot be blank', () => {
  assert.equal(normalizeHomeShowcaseConfig({ someoneCategory: '  某人 ' }).someoneCategory, '某人');
  assert.equal(normalizeHomeShowcaseConfig({ someoneCategory: '   ' }).someoneCategory, '某人');
  assert.equal(normalizeHomeShowcaseConfig({ someoneCategory: 42 } as never).someoneCategory, '某人');
  assert.equal(normalizeHomeShowcaseConfig({ someoneCategory: '恋爱' }).someoneCategory, '恋爱');
});
