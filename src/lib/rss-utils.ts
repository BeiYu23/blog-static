/**
 * Shared RSS feed utilities.
 *
 * Extracted from rss.xml.ts and [lang]/rss.xml.ts to avoid logic duplication.
 */
import { hasKeyRef } from '@lib/crypto/keys';
import { getSanitizeHtml, stripHtmlToText } from '@lib/sanitize';
import { t } from '@/i18n';
import type { BlogPost } from '@/types/blog';

/**
 * Build RSS item fields, handling encrypted posts.
 *
 * A feed reader cannot run the unlock UI, so an encrypted post appears as a locked stub. `hasKeyRef`
 * covers all three forms (`keyRef`, `encrypted`, legacy `password`) — checking only `password` would
 * publish the ciphertext, and for the legacy form the key too.
 */
export function buildRssItemFields(post: BlogPost, locale: string): { title: string; description: string; content: string } {
  if (hasKeyRef(post.data)) {
    const rssNotice = t(locale, 'encrypted.post.rssNotice');
    return {
      title: `🔒 ${post.data.title}`,
      description: rssNotice,
      content: `<p>${rssNotice}</p>`,
    };
  }

  return {
    title: post.data.title,
    description: post.data?.description ?? stripHtmlToText(post.rendered?.html ?? ''),
    content: getSanitizeHtml(post.rendered?.html ?? ''),
  };
}
