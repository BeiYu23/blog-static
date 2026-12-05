# Blogify — Markdown 转博客

右键一篇 Markdown，让它变成一篇格式正确的博客文章。AI 只补 frontmatter、分类和 tag，**正文原样保留**。

## 它做什么

| 步骤 | 谁做 |
|---|---|
| 提取标题（首个 `#` 或文件名） | 插件 |
| 列出分类（扫描内容目录下的文件夹） | 插件 |
| 收集已有 tag 作为词汇表 | 插件 |
| 判断分类、生成 tag、写 description、规范 Markdown 格式 | AI |
| 写 frontmatter、决定输出路径、落盘 | 插件 |
| **改写正文内容** | **谁都不做** |

## 安装

从已安装的扩展里搜 **Blogify**，或手动装 `.vsix`：

```powershell
code --install-extension blogify-0.1.0.vsix
```

## 用法

资源管理器里右键任意 `.md` → **Blogify: 生成博客文章**。

或打开 Markdown 后在编辑器里右键 / `Ctrl+Shift+P` 搜 `Blogify`。

生成后会自动打开结果文件。

## 分类从哪来

**扫描 `blogify.outputDir` 下的文件夹**（默认 `src/content/blog/`）。新建一个目录就等于新建一个分类，不用改任何配置。

目录名是 slug，中文名从博客的 `config/site.yaml` 的 `categoryMap` 查：

```yaml
categoryMap:
  随笔: life
  某人: someone
```

| 目录 | 映射存在 | 选择器显示 |
|---|---|---|
| `someone` | `某人: someone` | **某人** |
| `note/cpp&&c` | 无 | `cpp&&c`（提示未映射） |

扫描时自动跳过：

- 下划线开头（`_drafts`）— 博客的内容 glob 也跳过
- 点开头（`.obsidian`）— 工具目录
- 语言树（`en` / `ja` / `ko` / `zh`）— 它们的子目录才是分类

最多两层，够用 `note/front-end` 这类嵌套。

## 输出到哪里

| 情况 | 结果 |
|---|---|
| 文件**在**内容目录里 | 原地转换，只补 frontmatter |
| 文件**不在**里面 | 复制到 `<内容目录>/<分类slug>/<原文件名>` |

## 配置接口

设置里搜 `blogify`。三种类型：

### 1. OpenAI 兼容（最通用）

```jsonc
{
  "blogify.provider.kind": "openai",
  "blogify.provider.baseUrl": "https://api.deepseek.com/v1",
  "blogify.provider.model": "deepseek-chat",
  "blogify.provider.apiKey": "sk-..."
}
```

同一个类型能接：OpenAI、DeepSeek、Moonshot、通义、智谱、Ollama、LM Studio、one-api / new-api 之类的网关。

本地模型不需要 key：

```jsonc
{
  "blogify.provider.baseUrl": "http://127.0.0.1:11434/v1",
  "blogify.provider.model": "qwen2.5:14b"
}
```

**`baseUrl` 填到版本段为止**，插件自己补 `/chat/completions`：

| 服务 | 正确值 |
|---|---|
| DeepSeek | `https://api.deepseek.com/v1` |
| OpenAI | `https://api.openai.com/v1` |
| Ollama | `http://127.0.0.1:11434/v1` |
| 自建网关 | `http://host:port/v1` |

写成 `.../v1/chat/completions` 会变成双重路径，报 404。

### 2. Anthropic

```jsonc
{
  "blogify.provider.kind": "anthropic",
  "blogify.provider.baseUrl": "https://api.anthropic.com",
  "blogify.provider.model": "claude-sonnet-4-5",
  "blogify.provider.apiKey": "sk-ant-..."
}
```

### 3. 完全自定义

接口格式不是上面两种时用。请求体自己写，`{{system}}` / `{{user}}` 会被替换成 JSON 转义后的字符串：

```jsonc
{
  "blogify.provider.kind": "custom",
  "blogify.provider.baseUrl": "https://your-gateway.example.com/v2/generate",
  "blogify.provider.bodyTemplate": "{\"prompt\":\"{{user}}\",\"system\":\"{{system}}\",\"model\":\"x\"}",
  "blogify.provider.replyPath": "output.text",
  "blogify.provider.headers": { "api-key": "your-key" }
}
```

`replyPath` 是点路径，数组用数字下标。

## 排查

| 提示 | 原因 |
|---|---|
| `配置不完整（baseUrl 为空）` | 还没填设置 |
| `接口地址不存在（404）…实际请求的是 X` | `baseUrl` 多写或漏写了 `/v1` |
| `连不上 X（ECONNREFUSED）` | 本地服务没启动 / 端口错 |
| `401 … invalid api key` | key 错 |
| `The model did not return a frontmatter block` | 模型不听话，换更强的模型或降 temperature |

**离线自检**：`Ctrl+Shift+P` → **Blogify: 自检（不调用 API）**。不联网就能验证「读目录 → 构造 prompt → 解析回复 → 渲染 frontmatter」整条链路。

## 关于 API Key

设置里的 key **以明文保存在 VS Code 配置中**。个人机器上够用；公用机器建议：

```jsonc
{ "blogify.provider.apiKey": "${env:BLOGIFY_API_KEY}" }
```

然后设环境变量 `BLOGIFY_API_KEY`。

## Prompt 在哪

`src/prompt.ts` 的 `buildPrompt()`。想改分类策略、tag 规则、格式要求，改那里，改完 `pnpm compile`。

核心约束：

- 禁止改写、增删、调序、润色正文（规则 1，并在末尾重复一次）
- 允许修 Markdown 格式：标题层级、列表符号、代码块语言、空行
- 允许生成 `description`、选 `categories`、打 `tags`
- 必须只输出「frontmatter + 正文」两块
- 分类只能从给定列表里选，tag 优先复用已有词汇

## 开发

```bash
pnpm install
pnpm compile      # tsc → out/
pnpm test         # 29 项 E2E，无需 API key
pnpm watch        # 监听编译
pnpm package      # 打 .vsix
```

调试：在 VS Code 里打开 `tools/blogify` 目录，按 `F5`。

`.vscode/launch.json` 提供两个配置：

- **运行插件（打开博客仓库）** — 自动打开上级目录，`config/site.yaml` 可读
- **运行插件（空窗口）** — 手动打开文件夹

测试文件：

| 文件 | 作用 |
|---|---|
| `test/vscode-stub.js` | 顶替 `vscode` 模块的最小实现 |
| `test/e2e.js` | 拦截 require、起 mock API 服务、跑真实命令 |

## 已知边界

- 只处理 `.md` / `.mdx`
- 一次一篇，不批量
- 分类必须对应真实存在的目录
- `link` 由 AI 生成，若与已有文章冲突，博客构建会报错，改一下 `link` 即可
- 需要网络（或本地模型服务）
