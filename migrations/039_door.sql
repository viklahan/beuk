-- The invite-only door (V, 2026-12-29): a switch, a second switch for the
-- blog, and the list of email addresses that may come in. Both switches are
-- off here, so applying this changes nothing anyone sees: the owner turns
-- them on (and off again) at /account/access. Read by src/door/door.ts.
create table door_settings (
  id boolean primary key default true check (id),
  invite_only boolean not null default false,
  -- When it was last switched on. An account made after that has to confirm
  -- its address before it is let in; one made before is not asked to.
  invite_only_since timestamptz,
  blog_private boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into door_settings (id) values (true);

-- No FK to users: most rows are people who have no account yet. source says
-- how the address got here: 'account' (it already had one), 'invite' (an
-- invitation was sent from /account/invite), 'owner' (typed in by hand).
create table access_list (
  email text primary key check (email = lower(btrim(email)) and email <> ''),
  source text not null check (source in ('account', 'invite', 'owner')),
  added_at timestamptz not null default now(),
  invited_at timestamptz
);
-- Everyone who already has an account keeps it, unless the owner says otherwise.
insert into access_list (email, source)
  select distinct lower(btrim(email)), 'account' from users where btrim(email) <> ''
  on conflict (email) do nothing;
