import type { Router } from '@constants/router';
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// =============================================================================
// Deploy base path
// =============================================================================

/** Schemes, protocol-relative URLs and bare anchors that must never receive a base prefix. */
const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

/** Normalize `import.meta.env.BASE_URL` into `/prefix/` form; `'/'` means "no prefix". */
function normalizeBasePath(base: string | undefined): string {
  const value = (base ?? '').trim();
  if (!value || value === '/') return '/';
  const withLeadingSlash = value.startsWith('/') ? value : `/${value}`;
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`;
}

/**
 * The deploy base path, always with a leading and trailing slash (`'/'` when none).
 *
 * Set by `base` in `astro.config.mjs` (from `PUBLIC_BASE_PATH`): `'/'` for a
 * domain root, `'/blog-static/'` for a GitHub Pages project site.
 */
export function getBasePath(): string {
  return normalizeBasePath(import.meta.env.BASE_URL);
}

/**
 * Prefix a site-absolute path with the deploy base path.
 *
 * Idempotent, so a value may pass through several layers unharmed. External URLs
 * (`https:`, `mailto:`, `data:`, protocol-relative) and bare anchors (`#id`) are
 * returned untouched; query strings and fragments are preserved.
 *
 * @example
 * ```ts
 * withBase('/post/hello')    // base '/blog-static/' => '/blog-static/post/hello'
 * withBase('/')              // => '/blog-static/'
 * withBase('/post/hello')    // base '/' => '/post/hello'
 * withBase('https://a.com')  // => 'https://a.com'
 * ```
 */
export function withBase(path: string): string {
  const base = getBasePath();
  if (!path) return base;
  if (EXTERNAL_URL.test(path) || path.startsWith('#')) return path;
  if (base === '/') return path;

  const baseWithoutTrailingSlash = base.slice(0, -1);
  if (path === baseWithoutTrailingSlash || path.startsWith(base)) return path;

  return `${base}${path.replace(/^\/+/, '')}`;
}

/**
 * Remove the deploy base prefix from a pathname, yielding the site-relative route.
 * A no-op when the site is served from the domain root or the path has no prefix.
 *
 * @example stripBase('/blog-static/post/hello') // => '/post/hello'
 */
export function stripBase(pathname: string): string {
  const base = getBasePath();
  if (base === '/') return pathname;
  if (pathname === base.slice(0, -1)) return '/';
  if (!pathname.startsWith(base)) return pathname;
  return `/${pathname.slice(base.length)}`;
}

/**
 * Resolve a site-absolute path to a full URL, deploy base included.
 *
 * `site` is `Astro.site`; resolving `withBase(path)` as a root-absolute URL keeps
 * the base intact even when `site` itself also carries the project-page path.
 *
 * @example absoluteUrl('/img/avatar.webp', Astro.site)
 * // base '/blog-static/' => 'https://user.github.io/blog-static/img/avatar.webp'
 */
export function absoluteUrl(path: string, site: URL | undefined): string | undefined {
  return site ? new URL(withBase(path), site).href : undefined;
}

// =============================================================================
// Number Formatting
// =============================================================================

/** Compact format: 829 → "829", 1234 → "1.2k", 37098 → "3.7w" */
export function formatCompactNumber(num: number): string {
  if (num < 1000) return num.toString();
  if (num < 10000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${(num / 10000).toFixed(1).replace(/\.0$/, '')}w`;
}

// =============================================================================
// Navigation Utilities
// =============================================================================

/**
 * Extract the base slug from a navigation path
 * @param path - Navigation path (e.g., '/weekly', '/reading?page=1')
 * @returns Normalized slug or null if invalid
 * @example normalizeNavSlug('/weekly') => 'weekly'
 * @example normalizeNavSlug('/posts/1') => null (has nested path)
 */
export function normalizeNavSlug(path: string): string | null {
  const trimmed = path.trim();
  if (!trimmed.startsWith('/')) return null;

  // Remove query string and hash, then trailing slashes
  const basePath = trimmed.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!basePath || basePath === '/') return null;

  const slug = basePath.slice(1); // Remove leading '/'
  // Only return single-segment paths (no nested routes)
  if (!slug || slug.includes('/')) return null;

  return slug.toLowerCase();
}

/**
 * Filter navigation items based on enabled series slugs
 * Removes items that point to disabled series routes
 *
 * @param items - Navigation items to filter
 * @param configuredSlugs - Set of all configured series slugs (lowercase)
 * @param enabledSlugs - Set of enabled series slugs (lowercase)
 * @param reservedSlugs - Set of reserved static route slugs (lowercase)
 * @returns Filtered navigation items
 */
export function filterNavItems(
  items: Router[],
  configuredSlugs: Set<string>,
  enabledSlugs: Set<string>,
  reservedSlugs: Set<string>,
): Router[] {
  return items
    .map((item) => {
      // Recursively filter children first
      const children = item.children ? filterNavItems(item.children, configuredSlugs, enabledSlugs, reservedSlugs) : undefined;
      const slug = item.path ? normalizeNavSlug(item.path) : null;

      // Filter out disabled series routes
      if (slug && configuredSlugs.has(slug) && !enabledSlugs.has(slug)) {
        return null;
      }

      // Filter out empty parent items (no path and no children)
      if (!item.path && (!children || children.length === 0)) {
        return null;
      }

      return children && children.length > 0 ? { ...item, children } : { ...item, children: undefined };
    })
    .filter((item): item is Router => Boolean(item));
}

/**
 * Fisher-Yates shuffle algorithm
 * @param array - Array to shuffle
 * @returns New shuffled array (does not mutate original)
 */
export function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Normalize shorthand hex color to full 6-digit format
 * Supports #RGB, #RGBA, #RRGGBB, #RRGGBBAA formats
 * @example normalizeHexColor('#6cf') => '#66ccff'
 * @example normalizeHexColor('#6cf8') => '#66ccff88'
 * @example normalizeHexColor('#ed788b') => '#ed788b'
 */
export function normalizeHexColor(color: string): string {
  if (!color.startsWith('#')) return color;
  const hex = color.slice(1);

  // 3-digit (#RGB) or 4-digit (#RGBA) → expand each character
  if (hex.length === 3 || hex.length === 4) {
    return (
      '#' +
      hex
        .split('')
        .map((c) => c + c)
        .join('')
    );
  }

  return color;
}

/**
 * Normalize URL by removing trailing slashes from origin
 * Uses URL API for robust parsing
 * @example normalizeUrl('https://example.com/') => 'https://example.com'
 * @example normalizeUrl('https://example.com:8080/') => 'https://example.com:8080'
 */
export function normalizeUrl(url: string | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    // Return origin (protocol + host + port) without trailing slash
    return parsed.origin;
  } catch {
    // Fallback for invalid URLs
    return url.replace(/\/+$/, '');
  }
}
