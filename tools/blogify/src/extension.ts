/**
 * Blogify — turn a note into a blog post.
 *
 * Right-click a Markdown file, pick "Blogify: 生成博客文章", and the note goes to the configured
 * model, which returns a properly formatted post. The prose is left alone; only frontmatter and
 * Markdown formatting are decided by the model.
 *
 * Where the result goes:
 *   `blogify.outputDir` (default `src/content/blog`) + the chosen category's slug directory.
 * If the note already lives inside the content tree, it is transformed in place instead — that is
 * the "I wrote it as a post and forgot the frontmatter" case.
 */

import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { buildPrompt, parseResult, renderPost } from './prompt';
import { chat, type ProviderConfig, type ProviderKind } from './providers';

/** `YYYY-MM-DD HH:mm:ss` in local time — the exact shape the blog's schema parses. */
function nowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Read `categoryMap` out of `config/site.yaml` without a YAML parser.
 *
 * Kept as a lookup table, not as the source of the category list: the folders under the content
 * directory are what the site actually has, so that is what the picker is built from. This map is
 * only used to translate a folder slug back into the Chinese name the frontmatter needs.
 */
async function readCategoryMap(root: string): Promise<Record<string, string>> {
  try {
    const raw = await fs.readFile(path.join(root, 'config', 'site.yaml'), 'utf8');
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

/**
 * Scan the content directory for category folders.
 *
 * The folders are the source of truth: a category exists on the site because a directory exists for
 * it, not because a mapping was written in YAML. Listing what is actually on disk means the picker
 * can never offer a category with nowhere to put the file, and never hides one the author has just
 * created by making a folder.
 *
 * Directory names are slugs (`someone`, `note/front-end`), so the Chinese label is looked up in
 * `categoryMap`; unmapped folders keep their slug as the label, which is visible enough to fix.
 */
interface CategoryOption extends vscode.QuickPickItem {
  /** Chinese name written into the frontmatter. */
  label: string;
  /** Relative directory under the content root, also the `link` prefix. */
  slug: string;
}

async function scanCategoryDirs(contentRoot: string, nameBySlug: Record<string, string>): Promise<CategoryOption[]> {
  // Invert `中文: slug` so a folder can be turned back into the name the frontmatter needs.
  const slugToName = new Map<string, string>();
  for (const [name, slug] of Object.entries(nameBySlug)) slugToName.set(slug, name);

  const found: CategoryOption[] = [];

  const walk = async (dir: string, relative: string, depth: number): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      // Hidden and underscore-prefixed directories are not content (the blog glob skips `_*` too).
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;

      const slug = relative ? `${relative}/${entry.name}` : entry.name;

      /*
        A top-level folder named after a locale is a language tree, not a category: its subfolders
        are the categories, mirrored per language. Skip it entirely rather than listing it, and do
        not descend into it either — a zh-only site has no use for either half.
      */
      if (!relative && /^(en|ja|ko|zh|zh-cn|zh-tw)$/i.test(entry.name)) continue;

      const known = slugToName.get(slug);

      found.push({
        label: known ?? entry.name,
        description: known ? `/${slug}` : `/${slug}（未在 categoryMap 中映射，将使用目录名）`,
        slug,
      });

      // Two levels is enough for `note/front-end` without turning the picker into a filesystem dump.
      if (depth < 1) await walk(path.join(dir, entry.name), slug, depth + 1);
    }
  };

  await walk(contentRoot, '', 0);

  // Deduplicate: a folder listed as both a parent and reachable another way should appear once.
  const seen = new Set<string>();
  return found.filter((option) => {
    if (seen.has(option.slug)) return false;
    seen.add(option.slug);
    return true;
  });
}

/** Existing tags across the content tree, offered to the model so it reuses rather than invents. */
async function readKnownTags(contentRoot: string): Promise<string[]> {
  const tags = new Set<string>();
  const walk = async (dir: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!/\.(md|mdx)$/i.test(entry.name)) continue;
      const text = await fs.readFile(full, 'utf8').catch(() => '');
      const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (!block) continue;
      const tagSection = block[1].match(/^tags:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)/m);
      if (!tagSection) continue;
      for (const line of tagSection[1].split(/\r?\n/)) {
        const tag = line.match(/^\s*-\s*(.+)$/);
        if (tag) tags.add(tag[1].trim().replace(/^['"]|['"]$/g, ''));
      }
    }
  };
  await walk(contentRoot);
  return [...tags].sort();
}

/** Title from the first `# heading`, else the filename. */
function deriveTitle(markdown: string, fileName: string): string {
  const heading = markdown.match(/^\s*#\s+(.+)$/m);
  if (heading) return heading[1].trim();
  return path.basename(fileName, path.extname(fileName));
}

/** Strip a leading H1: the page already renders the title. */
function stripLeadingH1(markdown: string): string {
  return markdown.replace(/^\s*#\s+.+\r?\n+/, '');
}

function providerConfig(): ProviderConfig {
  const cfg = vscode.workspace.getConfiguration('blogify');
  const kind = cfg.get<ProviderKind>('provider.kind', 'openai');
  const config: ProviderConfig = {
    kind,
    baseUrl: cfg.get<string>('provider.baseUrl', 'https://api.openai.com/v1'),
    model: cfg.get<string>('provider.model', 'gpt-4o-mini'),
    apiKey: cfg.get<string>('provider.apiKey', ''),
    temperature: cfg.get<number>('provider.temperature', 0.3),
    timeoutMs: cfg.get<number>('provider.timeoutMs', 120000),
  };
  if (kind === 'custom') {
    config.bodyTemplate = cfg.get<string>('provider.bodyTemplate', '');
    config.replyPath = cfg.get<string>('provider.replyPath', '');
    const headers = cfg.get<Record<string, string>>('provider.headers', {});
    if (headers && Object.keys(headers).length > 0) config.headers = headers;
  }
  return config;
}

/**
 * Validate the settings before spending a request.
 *
 * An unconfigured extension used to fail deep inside the HTTP call with "fetch failed", which reads
 * like a network problem even though the cause is an empty `baseUrl`. Checking here turns it into a
 * message that says what to fix, and offers to open the settings.
 */
async function preflight(): Promise<boolean> {
  const config = providerConfig();
  const problems: string[] = [];

  if (!config.baseUrl.trim()) problems.push('baseUrl 为空');
  if (!config.model.trim()) problems.push('model 为空');
  if (config.kind === 'custom' && !config.bodyTemplate) problems.push('custom 模式缺 bodyTemplate');
  if (config.kind === 'custom' && !config.replyPath) problems.push('custom 模式缺 replyPath');

  if (problems.length === 0) return true;

  const open = '打开设置';
  const choice = await vscode.window.showErrorMessage(
    `Blogify: 配置不完整（${problems.join('，')}）。点「打开设置」填 baseUrl / model / apiKey。`,
    open,
  );
  if (choice === open) {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'blogify');
  }
  return false;
}

/**
 * The command body.
 *
 * Every failure path ends in a visible message: a thrown error inside `withProgress` is swallowed by
 * the progress UI, and the command then completes with no output at all — which is indistinguishable
 * from "the menu item did nothing". The `try` here exists to turn that silence into a report.
 */
async function blogify(uri?: vscode.Uri): Promise<void> {
  const target = uri ?? vscode.window.activeTextEditor?.document.uri;
  if (!target) {
    void vscode.window.showWarningMessage('Blogify: 先打开一个 Markdown 文件，或右键点击它。');
    return;
  }

  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) {
    void vscode.window.showErrorMessage('Blogify: 需要打开一个文件夹作为工作区（要能读到 config/site.yaml）。');
    return;
  }

  try {
    if (!(await preflight())) return;

    const outputDir = vscode.workspace.getConfiguration('blogify').get<string>('outputDir', 'src/content/blog');
    const contentRoot = path.isAbsolute(outputDir) ? outputDir : path.join(root, outputDir);

    const source = await fs.readFile(target.fsPath, 'utf8');
    const categoryMap = await readCategoryMap(root);

    // The picker is built from the folders that actually exist, so it cannot offer a category with
    // nowhere to write. `categoryMap` is consulted only for the Chinese label.
    const options = await scanCategoryDirs(contentRoot, categoryMap);
    if (options.length === 0) {
      const create = '新建文件夹';
      const choice = await vscode.window.showErrorMessage(
        `Blogify: ${path.relative(root, contentRoot)} 下没有任何分类文件夹。先建一个目录，比如 someone/。`,
        create,
      );
      if (choice === create) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(contentRoot));
      return;
    }

    const picked = await vscode.window.showQuickPick(options, {
      title: 'Blogify — 归到哪个分类？',
      placeHolder: '列表来自内容目录下的文件夹；决定 frontmatter 的 categories 与输出位置',
      matchOnDescription: true,
    });
    if (!picked) return;

    const category = picked.label;
    const slugDir = picked.slug;
    const linkPrefix = slugDir || 'post';

    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Blogify 正在生成…', cancellable: false },
      async (progress) => {
        progress.report({ message: '读取现有标签…' });
        const knownTags = await readKnownTags(contentRoot);

        progress.report({ message: `调用模型 ${providerConfig().model}…` });
        const prompt = buildPrompt(stripLeadingH1(source), {
          title: deriveTitle(source, target.fsPath),
          categories: [category],
          knownTags,
          now: nowStamp(),
          linkPrefix,
        });

        const reply = await chat(providerConfig(), prompt);
        progress.report({ message: '解析返回…' });
        const parsed = parseResult(reply);
        const rendered = renderPost(parsed);

        /*
          Where the file ends up.

          The common case is a note written straight into the content tree, and the expected result is
          that the same file is rewritten — the author is formatting the post they just wrote, not
          making a copy of it. So a file that already sits under the chosen category is overwritten in
          place (that includes one sitting loose at the content root: it gets the frontmatter it was
          missing).

          Anything else — a note in Obsidian, on the desktop, in a drafts folder — is copied to the
          category directory, where an existing file of the same name is replaced rather than failed
          on. Overwriting is the requested behaviour; a silent rename would leave two posts with the
          same title and one of them stale.
        */
        const targetDir = path.join(contentRoot, slugDir);
        const alreadyThere = !path.relative(targetDir, target.fsPath).startsWith('..');
        const outPath = alreadyThere ? target.fsPath : path.join(targetDir, path.basename(target.fsPath));

        progress.report({ message: '写入文件…' });
        await fs.mkdir(path.dirname(outPath), { recursive: true });

        // Say so when a file is replaced, so overwriting is never a surprise.
        const existed = await fs
          .stat(outPath)
          .then((stat) => stat.isFile())
          .catch(() => false);

        await fs.writeFile(outPath, rendered, 'utf8');

        /*
          Moving a loose draft into a category leaves the original behind, which the site would then
          render as a second post without frontmatter. Remove it — after the new file is written, so a
          failed move can never lose the author's text.
        */
        if (!alreadyThere) {
          await fs.rm(target.fsPath, { force: true }).catch(() => undefined);
        }

        const doc = await vscode.workspace.openTextDocument(outPath);
        await vscode.window.showTextDocument(doc, { preview: false });

        const relative = path.relative(root, outPath).replaceAll('\\', '/');
        void vscode.window.showInformationMessage(`Blogify: 已${existed ? '覆盖' : '生成'} ${relative}`);
      },
    );
  } catch (error) {
    // The message is the deliverable here: without it the command looks like it did nothing.
    const detail = error instanceof Error ? error.message : String(error);
    const open = '打开设置';
    const choice = await vscode.window.showErrorMessage(`Blogify 失败：${detail}`, open, '打开输出面板');
    if (choice === open) {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'blogify');
    } else if (choice === '打开输出面板') {
      await vscode.commands.executeCommand('workbench.action.output.toggleOutput');
    }
    // Also write it out, so a truncated notification can still be read in full.
    console.error('[blogify]', error);
  }
}

/**
 * Offline self-check: run the parser and renderer against a canned model reply.
 *
 * The interesting failures here are not network failures — they are "the model answered in a shape
 * the parser did not expect". This exercises that half of the pipeline with no API key, so the
 * parser can be debugged on any machine.
 */
async function selfCheck(): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  const outputDir = vscode.workspace.getConfiguration('blogify').get<string>('outputDir', 'src/content/blog');
  const contentRoot = path.isAbsolute(outputDir) ? outputDir : path.join(root, outputDir);
  const categoryMap = await readCategoryMap(root);
  const options = await scanCategoryDirs(contentRoot, categoryMap);
  const categories = options.map((option) => option.label);
  const knownTags = await readKnownTags(contentRoot);
  const firstCategory = categories[0] ?? '随笔';
  const firstSlug = options[0]?.slug ?? 'post';

  const prompt = buildPrompt('# 测试标题\n\n这是一段正文。', {
    title: '测试标题',
    categories: [firstCategory],
    knownTags,
    now: nowStamp(),
    linkPrefix: firstSlug,
  });

  // Shaped like a real reply, so the parser is what gets exercised.
  const canned = [
    '---',
    'title: 测试标题',
    `link: ${firstSlug}/test`,
    `date: ${nowStamp()}`,
    'categories:',
    `  - ${firstCategory}`,
    'tags:',
    '  - 测试',
    'description: 一段用于验证的说明',
    '---',
    '',
    '这是一段正文。',
  ].join('\n');

  const lines = [
    `工作区：${root}`,
    `可用分类：${categories.length > 0 ? categories.join('、') : '（未读到 categoryMap）'}`,
    `已有标签：${knownTags.length} 个`,
    '',
    '--- Prompt 正文部分 ---',
    prompt.user,
    '',
    '--- 解析 + 渲染结果 ---',
  ];

  try {
    const parsed = parseResult(canned);
    lines.push(
      `title: ${parsed.frontmatter.title}`,
      `link: ${parsed.frontmatter.link}`,
      `categories: ${parsed.frontmatter.categories.join(', ')}`,
      `tags: ${parsed.frontmatter.tags.join(', ')}`,
      `description: ${parsed.frontmatter.description}`,
      `正文长度: ${parsed.body.length}`,
      '',
      renderPost(parsed),
      '',
      '解析与渲染都正常。',
    );
  } catch (error) {
    lines.push(`自检失败：${error instanceof Error ? error.message : String(error)}`);
  }

  const doc = await vscode.workspace.openTextDocument({ content: lines.join('\n'), language: 'markdown' });
  await vscode.window.showTextDocument(doc, { preview: false });
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('blogify.generate', (uri?: vscode.Uri) => blogify(uri)),
    vscode.commands.registerCommand('blogify.selfCheck', () => selfCheck()),
  );
}

export function deactivate(): void {
  /* nothing to tear down */
}
