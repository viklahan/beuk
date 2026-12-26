-- The fresh trial at switch-on (V, 2026-12-24): when billing is switched
-- on, every account that already exists gets a fresh free trial, once.
-- One row per Stripe key mode records that it happened, so a restart, or
-- keys taken out and put back, never gives a second one. 'test' has its
-- own row: a rehearsal with test keys does not use up the live switch.
-- Written by src/switch-on-trial.ts. No account ids: it is not user data.
create table billing_switch_on (
  mode text primary key check (mode in ('test', 'live')),
  switched_on_at timestamptz not null,
  trial_days integer not null,
  accounts integer not null default 0
);
