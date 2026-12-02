import type { ImageMetadata } from 'astro';
import { withBase } from './utils';

const images = import.meta.glob<{ default: ImageMetadata }>('/public/img/**/*.{avif,jpg,jpeg,png,webp}');

export const responsiveImageQuality = 50;
export const defaultHeroImage = '/img/site_header_1920.webp';
// On tall phones every cover shows the same central portrait crop, so the banner can persist across pages.
export const portraitHeroMedia = '(max-width: 440px) and (max-aspect-ratio: 8/15)';
export const wideHeroMedia = `not all and ${portraitHeroMedia}`;
export const portraitHeroTransform = {
  width: 400,
  height: 450,
  densities: [1, 2, 3],
  fit: 'cover' as const,
  position: 'centre',
};
/** Banner candidates; the 1920 file is 1928px wide, hence its own descriptor. */
const DEFAULT_HERO_SRCSET = [
  { path: '/img/site_header_800.webp', width: 800 },
  { path: '/img/site_header_1200.webp', width: 1200 },
  { path: '/img/site_header_1600.webp', width: 1600 },
  { path: '/img/site_header_1920.webp', width: 1928 },
] as const;

/**
 * `srcset` for the static hero banner, prefixed with the deploy base so the URLs
 * still resolve on a GitHub Pages project site. (Astro only rewrites URLs it
 * generates itself, not hand-written public paths.)
 */
export function defaultHeroSrcset(): string {
  return DEFAULT_HERO_SRCSET.map(({ path, width }) => `${withBase(path)} ${width}w`).join(', ');
}

export async function resolveResponsiveImage(src: string, maxWidth = 1600) {
  const image = await images[`/public${src}`]?.();
  if (!image) return undefined;
  const width = Math.min(maxWidth, image.default.width);
  const widths = [...new Set([400, 800, 1200, width].filter((candidate) => candidate <= width))];
  return { src: image.default, width, widths };
}
