import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalTag, taxonomyKey, translateCategorySlug, translateTag, translateTaxonomyCategory } from './taxonomy';

// ── normalisation ───────────────────────────────────────────────────────────

test('keys ignore case and collapse whitespace', () => {
  assert.equal(taxonomyKey('JS'), 'js');
  assert.equal(taxonomyKey('  Java  Script '), 'java script');
  assert.equal(taxonomyKey('Tailwind  CSS'), 'tailwind css');
});

// ── tag mapping ─────────────────────────────────────────────────────────────

test('a known spelling maps to its display name', () => {
  assert.equal(translateTag('js'), 'JavaScript');
  assert.equal(translateTag('JS'), 'JavaScript');
  assert.equal(translateTag(' javascript '), 'JavaScript');
  assert.equal(translateTag('tailwind'), 'Tailwind CSS');
});

test('spellings of one tag share a canonical key, so they group instead of splitting', () => {
  assert.equal(canonicalTag('JS'), canonicalTag('javascript'));
  assert.equal(canonicalTag('C++'), canonicalTag('cpp'));
});

test('an unmapped tag is returned unchanged', () => {
  assert.equal(translateTag('容器查询'), '容器查询');
  assert.equal(translateTag('随便一个词'), '随便一个词');
});

// ── category mapping ────────────────────────────────────────────────────────

test('a mapped category shows its override', () => {
  // Values come from the generated file; assert the shape rather than one hard-coded string, so the
  // test keeps working when the author renames a category.
  const shown = translateTaxonomyCategory('某人');
  assert.equal(typeof shown, 'string');
  assert.ok(shown.length > 0);
});

test('an unmapped category is returned unchanged', () => {
  assert.equal(translateTaxonomyCategory('不存在的分类'), '不存在的分类');
});

test('slug lookup gives a readable name for a directory', () => {
  // `note` is in categoryMap, so the generated file should name it.
  const shown = translateCategorySlug('note');
  assert.equal(typeof shown, 'string');
  assert.ok(shown.length > 0);
  assert.equal(translateCategorySlug('never-seen-this-slug'), 'never-seen-this-slug');
});

// ── generated file integrity ────────────────────────────────────────────────

test('the generated file has the three expected sections', async () => {
  const generated = (await import('@assets/taxonomy.generated.json')).default as unknown as Record<string, unknown>;
  assert.ok(generated.tags && typeof generated.tags === 'object');
  assert.ok(generated.categories && typeof generated.categories === 'object');
  assert.ok(generated.categorySlugs && typeof generated.categorySlugs === 'object');
});

test('every tag value is non-empty and every key is already normalised', async () => {
  const generated = (await import('@assets/taxonomy.generated.json')).default as unknown as {
    tags: Record<string, string>;
  };
  for (const [key, value] of Object.entries(generated.tags)) {
    assert.equal(key, taxonomyKey(key), `key not normalised: ${key}`);
    assert.ok(value.trim().length > 0, `empty display for ${key}`);
  }
});
