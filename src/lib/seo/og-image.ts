import { siteConfig } from '@lib/config/site';
import { absoluteUrl } from '../utils';

/**
 * Get the OG image URL with proper fallback chain
 * Priority: cover → defaultOgImage → avatar
 *
 * @param cover - Optional post cover image path
 * @param site - Site URL for absolute URL generation
 * @returns Absolute URL string or undefined
 */
export function getOgImageUrl(cover: string | undefined, site: URL | undefined): string | undefined {
  const imagePath = cover || siteConfig.defaultOgImage || siteConfig.avatar;
  // `absoluteUrl` adds the deploy base first: resolving a bare '/img/x.webp' against a project-site
  // origin would drop the '/blog-static/' prefix.
  return absoluteUrl(imagePath ?? '', site);
}
