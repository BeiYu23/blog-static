/**
 * Encrypt a post from the private vault into a committable file.
 *
 * The workflow this supports:
 *
 *   vault/someone-diary.md          ← plaintext, git-ignored, the file you actually edit
 *   vault/.env.local                ← keys, git-ignored
 *   src/content/blog/someone/...    ← the encrypted output, committed
 *
 * Running `pnpm encrypt-post vault/someone-diary.md someone-diary` produces a Markdown file whose body
 * is one AES-256-GCM ciphertext block and whose frontmatter names the key *reference*, never the key.
 *
 * Why encrypt here as well as in the rehype plugin: the build-time plugin only protects the HTML that
 * ships. The source Markdown itself is committed, so without this step the plaintext would sit in the
 * repository forever — which is exactly what "don't put the plaintext in git" rules out. This tool
 * encrypts the body before it ever reaches `src/content`.
 *
 * Usage:
 *   pnpm encrypt-post <input.md> <keyRef> [--title "..."] [--category someone] [--out <path>]
 *   pnpm encrypt-post --all            # re-encrypt every file in vault/
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { PBKDF2_ITERATIONS } from '../src/lib/crypto/constants';
import { encryptContent } from '../src/lib/crypto/encrypt';
import { resolveKey } from '../src/lib/crypto/keys';

const VAULT_DIR = 'vault';
const CONTENT_ROOT = 'src/content/blog';

interface Options {
  input: string;
  keyRef: string;
  title?: string;
  category?: string;
  out?: string;
}

/** Split `--- frontmatter --- body` without pulling in a YAML parser. */
function splitFrontmatter(text: string): { head: string; body: string } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { head: '', body: text };
  return { head: match[1], body: match[2] };
}

/** Read one scalar out of the frontmatter block. */
function readField(head: string, name: string): string | undefined {
  const match = head.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'));
  return match?.[1]?.trim().replace(/^['"]|['"]$/g, '');
}

/**
 * URL-safe slug.
 *
 * Chinese is transliterated away rather than kept: a path like `someone/加密测试.md` works on disk but
 * produces a percent-encoded URL, and every filesystem the site is built on has to agree on that
 * encoding.
 *
 * When the title has no ASCII left, a date-based name is used instead of a random one — a stable,
 * sortable slug the author can predict and link to, rather than a number that changes every run.
 */
function slugify(value: string, fallbackDate: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^\w-]+/g, '-')
    .replace(/_+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug) return slug;

  const stamp = fallbackDate.replace(/[^\d]/g, '').slice(0, 12);
  return `post-${stamp}`;
}

/** `YYYY-MM-DD HH:mm:ss` — the shape the blog's schema parses. */
function nowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function encryptOne(options: Options): Promise<string> {
  const raw = await fs.readFile(options.input, 'utf8');
  const { head, body } = splitFrontmatter(raw);

  if (!body.trim()) throw new Error(`${options.input} 没有正文，跳过。`);

  // An already-encrypted body must not be encrypted again: the ciphertext would be double-wrapped and
  // the original key would no longer open it.
  if (body.includes('class="encrypted-post"') || body.includes(':::encrypted')) {
    throw new Error(`${options.input} 看起来已经是加密内容，拒绝二次加密。`);
  }

  const { key, source } = resolveKey(options.keyRef);
  const { cipher, iv, salt } = await encryptContent(body.trim(), key);

  const title = options.title ?? readField(head, 'title') ?? path.basename(options.input, '.md');
  const category = options.category ?? readField(head, 'categories') ?? 'someone';
  const date = readField(head, 'date') ?? nowStamp();
  // An explicit `link` in the vault file is the author's own choice of URL; only fall back to the title.
  const explicitLink = readField(head, 'link');
  const slug = explicitLink ? slugify(explicitLink, date) : slugify(title, date);
  const description = readField(head, 'description');

  const lines = [
    '---',
    `title: ${title}`,
    `link: ${category}/${slug}`,
    `date: ${date}`,
    'categories:',
    `  - ${category}`,
    'tags:',
    '  - 加密',
    'encrypted: true',
    `keyRef: ${options.keyRef}`,
    ...(description ? [`description: "${description.replace(/"/g, '\\"')}"`] : []),
    '---',
    '',
    '<!--',
    '  正文已加密。原文在 vault/ 里，用 `pnpm encrypt-post` 重新生成这个文件。',
    '  解密所需的算法、迭代次数、盐与 IV 都随密文一起写在下面这个容器上。',
    '-->',
    '',
    `<div class="encrypted-post"`,
    `     data-alg="PBKDF2-SHA256/AES-256-GCM"`,
    `     data-iter="${PBKDF2_ITERATIONS}"`,
    `     data-cipher="${cipher}"`,
    `     data-iv="${iv}"`,
    `     data-salt="${salt}"`,
    '     data-pagefind-ignore></div>',
    '',
  ];

  const outPath = options.out ?? path.join(CONTENT_ROOT, category, `${slug}.md`);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, lines.join('\n'), 'utf8');

  console.log(`✓ ${options.input} → ${outPath}  (key: ${source}, ${cipher.length} 字符密文)`);
  return outPath;
}

async function encryptAll(): Promise<void> {
  let entries: string[];
  try {
    entries = await fs.readdir(VAULT_DIR);
  } catch {
    console.log(`没有 ${VAULT_DIR}/ 目录。建一个，把明文放进去。`);
    return;
  }

  const files = entries.filter((name) => name.endsWith('.md') && !name.startsWith('_'));
  if (files.length === 0) {
    console.log(`${VAULT_DIR}/ 里没有 .md 文件。`);
    return;
  }

  for (const name of files) {
    const input = path.join(VAULT_DIR, name);
    const head = splitFrontmatter(await fs.readFile(input, 'utf8')).head;
    // The reference comes from the file's own frontmatter, so one command handles a whole vault.
    const keyRef = readField(head, 'keyRef');
    if (!keyRef) {
      console.log(`- ${name} 缺少 keyRef，跳过`);
      continue;
    }
    await encryptOne({ input, keyRef, category: readField(head, 'categories') });
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes('--all')) {
    await encryptAll();
    return;
  }

  const positional = args.filter((a) => !a.startsWith('--'));
  const flag = (name: string): string | undefined => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };

  if (positional.length < 2) {
    console.error(
      [
        '用法：',
        '  pnpm encrypt-post <vault/xxx.md> <keyRef> [--title "..."] [--category someone] [--out path]',
        '  pnpm encrypt-post --all      # 重新加密 vault/ 下所有带 keyRef 的文件',
        '',
        '密钥放在 .env.local（已被 git 忽略）：',
        '  BLOGIFY_KEY_<KEYREF>=你的密钥',
      ].join('\n'),
    );
    process.exitCode = 1;
    return;
  }

  await encryptOne({
    input: positional[0],
    keyRef: positional[1],
    title: flag('title'),
    category: flag('category'),
    out: flag('out'),
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
