/**
 * Chat-completion adapters.
 *
 * The plugin has to talk to whatever endpoint the author already pays for, so instead of one
 * hard-coded vendor this exposes three wire formats and lets settings pick:
 *
 *   openai     POST {baseUrl}/chat/completions  — OpenAI, DeepSeek, Moonshot, Ollama, LM Studio,
 *                                                 one-api / new-api gateways, and anything else that
 *                                                 copied the `/v1/chat/completions` shape.
 *   anthropic  POST {baseUrl}/v1/messages       — Claude.
 *   custom     POST {url} with a caller-supplied body template and reply path, for anything else.
 *
 * One request shape, one result shape, so the prompt layer never learns which vendor answered.
 */

export type ProviderKind = 'openai' | 'anthropic' | 'custom';

export interface ProviderConfig {
  kind: ProviderKind;
  /** Base URL for the built-in kinds, full URL for `custom`. */
  baseUrl: string;
  model: string;
  apiKey?: string;
  /**
   * Raw JSON body template for `custom`. `{{system}}` and `{{user}}` are substituted as
   * JSON-escaped strings; the whole body is then parsed, so placeholders may sit inside quotes.
   */
  bodyTemplate?: string;
  /** Dot path into the reply for the answer text, e.g. `choices.0.message.content`. */
  replyPath?: string;
  /** Extra headers for `custom`, e.g. an auth scheme other than `Authorization: Bearer`. */
  headers?: Record<string, string>;
  temperature?: number;
  maxTokens?: number;
  /** Milliseconds before the request is abandoned. */
  timeoutMs?: number;
}

export interface ChatRequest {
  system: string;
  user: string;
}

const DEFAULT_TIMEOUT = 120_000;

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}${path}`;
}

/** Read `a.b.0.c` out of an unknown JSON value. Returns `undefined` rather than throwing. */
function readPath(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc === null || acc === undefined) return undefined;
    if (Array.isArray(acc)) {
      const index = Number.parseInt(key, 10);
      return Number.isNaN(index) ? undefined : acc[index];
    }
    if (typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, value);
}

async function postJson(url: string, headers: Record<string, string>, body: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { method: 'POST', headers, body, signal });
  const text = await response.text();

  if (!response.ok) {
    // Surface the server's own message: "401 invalid api key" is far more actionable than "HTTP 401".
    let detail = text.slice(0, 400);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      const message = typeof parsed.error === 'string' ? parsed.error : (parsed.error?.message ?? parsed.message);
      if (message) detail = message;
    } catch {
      /* keep the raw slice */
    }
    // A 404 is almost always a wrong baseUrl, and the address is the only way to see why: the same
    // request against `/v1` and `/v1/` differ, and so does one with `/chat/completions` already in it.
    if (response.status === 404) {
      throw new Error(`接口地址不存在（404）。实际请求的是 ${url} —— 检查 blogify.provider.baseUrl 是否多写或漏写了 /v1。`);
    }
    throw new Error(`${response.status} ${response.statusText}: ${detail}（请求地址 ${url}）`);
  }

  return JSON.parse(text) as unknown;
}

export async function chat(config: ProviderConfig, request: ChatRequest): Promise<string> {
  const timeout = withTimeout(config.timeoutMs ?? DEFAULT_TIMEOUT);
  try {
    if (config.kind === 'openai') {
      const body = JSON.stringify({
        model: config.model,
        temperature: config.temperature ?? 0.3,
        max_tokens: config.maxTokens,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
      });
      const payload = await postJson(
        joinUrl(config.baseUrl, '/chat/completions'),
        { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
        body,
        timeout.signal,
      );
      const content = readPath(payload, 'choices.0.message.content');
      if (typeof content !== 'string') throw new Error('The endpoint replied without `choices[0].message.content`.');
      return content;
    }

    if (config.kind === 'anthropic') {
      const body = JSON.stringify({
        model: config.model,
        max_tokens: config.maxTokens ?? 4096,
        temperature: config.temperature ?? 0.3,
        system: request.system,
        messages: [{ role: 'user', content: request.user }],
      });
      const payload = await postJson(
        joinUrl(config.baseUrl, '/v1/messages'),
        {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...(config.apiKey ? { 'x-api-key': config.apiKey } : {}),
        },
        body,
        timeout.signal,
      );
      const content = readPath(payload, 'content.0.text');
      if (typeof content !== 'string') throw new Error('The endpoint replied without `content[0].text`.');
      return content;
    }

    // custom
    if (!config.bodyTemplate) throw new Error('`blogify.bodyTemplate` is required when kind is `custom`.');
    if (!config.replyPath) throw new Error('`blogify.replyPath` is required when kind is `custom`.');

    // Substituting into a JSON template: escape first, then splice, so a quote in the prose cannot
    // break the body.
    const escapedSystem = JSON.stringify(request.system).slice(1, -1);
    const escapedUser = JSON.stringify(request.user).slice(1, -1);
    const body = config.bodyTemplate.replaceAll('{{system}}', escapedSystem).replaceAll('{{user}}', escapedUser);

    const payload = await postJson(
      config.baseUrl,
      {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        ...config.headers,
      },
      body,
      timeout.signal,
    );
    const content = readPath(payload, config.replyPath);
    if (typeof content !== 'string') throw new Error(`The reply had nothing at \`${config.replyPath}\`.`);
    return content;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`请求超时（${config.timeoutMs ?? DEFAULT_TIMEOUT}ms）。检查网络，或调大 blogify.provider.timeoutMs。`);
    }
    // `fetch failed` on its own says nothing actionable; name the address that could not be reached.
    if (error instanceof TypeError && error.message === 'fetch failed') {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      const reason = cause?.code ?? cause?.message ?? 'unknown';
      throw new Error(`连不上 ${config.baseUrl}（${reason}）。检查地址与端口，或确认本地模型服务已启动。`);
    }
    throw error;
  } finally {
    timeout.done();
  }
}
