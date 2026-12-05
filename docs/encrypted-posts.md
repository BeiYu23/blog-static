# 加密文章

整篇正文用 AES-256-GCM 加密，读者需要输入密钥才能阅读。**明文和密钥都不进 git。**

## 为什么这样设计

博客是静态站点，所以「加密」只能是：构建时把正文换成密文，浏览器拿到密文，读者输入密钥后在本地解密。

这意味着密文是公开的——真正的防线是密钥强度。也正因为密文公开，**明文绝不能进仓库**，否则加密就没有意义。

所以有两层：

| 层 | 处理 |
|---|---|
| 源文件 | 明文留在 `vault/`（git 忽略），仓库里只放密文 |
| 构建产物 | 密文容器，带算法/盐/IV，不含密钥 |

## 目录约定

```
vault/                       ← 明文，git 忽略，你实际编辑的地方
  someone-diary.md
  .env.local                 ← 密钥，git 忽略
src/content/blog/someone/
  post-202612060053.md       ← 密文，提交到仓库
```

`vault/` 和 `.env*.local` 已写进 `.gitignore`，`git status` 里不会出现。

## 三步流程

### 1. 写明文到 vault

`vault/someone-diary.md`：

```markdown
---
title: 某天的事
keyRef: someone-diary
categories: someone
description: 记一件不想公开的事
---

正文写在这里，随便写。

## 小标题

- 列表也正常
```

`keyRef` 是密钥的名字，不是密钥本身。

### 2. 放密钥到 .env.local

`.env.local`（git 忽略）：

```bash
BLOGIFY_KEY_SOMEONE_DIARY=你的密钥
```

命名规则：`BLOGIFY_KEY_` + `keyRef` 大写、非字母数字转下划线。

| keyRef | 环境变量 |
|---|---|
| `someone-diary` | `BLOGIFY_KEY_SOMEONE_DIARY` |
| `diary` | `BLOGIFY_KEY_DIARY` |
| （不写） | `BLOGIFY_KEY_DEFAULT` |

### 3. 加密

```bash
pnpm encrypt-post vault/someone-diary.md someone-diary
```

输出：`src/content/blog/someone/post-202612060053.md`，正文是密文容器。

整个 vault 一起加密：

```bash
pnpm encrypt-post --all
```

`--all` 会读每个文件自己的 `keyRef`，所以一个仓库可以有多个不同的密钥。

## 生成的文件长什么样

```markdown
---
title: 某天的事
link: someone/post-202612060053
date: 2026-12-06 00:53:10
categories:
  - someone
tags:
  - 加密
encrypted: true
keyRef: someone-diary
description: "记一件不想公开的事"
---

<div class="encrypted-post"
     data-alg="PBKDF2-SHA256/AES-256-GCM"
     data-iter="100000"
     data-cipher="49ieVu88j9YX..."
     data-iv="C9qg2+LIfegyGGjf"
     data-salt="9DhzK1lZLHPRitwSHeM3IQ=="
     data-pagefind-ignore></div>
```

**注意 `keyRef` 只有名字，没有密钥。**

## 密文自带算法参数

`data-alg` / `data-iter` / `data-salt` / `data-iv` 跟着密文一起走。好处：以后换算法或调迭代次数，旧文章仍然能开——前端按 `data-alg` 选对应的解密例程，不会因为默认值变了就打不开。

遇到不认识的算法，页面显示「此文章使用了当前页面不支持的加密方式」，而不是「密码错误」——后者会让人去改那个本来正确的密钥。

## 构建时自动重新加密

```json
"build": "pnpm generate:taxonomy && pnpm encrypt-post --all && pnpm koharu migrate --check && astro build"
```

改了 vault 里的明文，`pnpm build` 会自动重新生成密文，不会忘记同步。

## 部署时密钥放哪

密钥只在**构建时**用，不进产物。所以：

| 场景 | 做法 |
|---|---|
| 本地构建 | `.env.local` |
| GitHub Actions | 仓库 Settings → Secrets → `BLOGIFY_KEY_XXX` |
| EdgeOne / Vercel | 环境变量面板 |

## 安全边界（必须知道）

| 事实 | 含义 |
|---|---|
| 密文公开 | 任何人能下载，可离线暴力破解 |
| PBKDF2 100k 次 | 抬高破解成本，但挡不住弱密钥 |
| 密钥强度决定一切 | 用长随机串，不要用生日 |
| 前端解密 | 解密后的 HTML 在浏览器里，浏览器扩展能读到 |

**这不是军事级方案**，是「防止随手点开」的级别。真敏感的东西不要放博客。

## 已验证

- 加密 → 解密往返还原原文 ✓
- 错误密钥被 AES-GCM 认证拒绝 ✓
- 构建产物无明文 ✓
- 构建产物无密钥 ✓
- 源码无密钥 ✓
- 缺密钥时构建报错并指出环境变量名 ✓
- 两次加密同一文本产生不同密文（随机盐/IV）✓
- 加密文章不进 RSS 全文 ✓
- 加密文章的 `.md` 下载端点被禁用 ✓

## 相关文件

| 文件 | 作用 |
|---|---|
| `src/lib/crypto/keys.ts` | keyRef → 环境变量解析 |
| `src/lib/crypto/encrypt.ts` | 构建时加密 |
| `src/lib/crypto/decrypt.ts` | 浏览器解密 |
| `src/lib/markdown/rehype-encrypted-post.ts` | 整篇加密插件 |
| `scripts/encrypt-post.ts` | 命令行加密工具 |
| `src/components/markdown/EncryptedPost.tsx` | 解锁界面 |
