-- Lasgidi online features on your own site (Supabase). Paste this whole file into the Supabase SQL editor once.
-- Sign-in is anonymous (Auth → Providers → Anonymous sign-ins: on): one id per device, no email or password.
-- Row-level security mirrors the claude.ai artifact's rules: everyone reads; each player writes only the documents
-- whose id is their own user id; a few collections are editor (admin) only.

create table if not exists public.admins (id uuid primary key);

create table if not exists public.docs (
  path text primary key,
  coll text not null,
  owner uuid not null default auth.uid(),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  constraint docs_path_shape check (path ~ '^[a-z]+/[A-Za-z0-9_-]{1,64}(/proof/log)?$' and split_part(path, '/', 1) = coll),
  constraint docs_size check (length(data::text) <= case when path like '%/proof/log' then 262144 else 65536 end),
  constraint docs_known check (coll in ('fame','weekly','ads','sponsored','residents','plots','adreview','adimg','adpaid','homes','gifts',
    'sea','seaimg','seareview','votes','photo','photoreview','photooff','govrun','govvote','govparty','govprimary','govcab','govconfirm',
    'reports','cvs','clubradio','ajocircle','sponsorreq','sponsorjob','voice','huntfin','monthly','yearly'))
);
create index if not exists docs_coll_time on public.docs (coll, updated_at desc);
-- A verified score's proof holds the whole replay: up to 10,000 moves, about 190 KB (the game's own cap, MAX_ACTS).
-- Proofs may be 256 KB; everything else stays at 64 KB. Re-running this file applies the new limit.
alter table public.docs drop constraint if exists docs_size;
alter table public.docs add constraint docs_size check (length(data::text) <= case when path like '%/proof/log' then 262144 else 65536 end);
-- Re-running this file refreshes the list of collections (new ones are added over time, like ajocircle).
alter table public.docs drop constraint if exists docs_known;
alter table public.docs add constraint docs_known check (coll in ('fame','weekly','ads','sponsored','residents','plots','adreview','adimg','adpaid','homes','gifts',
  'sea','seaimg','seareview','votes','photo','photoreview','photooff','govrun','govvote','govparty','govprimary','govcab','govconfirm',
  'reports','cvs','clubradio','ajocircle','sponsorreq','sponsorjob','voice','huntfin','monthly','yearly'));

create table if not exists public.profiles (
  id uuid primary key default auth.uid(),
  name text not null check (char_length(name) between 1 and 24),
  updated_at timestamptz not null default now()
);

create table if not exists public.msgs (
  id bigserial primary key,
  topic text not null check (topic in ('chat', 'deck', 'wave')),
  sender uuid not null default auth.uid(),
  recipient uuid,
  data jsonb not null check (length(data::text) <= 2048),
  at timestamptz not null default now()
);
create index if not exists msgs_at on public.msgs (at);

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.admins where id = auth.uid()) $$;

alter table public.admins enable row level security;
alter table public.docs enable row level security;
alter table public.profiles enable row level security;
alter table public.msgs enable row level security;

-- admins: you can see whether you are one; rows are added by the owner in the SQL editor.
drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select using (id = (select auth.uid()));

-- docs: read
drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select using (
  case
    when coll = 'reports' then owner = (select auth.uid()) or (select public.is_admin()) -- your own (an upsert needs it), never anyone else's
    when coll in ('adreview', 'seareview', 'photoreview', 'sponsorreq') then owner = (select auth.uid()) or (select public.is_admin())
    else true
  end);

-- docs: write your own (the doc id is your user id), except the editor-only collections
drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  case
    when coll in ('sponsored', 'adimg', 'seaimg', 'photo', 'sponsorjob') then (select public.is_admin())
    else owner = (select auth.uid()) and split_part(path, '/', 2) = (select auth.uid())::text
  end);
drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
  using (
    case
      when coll in ('sponsored', 'adimg', 'seaimg', 'photo', 'sponsorjob') then (select public.is_admin())
      when coll in ('adreview', 'seareview', 'photoreview', 'sponsorreq') then owner = (select auth.uid()) or (select public.is_admin())
      else owner = (select auth.uid())
    end)
  with check (
    case
      when coll in ('sponsored', 'adimg', 'seaimg', 'photo', 'sponsorjob') then (select public.is_admin())
      when coll in ('adreview', 'seareview', 'photoreview', 'sponsorreq') then (owner = (select auth.uid()) and split_part(path, '/', 2) = (select auth.uid())::text) or (select public.is_admin())
      else owner = (select auth.uid()) and split_part(path, '/', 2) = (select auth.uid())::text
    end);

-- An editor approving a review must not take the row over: keep the original owner.
create or replace function public.docs_keep_owner() returns trigger language plpgsql set search_path = public as
$$ begin if tg_op = 'UPDATE' then new.owner := old.owner; end if; new.updated_at := now(); return new; end $$;
drop trigger if exists docs_keep_owner on public.docs;
create trigger docs_keep_owner before insert or update on public.docs for each row execute function public.docs_keep_owner();

-- profiles: everyone reads names; you write only your own
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);
drop policy if exists profiles_write on public.profiles;
create policy profiles_write on public.profiles for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- msgs: the sender is always you (the database sets it); a direct chat is for its two people, deck and wave for all
drop policy if exists msgs_send on public.msgs;
create policy msgs_send on public.msgs for insert to authenticated with check (sender = (select auth.uid()));
drop policy if exists msgs_read on public.msgs;
create policy msgs_read on public.msgs for select using (
  at > now() - interval '10 minutes' and (topic <> 'chat' or sender = (select auth.uid()) or recipient = (select auth.uid())));

-- The database, not the sender, stamps every message: the time is always now (a message dated in the future would stay
-- on everyone's screen and never be cleaned up) and the sender is always you. And one device sends at most 20 messages
-- in 10 seconds: a duel sends its score once a second at most, so real play never comes near it, but a flood stops.
create index if not exists msgs_sender_at on public.msgs (sender, at);
create or replace function public.msgs_guard() returns trigger language plpgsql security definer set search_path = public as
$$ begin
  new.at := now(); new.sender := auth.uid();
  if (select count(*) from public.msgs where sender = new.sender and at > now() - interval '10 seconds') >= 20 then
    raise exception 'Too many messages: wait a few seconds' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists msgs_guard on public.msgs;
create trigger msgs_guard before insert on public.msgs for each row execute function public.msgs_guard();
revoke execute on function public.msgs_guard() from public, anon, authenticated; -- a trigger, never called directly

-- Realtime: live updates for docs and msgs (presence uses a Realtime channel and needs no table).
do $$ begin
  begin alter publication supabase_realtime add table public.docs; exception when others then null; end;
  begin alter publication supabase_realtime add table public.msgs; exception when others then null; end;
end $$;

-- Chat is short-lived: delete messages older than 10 minutes, every 5 minutes (pg_cron is on in Supabase projects).
do $$ begin
  begin
    create extension if not exists pg_cron;
    perform cron.schedule('lasgidi-msgs-cleanup', '*/5 * * * *', $q$ delete from public.msgs where at < now() - interval '10 minutes' $q$);
    -- pg_cron logs every run forever (the cleanup above alone adds about 100,000 rows a year): keep a week of it.
    perform cron.schedule('lasgidi-cron-log-trim', '23 3 * * *', $q$ delete from cron.job_run_details where end_time < now() - interval '7 days' $q$);
  exception when others then raise notice 'pg_cron not available: old messages are hidden by the read policy but not deleted';
  end;
end $$;
