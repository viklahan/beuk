import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireAuth } from '../auth.js';
import { TokenBucketLimiter } from '../ratelimit.js';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { seriesKey } from '../routes/series-covenants.js';
import {
  buildEditorialPrompt,
  DIGEST_MAX_CHARS,
  EDITORIAL_MAX_TOKENS,
  EDITORIAL_WINDOW_CHARS,
  parseEditorialReply,
} from './editorial.js';
import { verdict, verifyCounts, type CountClaim, type EditorialClaims, type EditorialFinding } from './ledger.js';
import { covenantEntries, buildDraftPrompt, type CovenantEntry, type DraftAction } from './prompts.js';
import { DEFAULT_MODELS, isProvider, JOBS, keyInUse, modelFor, openKey, PROVIDERS, recordUse, savedKeys, type Job, type JobModels, type ReadyKey } from './key.js';
import { ArisUpstreamError, providerFor, type ArisMessage, type ArisReply } from './providers.js';
import { openEventStream, readerGone, type EventStream } from './sse.js';
import { mintProposalToken, verifyProposalToken, type ProposalKind } from './token.js';
import { encryptKey } from './vault.js';

const ACTIONS = ['beat', 'continue', 'fill', 'summarize', 'rewrite', 'expand', 'condense'] as const;
const SELECTION_ACTIONS = new Set<string>(['rewrite', 'expand', 'condense']);
const MODEL_MAX = 200;
/** Room for the reply. A model that thinks first spends the same allowance on its thinking, so a tight one would end the
 *  passage early or leave none; it is a ceiling, not a target. */
const DRAFT_MAX_TOKENS = 8_192;
const ANTHROPIC_MAX_TOKENS = 16_000;
const JOB_OF: Record<DraftAction, Job> = {
  beat: 'write',
  continue: 'write',
  fill: 'write',
  summarize: 'summarize',
  rewrite: 'rewrite',
  expand: 'rewrite',
  condense: 'rewrite',
};
const USES_SHOWN = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API_KEY_MAX = 512;
const VOICES = ['laconic', 'homeric'] as const;
type Voice = (typeof VOICES)[number];

interface ArisStatus {
  enabled: true;
  optedIn: boolean;
  /** Has this account ever turned BYOK on (a settings row or a saved key)? The studio shows the dim switch to a
   *  known account that turned it off, and nothing at all to one that never turned it on. */
  known: boolean;
  voice: Voice;
  keys: { provider: string; last4: string; baseUrl?: string; model?: string; models?: JobModels }[];
  /** The key every feature calls with, and the model each kind of work uses (null: the writer has yet to choose). */
  inUse: { provider: string; last4: string; models: Record<Job, string | null> } | null;
  defaultModels: typeof DEFAULT_MODELS;
}

/**
 * Aris — the AI addon's server surface, mounted at /api/aris.
 *
 * House style: mounted always, config checked per request. The gate runs
 * before requireAuth, so a disabled deployment answers an unauthenticated
 * probe with the same plain 404 as any unknown /api path (byte-identical
 * to the catch-all in app.ts). Enabled without ARIS_KEY_SECRET is an
 * honest 503, never a half-working addon.
 */
export function arisRoutes(db: Db, config: Config): Router {
  const router = Router();
  const keyTests = new TokenBucketLimiter({ burst: 10, refillMs: 30_000 });

  router.use((_req, res, next) => {
    if (!config.arisEnabled) {
      res.status(404).json({ error: 'not found' });
      return;
    }
    if (!config.arisKeySecret) {
      res.status(503).json({ error: 'aris misconfigured: ARIS_KEY_SECRET is not set' });
      return;
    }
    next();
  });

  router.use(requireAuth(db));

  // No aris_settings row means the defaults (not opted in, laconic).
  async function loadStatus(userId: number | string): Promise<ArisStatus> {
    const [{ keys: saved, inUse }, settings] = await Promise.all([
      savedKeys(db, userId),
      db.query<{ opted_in: boolean; voice: Voice }>('select opted_in, voice from aris_settings where user_id = $1', [
        userId,
      ]),
    ]);
    const keys = saved.map((r) => ({
      provider: r.provider,
      last4: r.key_last4,
      ...(r.base_url ? { baseUrl: r.base_url } : {}),
      ...(r.model ? { model: r.model } : {}),
      ...(Object.keys(r.models).length ? { models: r.models } : {}),
    }));
    const row = settings.rows[0];
    return {
      enabled: true,
      optedIn: row?.opted_in ?? false,
      known: settings.rows.length > 0 || keys.length > 0,
      voice: row?.voice ?? 'laconic',
      keys,
      inUse: inUse && {
        provider: inUse.provider,
        last4: inUse.key_last4,
        models: Object.fromEntries(JOBS.map((j) => [j, modelFor(inUse, j)])) as Record<Job, string | null>,
      },
      defaultModels: DEFAULT_MODELS,
    };
  }

  /** The Covenant of the manuscript's series: meta.series names it, series_covenants is keyed by that name's
   *  seriesKey(). No series, or no row, means none. */
  async function covenantsOf(userId: number | string, series: unknown): Promise<CovenantEntry[]> {
    const key = typeof series === 'string' && series ? seriesKey(series) : '';
    if (!key) return [];
    const cov = await db.query<{ doc: unknown }>('select doc from series_covenants where user_id = $1 and series_key = $2 and deleted_at is null', [
      userId,
      key,
    ]);
    return covenantEntries(cov.rows[0]?.doc);
  }

  /**
   * One call with the writer's key, answered as JSON or, when the body asks `stream: true`, as events: `start` (which
   * key and model, before anything is sent), `text` (each piece, for a draft), then `done` or `error`. `result` turns
   * the reply into the answer's body; an `error` in it is an answer the lens could not use.
   */
  async function answer(
    req: Request,
    res: Response,
    o: {
      key: ReadyKey;
      action: string;
      manuscriptId: string;
      messages: ArisMessage[];
      maxTokens: number;
      showText: boolean;
      result: (reply: ArisReply) => Record<string, unknown>;
    },
  ): Promise<void> {
    const { key } = o;
    const signal = readerGone(res);
    const events: EventStream | null = (req.body as { stream?: unknown }).stream === true ? openEventStream(res) : null;
    const fail = (status: number, body: Record<string, unknown>) => {
      if (events) events.send('error', { ...body, status });
      else if (!res.destroyed) res.status(status).json(body);
    };
    try {
      events?.send('start', { provider: key.provider, last4: key.last4, model: key.model });
      const reply = await recordUse(
        db,
        { userId: req.user!.id, provider: key.provider, model: key.model, action: o.action, manuscriptId: o.manuscriptId, signal },
        () =>
          providerFor(key.provider, config).chat({
            apiKey: key.apiKey,
            model: key.model,
            messages: o.messages,
            maxTokens: key.provider === 'anthropic' ? ANTHROPIC_MAX_TOKENS : o.maxTokens,
            signal,
            ...(key.baseUrl ? { baseUrl: key.baseUrl } : {}),
            // streamed from the provider too: a long reply is then bounded by silence, not by a clock
            ...(events ? { onText: (piece: string) => (o.showText ? events.send('text', { piece }) : undefined) } : {}),
          }),
      );
      const body = o.result(reply);
      if ('error' in body) fail(502, body);
      else if (events) events.send('done', body);
      else res.json(body);
    } catch (err) {
      if (err instanceof ArisUpstreamError) fail(502, { error: `${err.provider} refused the request`, detail: err.detail });
      else if (events) {
        // the headers are gone, so the error handler cannot answer: say it here, and log it as it would
        console.error('[aris] a streamed call failed:', err);
        fail(500, { error: 'something went wrong on Beuk’s side — retry' });
      } else throw err;
    } finally {
      events?.end();
    }
  }

  // Engine routes (draft, review) sit behind this until the user has switched BYOK on (/account#ai-key).
  async function requireOptIn(req: Request, res: Response, next: NextFunction) {
    try {
      const r = await db.query<{ opted_in: boolean }>('select opted_in from aris_settings where user_id = $1', [
        req.user!.id,
      ]);
      if (!r.rows[0]?.opted_in) {
        res.status(403).json({ error: 'turn BYOK on first, under "Your AI key" on your account page' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  }

  router.get('/status', async (req, res, next) => {
    try {
      res.json(await loadStatus(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { optedIn?: unknown; voice?: unknown; keyInUse?: unknown };
      if (body.optedIn !== undefined && typeof body.optedIn !== 'boolean') {
        res.status(400).json({ error: 'optedIn must be a boolean' });
        return;
      }
      if (body.voice !== undefined && !(VOICES as readonly unknown[]).includes(body.voice)) {
        res.status(400).json({ error: 'voice must be one of: laconic, homeric' });
        return;
      }
      if (body.keyInUse !== undefined) {
        const { keys } = await savedKeys(db, req.user!.id);
        if (!keys.some((k) => k.provider === body.keyInUse)) {
          res.status(400).json({ error: 'keyInUse must name one of your saved keys' });
          return;
        }
      }
      // Omitted fields keep their stored value (or the column default on first write).
      await db.query(
        `insert into aris_settings (user_id, opted_in, voice, key_in_use)
         values ($1, coalesce($2::boolean, false), coalesce($3::text, 'laconic'), $4::text)
         on conflict (user_id) do update
           set opted_in = coalesce($2::boolean, aris_settings.opted_in),
               voice = coalesce($3::text, aris_settings.voice),
               key_in_use = coalesce($4::text, aris_settings.key_in_use),
               updated_at = now()`,
        [req.user!.id, body.optedIn ?? null, body.voice ?? null, body.keyInUse ?? null],
      );
      res.json(await loadStatus(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  // Draft: one provider call, one signed proposal. The writer's key is decrypted
  // for this request only; the section text is read server-side, never trusted
  // from the client.
  router.post('/draft', requireOptIn, async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const bad = (error: string) => res.status(400).json({ error });
      const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
      const manuscriptId = str(b.manuscriptId);
      const sectionId = str(b.sectionId);
      if (!manuscriptId || !sectionId) return bad('manuscriptId and sectionId are required');
      if (typeof b.action !== 'string' || !(ACTIONS as readonly string[]).includes(b.action))
        return bad(`action must be one of: ${ACTIONS.join(', ')}`);
      const action = b.action as DraftAction;
      if (b.instruction !== undefined && typeof b.instruction !== 'string') return bad('instruction must be a string');
      if (b.cursorOffset !== undefined && (!Number.isInteger(b.cursorOffset) || (b.cursorOffset as number) < 0))
        return bad('cursorOffset must be a non-negative integer');
      let selection: { text: string } | undefined;
      if (b.selection !== undefined) {
        const t = (b.selection as { text?: unknown } | null)?.text;
        if (typeof t !== 'string') return bad('selection.text must be a string');
        selection = { text: t };
      }
      const instruction = b.instruction as string | undefined;
      if (action === 'beat' && !instruction?.trim()) return bad('a beat needs an instruction');
      if (SELECTION_ACTIONS.has(action) && !selection?.text.trim()) return bad(`${action} needs a selection`);

      if (!UUID_RE.test(manuscriptId)) return res.status(404).json({ error: 'manuscript not found' });
      const ms = await db.query<{ title: string; doc: unknown }>(
        'select title, doc from manuscripts where id = $1 and user_id = $2',
        [manuscriptId, req.user!.id],
      );
      const row = ms.rows[0];
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      const doc = (typeof row.doc === 'string' ? JSON.parse(row.doc) : row.doc) as {
        meta?: { series?: unknown };
        sections?: { id?: unknown; content?: unknown }[];
      } | null;
      const section = Array.isArray(doc?.sections) ? doc!.sections!.find((s) => s?.id === sectionId) : undefined;
      if (!section) return res.status(404).json({ error: 'section not found' });
      const sectionText = typeof section.content === 'string' ? section.content : '';
      if (b.cursorOffset !== undefined && (b.cursorOffset as number) > sectionText.length)
        return bad('cursorOffset is outside the section');

      const key = await keyInUse(db, config, req.user!.id, JOB_OF[action]);
      if ('error' in key) return res.status(key.status).json({ error: key.error });
      const covenants = await covenantsOf(req.user!.id, doc?.meta?.series);

      let messages: ArisMessage[];
      try {
        messages = buildDraftPrompt({
          action,
          instruction,
          sectionText,
          cursorOffset: b.cursorOffset as number | undefined,
          selection,
          bookTitle: row.title,
          covenants,
        });
      } catch (err) {
        // cursorOffset was range-checked above, so a RangeError here is the 24k budget.
        if (err instanceof RangeError) return bad('that selection is too large for one pass — select less');
        throw err;
      }

      const kind: ProposalKind = SELECTION_ACTIONS.has(action) ? 'replaced-own-prose' : 'generated-new';
      await answer(req, res, {
        key,
        action,
        manuscriptId,
        messages,
        maxTokens: DRAFT_MAX_TOKENS,
        showText: true,
        result: (reply) => ({
          proposal: { text: reply.text, model: reply.model, provider: key.provider, action, ...(reply.cut ? { cut: true } : {}) },
          token: mintProposalToken(config.arisKeySecret!, {
            userId: String(req.user!.id),
            manuscriptId,
            sectionId,
            action,
            kind,
            provider: key.provider,
            model: reply.model,
            proposalChars: reply.text.length,
            nonce: randomUUID(),
            ts: Date.now(),
          }),
          // exactly what left Beuk, for the writer to read ("what was sent")
          sent: messages,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  // Insert: the audit row. Every provenance fact comes from the verified
  // token; only the span sizes (UTF-8 bytes) and writerEdited are the writer's
  // own report. Replay is caught by unique (user_id, nonce), not pre-checked.
  router.post('/insert', requireOptIn, async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const isBytes = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 2147483647;
      if (typeof b.token !== 'string' || !b.token) return res.status(400).json({ error: 'token is required' });
      if (!isBytes(b.bytesBefore) || !isBytes(b.bytesAfter))
        return res.status(400).json({ error: 'bytesBefore and bytesAfter must be integers from 0 to 2147483647' });
      if (typeof b.writerEdited !== 'boolean') return res.status(400).json({ error: 'writerEdited must be a boolean' });

      const p = verifyProposalToken(config.arisKeySecret!, b.token);
      if (!p || p.userId !== String(req.user!.id))
        return res.status(403).json({ error: 'this proposal token is not valid for you' });

      try {
        await db.query(
          `insert into ai_writes (user_id, manuscript_id, section_id, lens, action, kind, provider, model,
                                  proposal_chars, bytes_before, bytes_after, writer_edited, nonce)
           values ($1, $2, $3, 'draft', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            req.user!.id,
            p.manuscriptId,
            p.sectionId,
            p.action,
            p.kind,
            p.provider,
            p.model,
            p.proposalChars,
            b.bytesBefore,
            b.bytesAfter,
            b.writerEdited,
            p.nonce,
          ],
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23505')
          return res.status(409).json({ error: 'this proposal is already recorded' });
        throw err;
      }
      res.status(202).json({ recorded: true });
    } catch (err) {
      next(err);
    }
  });

  // Editorial: one batch = one section read through the editorial lens.
  // The client drives the loop (sectionIndex 0..count-1), carrying the
  // rolling digest; the section text is read server-side like a draft's.
  router.post('/editorial', requireOptIn, async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const bad = (error: string) => res.status(400).json({ error });
      const manuscriptId = typeof b.manuscriptId === 'string' ? b.manuscriptId : '';
      if (!manuscriptId) return bad('manuscriptId is required');
      if (!Number.isInteger(b.sectionIndex) || (b.sectionIndex as number) < 0)
        return bad('sectionIndex must be a non-negative integer');
      const sectionIndex = b.sectionIndex as number;
      if (b.digest !== undefined && typeof b.digest !== 'string') return bad('digest must be a string');
      const digest = (b.digest as string | undefined) ?? '';
      if (digest.length > DIGEST_MAX_CHARS) return bad('the digest outgrew its budget — restart the read');

      if (!UUID_RE.test(manuscriptId)) return res.status(404).json({ error: 'manuscript not found' });
      const ms = await db.query<{ title: string; doc: unknown }>(
        'select title, doc from manuscripts where id = $1 and user_id = $2',
        [manuscriptId, req.user!.id],
      );
      const row = ms.rows[0];
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      const doc = (typeof row.doc === 'string' ? JSON.parse(row.doc) : row.doc) as {
        meta?: { series?: unknown };
        sections?: { id?: unknown; title?: unknown; content?: unknown }[];
      } | null;
      const sections = Array.isArray(doc?.sections) ? doc!.sections! : [];
      const count = sections.length;
      if (sectionIndex >= count) return bad(`sectionIndex ${sectionIndex} is outside the book (${count} sections)`);
      const sec = sections[sectionIndex];
      const label = typeof sec?.title === 'string' && sec.title ? sec.title : `Section ${sectionIndex + 1}`;
      const sectionText = typeof sec?.content === 'string' ? sec.content : '';
      const section = { index: sectionIndex, count, label };
      if (!sectionText.trim()) return res.json({ section: { ...section, empty: true } });

      const key = await keyInUse(db, config, req.user!.id, 'editorial');
      if ('error' in key) return res.status(key.status).json({ error: key.error });
      const covenants = await covenantsOf(req.user!.id, doc?.meta?.series);
      const messages = buildEditorialPrompt({ sectionText, sectionLabel: label, digest, bookTitle: row.title, covenants });
      await answer(req, res, {
        key,
        action: 'editorial',
        manuscriptId,
        messages,
        maxTokens: EDITORIAL_MAX_TOKENS,
        showText: false, // a JSON report in the making: nothing to read until it is parsed
        result: (reply) => {
          const report = parseEditorialReply(reply.text, sectionText, sectionText.length > EDITORIAL_WINDOW_CHARS);
          return 'error' in report ? { error: report.error } : { section, report };
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // The verdict: pure code. The accumulated claims get their arithmetic
  // here (never in the model), and the gate is deterministic.
  router.post('/editorial/verdict', requireOptIn, async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { findings?: unknown; claims?: unknown };
      const findings = (Array.isArray(b.findings) ? b.findings : []).filter(
        (f): f is EditorialFinding =>
          !!f &&
          ['critical', 'major', 'minor'].includes((f as EditorialFinding).severity) &&
          ['continuity', 'prose', 'ledger'].includes((f as EditorialFinding).category),
      );
      const claims = (b.claims ?? {}) as Partial<EditorialClaims>;
      const counts: CountClaim[] = Array.isArray(claims.counts) ? claims.counts : [];
      const ledgerFindings = verifyCounts(counts);
      const v = verdict([...findings, ...ledgerFindings]);
      res.json({ gate: v.gate, tallies: v.tallies, ledgerFindings });
    } catch (err) {
      next(err);
    }
  });

  // Show-once: the response carries the last four characters, never the key.
  router.put('/key', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { provider?: unknown; apiKey?: unknown; baseUrl?: unknown; model?: unknown };
      const provider = body.provider;
      if (!isProvider(provider)) {
        res.status(400).json({ error: `provider must be one of: ${PROVIDERS.join(', ')}` });
        return;
      }
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (!apiKey || apiKey.length > API_KEY_MAX) {
        res.status(400).json({ error: 'apiKey is required' });
        return;
      }
      let baseUrl: string | null = null;
      if (body.baseUrl !== undefined && body.baseUrl !== null) {
        if (provider !== 'openai-compat') {
          res.status(400).json({ error: 'baseUrl is only accepted for openai-compat' });
          return;
        }
        let parsed: URL;
        try {
          parsed = new URL(String(body.baseUrl));
        } catch {
          res.status(400).json({ error: 'baseUrl must be an https URL' });
          return;
        }
        if (parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'baseUrl must be an https URL' });
          return;
        }
        if (parsed.username || parsed.password) {
          res.status(400).json({ error: 'the base URL must not carry credentials' });
          return;
        }
        baseUrl = parsed.toString();
      }
      let model: string | null = null;
      if (body.model !== undefined && body.model !== null) {
        const m = typeof body.model === 'string' ? body.model.trim() : null;
        if (m === null || m.length > MODEL_MAX) {
          res.status(400).json({ error: 'model must be a short string' });
          return;
        }
        model = m || null;
      }
      const last4 = apiKey.slice(-4);
      await db.query(
        `insert into aris_keys (user_id, provider, key_ciphertext, key_last4, base_url, model)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (user_id, provider) do update
           set key_ciphertext = excluded.key_ciphertext,
               key_last4 = excluded.key_last4,
               base_url = excluded.base_url,
               model = excluded.model,
               models = '{}'::jsonb`,
        [req.user!.id, provider, encryptKey(config.arisKeySecret!, apiKey), last4, baseUrl, model],
      );
      res.json({ provider, last4 });
    } catch (err) {
      next(err);
    }
  });

  // The models a saved key works with: `model` for everything, `models` for one kind of work. Never asks for the key again.
  router.put('/key/:provider/models', async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { model?: unknown; models?: unknown };
      const clean = (v: unknown): string | null | undefined => {
        if (v === undefined || v === null) return null;
        if (typeof v !== 'string' || v.trim().length > MODEL_MAX) return undefined;
        return v.trim() || null;
      };
      const model = clean(b.model);
      const given = (b.models ?? {}) as Record<string, unknown>;
      const models: JobModels = {};
      let ok = model !== undefined && typeof given === 'object' && !Array.isArray(given);
      for (const [job, v] of ok ? Object.entries(given) : []) {
        const m = clean(v);
        if (m === undefined || !(JOBS as readonly string[]).includes(job)) ok = false;
        else if (m) models[job as Job] = m;
      }
      if (!ok) return res.status(400).json({ error: `model must be a short string, and models may name: ${JOBS.join(', ')}` });
      const r = await db.query('update aris_keys set model = $3, models = $4::jsonb where user_id = $1 and provider = $2 returning id', [
        req.user!.id,
        req.params.provider,
        model,
        JSON.stringify(models),
      ]);
      if (!r.rows.length) return res.status(404).json({ error: 'no such key is saved' });
      res.json(await loadStatus(req.user!.id));
    } catch (err) {
      next(err);
    }
  });

  // Test a saved key: the provider is asked about the key and its models, which costs no tokens. A refusal is a 200
  // with ok:false and the provider's own words: the test worked, the key did not.
  router.post('/key/:provider/test', async (req, res, next) => {
    try {
      const { keys } = await savedKeys(db, req.user!.id);
      const k = keys.find((x) => x.provider === req.params.provider);
      if (!k) return res.status(404).json({ error: 'no such key is saved' });
      const turn = keyTests.take(String(req.user!.id));
      if (!turn.ok) {
        res.setHeader('Retry-After', String(turn.retryAfterSec));
        return res.status(429).json({ error: 'too many key tests in a row — wait a little and try again' });
      }
      const apiKey = openKey(config, k);
      if (typeof apiKey !== 'string') return res.status(apiKey.status).json({ error: apiKey.error });
      try {
        const found = await providerFor(k.provider, config, { timeoutMs: 20_000 }).check({
          apiKey,
          ...(k.base_url ? { baseUrl: k.base_url } : {}),
        });
        res.json({ ok: true, ...found });
      } catch (err) {
        if (!(err instanceof ArisUpstreamError)) throw err;
        res.json({ ok: false, status: err.status, detail: err.detail });
      }
    } catch (err) {
      next(err);
    }
  });

  // The record of the key's use: when, for what, on which book, with which model. The writer's own rows only.
  router.get('/uses', async (req, res, next) => {
    try {
      const [recent, month] = await Promise.all([
        db.query<{ provider: string; model: string; action: string; outcome: string; created_at: string | Date; title: string | null }>(
          `select u.provider, u.model, u.action, u.outcome, u.created_at, m.title
           from aris_key_uses u left join manuscripts m on m.id = u.manuscript_id and m.user_id = u.user_id
           where u.user_id = $1 order by u.created_at desc, u.id limit ${USES_SHOWN}`,
          [req.user!.id],
        ),
        db.query<{ n: number }>(
          `select count(*)::int as n from aris_key_uses where user_id = $1 and created_at > now() - interval '30 days'`,
          [req.user!.id],
        ),
      ]);
      res.json({
        last30Days: month.rows[0]!.n,
        recent: recent.rows.map((r) => ({
          at: new Date(r.created_at).toISOString(),
          provider: r.provider,
          model: r.model,
          action: r.action,
          outcome: r.outcome,
          book: r.title,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/key/:provider', async (req, res, next) => {
    try {
      await db.query('delete from aris_keys where user_id = $1 and provider = $2', [req.user!.id, req.params.provider]);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
