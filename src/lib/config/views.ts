/**
 * Page-view counter configuration.
 *
 * The site is static, so view counts come from a third-party counter. Several are supported and
 * tried in order, so a dead service degrades to the next one instead of showing nothing.
 *
 * Single source of truth for the `views:` section in `config/site.yaml`.
 */

import type { ResolvedViewsConfig, ViewsConfig } from './types';

/**
 * Supported providers, in the order they are tried when the config does not say otherwise.
 *
 * - `vercount`  JSON request, reports site_pv and page_pv. Most reliable of the three.
 * - `busuanzi`  JSONP, reports site_pv, site_uv and page_pv. Long-running, but rejects requests
 *               without a Referer header.
 * - `hits`      SVG badge whose embedded count is parsed. Site-wide total only, no per-page figure.
 */
export const VIEW_PROVIDERS = ['vercount', 'busuanzi', 'hits'] as const;

export const VIEWS_DEFAULTS: ResolvedViewsConfig = {
  enabled: false,
  providers: [...VIEW_PROVIDERS],
  articlePageViews: true,
  footerSiteViews: true,
};

/**
 * Provider list from YAML, filtered to known names and de-duplicated. An empty or entirely invalid
 * list falls back to the default order, because "counter enabled but no usable provider" would
 * quietly render nothing.
 */
function normalizeProviders(value: unknown): string[] {
  if (!Array.isArray(value)) return VIEWS_DEFAULTS.providers;
  const known = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => (VIEW_PROVIDERS as readonly string[]).includes(item));
  const unique = [...new Set(known)];
  return unique.length > 0 ? unique : VIEWS_DEFAULTS.providers;
}

export function normalizeViewsConfig(raw?: Partial<ViewsConfig> | null): ResolvedViewsConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

  return {
    enabled: bool(source.enabled, VIEWS_DEFAULTS.enabled),
    providers: normalizeProviders(source.providers),
    articlePageViews: bool(source.articlePageViews, VIEWS_DEFAULTS.articlePageViews),
    footerSiteViews: bool(source.footerSiteViews, VIEWS_DEFAULTS.footerSiteViews),
  };
}
