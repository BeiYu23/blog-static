import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_HERO_IMAGE, HERO_DEFAULTS, normalizeHeroConfig } from './hero';

test('an absent section resolves to the themed defaults', () => {
  assert.deepEqual(normalizeHeroConfig(undefined), HERO_DEFAULTS);
  assert.deepEqual(normalizeHeroConfig(null), HERO_DEFAULTS);
  assert.deepEqual(normalizeHeroConfig({}), HERO_DEFAULTS);
  assert.equal(HERO_DEFAULTS.fullScreen, false);
  assert.equal(HERO_DEFAULTS.image, DEFAULT_HERO_IMAGE);
  assert.equal(HERO_DEFAULTS.imagePortrait, undefined);
  assert.equal(HERO_DEFAULTS.scrim, 1);
});

test('defaults are applied per field', () => {
  const resolved = normalizeHeroConfig({ fullScreen: true });
  assert.equal(resolved.fullScreen, true);
  assert.equal(resolved.image, DEFAULT_HERO_IMAGE);
  assert.equal(resolved.imagePortrait, undefined);
  assert.equal(resolved.scrim, 1);
});

test('site-absolute paths and remote URLs are both accepted', () => {
  assert.equal(normalizeHeroConfig({ image: '/img/hero.webp' }).image, '/img/hero.webp');
  assert.equal(normalizeHeroConfig({ image: 'https://cdn.example.com/a.png' }).image, 'https://cdn.example.com/a.png');
  assert.equal(normalizeHeroConfig({ image: '  /img/hero.webp  ' }).image, '/img/hero.webp');
});

test('a value that is neither a path nor a URL falls back to the default banner', () => {
  for (const image of ['', '   ', 'img/hero.webp', 'ftp://x/y.png', 42, null]) {
    assert.equal(normalizeHeroConfig({ image } as never).image, DEFAULT_HERO_IMAGE);
  }
});

test('the portrait artwork is optional and stays undefined when absent or invalid', () => {
  assert.equal(normalizeHeroConfig({}).imagePortrait, undefined);
  assert.equal(normalizeHeroConfig({ imagePortrait: '' }).imagePortrait, undefined);
  assert.equal(normalizeHeroConfig({ imagePortrait: 'nope.webp' } as never).imagePortrait, undefined);
  assert.equal(normalizeHeroConfig({ imagePortrait: '/img/phone.webp' }).imagePortrait, '/img/phone.webp');
  assert.equal(
    normalizeHeroConfig({ imagePortrait: 'https://cdn.example.com/p.png' }).imagePortrait,
    'https://cdn.example.com/p.png',
  );
});

test('the portrait artwork does not change the landscape one', () => {
  const resolved = normalizeHeroConfig({ image: '/img/wide.webp', imagePortrait: '/img/phone.webp' });
  assert.equal(resolved.image, '/img/wide.webp');
  assert.equal(resolved.imagePortrait, '/img/phone.webp');
});

test('scrim is clamped to 0…1 and ignores non-numbers', () => {
  assert.equal(normalizeHeroConfig({ scrim: 0 }).scrim, 0);
  assert.equal(normalizeHeroConfig({ scrim: 0.5 }).scrim, 0.5);
  assert.equal(normalizeHeroConfig({ scrim: 3 }).scrim, 1);
  assert.equal(normalizeHeroConfig({ scrim: -2 }).scrim, 0);
  for (const scrim of ['0.5', Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assert.equal(normalizeHeroConfig({ scrim } as never).scrim, 1);
  }
});

test('wrongly typed flags fall back to the default', () => {
  const resolved = normalizeHeroConfig({ fullScreen: 'yes' } as never);
  assert.equal(resolved.fullScreen, false);
});
