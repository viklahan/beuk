import { billingSwitchedOn, type AccessDeps } from './access.js';

/**
 * The fresh trial at switch-on (V, 2026-12-24). Trials run from sign-up
 * whether or not billing is on, so on the day the Stripe keys go in every
 * account older than its trial would pause at once, with no email (the
 * reminder only goes to trials still running). Instead, the first time
 * this server runs with billing switched on, every account that already
 * exists gets a full free trial from that moment.
 *
 * Once per key mode: the billing_switch_on row (migration 038) is taken in
 * the same transaction as the re-dating, so both happen or neither does,
 * and two servers starting together grant it once. It only ever lengthens
 * a trial. Re-dated accounts forget an earlier reminder, so the one
 * trial-ending email goes out for the new end.
 *
 * index.ts runs it before the server takes requests, and again with the
 * hourly trial tick, which covers a failed first try and a restored backup
 * from before the switch.
 */
export interface SwitchOnGrant {
  mode: 'test' | 'live';
  /** Accounts whose trial was re-dated. */
  accounts: number;
}

const DAY_MS = 86_400_000;

/** Null when there was nothing to do: billing off, no trial, or already granted. */
export async function grantSwitchOnTrials(deps: AccessDeps): Promise<SwitchOnGrant | null> {
  const { db, config, billing } = deps;
  const mode = billing.mode;
  if (!billingSwitchedOn(config, billing) || mode === null || config.trialDays === 0) return null;
  const now = deps.now();
  const ends = new Date(now.getTime() + config.trialDays * DAY_MS);
  return db.tx(async (tx) => {
    const first = await tx.query(
      `insert into billing_switch_on (mode, switched_on_at, trial_days) values ($1, $2, $3)
       on conflict (mode) do nothing returning mode`,
      [mode, now, config.trialDays],
    );
    if (!first.rows.length) return null;
    const moved = await tx.query(
      `update users set trial_ends_at = $1, trial_reminder_sent_at = null
       where trial_ends_at is null or trial_ends_at < $1 returning id`,
      [ends],
    );
    const accounts = moved.rows.length;
    await tx.query('update billing_switch_on set accounts = $2 where mode = $1', [mode, accounts]);
    return { mode, accounts };
  });
}
