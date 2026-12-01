import { createHash } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { decryptKey, encryptKey } from '../aris/vault.js';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import {
  GeminiGenerationError,
  generateWithGemini,
  testGeminiKey,
  type GeminiClientFactory,
} from './gemini.js';
import {
  GenerateRequestSchema,
  canonicalJson,
  type GenerateRequest,
} from './types.js';
import type { BlocklistConfig } from './validate.js';

/**
 * Server routes for Beuk's optional Gemini generator provider, mounted at `/api/generate`.
 *
 * Security & privacy invariants:
 * - Writer's own Gemini API key, encrypted at rest via Beuk's existing AES-256-GCM vault
 *   (`src/aris/vault.ts`), never logged, never in backups, never returned by any API after save.
 * - `POST /api/generate` validates requests with zod, verifies manuscript ownership when a
 *   `manuscriptId` is supplied, enforces a per-user rate limit, caches identical requests per user,
 *   requires a tested key, and never writes to `manuscripts.doc`.
 * - Never paywalled for reading/listing/exporting/sharing a writer's own work (P4).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SaveKeySchema = z.object({
  apiKey: z.string().trim().min(8).max(256),
});

export interface GeneratorRouteOptions {
  clientFactory?: GeminiClientFactory;
  now?: () => Date;
  rateBurst?: number;
  rateWindowMs?: number;
  blocklist?: BlocklistConfig;
}

class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxHits: number,
    private readonly windowMs: number,
    private readonly now: () => Date,
  ) {}

  check(key: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
    const t = this.now().getTime();
    const cutoff = t - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (list.length >= this.maxHits) {
      const oldest = list[0]!;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - t) / 1000));
      this.hits.set(key, list);
      return { allowed: false, retryAfterSec };
    }
    list.push(t);
    this.hits.set(key, list);
    return { allowed: true };
  }
}

function vaultSecretOf(config: Config): string | null {
  return config.generatorKeySecret ?? config.arisKeySecret ?? null;
}

function cacheKeyFor(req: GenerateRequest, model: string): string {
  const payload = canonicalJson({
    model,
    kind: req.kind,
    count: req.count,
    language: req.language,
    seed: req.seed ?? '',
    nameKind: req.nameKind ?? null,
    gender: req.gender ?? null,
    chapterStyle: req.chapterStyle ?? null,
    genre: req.genre ?? null,
    era: req.era ?? null,
    frameKind: req.frameKind ?? null,
    promptKind: req.promptKind ?? null,
    imageUse: req.imageUse ?? null,
    imageMedium: req.imageMedium ?? null,
    premise: req.premise ?? null,
  });
  return createHash('sha256').update(payload).digest('hex');
}

export function generatorRoutes(db: Db, config: Config, opts: GeneratorRouteOptions = {}): Router {
  const router = Router();
  const auth = requireAuth(db);
  const now = opts.now ?? (() => new Date());
  const limiter = new SlidingWindowLimiter(
    opts.rateBurst ?? config.generatorRateBurst,
    opts.rateWindowMs ?? config.generatorRateWindowMs,
    now,
  );

  // Key status — never returns the key or its ciphertext.
  router.get('/key/status', auth, async (req: Request, res: Response) => {
    const secret = vaultSecretOf(config);
    const row = (
      await db.query<{ key_last4: string; tested_at: string | Date | null }>(
        'select key_last4, tested_at from generator_keys where user_id = $1',
        [req.user!.id],
      )
    ).rows[0];
    return res.json({
      configured: secret !== null,
      hasKey: Boolean(row),
      last4: row?.key_last4 ?? null,
      tested: Boolean(row?.tested_at),
      testedAt: row?.tested_at ? new Date(row.tested_at).toISOString() : null,
      model: config.geminiTextModel,
    });
  });

  // Save or replace the writer's own Gemini API key (encrypted at rest; never logged or echoed).
  router.put('/key', auth, async (req: Request, res: Response) => {
    const secret = vaultSecretOf(config);
    if (!secret) {
      return res.status(503).json({ error: 'key storage is not configured on this server' });
    }
    const parsed = SaveKeySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'please provide a valid Gemini API key' });
    }
    const rawKey = parsed.data.apiKey;
    const last4 = rawKey.slice(-4);
    const ciphertext = encryptKey(secret, rawKey);
    await db.query(
      `insert into generator_keys (user_id, key_ciphertext, key_last4, tested_at, updated_at)
       values ($1, $2, $3, null, now())
       on conflict (user_id) do update
       set key_ciphertext = excluded.key_ciphertext,
           key_last4 = excluded.key_last4,
           tested_at = null,
           updated_at = now()`,
      [req.user!.id, ciphertext, last4],
    );
    return res.json({ saved: true, last4, tested: false });
  });

  // Remove the writer's stored Gemini API key.
  router.delete('/key', auth, async (req: Request, res: Response) => {
    await db.query('delete from generator_keys where user_id = $1', [req.user!.id]);
    return res.json({ deleted: true });
  });

  // Test the writer's stored Gemini API key with one tiny call.
  router.post('/key/test', auth, async (req: Request, res: Response) => {
    const secret = vaultSecretOf(config);
    if (!secret) {
      return res.status(503).json({ error: 'key storage is not configured on this server' });
    }
    const row = (
      await db.query<{ key_ciphertext: string }>(
        'select key_ciphertext from generator_keys where user_id = $1',
        [req.user!.id],
      )
    ).rows[0];
    if (!row) {
      return res.status(400).json({ ok: false, errorClass: 'MissingKeyError' });
    }
    let plainKey: string;
    try {
      plainKey = decryptKey(secret, row.key_ciphertext);
    } catch {
      return res.status(500).json({ ok: false, errorClass: 'VaultDecryptError' });
    }

    const result = await testGeminiKey(plainKey, config.geminiTextModel, opts.clientFactory);
    if (result.ok) {
      await db.query('update generator_keys set tested_at = now() where user_id = $1', [req.user!.id]);
      return res.json({ ok: true });
    }
    await db.query('update generator_keys set tested_at = null where user_id = $1', [req.user!.id]);
    return res.json({ ok: false, errorClass: result.errorClass });
  });

  // Generate candidate items via the writer's tested Gemini key (never writes to manuscript doc).
  router.post('/', auth, async (req: Request, res: Response) => {
    const parsed = GenerateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'invalid generation request',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    const body = parsed.data;

    // Owner check when scoped to a manuscript.
    if (body.manuscriptId !== undefined) {
      if (!UUID_RE.test(body.manuscriptId)) {
        return res.status(404).json({ error: 'manuscript not found' });
      }
      const owned = await db.query<{ id: string }>(
        'select id from manuscripts where id = $1 and user_id = $2',
        [body.manuscriptId, req.user!.id],
      );
      if (owned.rows.length === 0) {
        return res.status(404).json({ error: 'manuscript not found' });
      }
    }

    // Per-user rate limit cap.
    const limit = limiter.check(req.user!.id);
    if (!limit.allowed) {
      res.set('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({
        error: 'too many generation requests; please wait a moment and try again',
        retryAfterSec: limit.retryAfterSec,
      });
    }

    const secret = vaultSecretOf(config);
    if (!secret) {
      return res.status(503).json({ error: 'key storage is not configured on this server' });
    }

    const keyRow = (
      await db.query<{ key_ciphertext: string; tested_at: string | Date | null }>(
        'select key_ciphertext, tested_at from generator_keys where user_id = $1',
        [req.user!.id],
      )
    ).rows[0];
    if (!keyRow) {
      return res.status(400).json({ error: 'save your Gemini API key before using the Gemini generator' });
    }
    if (!keyRow.tested_at) {
      return res.status(400).json({ error: 'test your Gemini API key before using the Gemini generator' });
    }

    // Check per-user cache before decrypting key or calling Gemini.
    const cKey = cacheKeyFor(body, config.geminiTextModel);
    const cached = (
      await db.query<{ response: unknown }>(
        'select response from generator_cache where user_id = $1 and cache_key = $2',
        [req.user!.id, cKey],
      )
    ).rows[0];
    if (cached && Array.isArray(cached.response)) {
      return res.json({
        items: cached.response,
        cached: true,
        provider: 'gemini',
      });
    }

    let plainKey: string;
    try {
      plainKey = decryptKey(secret, keyRow.key_ciphertext);
    } catch {
      return res.status(500).json({ error: 'stored key could not be decrypted' });
    }

    try {
      const items = await generateWithGemini({
        apiKey: plainKey,
        model: config.geminiTextModel,
        request: body,
        clientFactory: opts.clientFactory,
        blocklist: opts.blocklist,
      });

      await db.query(
        `insert into generator_cache (user_id, manuscript_id, cache_key, kind, response)
         values ($1, $2, $3, $4, $5::jsonb)
         on conflict (user_id, cache_key) do update
         set response = excluded.response,
             created_at = now()`,
        [req.user!.id, body.manuscriptId ?? null, cKey, body.kind, JSON.stringify(items)],
      );

      return res.json({
        items,
        cached: false,
        provider: 'gemini',
      });
    } catch (err) {
      if (err instanceof GeminiGenerationError) {
        return res.status(502).json({
          error: err.message,
          code: err.code,
          errorClass: err.errorClass,
        });
      }
      return res.status(502).json({
        error: 'Gemini generation failed',
        code: 'provider_error',
        errorClass: 'ProviderError',
      });
    }
  });

  return router;
}
