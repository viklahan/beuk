import type { Db } from './db.js';

export type TourTrack = 'login' | 'import';
export type TourStatus = 'pending' | 'done' | 'skipped';

export interface AccountTourState {
  login: TourStatus;
  import: TourStatus;
}

export interface AccountTourSnapshot {
  emailConfirmed: boolean;
  tour: AccountTourState;
}

const VALID_STATUSES = new Set<TourStatus>(['pending', 'done', 'skipped']);

function normStatus(v: unknown): TourStatus {
  return typeof v === 'string' && VALID_STATUSES.has(v as TourStatus) ? (v as TourStatus) : 'pending';
}

export async function readAccountTourSnapshot(db: Db, userId: string): Promise<AccountTourSnapshot> {
  const { rows } = await db.query<{
    email_confirmed_at: string | Date | null;
    login_status: string | null;
    import_status: string | null;
  }>(
    `select u.email_confirmed_at, t.login_status, t.import_status
     from users u
     left join user_tour_state t on t.user_id = u.id
     where u.id = $1`,
    [userId],
  );
  const row = rows[0];
  return {
    emailConfirmed: Boolean(row?.email_confirmed_at),
    tour: {
      login: normStatus(row?.login_status),
      import: normStatus(row?.import_status),
    },
  };
}

export async function writeAccountTourState(
  db: Db,
  userId: string,
  track: TourTrack,
  status: TourStatus,
): Promise<AccountTourState> {
  const sql =
    track === 'login'
      ? `insert into user_tour_state (user_id, login_status, updated_at)
         values ($1, $2, now())
         on conflict (user_id)
         do update set login_status = excluded.login_status, updated_at = now()
         returning login_status, import_status`
      : `insert into user_tour_state (user_id, import_status, updated_at)
         values ($1, $2, now())
         on conflict (user_id)
         do update set import_status = excluded.import_status, updated_at = now()
         returning login_status, import_status`;
  const { rows } = await db.query<{ login_status: string; import_status: string }>(sql, [userId, status]);
  const row = rows[0];
  return {
    login: normStatus(row?.login_status),
    import: normStatus(row?.import_status),
  };
}
