/**
 * Build the taxonomy map from the posts themselves.
 *
 * The point is that nobody maintains this by hand. Every tag and category the site actually uses is
 * discovered by reading the frontmatter, then given a display name:
 *
 *   - tags that differ only in case or spacing are the *same* tag, and are merged into one entry
 *     ("JS", "js", " js " → one tag) with a single canonical display name;
 *   - a small, rule-based prettifier handles the common technical spellings ("js" → "JavaScript",
 *     "cpp" → "C++"), because those are the ones that look wrong next to real words;
 *   - anything the rules do not recognise keeps its original spelling, which is the safe default:
 *     an unknown tag displayed as written is never *wrong*, just unpolished.
 *
 * Output goes to `src/assets/taxonomy.generated.json`, read by `src/lib/config/taxonomy.ts`. The file
 * is committed so a clean checkout renders identically without running the script first.
 *
 * Usage: `pnpm generate:taxonomy` (also runs automatically before dev and build).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'glob';

const CONTENT_GLOB = 'src/content/blog/**/*.{md,mdx}';
const SITE_CONFIG = 'config/site.yaml';
const OVERRIDES = 'config/taxonomy.yaml';
const OUTPUT_FILE = 'src/assets/taxonomy.generated.json';

/**
 * Spellings that are wrong-looking but extremely common. Only technical names live here: a general
 * "capitalise it" rule would mangle proper nouns, and guessing is worse than leaving a tag alone.
 */
const KNOWN_DISPLAY: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  cpp: 'C++',
  'c++': 'C++',
  csharp: 'C#',
  'c#': 'C#',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  bash: 'Shell',
  shell: 'Shell',
  md: 'Markdown',
  markdown: 'Markdown',
  html5: 'HTML',
  css3: 'CSS',
  nodejs: 'Node.js',
  node: 'Node.js',
  vuejs: 'Vue',
  vue: 'Vue',
  reactjs: 'React',
  react: 'React',
  nextjs: 'Next.js',
  nuxtjs: 'Nuxt',
  tailwindcss: 'Tailwind CSS',
  tailwind: 'Tailwind CSS',
  postgres: 'PostgreSQL',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  redis: 'Redis',
  docker: 'Docker',
  k8s: 'Kubernetes',
  kubernetes: 'Kubernetes',
  nginx: 'Nginx',
  git: 'Git',
  github: 'GitHub',
  vim: 'Vim',
  vscode: 'VS Code',
  astro: 'Astro',
  vite: 'Vite',
  webpack: 'webpack',
  rust: 'Rust',
  golang: 'Go',
  go: 'Go',
  java: 'Java',
  kotlin: 'Kotlin',
  swift: 'Swift',
  php: 'PHP',
  ruby: 'Ruby',
  sql: 'SQL',
  regex: '正则表达式',
  ai: 'AI',
  llm: 'LLM',
  api: 'API',
  cli: 'CLI',
  ui: 'UI',
  ux: 'UX',
};

/** Canonical key: case and spacing carry no meaning in a tag. */
function canonicalKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Title-case a tag that has no known display name.
 *
 * Deliberately conservative: only the first letter of each hyphen/space-separated word is raised, and
 * only when the tag is entirely lower case. A tag the author already capitalised (`iOS`, `eBPF`) is
 * left exactly as written, because re-casing it is how `iOS` becomes `Ios`.
 */
function prettify(tag: string): string {
  const trimmed = tag.trim();
  if (trimmed !== trimmed.toLowerCase()) return trimmed;

  return trimmed
    .split(/([-\s]+)/)
    .map((part) => {
      if (/^[-\s]+$/.test(part) || !part) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('');
}

/** Read `categoryMap` (`中文: slug`) from site.yaml — the mapping already exists there. */
async function readCategoryMap(): Promise<Record<string, string>> {
  try {
    const raw = await fs.readFile(SITE_CONFIG, 'utf8');
    const out: Record<string, string> = {};
    let inSection = false;
    for (const line of raw.split(/\r?\n/)) {
      if (/^categoryMap:\s*$/.test(line)) {
        inSection = true;
        continue;
      }
      if (inSection && /^\S/.test(line)) break;
      if (!inSection) continue;
      const pair = line.match(/^\s{2}([^\s#:][^:]*):\s*([\w-]+)/);
      if (pair) out[pair[1].trim()] = pair[2].trim();
    }
    return out;
  } catch {
    return {};
  }
}

/** Hand-written overrides, so a generated name can always be corrected without touching code. */
async function readOverrides(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const raw = await fs.readFile(OVERRIDES, 'utf8');
    let section = '';
    for (const line of raw.split(/\r?\n/)) {
      const head = line.match(/^(\w+):\s*$/);
      if (head) {
        section = head[1];
        continue;
      }
      if (!section) continue;
      const pair = line.match(/^\s{2}([^:#\s][^:]*):\s*(.+?)\s*$/);
      if (pair) map.set(`${section}:${canonicalKey(pair[1])}`, pair[2].replace(/^['"]|['"]$/g, ''));
    }
  } catch {
    /* no overrides file is fine */
  }
  return map;
}

/**
 * Pull `tags:` and `categories:` out of a frontmatter block.
 *
 * Categories can be nested — `- [笔记, 前端, CSS]` is one post's path through the tree — so a list
 * item may itself be an inline array. Those are flattened: every level of the path is a category the
 * site shows, and dropping the outer ones would make `前端` disappear from the category list.
 */
function parseFrontmatter(text: string): { tags: string[]; categories: string[] } {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!block) return { tags: [], categories: [] };

  const unquote = (value: string) => value.trim().replace(/^['"]|['"]$/g, '');

  const readList = (name: string): string[] => {
    // Block form first ("tags:\n  - a"), then inline ("tags: [a, b]").
    const blockList = block[1].match(new RegExp(`^${name}:\\s*\\r?\\n((?:\\s*-\\s*.+\\r?\\n?)+)`, 'm'));
    if (blockList) {
      return blockList[1]
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*-\s*(.+)$/)?.[1]?.trim() ?? '')
        .filter(Boolean)
        .flatMap((item) => {
          // A nested path arrives as `[a, b, c]`; keep each level.
          const inline = item.match(/^\[(.*)\]$/);
          if (!inline) return [unquote(item)];
          return inline[1]
            .split(',')
            .map((part) => unquote(part))
            .filter(Boolean);
        });
    }
    const inline = block[1].match(new RegExp(`^${name}:\\s*\\[(.*?)\\]`, 'm'));
    if (inline) {
      return inline[1]
        .split(',')
        .map((item) => unquote(item))
        .filter(Boolean);
    }
    return [];
  };

  return { tags: readList('tags'), categories: readList('categories') };
}

async function main(): Promise<void> {
  const overrides = await readOverrides();
  const categoryMap = await readCategoryMap();

  const files = await glob(CONTENT_GLOB, { posix: true });
  const tagKeys = new Map<string, string>(); // canonical key → display name
  const tagCounts = new Map<string, number>();
  const categoryNames = new Set<string>();

  for (const file of files) {
    const text = await fs.readFile(file, 'utf8');
    const { tags, categories } = parseFrontmatter(text);

    for (const tag of tags) {
      const key = canonicalKey(tag);
      if (!key) continue;
      tagCounts.set(key, (tagCounts.get(key) ?? 0) + 1);
      // First spelling wins as the display source, then the prettifier refines it.
      if (!tagKeys.has(key)) tagKeys.set(key, tag);
    }

    for (const category of categories) categoryNames.add(category);
  }

  /*
    Start from the built-in vocabulary, then let the posts add to it.

    Seeding from `KNOWN_DISPLAY` matters: if the map only listed tags already written in a post, then
    the first time the author writes `js` the map would have no entry and the site would print `js`
    until the next build. Carrying the whole vocabulary means a tag gets its proper name the moment it
    appears, which is what "automatic" has to mean here.
  */
  const tags: Record<string, string> = {};
  for (const [key, display] of Object.entries(KNOWN_DISPLAY)) tags[key] = display;

  for (const [key, original] of [...tagKeys].sort(([a], [b]) => a.localeCompare(b))) {
    // An override wins over the built-in name; otherwise the prettifier refines the author's spelling.
    tags[key] = overrides.get(`tags:${key}`) ?? tags[key] ?? prettify(original);
  }

  const categories: Record<string, string> = {};
  for (const name of [...categoryNames].sort((a, b) => a.localeCompare(b))) {
    const key = canonicalKey(name);
    categories[key] = overrides.get(`categories:${key}`) ?? name;
  }

  // Slugs come from `categoryMap`, so the site can name a category by directory rather than by the
  // Chinese label written in the frontmatter.
  const categorySlugs: Record<string, string> = {};
  for (const [name, slug] of Object.entries(categoryMap)) {
    const key = canonicalKey(slug);
    categorySlugs[key] = overrides.get(`categorySlugs:${key}`) ?? translateFromCategories(name, categories, overrides, key);
  }

  const output = {
    $comment: 'Generated by scripts/generate-taxonomy.ts — do not edit by hand.',
    tags,
    categories,
    categorySlugs,
    stats: {
      files: files.length,
      tags: Object.keys(tags).length,
      categories: Object.keys(categories).length,
      mergedTagSpellings: tagCounts.size - tagKeys.size,
    },
  };

  await fs.mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  await fs.writeFile(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  console.log(`taxonomy: ${output.stats.tags} tags, ${output.stats.categories} categories, ${files.length} posts`);
  const merged = [...tagKeys.keys()].filter((key) => (tagCounts.get(key) ?? 0) > 0);
  if (merged.length) console.log(`  ${merged.join(', ')}`);
}

/**
 * A category's display name, preferring its Chinese label over the slug. Falls back to the slug so a
 * directory with no `categoryMap` entry still gets a name.
 */
function translateFromCategories(
  name: string,
  categories: Record<string, string>,
  overrides: Map<string, string>,
  slugKey: string,
): string {
  return overrides.get(`categorySlugs:${slugKey}`) ?? categories[canonicalKey(name)] ?? name;
}

main().catch((error) => {
  console.error('taxonomy generation failed:', error);
  process.exitCode = 1;
});
