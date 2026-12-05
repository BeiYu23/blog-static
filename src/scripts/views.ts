/**
 * Client-side view counter.
 *
 * Third-party counters are tried in the configured order and the first success wins, so a service
 * that is down costs one timeout instead of an empty number. Counts are cached in `localStorage`
 * so a returning visitor sees the last known value immediately, even offline.
 *
 * Every provider resolves to the same shape. A missing field means "this provider does not report
 * that figure", which is different from zero.
 */

export interface ViewCounts {
  sitePv?: number;
  pagePv?: number;
}

/** Versioned so a change of providers cannot read a stale, incompatible value. */
const CACHE_KEY = 'koharu:views:v1';
const REQUEST_TIMEOUT_MS = 5000;

const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

// ── Providers ─────────────────────────────────────────────────────────────────

/**
 * Vercount: JSON, reports both figures, and records the visit as a side effect of the request.
 * It separates pages by the URL it receives, so the real page URL has to be sent.
 */
async function fromVercount(signal: AbortSignal): Promise<ViewCounts> {
  const response = await fetch('https://events.vercount.one/api/v2/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: window.location.href, isNewUv: false }),
    signal,
  });
  if (!response.ok) throw new Error(`vercount ${response.status}`);
  const payload = (await response.json()) as { data?: { site_pv?: unknown; page_pv?: unknown } };
  if (!payload.data) throw new Error('vercount: empty payload');
  return { sitePv: num(payload.data.site_pv), pagePv: num(payload.data.page_pv) };
}

/**
 * Busuanzi: JSONP only, and it rejects requests that arrive without a Referer. A `<script>` sends
 * one; `fetch` would not. It cannot be aborted, so it carries its own timeout.
 */
function fromBusuanzi(): Promise<ViewCounts> {
  return new Promise((resolve, reject) => {
    const callbackName = `__koharuBusuanzi${Date.now()}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      delete (window as unknown as Record<string, unknown>)[callbackName];
      script.remove();
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const timer = setTimeout(() => fail('busuanzi: timeout'), REQUEST_TIMEOUT_MS);

    (window as unknown as Record<string, unknown>)[callbackName] = (data: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({ sitePv: num(data.site_pv), pagePv: num(data.page_pv) });
    };

    script.src = `https://busuanzi.ibruce.info/busuanzi?jsonpCallback=${callbackName}`;
    script.onerror = () => fail('busuanzi: network error');
    document.head.appendChild(script);
  });
}

/**
 * abacus.jasoncameron.dev: the maintained successor to countapi.xyz. JSON, `Access-Control-Allow-
 * Origin: *`, and `/hit/{namespace}/{key}` increments while returning the new value.
 *
 * It has no concept of "this page plus the whole site", so the two figures are two counters: one
 * keyed `site`, one keyed by the path. That costs an extra request, which is why it is last.
 *
 * (`hits.sh` was the original third option; it answers 400 for a bare host and sends no CORS
 * header, so a browser cannot read its number at all.)
 */
async function fromAbacus(signal: AbortSignal): Promise<ViewCounts> {
  // One namespace per site, so two blogs cannot share a counter.
  const namespace = window.location.host.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
  const pageKey = (window.location.pathname.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home').slice(-60);

  const hit = async (key: string): Promise<number> => {
    const response = await fetch(`https://abacus.jasoncameron.dev/hit/${namespace}/${key}`, { signal });
    if (!response.ok) throw new Error(`abacus ${response.status}`);
    const payload = (await response.json()) as { value?: unknown };
    if (typeof payload.value !== 'number') throw new Error('abacus: unparsable value');
    return payload.value;
  };

  // Sequential rather than parallel: the page figure is what the article header needs, and one
  // request is enough to prove the provider is alive.
  const pagePv = await hit(pageKey);
  const sitePv = await hit('site');
  return { pagePv, sitePv };
}

/** Provider table. Each entry gets an abort signal; the JSONP one ignores it, being unabortable. */
const PROVIDERS: Record<string, (signal: AbortSignal) => Promise<ViewCounts>> = {
  vercount: fromVercount,
  busuanzi: () => fromBusuanzi(),
  abacus: fromAbacus,
};

// ── Cache ─────────────────────────────────────────────────────────────────────

function readCache(): ViewCounts | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as ViewCounts) : null;
  } catch {
    return null;
  }
}

function writeCache(counts: ViewCounts): void {
  try {
    // Merge, so a provider that only knows the site total does not erase a known page count.
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ ...(readCache() ?? {}), ...counts }));
  } catch {
    // Private mode: the number still renders, it just will not survive a reload.
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────────

/**
 * Compact Chinese units. `w`/`k` read as English shorthand and sit oddly in a Chinese UI, and a
 * seven-digit count is unreadable at this size — 7246.7万 says the same thing at a glance.
 */
const formatCount = (value: number): string => {
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, '');
  if (value >= 100_000_000) return `${trim(value / 100_000_000)}亿`;
  if (value >= 10_000) return `${trim(value / 10_000)}万`;
  if (value >= 1_000) return `${trim(value / 1_000)}千`;
  return String(value);
};

/** Fill every element on the page that asks for a figure. */
function paint(counts: ViewCounts): void {
  for (const node of document.querySelectorAll<HTMLElement>('[data-view-count]')) {
    const value = node.dataset.viewCount === 'page' ? counts.pagePv : counts.sitePv;
    if (typeof value !== 'number') continue;
    node.textContent = formatCount(value);
    // The wrapper starts hidden so a failed lookup leaves no dangling label.
    node.closest<HTMLElement>('[data-view-wrapper]')?.removeAttribute('hidden');
  }
}

// ── Orchestration ─────────────────────────────────────────────────────────────

let inFlight: Promise<void> | null = null;

/** Try providers in order; the first one that answers wins. */
async function resolveCounts(providers: string[], signal: AbortSignal): Promise<void> {
  for (const name of providers) {
    const provider = PROVIDERS[name];
    if (!provider) continue;
    try {
      const counts = await provider(signal);
      if (typeof counts.sitePv === 'number' || typeof counts.pagePv === 'number') {
        writeCache(counts);
        paint(counts);
        return;
      }
    } catch {
      // Fall through to the next provider. Failures stay quiet on purpose: a counter is decoration,
      // and an error notice over it would be worse than a missing digit.
    }
  }
}

async function start(): Promise<void> {
  if (inFlight) return inFlight;

  const configNode = document.querySelector<HTMLElement>('[data-views-providers]');
  if (!configNode) return;

  let providers: string[] = [];
  try {
    providers = JSON.parse(configNode.dataset.viewsProviders ?? '[]') as string[];
  } catch {
    return;
  }
  if (providers.length === 0) return;

  // Show the last known number first, so the figure does not pop in after the request settles.
  const cached = readCache();
  if (cached) paint(cached);

  const controller = new AbortController();
  inFlight = resolveCounts(providers, controller.signal).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

start();
document.addEventListener('astro:page-load', start);
