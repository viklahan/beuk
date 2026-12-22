import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { ArisProvider } from './providers.js';
import { decryptKey } from './vault.js';

/**
 * The one place a writer's AI key is read. It is entered on the account
 * page (/account, "Your AI key") and nowhere else; every feature that
 * calls a provider asks keyInUse() which key and model to use, and wraps
 * the call in recordUse(), so the choice made there holds site-wide and
 * no call goes out without its record. A client never names the provider
 * or the model: what an old studio tab sends is ignored.
 */
export type ProviderId = ArisProvider['id'];
export const PROVIDERS: readonly ProviderId[] = ['openrouter', 'anthropic', 'openai-compat'];
export const isProvider = (v: unknown): v is ProviderId => (PROVIDERS as readonly unknown[]).includes(v);

/** The kinds of work that can each have their own model. */
export const JOBS = ['write', 'rewrite', 'summarize', 'editorial'] as const;
export type Job = (typeof JOBS)[number];
export type JobModels = Partial<Record<Job, string>>;

/** The model used until the writer picks one. An OpenAI-compatible endpoint serves whatever its operator installed, so
 *  there is no honest default for it: the writer picks. */
export const DEFAULT_MODELS: Readonly<Partial<Record<ProviderId, string>>> = {
  openrouter: 'anthropic/claude-sonnet-4.5',
  anthropic: 'claude-sonnet-5-5',
};

export interface KeyRow {
  provider: ProviderId;
  key_ciphertext: string;
  key_last4: string;
  base_url: string | null;
  model: string | null;
  models: JobModels;
}

/** Every saved key, oldest first, and which of them is in use (the chosen one, else the oldest). */
export async function savedKeys(db: Db, userId: string | number): Promise<{ keys: KeyRow[]; inUse: KeyRow | null }> {
  const [rows, chosen] = await Promise.all([
    db.query<KeyRow>(
      `select provider, key_ciphertext, key_last4, base_url, model, models
       from aris_keys where user_id = $1 order by created_at, provider`,
      [userId],
    ),
    db.query<{ key_in_use: string | null }>('select key_in_use from aris_settings where user_id = $1', [userId]),
  ]);
  const keys = rows.rows;
  const want = chosen.rows[0]?.key_in_use;
  return { keys, inUse: keys.find((k) => k.provider === want) ?? keys[0] ?? null };
}

/** The model a key does this work with; null when the writer has yet to choose one. */
export const modelFor = (k: Pick<KeyRow, 'provider' | 'model' | 'models'>, job: Job): string | null =>
  k.models[job] ?? k.model ?? DEFAULT_MODELS[k.provider] ?? null;

export type ReadyKey = { provider: ProviderId; last4: string; apiKey: string; baseUrl?: string; model: string };

/** The key in use, opened for one call, or the plain reason there is none. */
export async function keyInUse(
  db: Db,
  config: Config,
  userId: string | number,
  job: Job,
): Promise<ReadyKey | { status: 400 | 409; error: string }> {
  const { inUse: k } = await savedKeys(db, userId);
  if (!k) return { status: 400, error: 'no AI key yet — add one under "Your AI key" on your account page' };
  const model = modelFor(k, job);
  if (!model) return { status: 400, error: `your ${k.provider} key has no model yet — choose one on your account page` };
  const opened = openKey(config, k);
  if (typeof opened !== 'string') return opened;
  return { provider: k.provider, last4: k.key_last4, apiKey: opened, model, ...(k.base_url ? { baseUrl: k.base_url } : {}) };
}

/** A key the server cannot read (corrupt row, rotated secret) is stale state, not an upstream fault: 409, never a 500. */
export function openKey(config: Config, k: Pick<KeyRow, 'provider' | 'key_ciphertext'>): string | { status: 409; error: string } {
  try {
    return decryptKey(config.arisKeySecret!, k.key_ciphertext);
  } catch {
    return { status: 409, error: `your ${k.provider} key could not be read — enter it again on your account page` };
  }
}

/** Run `call` with its record: the row is written first (if it cannot be, nothing is sent), then its outcome. */
export async function recordUse<T>(
  db: Db,
  use: { userId: string | number; provider: string; model: string; action: string; manuscriptId: string; signal?: AbortSignal },
  call: () => Promise<T>,
): Promise<T> {
  const row = await db.query<{ id: string }>(
    `insert into aris_key_uses (user_id, provider, model, action, manuscript_id) values ($1, $2, $3, $4, $5) returning id`,
    [use.userId, use.provider, use.model, use.action, use.manuscriptId],
  );
  // The outcome is a detail of a record that already stands: failing to note it never costs the writer the reply.
  const note = (outcome: 'answered' | 'refused' | 'stopped') =>
    db.query('update aris_key_uses set outcome = $2 where id = $1', [row.rows[0]!.id, outcome]).catch((err) => {
      console.error('[aris] a key use kept its record but not its outcome:', err instanceof Error ? err.message : err);
    });
  try {
    const out = await call();
    await note('answered');
    return out;
  } catch (err) {
    await note(use.signal?.aborted ? 'stopped' : 'refused');
    throw err;
  }
}
