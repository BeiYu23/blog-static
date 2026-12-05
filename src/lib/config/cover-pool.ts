/**
 * Category cover resolution.
 *
 * Three explicit modes, chosen per category in `config/site.yaml`:
 *
 *   cover: fixed    → `image` as written
 *   cover: post     → the newest post's own cover in that category
 *   cover: random   → a draw from `randomCoverPool`, stable per category
 *
 * These are alternatives, not a fallback chain: a card that asked for `fixed` must not silently show
 * a pool image because the path was mistyped. Each mode has one source; when that source has nothing
 * to give, the result says so and the caller decides what to render.
 */

import type { CategoryCoverMode } from './types';

export const COVER_MODES: readonly CategoryCoverMode[] = ['fixed', 'post', 'random'];

/** A category card should show that category's content unless the author said otherwise. */
export const DEFAULT_COVER_MODE: CategoryCoverMode = 'post';

export function normalizeCoverMode(value: unknown): CategoryCoverMode {
  if (typeof value !== 'string') return DEFAULT_COVER_MODE;
  const trimmed = value.trim().toLowerCase();
  return (COVER_MODES as readonly string[]).includes(trimmed) ? (trimmed as CategoryCoverMode) : DEFAULT_COVER_MODE;
}

/** Keep only values that could be a cover: a site path or a remote URL. Drops blanks and typos. */
export function normalizeCoverPool(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('/')) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export interface CoverResolutionInput {
  mode: CategoryCoverMode;
  /** Required by `fixed`. */
  image?: string;
  /** This category's post covers, newest first. Used by `post`. */
  postCovers: (string | undefined)[];
  /** The curated pool. Used by `random`. */
  pool: string[];
  /** Seed for the random draw; the category link keeps it stable across builds. */
  seed: string;
}

export interface CoverResolution {
  /** The resolved cover, or `undefined` when the chosen mode had nothing to give. */
  image?: string;
  /** Set when the mode could not produce a cover, so the caller can decide what to render. */
  missing?: 'fixed-without-image' | 'post-without-cover' | 'empty-pool';
}

/**
 * Deterministic pick from the pool.
 *
 * `seed` is the category link, so the same category keeps the same image across builds — a cover that
 * changed on every deploy would break every cache and look like a bug.
 */
export function pickPoolCover(pool: string[], seed: string): string | undefined {
  if (pool.length === 0) return undefined;
  // Small deterministic string hash; it only needs to spread seeds apart, not to be cryptographic.
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 2_147_483_647;
  }
  return pool[hash % pool.length];
}

export function resolveCategoryCover({ mode, image, postCovers, pool, seed }: CoverResolutionInput): CoverResolution {
  if (mode === 'fixed') {
    const trimmed = image?.trim();
    return trimmed ? { image: trimmed } : { missing: 'fixed-without-image' };
  }

  if (mode === 'post') {
    const cover = postCovers.find((value): value is string => typeof value === 'string' && value.trim() !== '');
    return cover ? { image: cover } : { missing: 'post-without-cover' };
  }

  const picked = pickPoolCover(pool, seed);
  return picked ? { image: picked } : { missing: 'empty-pool' };
}
