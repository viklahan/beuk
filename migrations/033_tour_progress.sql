-- Optional Beuk Studio Guided Tour progress per account (first verified login + first manuscript import).
-- Cascades automatically when a user account is deleted.
create table if not exists user_tour_state (
  user_id uuid primary key references users(id) on delete cascade,
  login_status text not null default 'pending' check (login_status in ('pending', 'done', 'skipped')),
  import_status text not null default 'pending' check (import_status in ('pending', 'done', 'skipped')),
  updated_at timestamptz not null default now()
);
