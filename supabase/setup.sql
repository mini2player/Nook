-- Nook cloud sync: run this once in Supabase → SQL Editor → New query → Run.
-- It creates one private row per signed-in user and a private image bucket.
-- Row-level security means each person can only ever read or write their own data.

create table if not exists public.nook_state (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  rev        bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.nook_state enable row level security;

drop policy if exists "nook: read own"   on public.nook_state;
drop policy if exists "nook: insert own" on public.nook_state;
drop policy if exists "nook: update own" on public.nook_state;
create policy "nook: read own"   on public.nook_state for select to authenticated using (auth.uid() = user_id);
create policy "nook: insert own" on public.nook_state for insert to authenticated with check (auth.uid() = user_id);
create policy "nook: update own" on public.nook_state for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Images (private; stored under a folder named after the user's id)
insert into storage.buckets (id, name, public)
values ('nook-images', 'nook-images', false)
on conflict (id) do nothing;

drop policy if exists "nook images: read own"   on storage.objects;
drop policy if exists "nook images: insert own" on storage.objects;
drop policy if exists "nook images: update own" on storage.objects;
create policy "nook images: read own" on storage.objects for select to authenticated
  using (bucket_id = 'nook-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "nook images: insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'nook-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "nook images: update own" on storage.objects for update to authenticated
  using (bucket_id = 'nook-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ===================================================================
-- Teams: a leader invites people by email and assigns them tasks.
-- Members only ever see the tasks assigned to them, and can only
-- tick them done (through nook_set_task_done, which stamps the time).
-- ===================================================================

create table if not exists public.nook_teams (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.nook_team_members (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.nook_teams (id) on delete cascade,
  email      text not null,
  name       text,
  user_id    uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  joined_at  timestamptz,
  unique (team_id, email)
);

create table if not exists public.nook_team_tasks (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.nook_teams (id) on delete cascade,
  member_id  uuid references public.nook_team_members (id) on delete set null,
  title      text not null,
  notes      text not null default '',
  due        date,
  priority   text not null default 'none',
  done       boolean not null default false,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);

alter table public.nook_teams        enable row level security;
alter table public.nook_team_members enable row level security;
alter table public.nook_team_tasks   enable row level security;

-- helpers (security definer so policies don't loop through each other)
create or replace function public.nook_is_team_owner(t uuid) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from nook_teams where id = t and owner_id = auth.uid()) $$;
create or replace function public.nook_my_team_ids() returns setof uuid
  language sql stable security definer set search_path = public as
  $$ select team_id from nook_team_members where user_id = auth.uid() $$;
create or replace function public.nook_my_member_ids() returns setof uuid
  language sql stable security definer set search_path = public as
  $$ select id from nook_team_members where user_id = auth.uid() $$;

drop policy if exists "teams: owner"       on public.nook_teams;
drop policy if exists "teams: member read" on public.nook_teams;
create policy "teams: owner" on public.nook_teams for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "teams: member read" on public.nook_teams for select to authenticated
  using (id in (select public.nook_my_team_ids()));

drop policy if exists "members: owner"    on public.nook_team_members;
drop policy if exists "members: self read" on public.nook_team_members;
create policy "members: owner" on public.nook_team_members for all to authenticated
  using (public.nook_is_team_owner(team_id)) with check (public.nook_is_team_owner(team_id));
create policy "members: self read" on public.nook_team_members for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "tasks: owner"         on public.nook_team_tasks;
drop policy if exists "tasks: assignee read" on public.nook_team_tasks;
create policy "tasks: owner" on public.nook_team_tasks for all to authenticated
  using (public.nook_is_team_owner(team_id)) with check (public.nook_is_team_owner(team_id));
create policy "tasks: assignee read" on public.nook_team_tasks for select to authenticated
  using (member_id in (select public.nook_my_member_ids()));

-- an invited person claims their invitations when they sign in with the invited email
create or replace function public.nook_accept_invites() returns integer
  language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update nook_team_members
     set user_id = auth.uid(), joined_at = coalesce(joined_at, now())
   where lower(email) = lower(auth.jwt() ->> 'email') and user_id is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- the only change a member can make: tick their own task done/undone (time is set by the server)
create or replace function public.nook_set_task_done(task uuid, is_done boolean) returns public.nook_team_tasks
  language plpgsql security definer set search_path = public as $$
declare r nook_team_tasks;
begin
  update nook_team_tasks
     set done = is_done, done_at = case when is_done then now() else null end
   where id = task
     and (member_id in (select id from nook_team_members where user_id = auth.uid()) or nook_is_team_owner(team_id))
  returning * into r;
  if r.id is null then raise exception 'Not allowed'; end if;
  return r;
end $$;

revoke all on function public.nook_accept_invites() from public, anon;
revoke all on function public.nook_set_task_done(uuid, boolean) from public, anon;
grant execute on function public.nook_accept_invites() to authenticated;
grant execute on function public.nook_set_task_done(uuid, boolean) to authenticated;

-- Table permissions for signed-in users (newer Supabase projects don't grant these automatically).
-- Row-level security above still limits every row to its owner / assignee.
grant usage on schema public to authenticated;
grant select, insert, update on public.nook_state to authenticated;
grant select, insert, update, delete on public.nook_teams, public.nook_team_members, public.nook_team_tasks to authenticated;
grant execute on function public.nook_is_team_owner(uuid), public.nook_my_team_ids(), public.nook_my_member_ids() to authenticated;
