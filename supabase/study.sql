-- The faculty study at /study. Run in the Supabase SQL editor; safe to run again.
--
-- Anyone may add a response through lean_lens_study_submit. Only signed-in accounts listed in
-- lean_lens_study_researchers may read them in full, through lean_lens_study_export. Any signed-in
-- account may read the summary, through lean_lens_study_summary: single answers in random order,
-- with nothing that ties two answers to the same participant, and no background or free text.
-- Both tables are closed to the public key, so responses cannot be listed, changed or deleted
-- from a browser.
--
-- Add a researcher (they must have signed in to the site once, so that the account exists).
-- Run this in the SQL editor with the real address; do not commit addresses to this public file:
--   insert into lean_lens_study_researchers (user_id)
--   select id from auth.users where email = '<google address>'
--   on conflict do nothing;
-- Remove one:
--   delete from lean_lens_study_researchers
--   where user_id = (select id from auth.users where email = '<google address>');

create table if not exists lean_lens_study_responses (
  id uuid primary key,
  version text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table lean_lens_study_responses enable row level security;
-- No policies: the public key can neither read nor write the table directly.

create table if not exists lean_lens_study_researchers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table lean_lens_study_researchers enable row level security;
-- No policies: the list is managed only from the SQL editor.

-- The earlier version used a shared token; it is replaced by the account list above.
drop function if exists lean_lens_study_export(text);
drop table if exists lean_lens_study_settings;

create or replace function lean_lens_study_submit(response_id uuid, version text, payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if octet_length(payload::text) > 60000 then
    raise exception 'response too large';
  end if;
  -- A retried submission (same id) is stored once.
  insert into lean_lens_study_responses (id, version, payload)
  values (response_id, left(version, 40), payload)
  on conflict (id) do nothing;
end;
$$;

-- Every response, for a caller whose signed-in account is on the researcher list.
create or replace function lean_lens_study_export()
returns table (id uuid, created_at timestamptz, payload jsonb)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from lean_lens_study_researchers r where r.user_id = auth.uid()
  ) then
    raise exception 'not a study researcher' using errcode = '42501';
  end if;
  return query
    select r.id, r.created_at, r.payload from lean_lens_study_responses r order by r.created_at;
end;
$$;

-- The summary for any signed-in (not anonymous) account: the number of participants, mean trust
-- before and after, and every judged proof as (proof, condition, answer, confidence, time), shuffled
-- so that answers cannot be grouped back into participants.
create or replace function lean_lens_study_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in to see the summary' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'participants', (select count(*) from lean_lens_study_responses),
    'trustBefore', (select avg((payload -> 'about' ->> 'trustBefore')::numeric) from lean_lens_study_responses),
    'trustAfter', (select avg((payload -> 'after' ->> 'trustAfter')::numeric) from lean_lens_study_responses),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i ->> 'id',
        'condition', i ->> 'condition',
        'answer', i ->> 'answer',
        'confidence', (i ->> 'confidence')::int,
        'ms', (i ->> 'ms')::bigint
      ) order by random())
      from lean_lens_study_responses r, jsonb_array_elements(r.payload -> 'items') i
    ), '[]'::jsonb)
  );
end;
$$;

-- The same summary for one round of the study (a STUDY_VERSION), without the pilot and test responses.
-- The site uses this one.
create or replace function lean_lens_study_round_summary(round text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign in to see the summary' using errcode = '42501';
  end if;
  return (
    with kept as (
      select r.payload from lean_lens_study_responses r
      where r.version = round and coalesce(r.payload ->> 'source', '') !~* '^test($|[^a-z])'
    )
    select jsonb_build_object(
      'participants', (select count(*) from kept),
      'trustBefore', (select avg((payload -> 'about' ->> 'trustBefore')::numeric) from kept),
      'trustAfter', (select avg((payload -> 'after' ->> 'trustAfter')::numeric) from kept),
      'answers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i ->> 'id',
          'condition', i ->> 'condition',
          'answer', i ->> 'answer',
          'confidence', (i ->> 'confidence')::int,
          'ms', (i ->> 'ms')::bigint
        ) order by random())
        from kept, jsonb_array_elements(kept.payload -> 'items') i
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function lean_lens_study_round_summary(text) from public;
revoke execute on function lean_lens_study_round_summary(text) from anon;
grant execute on function lean_lens_study_round_summary(text) to authenticated;

revoke all on function lean_lens_study_submit(uuid, text, jsonb) from public;
revoke all on function lean_lens_study_export() from public;
revoke all on function lean_lens_study_summary() from public;
-- Supabase grants anon execute on new functions directly, which `from public` does not undo.
revoke execute on function lean_lens_study_export() from anon;
revoke execute on function lean_lens_study_summary() from anon;
grant execute on function lean_lens_study_submit(uuid, text, jsonb) to anon, authenticated;
grant execute on function lean_lens_study_export() to authenticated;
grant execute on function lean_lens_study_summary() to authenticated;
