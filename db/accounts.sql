-- Wobble accounts: sessions, saved work and daily usage.
-- Run once in Supabase: SQL Editor, paste, Run. Safe to run again.
-- Only the server's secret key can reach any of this. Browsers never talk to Supabase.

create table if not exists public.wobble_sessions (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  expires_at timestamptz not null
);
create index if not exists wobble_sessions_user on public.wobble_sessions (user_id);

create table if not exists public.wobble_data (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  value text not null check (octet_length(value) <= 400000),
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

-- who is a user id, or 'all' for the whole app. Days are UTC.
create table if not exists public.wobble_usage (
  day date not null,
  who text not null,
  kind text not null,
  used integer not null,
  primary key (day, who, kind)
);

alter table public.wobble_sessions enable row level security;
alter table public.wobble_data enable row level security;
alter table public.wobble_usage enable row level security;
revoke all on public.wobble_sessions, public.wobble_data, public.wobble_usage from public, anon, authenticated;
grant select, insert, update, delete on public.wobble_sessions, public.wobble_data, public.wobble_usage to service_role;

create or replace function public.wobble_open_session(p_hash text, p_user uuid, p_email text, p_seconds integer)
returns void language plpgsql set search_path = '' as $$
begin
  delete from public.wobble_sessions where expires_at < now();
  insert into public.wobble_sessions values (p_hash, p_user, p_email, now() + make_interval(secs => p_seconds));
end $$;

create or replace function public.wobble_find_session(p_hash text)
returns table (user_id uuid, email text, expires bigint) language sql stable set search_path = '' as $$
  select s.user_id, s.email, extract(epoch from s.expires_at)::bigint
  from public.wobble_sessions s where s.token_hash = p_hash and s.expires_at > now();
$$;

create or replace function public.wobble_close_session(p_hash text)
returns void language sql set search_path = '' as $$
  delete from public.wobble_sessions where token_hash = p_hash;
$$;

-- Takes one unit from the user's and the app's daily allowance, or from neither.
-- The lock makes simultaneous requests queue, so they cannot both take the last one.
create or replace function public.wobble_spend(p_user uuid, p_kind text, p_user_limit integer, p_day_limit integer)
returns text language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  perform pg_advisory_xact_lock(hashtext('wobble_spend'));
  if coalesce((select used from public.wobble_usage where day = today and who = 'all' and kind = p_kind), 0) >= p_day_limit then
    return 'day';
  end if;
  if coalesce((select used from public.wobble_usage where day = today and who = p_user::text and kind = p_kind), 0) >= p_user_limit then
    return 'user';
  end if;
  insert into public.wobble_usage as u values (today, 'all', p_kind, 1), (today, p_user::text, p_kind, 1)
  on conflict (day, who, kind) do update set used = u.used + 1;
  return 'ok';
end $$;

create or replace function public.wobble_used(p_user uuid)
returns integer language sql stable set search_path = '' as $$
  select coalesce((select used from public.wobble_usage
    where day = (now() at time zone 'utc')::date and who = p_user::text and kind = 'call'), 0);
$$;

create or replace function public.wobble_load(p_user uuid)
returns table (kind text, value text, version integer) language sql stable set search_path = '' as $$
  select d.kind, d.value, d.version from public.wobble_data d where d.user_id = p_user;
$$;

-- Saves only over the version the browser last saw. Returns the new version, or 0 if another device saved first.
create or replace function public.wobble_save(p_user uuid, p_kind text, p_value text, p_base integer)
returns integer language plpgsql set search_path = '' as $$
declare
  saved integer;
begin
  if p_base = 0 then
    insert into public.wobble_data (user_id, kind, value) values (p_user, p_kind, p_value)
    on conflict do nothing returning version into saved;
  else
    update public.wobble_data set value = p_value, version = version + 1, updated_at = now()
    where user_id = p_user and kind = p_kind and version = p_base returning version into saved;
  end if;
  return coalesce(saved, 0);
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'wobble\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
