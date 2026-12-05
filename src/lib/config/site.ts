/**
 * Resolved site configuration.
 *
 * The single place where `config/site.yaml` is turned into normalized values.
 * Everything here is derived through the pure normalizers in this directory, so
 * lower layers (`src/lib/**`) can depend on config without importing the
 * assembly layer in `src/constants/**`.
 */

import yamlConfig from '../../../config/site.yaml';
import { DEFAULT_TIMEZONE, isValidTimezone } from '../timezone';
import { normalizeColophonConfig } from './colophon';
import { normalizeContentConfig } from './content';
import { normalizeCoverPool } from './cover-pool';
import { normalizeEditorConfig } from './editor';
import { enabledFeaturedSeriesSlugs, normalizeFeaturedSeries } from './featured-series';
import { normalizeFriendGroups } from './friends';
import { normalizeHeroConfig } from './hero';
import { normalizeHomeShowcaseConfig } from './home-showcase';
import { normalizeMotionConfig } from './motion';
import { normalizePostActionsConfig } from './post-actions';
import { RESERVED_ROUTES } from './reserved-routes';
import type {
  I18nConfig,
  ResolvedContentConfig,
  ResolvedHeroConfig,
  ResolvedHomeShowcaseConfig,
  ResolvedMotionConfig,
  ResolvedSiteConfig,
  ResolvedViewsConfig,
} from './types';
import { normalizeViewsConfig } from './views';

/** Category name → URL slug map, e.g. `{ '随笔': 'life' }`. */
export const categoryMap: Record<string, string> = yamlConfig.categoryMap ?? {};

export const friendGroups = normalizeFriendGroups(yamlConfig.friends?.groups);

/** Validated featured series, always an array with lowercase slugs. */
export const featuredSeriesList = normalizeFeaturedSeries(yamlConfig.featuredSeries, {
  categoryMap: yamlConfig.categoryMap,
  reservedRoutes: RESERVED_ROUTES,
});

/** Slugs of the series that are enabled — used to reserve their routes. */
export const enabledSeriesSlugList = enabledFeaturedSeriesSlugs(featuredSeriesList);

export const i18nConfig: I18nConfig = yamlConfig.i18n ?? {
  defaultLocale: 'zh',
  locales: [{ code: 'zh', label: '中文' }],
};

/** Locale codes that are not disabled — used to reserve their URL prefixes. */
export const enabledLocaleCodes = i18nConfig.locales.flatMap((locale) => (locale.enabled !== false ? [locale.code] : []));

/** Content processing flags with field-level defaults applied. */
export const contentConfig: ResolvedContentConfig = normalizeContentConfig(yamlConfig.content);

/** Default motion level and sakura effect switches with field-level defaults applied. */
export const motionConfig: ResolvedMotionConfig = normalizeMotionConfig(yamlConfig.motion);

/** Home cover layout (full-screen image vs. the theme's band banner) with defaults applied. */
export const heroConfig: ResolvedHeroConfig = normalizeHeroConfig(yamlConfig.hero);

/** Third-party page-view counter: which providers to try, and where counts are shown. */
export const viewsConfig: ResolvedViewsConfig = normalizeViewsConfig(yamlConfig.views);

/** Whitelist of images that may be used as article covers. */
export const randomCoverPool: string[] = normalizeCoverPool(yamlConfig.randomCoverPool);

/** Homepage band content: news lines, tech badges, and the one category given its own block. */
export const homeShowcaseConfig: ResolvedHomeShowcaseConfig = normalizeHomeShowcaseConfig(yamlConfig.homeShowcase);

/** Writing room pages are only available when explicitly enabled. */
export const editorConfig = normalizeEditorConfig(yamlConfig.editor);

/** Colophon mark dictionary in the default locale; localize via `getColophonConfig()` in `@lib/content/post-colophon`. */
export const colophonConfig = normalizeColophonConfig(yamlConfig.colophon);

export const postActionsConfig = normalizePostActionsConfig(yamlConfig.postActions);

/**
 * Site timezone in IANA format.
 * Falls back to {@link DEFAULT_TIMEZONE} when the configured value is invalid.
 */
export const siteTimezone: string = (() => {
  const configured = yamlConfig.site.timezone ?? DEFAULT_TIMEZONE;
  if (!isValidTimezone(configured)) {
    console.warn(`[config] Invalid timezone "${configured}", falling back to "${DEFAULT_TIMEZONE}"`);
    return DEFAULT_TIMEZONE;
  }
  return configured;
})();

export const siteConfig: ResolvedSiteConfig = {
  title: yamlConfig.site.title,
  alternate: yamlConfig.site.alternate,
  subtitle: yamlConfig.site.subtitle,
  name: yamlConfig.site.name,
  description: yamlConfig.site.description,
  avatar: yamlConfig.site.avatar,
  showLogo: yamlConfig.site.showLogo,
  author: yamlConfig.site.author,
  site: yamlConfig.site.url,
  startYear: yamlConfig.site.startYear,
  defaultOgImage: yamlConfig.site.defaultOgImage,
  keywords: yamlConfig.site.keywords,
  breadcrumbHome: yamlConfig.site.breadcrumbHome,
  featuredCategories: yamlConfig.featuredCategories,
  featuredSeries: featuredSeriesList,
  enableSlugTransliteration: yamlConfig.site.enableSlugTransliteration,
};
