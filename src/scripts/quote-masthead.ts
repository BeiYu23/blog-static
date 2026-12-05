/**
 * Random one-liners for the sider masthead, as a continuous marquee.
 *
 * Fetches a batch from hitokoto.cn (JSON, CORS-open) and renders every quote in full into a track
 * that scrolls left without stopping. The track is duplicated and the animation travels exactly one
 * copy's width, so the loop has no seam and no restart.
 *
 * Details that matter:
 * - The speed is fixed in pixels per second, not as a duration: a longer batch must not scroll
 *   faster than a short one.
 * - Requests are cache-busted — the API answers identical URLs from cache, which made a whole batch
 *   come back as the same sentence.
 * - The marquee pauses while the tab is hidden instead of animating off screen.
 * - With `prefers-reduced-motion` the first quote is shown statically.
 */

const ENDPOINT = 'https://v1.hitokoto.cn/?encode=json&max_length=34';
const BATCH = 10;
const REQUEST_TIMEOUT_MS = 6000;
/** Constant reading speed: a quote crosses the strip at about 55px per second. */
const PX_PER_SECOND = 55;
const SEPARATOR = '·';

interface Quote {
  text: string;
  from?: string;
}

async function fetchQuote(): Promise<Quote | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    // `no-store` plus a nonce: the API answers identical URLs from cache, which would make the whole
    // batch one repeated sentence.
    const response = await fetch(`${ENDPOINT}&_=${Date.now()}${Math.random().toString(36).slice(2, 8)}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { hitokoto?: unknown; from?: unknown };
    const text = typeof payload.hitokoto === 'string' ? payload.hitokoto.trim() : '';
    if (!text) return null;
    return { text, from: typeof payload.from === 'string' ? payload.from : undefined };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch the batch in parallel; a few failures still leave a usable track. */
async function fetchBatch(): Promise<Quote[]> {
  const results = await Promise.allSettled(Array.from({ length: BATCH }, () => fetchQuote()));
  const quotes: Quote[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) quotes.push(result.value);
  }
  // De-duplicate: the API occasionally returns the same line twice in a row.
  const seen = new Set<string>();
  return quotes.filter((quote) => {
    if (seen.has(quote.text)) return false;
    seen.add(quote.text);
    return true;
  });
}

function createItem(quote: Quote): HTMLElement {
  const item = document.createElement('span');
  item.className = 'home-masthead-item';
  item.textContent = quote.text;
  if (quote.from) item.title = quote.from;
  return item;
}

function quoteMastheadSetup(): void {
  const root = document.querySelector<HTMLElement>('[data-quote-root]');
  const track = root?.querySelector<HTMLElement>('[data-quote-track]');
  if (!root || !track || root.dataset.quoteReady === 'true') return;
  root.dataset.quoteReady = 'true';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const render = (quotes: Quote[]): void => {
    track.replaceChildren();

    if (reduceMotion.matches) {
      // Static: one line, no scrolling.
      track.append(createItem(quotes[0]));
      return;
    }

    // Two copies back to back. The animation travels exactly one copy, so the second is already in
    // place when the first leaves — no gap and no jump back.
    for (const quote of [...quotes, ...quotes]) {
      track.append(createItem(quote));
      const separator = document.createElement('span');
      separator.className = 'home-masthead-sep';
      separator.textContent = SEPARATOR;
      separator.setAttribute('aria-hidden', 'true');
      track.append(separator);
    }

    // Measure one copy (half the track) and derive the travel distance and duration from it, so the
    // speed stays constant however long the sentences turn out to be.
    requestAnimationFrame(() => {
      const copyWidth = track.scrollWidth / 2;
      if (!copyWidth) return;
      track.style.setProperty('--marquee-distance', `-${copyWidth}px`);
      track.style.setProperty('--marquee-duration', `${copyWidth / PX_PER_SECOND}s`);
    });
  };

  void fetchBatch().then((quotes) => {
    if (quotes.length === 0) return; // Keep the server-rendered fallback.
    render(quotes);

    // Re-render when the motion preference changes; the static and scrolling layouts differ.
    reduceMotion.addEventListener('change', () => render(quotes));
  });

  document.addEventListener('visibilitychange', () => {
    track.classList.toggle('is-paused', document.hidden);
  });
}

quoteMastheadSetup();
document.addEventListener('astro:page-load', quoteMastheadSetup);
