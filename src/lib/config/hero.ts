/**
 * Hero configuration normalization.
 *
 * Single source of truth for `hero:` defaults in `config/site.yaml`.
 * Defaults are applied per field, so a partial YAML section keeps the defaults
 * for every field it does not mention.
 */

import type { HeroConfig, ResolvedHeroConfig } from './types';

/** The banner shipped with the theme; also what `@lib/responsive-image` calls the default hero. */
export const DEFAULT_HERO_IMAGE = '/img/site_header_1920.webp';

export const HERO_DEFAULTS: ResolvedHeroConfig = {
  fullScreen: false,
  image: DEFAULT_HERO_IMAGE,
  imagePortrait: undefined,
  scrim: 1,
};

/**
 * A hero image is either a site-absolute path under `public/` (`/img/hero.webp`,
 * which the Astro image pipeline can resize) or a fully qualified remote URL
 * (passed through untouched). Anything else is a likely typo and is rejected so
 * the caller can fall back rather than render a broken `<img>`.
 */
function readImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trimmed;
  return undefined;
}

/**
 * Scrim strength is a multiplier on the theme's own shade, clamped to `0…1`:
 * `0` leaves the artwork completely unshaded, `1` is the default that keeps white
 * title text legible over a busy photo.
 */
function normalizeScrim(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return HERO_DEFAULTS.scrim;
  return Math.min(1, Math.max(0, value));
}

/**
 * Resolve the raw `hero:` YAML section into a fully populated config.
 * Values of the wrong type fall back to the default for that field.
 */
export function normalizeHeroConfig(raw?: Partial<HeroConfig> | null): ResolvedHeroConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    fullScreen: typeof source.fullScreen === 'boolean' ? source.fullScreen : HERO_DEFAULTS.fullScreen,
    image: readImage(source.image) ?? HERO_DEFAULTS.image,
    // `undefined` is meaningful here: it means "no dedicated portrait art, centre-crop the landscape one".
    imagePortrait: readImage(source.imagePortrait),
    scrim: normalizeScrim(source.scrim),
  };
}
