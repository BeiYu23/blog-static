/**
 * Taxonomy display mapping.
 *
 * Articles are written by a person, so the same concept arrives spelled several ways: `js`, `JS`,
 * `javascript`. Without a mapping the site shows all three as separate tags, and the tag page becomes
 * a list of near-duplicates.
 *
 * The map itself is **generated** (`scripts/generate-taxonomy.ts`) by reading every post's
 * frontmatter, so nobody has to maintain it. This module only consumes it. Two rules keep lookups
 * predictable:
 *   - matching is case-insensitive and whitespace-collapsed, so `JS` and ` js ` find the same entry;
 *   - an unmapped value is returned exactly as written, so the map never has to be exhaustive.
 *
 * Corrections go in `config/taxonomy.yaml`, which the generator reads as overrides — that is the one
 * place a human is expected to write.
 */

import generated from '@assets/taxonomy.generated.json';

interface TaxonomyFile {
  tags: Record<string, string>;
  categories: Record<string, string>;
  categorySlugs: Record<string, string>;
}

const source = generated as unknown as TaxonomyFile;

/** Lower-case and collapse whitespace; the key every lookup goes through. */
export function taxonomyKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function lookup(map: Record<string, string>, value: string): string {
  return map[taxonomyKey(value)] ?? value;
}

/** Display name for a tag. Unmapped tags come back unchanged. */
export function translateTag(tag: string): string {
  return lookup(source.tags ?? {}, tag);
}

/** Display name for a category written in the frontmatter. Unmapped names come back unchanged. */
export function translateTaxonomyCategory(name: string): string {
  return lookup(source.categories ?? {}, name);
}

/** Display name for a category slug (a directory name). Unmapped slugs come back unchanged. */
export function translateCategorySlug(slug: string): string {
  return lookup(source.categorySlugs ?? {}, slug);
}

/**
 * The grouping key for a tag, after mapping.
 *
 * Two spellings that map to the same display name must land in the same bucket, otherwise `JS` and
 * `JavaScript` still show up as two tags with one post each — the exact problem this layer exists to
 * solve.
 */
export function canonicalTag(tag: string): string {
  return taxonomyKey(translateTag(tag));
}
