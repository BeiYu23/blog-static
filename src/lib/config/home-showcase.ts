/**
 * Homepage showcase band configuration.
 *
 * Single source of truth for the `homeShowcase:` section in `config/site.yaml`. Everything the band
 * renders comes from here, so changing its content means editing YAML — never a component.
 */

import type { HomeShowcaseConfig, ResolvedHomeShowcaseConfig } from './types';

export const HOME_SHOWCASE_DEFAULTS: ResolvedHomeShowcaseConfig = {
  news: [],
  techStack: [],
  someoneCategory: '某人',
};

/**
 * A list of short strings, trimmed, de-duplicated and with blanks dropped. Wrong shapes fall back to
 * the default (an empty list) rather than throwing: this is decoration on the homepage, and a typo
 * in YAML should not fail the build.
 */
function normalizeList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  // De-duplicate case-insensitively: "Astro" and "astro" are the same badge, and showing both looks
  // like a mistake. The first spelling wins, so the author's capitalisation is respected.
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function normalizeName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

export function normalizeHomeShowcaseConfig(raw?: Partial<HomeShowcaseConfig> | null): ResolvedHomeShowcaseConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    news: normalizeList(source.news),
    techStack: normalizeList(source.techStack),
    someoneCategory: normalizeName(source.someoneCategory, HOME_SHOWCASE_DEFAULTS.someoneCategory),
  };
}
