/**
 * The prompt sent to the model, and the parsing of what comes back.
 *
 * Kept in its own module so the prompt can be reviewed, diffed and tested without touching editor
 * plumbing. The contract is deliberately narrow: the model may rewrite *frontmatter* and may
 * normalise *formatting*, but it must not touch the prose.
 */

export interface BlogFrontmatter {
  title: string;
  link: string;
  date: string;
  categories: string[];
  tags: string[];
  description: string;
  updated?: string;
}

export interface BlogifyResult {
  frontmatter: BlogFrontmatter;
  /** The article body, as the model returned it. */
  body: string;
}

export interface PromptContext {
  /** Title of the note, usually taken from the first heading or the filename. */
  title: string;
  /** Category slugs the site actually uses, so the model picks a real one. */
  categories: string[];
  /** Existing tags, offered as a vocabulary so tags stay consolidated. */
  knownTags: string[];
  /** `YYYY-MM-DD HH:mm:ss` in the site's timezone. */
  now: string;
  /** Directory the post will live in, used to derive `link`. */
  linkPrefix: string;
}

/**
 * The instruction block.
 *
 * Written as a specification rather than a wish: the frontmatter field list, the exact literal
 * shapes, and an explicit list of what must not change. Models asked to "format a blog post" tend to
 * rewrite the prose; naming the prohibition and repeating it at the end is what keeps the body
 * intact.
 */
export function buildPrompt(markdown: string, context: PromptContext): { system: string; user: string } {
  const system = [
    'You convert a personal note into a blog post for a static Astro blog.',
    '',
    'HARD RULES — violating any of these makes the output unusable:',
    '1. DO NOT rewrite, shorten, expand, reorder, or "improve" the prose. The body text is the author\'s own writing and must survive verbatim.',
    '2. You MAY fix Markdown formatting: heading levels, list markers, code fence languages, blank lines between blocks, trailing whitespace, table alignment.',
    '3. You MAY add a `description` (one sentence summarising the note) and choose `categories` and `tags`.',
    '4. You MUST output exactly two blocks: a YAML frontmatter block fenced by `---`, then the article body. Nothing before, nothing after, no explanation.',
    '',
    'Frontmatter fields, in this order:',
    '  title:       string. Use the given title unless the note clearly states a better one.',
    `  link:        string. Exactly \`${context.linkPrefix}/<slug>\`; slug is lowercase ASCII with hyphens, derived from the title.`,
    '  date:        string. Use the given date verbatim. Format is `YYYY-MM-DD HH:mm:ss`.',
    '  categories:  array of strings. Pick ONE from the allowed list given below. Use the exact Chinese name.',
    '  tags:        array of strings. 2–5 tags. Reuse an existing tag when it fits; only invent one when nothing matches.',
    '  description: string. One sentence, no trailing period needed, under 60 characters.',
    '',
    'Body formatting rules:',
    "  - Keep the author's paragraphs, examples, and wording untouched.",
    '  - Use `##` for top-level sections; never `#` (the page already prints the title as an H1).',
    '  - One blank line between blocks. No trailing spaces.',
    '  - Preserve code blocks exactly as written; only add a language tag if one is missing and obvious.',
  ].join('\n');

  const user = [
    `Title: ${context.title}`,
    `Date: ${context.now}`,
    `Link prefix: ${context.linkPrefix}`,
    `Allowed categories: ${context.categories.join(', ')}`,
    context.knownTags.length > 0 ? `Existing tags: ${context.knownTags.join(', ')}` : 'Existing tags: (none yet)',
    '',
    'Note to convert:',
    '```markdown',
    markdown.trim(),
    '```',
  ].join('\n');

  return { system, user };
}

/** Strip the fences a model sometimes wraps the whole answer in. */
function unfence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md|yaml)?\s*\n([\s\S]*?)\n```$/);
  return match ? match[1] : trimmed;
}

function parseScalar(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

/** `[a, b]` or a YAML block list already handled by the caller; this covers the inline form. */
function parseInlineList(value: string): string[] {
  const inner = value.trim().replace(/^\[|\]$/g, '');
  return inner
    .split(',')
    .map((item) => parseScalar(item))
    .filter(Boolean);
}

/**
 * Parse the model's answer into frontmatter + body.
 *
 * Written by hand rather than with a YAML library: the shape is six known keys, and a tolerant
 * reader means one stray quote does not throw away the whole conversion. Anything unparseable is
 * reported so the editor can show it instead of silently writing a broken post.
 */
export function parseResult(raw: string): BlogifyResult {
  const text = unfence(raw);
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error('The model did not return a frontmatter block. Nothing was written.');

  const [, head, rest] = match;
  const fields: Record<string, string | string[]> = {};
  let currentKey: string | null = null;
  let listBuffer: string[] = [];

  const flushList = () => {
    if (currentKey && listBuffer.length > 0) fields[currentKey] = listBuffer;
    listBuffer = [];
  };

  for (const line of head.split(/\r?\n/)) {
    if (!line.trim()) continue;

    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && currentKey) {
      listBuffer.push(parseScalar(item[1]));
      continue;
    }

    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!pair) continue;

    flushList();
    const [, key, value] = pair;
    currentKey = key;
    if (!value.trim()) {
      // Key with no inline value: expect a block list to follow.
      fields[key] = [];
      continue;
    }
    fields[key] = value.trim().startsWith('[') ? parseInlineList(value) : parseScalar(value);
  }
  flushList();

  const asString = (key: string, fallback = ''): string => {
    const value = fields[key];
    return typeof value === 'string' ? value : Array.isArray(value) ? value.join(', ') : fallback;
  };
  const asList = (key: string): string[] => {
    const value = fields[key];
    if (Array.isArray(value)) return value;
    return typeof value === 'string' && value ? [value] : [];
  };

  const frontmatter: BlogFrontmatter = {
    title: asString('title'),
    link: asString('link'),
    date: asString('date'),
    categories: asList('categories'),
    tags: asList('tags'),
    description: asString('description'),
  };
  const updated = asString('updated');
  if (updated) frontmatter.updated = updated;

  if (!frontmatter.title) throw new Error('The model returned an empty title. Nothing was written.');
  if (frontmatter.categories.length === 0) throw new Error('The model returned no category. Nothing was written.');

  return { frontmatter, body: rest.trim() };
}

/** Render the final file: frontmatter in the order the blog schema expects, then the body. */
export function renderPost({ frontmatter, body }: BlogifyResult): string {
  const lines = ['---', `title: ${frontmatter.title}`, `link: ${frontmatter.link}`, `date: ${frontmatter.date}`];
  if (frontmatter.updated) lines.push(`updated: ${frontmatter.updated}`);
  lines.push('categories:');
  for (const category of frontmatter.categories) lines.push(`  - ${category}`);
  if (frontmatter.tags.length > 0) {
    lines.push('tags:');
    for (const tag of frontmatter.tags) lines.push(`  - ${tag}`);
  }
  if (frontmatter.description) {
    // Quote it: a description may contain `:` or `#`, both of which would break plain YAML.
    lines.push(`description: "${frontmatter.description.replace(/"/g, '\\"')}"`);
  }
  lines.push('---', '', body, '');
  return lines.join('\n');
}
