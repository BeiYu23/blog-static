/**
 * EncryptedPost — the lock screen for a whole-post encrypted article.
 *
 * The container's attributes carry everything a decryption needs (algorithm, iterations, salt, IV), so
 * this component does not hard-code them: an article encrypted last year still opens after the
 * defaults change.
 *
 * An unsupported algorithm is reported as such rather than as a wrong password — telling a reader
 * "wrong key" when the real problem is "your browser is talking to a client that cannot do this" sends
 * them off changing the one thing that was correct.
 */
import { useRetimer } from '@hooks/useRetimer';
import { useTranslation } from '@hooks/useTranslation';
import { Icon } from '@iconify/react';
import { decryptWith, readParams } from '@lib/crypto/decrypt';
import { cn } from '@lib/utils';
import { useCallback, useEffect, useRef, useState } from 'react';

interface EncryptedPostProps {
  element: HTMLElement;
  sanitizeHtml?: (html: string) => string;
}

type DecryptState = 'locked' | 'decrypting' | 'unlocked' | 'error' | 'unsupported';

export function EncryptedPost({ element, sanitizeHtml }: EncryptedPostProps) {
  const [state, setState] = useState<DecryptState>('locked');
  const decryptedRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const retimer = useRetimer();
  const { t } = useTranslation();

  const handleDecrypt = useCallback(async () => {
    const password = inputRef.current?.value;
    if (!password) return;

    const params = readParams(element.dataset);
    if (!params) return;

    setState('decrypting');
    const result = await decryptWith(password, params);

    if (result.unsupported) {
      setState('unsupported');
      return;
    }

    if (result.html !== null) {
      decryptedRef.current = sanitizeHtml ? sanitizeHtml(result.html) : result.html;
      setState('unlocked');
    } else {
      setState('error');
      retimer(setTimeout(() => setState('locked'), 600));
    }
  }, [element, retimer, sanitizeHtml]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') handleDecrypt();
    },
    [handleDecrypt],
  );

  // Inject the decrypted HTML once the portal unmounts (this component returns null when unlocked).
  useEffect(() => {
    if (state !== 'unlocked' || decryptedRef.current === null) return;

    element.innerHTML = decryptedRef.current;
    decryptedRef.current = null;
    element.classList.remove('encrypted-post');
    for (const attribute of ['data-alg', 'data-iter', 'data-cipher', 'data-iv', 'data-salt']) {
      element.removeAttribute(attribute);
    }
    element.removeAttribute('data-react-enhanced');

    requestAnimationFrame(() => {
      const container = document.querySelector('.custom-content');
      if (container) container.removeAttribute('data-enhanced');
      // Tell the enhancer to re-scan: the injected HTML has code blocks, math and headings of its own.
      document.dispatchEvent(new CustomEvent('content:decrypted'));
    });
  }, [state, element]);

  const params = readParams(element.dataset);
  if (!params) {
    return <div className="encrypted-post-error">Error: Missing encryption data</div>;
  }

  if (state === 'unlocked') return null;

  if (state === 'unsupported') {
    return (
      <div className="encrypted-post-locked">
        <Icon icon="ri:error-warning-fill" className="encrypted-post-icon encrypted-post-icon-error" />
        <p className="encrypted-post-title">{t('encrypted.unsupported')}</p>
        <p className="encrypted-post-subtitle">{params.alg}</p>
      </div>
    );
  }

  return (
    <div className="encrypted-post-locked">
      <Icon
        icon="ri:lock-2-fill"
        className={cn('encrypted-post-icon', state === 'error' && 'encrypted-post-icon-error')}
        aria-label={t('encrypted.post.title')}
      />
      <p className="encrypted-post-title">{t('encrypted.post.title')}</p>
      <p className="encrypted-post-subtitle">{t('encrypted.post.description')}</p>
      <div className="encrypted-post-input-group">
        <input
          ref={inputRef}
          type="password"
          className="encrypted-post-input"
          placeholder={t('encrypted.placeholder')}
          autoComplete="off"
          onKeyDown={handleKeyDown}
          disabled={state === 'decrypting'}
        />
        <button
          type="button"
          className={cn('encrypted-post-btn', state === 'error' && 'encrypted-shake')}
          onClick={handleDecrypt}
          disabled={state === 'decrypting'}
        >
          {state === 'decrypting' ? (
            <Icon icon="ri:loader-4-line" className="animate-spin" />
          ) : (
            <Icon icon="ri:lock-unlock-line" />
          )}
          <span>{t('encrypted.submit')}</span>
        </button>
      </div>
      {state === 'error' && <p className="encrypted-post-error-text">{t('encrypted.incorrect')}</p>}
    </div>
  );
}
