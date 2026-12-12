-- The share remembers its look (docs/superpowers/specs/2026-12-07-share-book-look-design.md).
-- A beta-reader share shows the book in its own designed look; the look is built
-- once at share time and kept beside the frozen copy. Every column is nullable
-- with no default: null means the share was made before this feature, and it
-- serves exactly as it always did.
alter table shares
  -- The built look: sanitized markup and styles, scoped to .rd-booklook.
  add column look jsonb,
  -- null (before the feature) | building | ready | plain (the look was left out; look_why says why).
  add column look_status text check (look_status in ('building', 'ready', 'plain')),
  add column look_why text,
  -- When the build began, so a build that never finished can be told from one in progress.
  add column look_started_at timestamptz;
