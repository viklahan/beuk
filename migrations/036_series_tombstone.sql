-- Series tombstone (roadmap: "Series tombstone"). A series a writer left
-- or renamed used to be deleted outright, so a second device with an
-- unsent edit found no row (404), dropped its revision and made the
-- series again: the writer's own choice undone by their own other
-- device. The row now stays as a tombstone: deleted_at says when it
-- went, revision keeps counting so no device's base can match it, and
-- the doc is emptied so nothing of the Covenant is kept past the
-- writer's decision. A PUT that names a revision against a tombstone is
-- answered 410 (never a recreate); a PUT with no revision is a new
-- series by that name on purpose and revives the row.
alter table series_covenants
  add column deleted_at timestamptz,
  add column deleted_revision integer;

-- Lists and reads leave tombstones out; this keeps the owner's live
-- series cheap to find.
create index series_covenants_live_idx
  on series_covenants (user_id, updated_at desc)
  where deleted_at is null;
