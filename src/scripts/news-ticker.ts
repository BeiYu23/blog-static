/**
 * News strip rotator.
 *
 * The homepage news strip stacks its lines in one row and steps through them on a timer: the
 * current line slides up and out while the next arrives from below, matching the vertical rhythm of
 * a ticker rather than a carousel.
 *
 * Kept separate from the data component so the strip works without it: without this script every
 * line is still in the DOM, just stacked (the CSS falls back to showing only the first).
 */

const INTERVAL_MS = 4500;
const SLIDE_MS = 380;

function newsTickerSetup(): void {
  const root = document.querySelector<HTMLElement>('[data-news-root]');
  const track = root?.querySelector<HTMLElement>('[data-news-track]');
  if (!root || !track || root.dataset.newsReady === 'true') return;
  root.dataset.newsReady = 'true';

  const lines = [...track.querySelectorAll<HTMLElement>('.showcase-ticker-line')];
  if (lines.length < 2) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let timer: number | null = null;

  /** Show one line at a time; the others are hidden rather than removed, so layout stays stable. */
  const paint = (next: number): void => {
    lines.forEach((line, i) => {
      line.classList.toggle('is-current', i === next);
    });
  };

  const step = async (): Promise<void> => {
    if (document.hidden) return;
    const current = lines[index];
    index = (index + 1) % lines.length;
    const next = lines[index];

    if (reduceMotion.matches) {
      paint(index);
      return;
    }

    const out = current.animate(
      [
        { transform: 'translateY(0)', opacity: 1 },
        { transform: 'translateY(-100%)', opacity: 0 },
      ],
      { duration: SLIDE_MS, easing: 'cubic-bezier(0.55, 0, 0.85, 0.4)', fill: 'forwards' },
    );
    await out.finished.catch(() => undefined);
    out.cancel();

    paint(index);

    const incoming = next.animate(
      [
        { transform: 'translateY(100%)', opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      { duration: SLIDE_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
    await incoming.finished.catch(() => undefined);
  };

  const start = (): void => {
    if (timer !== null) return;
    timer = window.setInterval(() => void step(), INTERVAL_MS);
  };
  const stop = (): void => {
    if (timer === null) return;
    window.clearInterval(timer);
    timer = null;
  };

  paint(0);
  start();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  document.addEventListener('astro:before-swap', stop, { once: true });
}

newsTickerSetup();
document.addEventListener('astro:page-load', newsTickerSetup);
