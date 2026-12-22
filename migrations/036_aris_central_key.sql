-- One key, one place (2026-12-22): the writer's AI key is entered on the
-- account page and every feature that calls a provider reads it from there.
--
-- key_in_use: which saved key Beuk calls with. Null, or a provider whose
-- key is gone, means the oldest saved key.
alter table aris_settings add column key_in_use text
  check (key_in_use in ('openrouter','anthropic','openai-compat'));

-- models: a different model for one kind of work, {"write","rewrite",
-- "summarize","editorial"} -> model id. A missing entry means the key's own
-- model column, then Beuk's default for the provider.
alter table aris_keys add column models jsonb not null default '{}'::jsonb;

-- aris_key_uses: one row per call made with a writer's key, written BEFORE
-- the call goes out, so no call can happen without its record. No book
-- text, no prompt, no key. manuscript_id has no FK on purpose: deleting a
-- book does not erase the record that the key was used.
create table aris_key_uses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null,
  model text not null,
  action text not null,
  manuscript_id uuid,
  outcome text not null default 'started' check (outcome in ('started','answered','refused','stopped')),
  created_at timestamptz not null default now()
);
create index aris_key_uses_user_idx on aris_key_uses (user_id, created_at desc);
