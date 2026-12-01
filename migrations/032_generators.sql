-- Generators (optional Gemini provider): per-account encrypted writer API key
-- and per-user prompt/result cache.
--
-- Accepted names, epigraphs and document frames live inside the book document's
-- optional `generated` field (not in a server table), so they work offline and
-- sync through ordinary cloud saves.
--
-- Housekeeping classification (src/housekeeping/backup.ts & src/account/data.ts):
--   generator_keys  -> EXCLUDED_TABLES (secrets never leave the box, even encrypted), ACCOUNT_DELETED_TABLES
--   generator_cache -> EXCLUDED_TABLES (derived cache, rebuilt on demand), ACCOUNT_DELETED_TABLES

create table if not exists generator_keys (
  user_id        uuid primary key references users(id) on delete cascade,
  key_ciphertext text not null,
  key_last4      text not null,
  tested_at      timestamptz,
  updated_at     timestamptz not null default now()
);

create table if not exists generator_cache (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references users(id) on delete cascade,
  manuscript_id  uuid references manuscripts(id) on delete set null,
  cache_key      text not null,
  kind           text not null,
  response       jsonb not null,
  created_at     timestamptz not null default now(),
  unique (user_id, cache_key)
);

create index if not exists generator_cache_user_idx on generator_cache (user_id, created_at desc);
