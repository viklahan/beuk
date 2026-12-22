import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Config } from '../config.js';

export type ArisMessage = { role: 'system' | 'user' | 'assistant'; content: string };
/** `cut`: the provider stopped at the length limit, so the text ends early. */
export type ArisReply = { text: string; model: string; cut?: true };
export type ArisModel = { id: string; name?: string };
/** What a key test learned. `keyChecked` false: the endpoint answered in a way that proves nothing about the key. */
export type ArisKeyCheck = { keyChecked: boolean; models: ArisModel[] };

export class ArisUpstreamError extends Error {
  constructor(
    public provider: string,
    public status: number | null,
    public detail: string,
  ) {
    super(`${provider} upstream error${status === null ? '' : ` (${status})`}: ${detail}`);
    this.name = 'ArisUpstreamError';
  }
}

export interface ArisProvider {
  id: 'openrouter' | 'anthropic' | 'openai-compat';
  chat(o: {
    apiKey: string;
    model: string;
    messages: ArisMessage[];
    maxTokens: number;
    baseUrl?: string;
    /** Ends the call at the provider, and with it the writer's spending. */
    signal?: AbortSignal;
    /** Given: the reply is streamed, and each piece of text arrives here as it is written. */
    onText?: (piece: string) => void;
  }): Promise<ArisReply>;
  /** Asks the provider about the key and its models. Costs no tokens. */
  check(o: { apiKey: string; baseUrl?: string }): Promise<ArisKeyCheck>;
}

const DEFAULT_TIMEOUT_MS = 60_000;
/** A streamed reply has no fixed length: only silence ends it. Models that think first can be quiet a while. */
const IDLE_TIMEOUT_MS = 120_000;
const MODELS_MAX = 2000;
const DETAIL_MAX = 300;

const clip = (s: string): string => s.slice(0, DETAIL_MAX);

/** Pull the upstream's own words out of an error body (OpenAI and Anthropic both nest under error.message). */
function upstreamWords(raw: string): string {
  try {
    const j = JSON.parse(raw);
    const m = j?.error?.message ?? j?.message ?? (typeof j?.error === 'string' ? j.error : null);
    if (typeof m === 'string' && m) return clip(m);
  } catch {
    /* not JSON — fall through to the raw text */
  }
  return clip(raw);
}

async function call(
  provider: ArisProvider['id'],
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: unknown },
  signal: AbortSignal,
  why: () => string | null,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method,
      headers: { ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal,
      redirect: 'manual',
    });
  } catch (err) {
    throw new ArisUpstreamError(provider, null, why() ?? clip(err instanceof Error ? err.message : String(err)));
  }
  if (res.status >= 300 && res.status < 400) throw new ArisUpstreamError(provider, res.status, 'redirects are not followed');
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    throw new ArisUpstreamError(provider, res.status, why() ?? upstreamWords(raw));
  }
  return res;
}

/** One request answered whole, as JSON. */
async function request(
  provider: ArisProvider['id'],
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: unknown },
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<any> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const why = () => (signal?.aborted ? 'stopped' : timeout.aborted ? `request timed out after ${timeoutMs}ms` : null);
  const res = await call(provider, url, init, signal ? AbortSignal.any([timeout, signal]) : timeout, why);
  let raw: string;
  try {
    raw = await res.text();
  } catch (err) {
    throw new ArisUpstreamError(provider, null, why() ?? clip(err instanceof Error ? err.message : String(err)));
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ArisUpstreamError(provider, res.status, 'malformed reply: not JSON');
  }
}

/** One request answered as server-sent events; `onData` gets each event's parsed JSON. `done`: the provider said [DONE]. */
async function stream(
  provider: ArisProvider['id'],
  url: string,
  headers: Record<string, string>,
  body: unknown,
  idleMs: number,
  signal: AbortSignal | undefined,
  onData: (j: any) => void,
): Promise<{ done: boolean }> {
  const idle = new AbortController();
  let timer = setTimeout(() => idle.abort(), idleMs);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(), idleMs);
  };
  const why = () => (signal?.aborted ? 'stopped' : idle.signal.aborted ? `the provider went quiet for ${idleMs}ms` : null);
  try {
    const res = await call(provider, url, { method: 'POST', headers, body }, signal ? AbortSignal.any([idle.signal, signal]) : idle.signal, why);
    const decoder = new TextDecoder();
    let buffer = '';
    let done = false;
    const line = (l: string) => {
      if (!l.startsWith('data:')) return; // event names, comments (keep-alives) and blank lines
      const data = l.slice(5).trim();
      if (data === '[DONE]') done = true;
      if (!data || done) return;
      let j: any;
      try {
        j = JSON.parse(data);
      } catch {
        throw new ArisUpstreamError(provider, res.status, 'malformed reply: a streamed event was not JSON');
      }
      if (j?.error) throw new ArisUpstreamError(provider, res.status, upstreamWords(data));
      onData(j);
    };
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        alive();
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop()!;
        lines.forEach(line);
      }
      line(buffer + decoder.decode());
      return { done };
    } catch (err) {
      if (err instanceof ArisUpstreamError) throw err;
      throw new ArisUpstreamError(provider, null, why() ?? clip(err instanceof Error ? err.message : String(err)));
    }
  } finally {
    clearTimeout(timer);
  }
}

/** The reply, or the honest reason there is none: a refusal or an empty page is never handed on as prose. */
function finish(provider: ArisProvider['id'], text: string, model: string, stop: unknown): ArisReply {
  if (stop === 'refusal' || stop === 'content_filter') throw new ArisUpstreamError(provider, 200, 'the model declined this passage');
  const cut = stop === 'length' || stop === 'max_tokens';
  if (!text && cut) throw new ArisUpstreamError(provider, 200, 'the model reached its length limit before writing anything');
  return { text, model, ...(cut ? { cut: true as const } : {}) };
}

function modelList(provider: ArisProvider['id'], j: any): ArisModel[] {
  if (!Array.isArray(j?.data)) throw new ArisUpstreamError(provider, 200, 'malformed reply: no model list');
  return (j.data as Record<string, unknown>[])
    .filter((m) => typeof m?.id === 'string' && m.id)
    .slice(0, MODELS_MAX)
    .map((m) => {
      const name = m.display_name ?? m.name;
      return { id: m.id as string, ...(typeof name === 'string' && name && name !== m.id ? { name } : {}) };
    });
}

function isPrivateAddress(addr: string): boolean {
  let a = addr.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) a = mapped[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a); // URL() normalises ::ffff:1.2.3.4 to hex
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    a = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (isIP(a) === 4) {
    const [o1, o2] = a.split('.').map(Number);
    return (
      o1 === 127 || o1 === 10 || o1 === 0 ||
      (o1 === 172 && o2 >= 16 && o2 <= 31) ||
      (o1 === 192 && o2 === 168) ||
      (o1 === 169 && o2 === 254) ||
      (o1 === 100 && o2 >= 64 && o2 <= 127) || // 100.64.0.0/10 CGNAT
      (o1 === 198 && (o2 === 18 || o2 === 19)) // 198.18.0.0/15
    );
  }
  if (a === '::1' || a === '::') return true;
  // NAT64 64:ff9b::/96 — judge the embedded IPv4 (dotted or the hex tail URL() normalises to)
  const nat = /^64:ff9b::(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(a);
  if (nat) {
    if (nat[1]) return isPrivateAddress(nat[1]);
    const hi = parseInt(nat[2], 16);
    const lo = parseInt(nat[3], 16);
    return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  if (/^64:ff9b:/.test(a)) return true; // any other form of the /96: refuse rather than guess
  if (/^2002:/.test(a)) return true; // 6to4 2002::/16
  return /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || /^fe[c-f]/.test(a); // fc00::/7, fe80::/10, fec0::/10
}

/** Per-call SSRF guard for writer-supplied bases (DNS rebinding defeats save-time checks). */
async function assertPublicHost(base: string): Promise<void> {
  const refuse = () => new ArisUpstreamError('openai-compat', null, 'base url resolves to a private address');
  let host: string;
  try {
    host = new URL(base).hostname.replace(/^\[|\]$/g, '');
  } catch {
    throw new ArisUpstreamError('openai-compat', null, 'invalid baseUrl');
  }
  let addrs: string[];
  if (isIP(host)) addrs = [host];
  else {
    try {
      addrs = (await lookup(host, { all: true })).map((r) => r.address);
    } catch (err) {
      throw new ArisUpstreamError('openai-compat', null, clip(err instanceof Error ? err.message : String(err)));
    }
  }
  if (addrs.some(isPrivateAddress)) throw refuse();
}

type Timing = { timeoutMs: number; idleMs: number };

function openAiStyle(
  id: 'openrouter' | 'openai-compat',
  fixedBase: string | null,
  { timeoutMs, idleMs }: Timing,
  allowPrivateHosts = false,
): ArisProvider {
  async function baseOf(baseUrl: string | undefined): Promise<string> {
    const base = (fixedBase ?? baseUrl ?? '').replace(/\/+$/, '');
    if (!base) throw new ArisUpstreamError(id, null, 'no baseUrl configured');
    if (fixedBase === null && !allowPrivateHosts) await assertPublicHost(base);
    return base;
  }
  return {
    id,
    async chat({ apiKey, model, messages, maxTokens, baseUrl, signal, onText }) {
      const url = `${await baseOf(baseUrl)}/chat/completions`;
      const headers = { authorization: `Bearer ${apiKey}` };
      const attempt = async (limit: Record<string, number>): Promise<ArisReply> => {
        const body = { model, ...limit, messages };
        if (!onText) {
          const j = await request(id, url, { method: 'POST', headers, body }, timeoutMs, signal);
          const c = j?.choices?.[0];
          // a refusal or a spent allowance can come with null content: finish() says which
          const text = c?.message?.content ?? (c?.finish_reason === 'length' || c?.finish_reason === 'content_filter' ? '' : undefined);
          if (typeof text !== 'string') throw new ArisUpstreamError(id, 200, 'malformed reply: no choices[0].message.content');
          return finish(id, text, typeof j.model === 'string' && j.model ? j.model : model, c.finish_reason);
        }
        let text = '';
        let served = model;
        let stop: unknown = null;
        const { done } = await stream(id, url, headers, { ...body, stream: true }, idleMs, signal, (j) => {
          if (typeof j?.model === 'string' && j.model) served = j.model;
          const c = j?.choices?.[0];
          if (c?.finish_reason) stop = c.finish_reason;
          const piece = c?.delta?.content;
          if (typeof piece === 'string' && piece) {
            text += piece;
            onText(piece);
          }
        });
        // a stream that ends without its finish line was cut off on the way: never passed on as a whole passage
        if (stop === null && !done) throw new ArisUpstreamError(id, 200, 'the reply broke off before it was finished');
        return finish(id, text, served, stop);
      };
      try {
        return await attempt({ max_tokens: maxTokens });
      } catch (err) {
        // OpenAI's newer models take the limit only under its new name, and say so
        if (err instanceof ArisUpstreamError && err.status === 400 && err.detail.includes('max_completion_tokens'))
          return attempt({ max_completion_tokens: maxTokens });
        throw err;
      }
    },
    async check({ apiKey, baseUrl }) {
      const base = await baseOf(baseUrl);
      const init = { method: 'GET' as const, headers: { authorization: `Bearer ${apiKey}` } };
      // OpenRouter's model list is public, so it proves nothing about a key: /key is what refuses a wrong one
      if (id === 'openrouter') await request(id, `${base}/key`, init, timeoutMs);
      try {
        const models = modelList(id, await request(id, `${base}/models`, init, timeoutMs));
        if (id === 'openrouter') return { keyChecked: true, models };
        // some services list their models to anyone: the list says the key is good only if a made-up key is refused it
        const madeUp = { ...init, headers: { authorization: 'Bearer not-a-key' } };
        const open = await request(id, `${base}/models`, madeUp, timeoutMs).then(() => true, () => false);
        return { keyChecked: !open, models };
      } catch (err) {
        // an endpoint without a model list can still write; say the key went unchecked instead of calling it bad
        if (id === 'openai-compat' && err instanceof ArisUpstreamError && (err.status === 404 || err.status === 405))
          return { keyChecked: false, models: [] };
        throw err;
      }
    },
  };
}

function anthropic(base: string, { timeoutMs, idleMs }: Timing): ArisProvider {
  const root = base.replace(/\/+$/, '');
  const auth = (apiKey: string) => ({ 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' });
  return {
    id: 'anthropic',
    async chat({ apiKey, model, messages, maxTokens, signal, onText }) {
      const system = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n');
      const rest = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
      const body: Record<string, unknown> = { model, max_tokens: maxTokens, messages: rest };
      if (system) body.system = system;
      const url = `${root}/v1/messages`;
      if (!onText) {
        const j = await request('anthropic', url, { method: 'POST', headers: auth(apiKey), body }, timeoutMs, signal);
        // current Claude models think first: their reply opens with a thinking block, and the prose is in the text blocks after it
        const blocks = (Array.isArray(j?.content) ? j.content : []).filter((b: any) => b?.type === 'text' && typeof b.text === 'string');
        if (!blocks.length && j?.stop_reason !== 'refusal' && j?.stop_reason !== 'max_tokens')
          throw new ArisUpstreamError('anthropic', 200, 'malformed reply: no text in content');
        return finish('anthropic', blocks.map((b: any) => b.text).join(''), typeof j.model === 'string' && j.model ? j.model : model, j.stop_reason);
      }
      let text = '';
      let served = model;
      let stop: unknown = null;
      await stream('anthropic', url, auth(apiKey), { ...body, stream: true }, idleMs, signal, (j) => {
        if (j?.type === 'message_start' && typeof j.message?.model === 'string' && j.message.model) served = j.message.model;
        else if (j?.type === 'message_delta' && j.delta?.stop_reason) stop = j.delta.stop_reason;
        else if (j?.type === 'content_block_delta' && j.delta?.type === 'text_delta' && typeof j.delta.text === 'string') {
          text += j.delta.text;
          onText(j.delta.text);
        }
      });
      if (stop === null) throw new ArisUpstreamError('anthropic', 200, 'the reply broke off before it was finished');
      return finish('anthropic', text, served, stop);
    },
    async check({ apiKey }) {
      const j = await request('anthropic', `${root}/v1/models?limit=1000`, { method: 'GET', headers: auth(apiKey) }, timeoutMs);
      return { keyChecked: true, models: modelList('anthropic', j) };
    },
  };
}

/** Timeouts are injectable (defaults 60 000 ms whole, 120 000 ms of silence in a stream) so tests can exercise a hung upstream quickly. */
export function providerFor(id: string, config: Config, opts: { timeoutMs?: number; idleMs?: number; allowPrivateHosts?: boolean } = {}): ArisProvider {
  const t: Timing = { timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, idleMs: opts.idleMs ?? IDLE_TIMEOUT_MS };
  switch (id) {
    case 'openrouter':
      return openAiStyle('openrouter', config.arisOpenrouterBase, t);
    case 'anthropic':
      return anthropic(config.arisAnthropicBase, t);
    case 'openai-compat':
      return openAiStyle('openai-compat', null, t, opts.allowPrivateHosts === true);
    default:
      throw new Error(`unknown Aris provider: ${id}`);
  }
}
