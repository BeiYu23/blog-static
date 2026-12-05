import { useTranslation } from '@hooks/useTranslation';
import { cn } from '@lib/utils';
import { useClipboard } from 'foxact/use-clipboard';
import { useCallback, useMemo, useState } from 'react';

/**
 * 友人帐 · exchange panel.
 *
 * The page is a two-way exchange, so the layout is built around that rather than around a form:
 * the left column is what a visitor takes from this site, the right is what they give back. Both
 * produce the same six-line config block, so the page finally answers the question it used to skip
 * — "what do I paste on your site?".
 *
 * Design notes:
 * - No decorative shapes, no all-caps micro-labels, no spinning ornaments: the two copy actions are
 *   the only things that need to draw the eye.
 * - The left column carries a faint warm tint and the right does not. That asymmetry says "mine" and
 *   "yours" without needing a legend.
 * - The left block holds real site data, assembled at build time, so it can be copied and used as-is.
 */

interface Props {
  locale?: string;
  /** This site's own six-line config, assembled at build time from `config/site.yaml`. */
  myConfig: string;
  /** Where a visitor sends their block. */
  contactEmail?: string;
}

interface FormData {
  site: string;
  owner: string;
  url: string;
  desc: string;
  image: string;
  color: string;
}

const FIELD =
  'w-full rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60 focus:bg-background focus-visible:ring-2 focus-visible:ring-primary/20';
const LABEL = 'mb-1 block text-xs text-muted-foreground';

export default function FriendRequestForm({ locale, myConfig, contactEmail }: Props) {
  const { t } = useTranslation(locale);
  const [formData, setFormData] = useState<FormData>({
    site: '',
    owner: '',
    url: '',
    desc: '',
    image: '',
    color: '#ffc0cb',
  });

  const mine = useClipboard({ timeout: 2000 });
  const yours = useClipboard({ timeout: 2000 });

  const generated = useMemo(
    () =>
      [
        `site: ${formData.site || t('friends.sitePlaceholder')}`,
        `url: ${formData.url || 'https://example.com'}`,
        `owner: ${formData.owner || t('friends.ownerPlaceholder')}`,
        `desc: ${formData.desc || t('friends.descPlaceholder')}`,
        `image: ${formData.image || 'https://example.com/avatar.jpg'}`,
        `color: "${formData.color || '#ffc0cb'}"`,
      ].join('\n'),
    [formData, t],
  );

  const handleChange = useCallback((event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  }, []);

  const mailto = useMemo(() => {
    if (!contactEmail) return undefined;
    const subject = encodeURIComponent(t('friends.mailSubject'));
    const body = encodeURIComponent(generated);
    return `mailto:${contactEmail}?subject=${subject}&body=${body}`;
  }, [contactEmail, generated, t]);

  return (
    <div className="friends-exchange">
      {/* Left: what the visitor takes. */}
      <section className="friends-col friends-col-mine">
        <header className="friends-col-head">
          <h2 className="friends-col-title">{t('friends.mySite')}</h2>
          <p className="friends-col-note">{t('friends.mySiteNote')}</p>
        </header>

        <pre className="friends-code">{myConfig}</pre>

        <button type="button" className="friends-action" onClick={() => mine.copy(myConfig)}>
          {mine.copied ? t('friends.copied') : t('friends.copyMine')}
        </button>
      </section>

      {/* Right: what the visitor gives. */}
      <section className="friends-col friends-col-yours">
        <header className="friends-col-head">
          <h2 className="friends-col-title">{t('friends.yourSite')}</h2>
          <p className="friends-col-note">{t('friends.yourSiteNote')}</p>
        </header>

        <div className="friends-fields">
          <div>
            <label htmlFor="friend-site" className={LABEL}>
              {t('friends.siteName')}
            </label>
            <input
              id="friend-site"
              name="site"
              value={formData.site}
              onChange={handleChange}
              className={FIELD}
              placeholder={t('friends.sitePlaceholder')}
            />
          </div>
          <div>
            <label htmlFor="friend-owner" className={LABEL}>
              {t('friends.ownerName')}
            </label>
            <input
              id="friend-owner"
              name="owner"
              value={formData.owner}
              onChange={handleChange}
              className={FIELD}
              placeholder={t('friends.ownerPlaceholder')}
            />
          </div>
          <div className="friends-field-wide">
            <label htmlFor="friend-url" className={LABEL}>
              {t('friends.siteUrl')}
            </label>
            <input
              id="friend-url"
              name="url"
              type="url"
              value={formData.url}
              onChange={handleChange}
              className={FIELD}
              placeholder="https://your-site.com"
            />
          </div>
          <div className="friends-field-wide">
            <label htmlFor="friend-desc" className={LABEL}>
              {t('friends.siteDesc')}
            </label>
            <textarea
              id="friend-desc"
              name="desc"
              rows={2}
              value={formData.desc}
              onChange={handleChange}
              className={cn(FIELD, 'resize-none')}
              placeholder={t('friends.descPlaceholder')}
            />
          </div>
          <div>
            <label htmlFor="friend-image" className={LABEL}>
              {t('friends.avatarUrl')}
            </label>
            <input
              id="friend-image"
              name="image"
              type="url"
              value={formData.image}
              onChange={handleChange}
              className={FIELD}
              placeholder="https://..."
            />
          </div>
          <div>
            <label htmlFor="friend-color" className={LABEL}>
              {t('friends.themeColor')}
            </label>
            <div className="friends-color">
              <input
                id="friend-color"
                name="color"
                type="color"
                value={formData.color}
                onChange={handleChange}
                className="friends-swatch"
              />
              <input
                aria-label={t('friends.themeColor')}
                name="color"
                value={formData.color}
                onChange={handleChange}
                className={cn(FIELD, 'font-mono')}
              />
            </div>
          </div>
        </div>

        <pre className="friends-code friends-code-out">{generated}</pre>

        <div className="friends-actions">
          <button type="button" className="friends-action" onClick={() => yours.copy(generated)}>
            {yours.copied ? t('friends.copied') : t('friends.copyYours')}
          </button>
          {mailto && (
            <a href={mailto} className="friends-action friends-action-quiet">
              {t('friends.mailMe')}
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
