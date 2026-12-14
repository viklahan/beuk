-- My signatures: a writer's own signature fonts (.ttf), kept per account so
-- a signature made once follows them to every book and device. Each one is
-- a single-glyph TrueType font the studio makes from the writer's drawing or
-- photo (studio/src/signatures/ttfForge.ts); a book carries its own copy in
-- its `fonts`, so deleting a signature here never changes a book.
-- One row per (user, signature_key). `doc` is the signature's description
-- (family, the font's SHA-256, its outline as an SVG path); the .ttf bytes
-- never sit in the row: they are the account's own stored pictures
-- (migration 017, media type font/ttf), held once. `revision` is the
-- optimistic-concurrency counter user_themes carries
-- (src/routes/user-signatures.ts).
create table user_signatures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  signature_key text not null,
  name text not null,
  doc jsonb not null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, signature_key)
);

-- Which stored picture (the .ttf) each signature names, rewritten on every
-- write, as user_theme_pictures is for themes. The foreign key to pictures
-- makes the database refuse to drop a font a signature still names
-- (collectUnusedPictures checks this list too) and refuse a signature naming
-- bytes the account does not hold; deleting a signature drops its row.
create table user_signature_pictures (
  signature_id uuid not null references user_signatures(id) on delete cascade,
  user_id uuid not null,
  sha256 text not null,
  primary key (signature_id, sha256),
  foreign key (user_id, sha256) references pictures (user_id, sha256)
);

create index user_signature_pictures_user_sha_idx on user_signature_pictures (user_id, sha256);
