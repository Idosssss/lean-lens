-- Site analytics and the admin panel at /admin. Run in the Supabase SQL editor; safe to run again.
--
-- The Supabase project is shared with other apps, so Lean Lens keeps its own list of the accounts
-- that used it (lean_lens_users) instead of counting auth.users.
--
-- lean_lens_events records page views and a few actions. It stores no IP address and no browser
-- details: the path, an optional Lean Lens account, and a random id the browser keeps for itself
-- (localStorage, no cookie) so that visitors can be counted without knowing who they are.
--
-- Everything is closed to the public key. Visitors can only add events through lean_lens_track;
-- only accounts in lean_lens_admins can read anything back, through lean_lens_admin_overview.
--
-- Add an admin (they must have signed in to the site once). Run with the real address in the SQL
-- editor; never commit addresses to this public file:
--   insert into lean_lens_admins (user_id)
--   select id from auth.users where email = '<google address>'
--   on conflict do nothing;

create table if not exists lean_lens_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table lean_lens_admins enable row level security;

create table if not exists lean_lens_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  sign_ins int not null default 0
);
alter table lean_lens_users enable row level security;

create table if not exists lean_lens_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  target text,
  visitor text,
  user_id uuid references auth.users (id) on delete set null
);
create index if not exists lean_lens_events_at on lean_lens_events (at desc);
create index if not exists lean_lens_events_kind_at on lean_lens_events (kind, at desc);
alter table lean_lens_events enable row level security;

-- Accounts that already used Lean Lens before this table existed.
insert into lean_lens_users (user_id, first_seen, last_seen)
select user_id, min(at), max(at) from (
  select user_id, created_at as at from lean_lens_saved
  union all select user_id, created_at from lean_lens_api_keys
  union all select user_id, created_at from lean_lens_explanations
  union all select user_id, created_at from lean_lens_watches
  union all select user_id, created_at from lean_lens_shares
) t where user_id is not null
group by user_id
on conflict (user_id) do nothing;

-- One event from the browser. Signed-in visitors also refresh their last visit.
create or replace function lean_lens_track(p_kind text, p_target text, p_visitor text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  anon boolean := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
begin
  if p_kind not in ('view', 'explain', 'ask', 'check', 'paste', 'study', 'search') then
    raise exception 'unknown event';
  end if;
  if anon then uid := null; end if;
  insert into lean_lens_events (kind, target, visitor, user_id)
  values (p_kind, left(p_target, 300), left(p_visitor, 40), uid);
  if uid is not null then
    insert into lean_lens_users (user_id) values (uid)
    on conflict (user_id) do update set last_seen = now();
  end if;
end;
$$;

-- Called once after each Google sign-in.
create or replace function lean_lens_signed_in()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then return; end if;
  insert into lean_lens_users (user_id, sign_ins) values (auth.uid(), 1)
  on conflict (user_id) do update set last_seen = now(), sign_ins = lean_lens_users.sign_ins + 1;
end;
$$;

create or replace function lean_lens_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (select 1 from lean_lens_admins a where a.user_id = auth.uid());
$$;

-- Everything the admin panel shows, for the last p_days days.
create or replace function lean_lens_admin_overview(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
begin
  if not lean_lens_is_admin() then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'days', greatest(1, least(p_days, 365)),
    'users', (select count(*) from lean_lens_users),
    'newUsers', (select count(*) from lean_lens_users where first_seen >= since),
    'activeUsers', (select count(*) from lean_lens_users where last_seen >= since),
    'views', (select count(*) from lean_lens_events where kind = 'view' and at >= since),
    'visitors', (select count(distinct visitor) from lean_lens_events where at >= since and visitor is not null),
    'actions', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
      select kind, count(*) n from lean_lens_events where at >= since and kind <> 'view' group by kind) k),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'views', coalesce(v.views, 0), 'visitors', coalesce(v.visitors, 0)) order by d), '[]'::jsonb)
      from generate_series(date_trunc('day', since), date_trunc('day', now()), interval '1 day') d
      left join (
        select date_trunc('day', at) as dd, count(*) filter (where kind = 'view') views, count(distinct visitor) visitors
        from lean_lens_events where at >= since group by 1
      ) v on v.dd = d),
    'repos', (select coalesce(jsonb_agg(jsonb_build_object('repo', repo, 'views', n, 'visitors', vis) order by n desc), '[]'::jsonb) from (
      select split_part(split_part(target, '?', 1), '/', 2) || '/' || split_part(split_part(target, '?', 1), '/', 3) repo,
             count(*) n, count(distinct visitor) vis
      from lean_lens_events
      where kind = 'view' and at >= since
        and split_part(split_part(target, '?', 1), '/', 3) <> ''
        and split_part(target, '/', 2) not in ('study', 's', 'auth', 'api', 'account', 'admin')
      group by 1 order by 2 desc limit 15) r),
    'theorems', (select coalesce(jsonb_agg(jsonb_build_object('repo', repo, 'decl', decl, 'views', n) order by n desc), '[]'::jsonb) from (
      select split_part(split_part(target, '?', 1), '/', 2) || '/' || split_part(split_part(target, '?', 1), '/', 3) repo,
             substring(target from 'decl=([^&]+)') decl, count(*) n
      from lean_lens_events
      where kind = 'view' and at >= since and target like '%decl=%'
      group by 1, 2 order by 3 desc limit 15) t),
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('page', page, 'views', n) order by n desc), '[]'::jsonb) from (
      select split_part(target, '?', 1) page, count(*) n
      from lean_lens_events
      where kind = 'view' and at >= since and split_part(split_part(target, '?', 1), '/', 3) = ''
      group by 1 order by 2 desc limit 15) p),
    'people', (select coalesce(jsonb_agg(jsonb_build_object(
        'email', u.email,
        'name', coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
        'firstSeen', l.first_seen,
        'lastSeen', l.last_seen,
        'signIns', l.sign_ins,
        'views', (select count(*) from lean_lens_events e where e.user_id = l.user_id and e.kind = 'view'),
        'saved', (select count(*) from lean_lens_saved s where s.user_id = l.user_id),
        'hasKey', exists (select 1 from lean_lens_api_keys k where k.user_id = l.user_id),
        'admin', exists (select 1 from lean_lens_admins a where a.user_id = l.user_id)
      ) order by l.last_seen desc), '[]'::jsonb)
      from (select * from lean_lens_users order by last_seen desc limit 200) l join auth.users u on u.id = l.user_id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'target', e.target, 'who', u.email) order by e.at desc), '[]'::jsonb)
      from (select * from lean_lens_events order by at desc limit 40) e left join auth.users u on u.id = e.user_id),
    'library', jsonb_build_object(
      'publicExplanations', (select count(*) from lean_lens_public_explanations),
      'savedExplanations', (select count(*) from lean_lens_explanations),
      'saved', (select count(*) from lean_lens_saved),
      'shares', (select count(*) from lean_lens_shares),
      'watches', (select count(*) from lean_lens_watches),
      'keys', (select count(*) from lean_lens_api_keys),
      'studyResponses', (select count(*) from lean_lens_study_responses)
    ),
    'translator', (select jsonb_build_object('statements', statements, 'complete', complete) from lean_lens_translation_coverage)
  );
end;
$$;

revoke all on function lean_lens_track(text, text, text) from public;
revoke all on function lean_lens_signed_in() from public;
revoke all on function lean_lens_is_admin() from public;
revoke all on function lean_lens_admin_overview(int) from public;
-- Supabase grants anon execute on new functions directly, which `from public` does not undo.
revoke execute on function lean_lens_signed_in() from anon;
revoke execute on function lean_lens_is_admin() from anon;
revoke execute on function lean_lens_admin_overview(int) from anon;
grant execute on function lean_lens_track(text, text, text) to anon, authenticated;
grant execute on function lean_lens_signed_in() to authenticated;
grant execute on function lean_lens_is_admin() to authenticated;
grant execute on function lean_lens_admin_overview(int) to authenticated;
