/**
 * Tag-related utility functions
 *
 * Tags are grouped by their **mapped** display name, not by their raw spelling: a post tagged `JS`
 * and another tagged `javascript` are the same topic, and listing them separately would give two tag
 * pages with one post each. The mapping comes from the generated taxonomy (`config/taxonomy.yaml` is
 * its override file), so no spelling has to be maintained here.
 */

import { canonicalTag, translateTag } from '@lib/config/taxonomy';
import type { BlogPost } from 'types/blog';
import { encodeSlug } from '../url';

/**
 * Normalize a tag to lowercase for case-insensitive comparison
 */
export const normalizeTag = (tag: string) => tag.toLowerCase();

/**
 * Convert tag to URL-safe slug.
 *
 * Uses the mapped display name so `JS` and `javascript`, which map to the same tag, also share one
 * URL — otherwise the two spellings would produce two separate pages with the same content.
 */
export const tagToSlug = (tag: string) => encodeSlug(canonicalTag(tag).replace(/\//g, '-'));

/**
 * Build tag URL path, eg. C# -> /tags/c%23
 * @param tag Tag name
 * @returns URL path like "/tags/c%23"
 */
export const buildTagPath = (tag: string) => `/tags/${tagToSlug(tag)}`;

/** WeakMap cache: reuse tag counts when the same posts array reference is passed */
const tagsCache = new WeakMap<BlogPost[], Record<string, number>>();

/**
 * Get all tags with their counts.
 *
 * Keys are the display names (`JavaScript`, not `javascript`), so the tag list can render them
 * directly. Counts accumulate across spellings that map to the same tag.
 */
export const getAllTags = (posts: BlogPost[]) => {
  let cached = tagsCache.get(posts);
  if (cached) return cached;

  cached = posts.reduce<Record<string, number>>((acc, post) => {
    const postTags = post.data.tags || [];
    postTags.forEach((tag: string) => {
      if (!tag.trim()) return;
      const display = translateTag(tag);
      acc[display] = (acc[display] ?? 0) + 1;
    });
    return acc;
  }, {});

  tagsCache.set(posts, cached);
  return cached;
};
