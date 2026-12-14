-- Agora Part 1 (live multi-writer co-writing), from src/agora/WIRING.md section 1.
-- Numbered 035: main's last migration is 032, and 033 (the tour) and 034 (signatures) are claimed by open branches.
-- Round 2 (2026-12-12) adds 'circle_closed' to removal_reason and the agora_removal_notices table (WIRING.md section 1).
-- Authority: the Agora design (2026-11-25), Part 1. The tables are created whatever AGORA_ENABLED
-- says; the code that writes them (src/agora/) is mounted only while it is on. The backup copies
-- them and account deletion cascades through them either way.

create table if not exists agora_books (
  id uuid primary key,
  manuscript_id uuid not null unique references manuscripts(id) on delete cascade,
  owner_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_agora_books_owner on agora_books(owner_id);

create table if not exists agora_docs (
  book_id uuid not null references agora_books(id) on delete cascade,
  doc_name text not null,
  state bytea not null,
  updated_at timestamptz not null default now(),
  primary key (book_id, doc_name)
);

create table if not exists agora_members (
  book_id uuid not null references agora_books(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner', 'co_author', 'viewer', 'editor', 'reviewer')),
  invited_by uuid references users(id) on delete set null,
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references users(id) on delete set null,
  removal_reason text check (removal_reason in ('removed', 'left', 'circle_closed', 'book_deleted', 'owner_deleted')),
  removed_book_title text,
  removed_by_label text,
  removal_acknowledged_at timestamptz,
  primary key (book_id, user_id)
);
create index if not exists idx_agora_members_user on agora_members(user_id);

create table if not exists agora_invites (
  id uuid primary key,
  book_id uuid not null references agora_books(id) on delete cascade,
  email text not null,
  role text not null check (role in ('co_author', 'viewer', 'editor', 'reviewer')),
  token_hash text not null unique,
  invited_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz
);
create index if not exists idx_agora_invites_book on agora_invites(book_id);

create table if not exists agora_snapshots (
  id uuid primary key,
  book_id uuid not null references agora_books(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  kind text not null check (kind in ('auto', 'manual', 'chapterop', 'pre_restore')),
  label text not null,
  doc jsonb not null,
  words integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_agora_snapshots_book on agora_snapshots(book_id, created_at desc);

-- Pending removal notices that survive the circle: a closed circle, a deleted book or a deleted owner account removes
-- agora_books (and its agora_members rows) at once, so the notice each member must see on their next visit is kept
-- here, keyed by the member. No FK to agora_books or manuscripts on purpose; the member's own account deletion
-- cascades it away.
create table if not exists agora_removal_notices (
  user_id uuid not null references users(id) on delete cascade,
  agora_book_id uuid not null,
  manuscript_id uuid,
  book_title text not null,
  owner_name text not null,
  reason text not null check (reason in ('removed', 'left', 'circle_closed', 'book_deleted', 'owner_deleted')),
  removed_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  primary key (user_id, agora_book_id)
);
create index if not exists idx_agora_removal_notices_pending
  on agora_removal_notices(user_id)
  where acknowledged_at is null;
