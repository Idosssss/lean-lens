-- The faculty study at /study. Run once in the Supabase SQL editor.
--
-- Anyone may add a response through lean_lens_study_submit; only a caller holding the study token
-- may read them through lean_lens_study_export. The table is closed to the public key, so
-- responses cannot be listed, changed or deleted from a browser.
--
-- Set the token (choose a long random string, e.g. `openssl rand -base64 24`), keeping only its hash:
--   insert into lean_lens_study_settings (id, token_sha256)
--   values (1, encode(sha256(convert_to('<your token>', 'UTF8')), 'hex'))
--   on conflict (id) do update set token_sha256 = excluded.token_sha256;

create table if not exists lean_lens_study_responses (
  id uuid primary key,
  version text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table lean_lens_study_responses enable row level security;
-- No policies: the public key can neither read nor write the table directly.

create table if not exists lean_lens_study_settings (
  id int primary key check (id = 1),
  token_sha256 text not null
);
alter table lean_lens_study_settings enable row level security;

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

create or replace function lean_lens_study_export(token text)
returns table (id uuid, created_at timestamptz, payload jsonb)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from lean_lens_study_settings s
    where s.id = 1 and s.token_sha256 = encode(sha256(convert_to(token, 'UTF8')), 'hex')
  ) then
    raise exception 'invalid study token';
  end if;
  return query
    select r.id, r.created_at, r.payload from lean_lens_study_responses r order by r.created_at;
end;
$$;

revoke all on function lean_lens_study_submit(uuid, text, jsonb) from public;
revoke all on function lean_lens_study_export(text) from public;
grant execute on function lean_lens_study_submit(uuid, text, jsonb) to anon, authenticated;
grant execute on function lean_lens_study_export(text) to anon, authenticated;
