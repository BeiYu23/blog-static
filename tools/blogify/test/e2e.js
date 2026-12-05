/**
 * End-to-end run of the Blogify command, without VS Code and without a real model.
 *
 * Intercepts require('vscode') with the stub, starts an OpenAI-compatible mock server, points the
 * extension at it, and invokes the registered command exactly as the menu would. The assertions
 * check what actually lands on disk.
 */
const path = require('node:path');
const fs = require('node:fs/promises');
const http = require('node:http');
const Module = require('node:module');

const stub = require('./vscode-stub');
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'vscode') return require.resolve('./vscode-stub');
  return originalResolve.call(this, request, ...rest);
};

const WORK = path.resolve(__dirname, 'tmp'); // scratch workspace
const TMP_NOTE = path.join(WORK, 'my-note.md');
const CONTENT = path.join(WORK, 'src', 'content', 'blog');

const MODEL_REPLY = [
  '---',
  'title: 第一次一起做饭',
  'link: someone/first-cooking',
  'date: 2026-12-10 21:00:00',
  'categories:',
  '  - 某人',
  'tags:',
  '  - 日常',
  '  - 厨房',
  'description: 把厨房搞得一团糟，但挺开心的',
  '---',
  '',
  '今天试着一起做了饭。',
  '',
  '## 过程',
  '',
  '锅差点糊了，但最后还能吃。',
].join('\n');

let received = null;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    const parsed = JSON.parse(body);
    received = { path: req.url, auth: req.headers.authorization, body: parsed };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: MODEL_REPLY } }] }));
  });
});

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

(async () => {
  await fs.rm(WORK, { recursive: true, force: true });
  await fs.mkdir(path.join(CONTENT, 'someone'), { recursive: true });
  await fs.mkdir(path.join(WORK, 'config'), { recursive: true });

  // A real categoryMap, so the extension's YAML reader is exercised.
  await fs.writeFile(
    path.join(WORK, 'config', 'site.yaml'),
    ['site:', '  title: T', '', 'categoryMap:', '  随笔: life', '  笔记: note', '  某人: someone'].join('\n'),
    'utf8',
  );

  // Folders the picker should offer, and the ones it should ignore.
  await fs.mkdir(path.join(CONTENT, 'life'), { recursive: true });
  await fs.mkdir(path.join(CONTENT, 'note', 'front-end'), { recursive: true });
  await fs.mkdir(path.join(CONTENT, '_drafts'), { recursive: true });
  await fs.mkdir(path.join(CONTENT, '.obsidian'), { recursive: true });
  await fs.mkdir(path.join(CONTENT, 'en'), { recursive: true });

  // A note outside the content tree: the "write in Obsidian, then blogify" case.
  await fs.writeFile(TMP_NOTE, '# 第一次一起做饭\n\n今天试着一起做了饭。\n\n## 过程\n\n锅差点糊了，但最后还能吃。\n', 'utf8');

  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;

  stub.__state.workspaceRoot = WORK;
  stub.__state.quickPickAnswer = '某人';
  stub.__state.config = {
    'blogify.provider.kind': 'openai',
    'blogify.provider.baseUrl': `http://127.0.0.1:${port}/v1`,
    'blogify.provider.model': 'test-model',
    'blogify.provider.apiKey': 'sk-test',
  };

  const ext = require('../out/extension.js');
  const context = { subscriptions: [] };
  ext.activate(context);

  check('命令已注册', stub.__state.commands.has('blogify.generate'));
  check('自检命令已注册', stub.__state.commands.has('blogify.selfCheck'));

  // Invoke the command as the context menu would.
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(TMP_NOTE));

  // ── what the request looked like ──
  check('请求打到 /chat/completions', received?.path === '/v1/chat/completions', received?.path);
  check('带 Bearer 鉴权', received?.auth === 'Bearer sk-test');
  check('模型名透传', received?.body?.model === 'test-model');
  check('system prompt 含禁止改写规则', /DO NOT rewrite/.test(received?.body?.messages?.[0]?.content ?? ''));
  check('prompt 含所选的分类', (received?.body?.messages?.[1]?.content ?? '').includes('某人'));
  check('prompt 不含未选的分类', !(received?.body?.messages?.[1]?.content ?? '').includes('随笔'));
  check('prompt 含完整正文', (received?.body?.messages?.[1]?.content ?? '').includes('锅差点糊了'));

  // ── what landed on disk ──
  const outPath = path.join(CONTENT, 'someone', 'my-note.md');
  const written = await fs.readFile(outPath, 'utf8').catch(() => null);
  const picker = stub.__state.messages.find(([level]) => level === 'quickpick');
  const offered = (picker?.[2] ?? []).map((o) => o.slug);
  check('选择项来自目录', offered.includes('someone') && offered.includes('life'), offered.join(','));
  check('嵌套目录也列出', offered.includes('note/front-end'));
  check('下划线目录被排除', !offered.includes('_drafts'));
  check('点开头目录被排除', !offered.includes('.obsidian'));
  check('语言目录被排除', !offered.includes('en') && !offered.includes('en/someone'));
  check('中文标签来自 categoryMap', (picker?.[2] ?? []).find((o) => o.slug === 'someone')?.label === '某人');

  check('文件写到分类目录', written !== null, path.relative(WORK, outPath));

  if (written) {
    check('frontmatter 有 title', written.includes('title: 第一次一起做饭'));
    check('frontmatter 有 link', written.includes('link: someone/first-cooking'));
    check('frontmatter 有分类', written.includes('categories:\n  - 某人'));
    check('frontmatter 有标签', written.includes('tags:\n  - 日常'));
    check('description 被引号包裹', written.includes('description: "'));
    check('正文完整保留', written.includes('今天试着一起做了饭。') && written.includes('锅差点糊了，但最后还能吃。'));
    check('正文段落未被合并', written.includes('## 过程'));
    check('文件以正文结尾', written.trimEnd().endsWith('但最后还能吃。'));
    check('没有多余解释文字', !written.includes('```') && !/^(Here|好的|以下是)/m.test(written));
  }

  // ── overwrite behaviour ──
  // The author writes posts directly inside the content tree, so "already there" must mean
  // "rewrite this file", including when it sits loose at the content root without a category folder.

  const nested = path.join(CONTENT, 'someone', 'nested-post.md');
  await fs.writeFile(nested, '# 嵌套\n\n旧内容\n', 'utf8');
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(nested));
  const nestedText = await fs.readFile(nested, 'utf8');
  check(
    '分类目录里的文件原地覆盖',
    nestedText.startsWith('---\ntitle:') && !nestedText.includes('旧内容'),
    nestedText.includes('旧内容') ? '旧内容残留' : '已覆盖',
  );

  const loose = path.join(CONTENT, 'loose-post.md');
  await fs.writeFile(loose, '# 根目录下的草稿\n\n随手写的内容\n', 'utf8');
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(loose));
  const looseStillExists = await fs
    .stat(loose)
    .then((s) => s.isFile())
    .catch(() => false);
  const looseMoved = await fs
    .stat(path.join(CONTENT, 'someone', 'loose-post.md'))
    .then((s) => s.isFile())
    .catch(() => false);
  check('根目录下的散落 md 归入所选分类', looseMoved && !looseStillExists, looseMoved ? '已移动到 someone/' : '仍在根目录');

  // A file already sitting at the destination is replaced, not duplicated or skipped.
  await fs.writeFile(TMP_NOTE, '# 第一次一起做饭\n\n今天试着一起做了饭。\n', 'utf8');
  const collision = path.join(CONTENT, 'someone', 'my-note.md');
  await fs.writeFile(collision, '旧文件内容\n', 'utf8');
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(TMP_NOTE));
  const collisionText = await fs.readFile(collision, 'utf8');
  check(
    '同名文件被覆盖而不是报错',
    collisionText.startsWith('---\ntitle:') && !collisionText.includes('旧文件内容'),
    collisionText.includes('旧文件内容') ? '未覆盖' : '已覆盖',
  );

  // The notification must say which happened, so overwriting is never silent.
  const nota = stub.__state.messages.find(([level, msg]) => level === 'info' && /已覆盖/.test(msg ?? ''));
  check('覆盖时提示「已覆盖」', Boolean(nota), nota?.[1]);

  // ── failure paths ──
  // ── failure paths ──
  const badPort = server.address().port;
  await new Promise((r) => server.close(r));
  stub.__state.config['blogify.provider.baseUrl'] = `http://127.0.0.1:${badPort}/v1`;
  server.close();

  // The command now reports failures instead of throwing: a thrown error inside withProgress is
  // swallowed by the progress UI and the command looks like it did nothing.
  stub.__state.messages.length = 0;
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(TMP_NOTE));
  const failure = stub.__state.messages.find(([level]) => level === 'error');
  check('接口不通时给出可见错误', Boolean(failure), failure?.[1]?.slice(0, 50));

  // Preflight must catch an empty baseUrl before a request is attempted.
  stub.__state.messages.length = 0;
  stub.__state.config['blogify.provider.baseUrl'] = '';
  await stub.__state.commands.get('blogify.generate')(stub.Uri.file(TMP_NOTE));
  const preflightError = stub.__state.messages.find(([level]) => level === 'error');
  check(
    '配置为空时先报配置问题',
    Boolean(preflightError) && /baseUrl/.test(preflightError[1]),
    preflightError?.[1]?.slice(0, 40),
  );
  stub.__state.config['blogify.provider.baseUrl'] = `http://127.0.0.1:${badPort}/v1`;

  // self-check must work with no server at all
  await stub.__state.commands.get('blogify.selfCheck')();
  check(
    '自检命令可用',
    stub.__state.openedDocuments.some((d) => d === '(untitled)'),
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 通过`);
  await fs.rm(WORK, { recursive: true, force: true });
  process.exitCode = failed.length === 0 ? 0 : 1;
})().catch((error) => {
  console.error('E2E crashed:', error);
  process.exitCode = 1;
});
