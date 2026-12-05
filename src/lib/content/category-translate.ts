import { categoryMap } from '@lib/config/site';
import { translateCategorySlug, translateTaxonomyCategory } from '@lib/config/taxonomy';
import { getContentCategoryName } from '@/i18n/content';
import type { Locale } from '@/i18n/types';

/**
 * Translate a category name for display.
 *
 * Order of precedence, most specific first:
 *   1. the generated taxonomy map — `config/taxonomy.yaml` overrides land here, keyed by the Chinese
 *      name written in the frontmatter;
 *   2. the per-locale translation in `config/i18n-content.yaml`, looked up by slug;
 *   3. the original name, which is always readable enough to ship.
 *
 * Step 1 comes first because it is the file a human edits when a name looks wrong; an override that a
 * locale file silently beat would be a trap.
 */
export function translateCategoryName(name: string, locale: Locale): string {
  const overridden = translateTaxonomyCategory(name);
  if (overridden !== name) return overridden;

  const slug = categoryMap[name];
  if (!slug || !locale) return name;
  return getContentCategoryName(locale, slug) ?? name;
}

/**
 * Display name for a category given its slug (its directory name).
 *
 * Used where only the directory is known — the homepage category card is built from folders, so it
 * has no frontmatter name to start from.
 */
export function translateCategorySlugName(slug: string): string {
  return translateCategorySlug(slug);
}
