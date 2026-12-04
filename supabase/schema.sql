-- Money Planner (tables prefixed mp_ so they can share a project with other apps): run this once in the Supabase SQL editor (Dashboard > SQL Editor > New query).
-- One household per couple; the whole plan is one JSON document per household.
-- Row-level security: only members of a household can read or change it.

create table if not exists public.mp_households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our household',
  created_at timestamptz not null default now()
);

create table if not exists public.mp_members (
  household_id uuid not null references public.mp_households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.mp_invites (
  household_id uuid not null references public.mp_households on delete cascade,
  email text not null,
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (household_id, email)
);

create table if not exists public.mp_plans (
  household_id uuid primary key references public.mp_households on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.mp_households enable row level security;
alter table public.mp_members enable row level security;
alter table public.mp_invites enable row level security;
alter table public.mp_plans enable row level security;

create or replace function public.mp_is_member(hid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from mp_members where household_id = hid and user_id = auth.uid());
$$;

drop policy if exists "members read household" on public.mp_households;
create policy "members read household" on public.mp_households for select to authenticated using (mp_is_member(id));
drop policy if exists "members rename household" on public.mp_households;
create policy "members rename household" on public.mp_households for update to authenticated using (mp_is_member(id)) with check (mp_is_member(id));

drop policy if exists "members see members" on public.mp_members;
create policy "members see members" on public.mp_members for select to authenticated using (mp_is_member(household_id));
drop policy if exists "members remove members" on public.mp_members;
create policy "members remove members" on public.mp_members for delete to authenticated using (mp_is_member(household_id));

drop policy if exists "members manage invites" on public.mp_invites;
create policy "members manage invites" on public.mp_invites for all to authenticated
  using (mp_is_member(household_id)) with check (mp_is_member(household_id));

drop policy if exists "members read plan" on public.mp_plans;
create policy "members read plan" on public.mp_plans for select to authenticated using (mp_is_member(household_id));
drop policy if exists "members write plan" on public.mp_plans;
create policy "members write plan" on public.mp_plans for insert to authenticated with check (mp_is_member(household_id));
drop policy if exists "members update plan" on public.mp_plans;
create policy "members update plan" on public.mp_plans for update to authenticated using (mp_is_member(household_id)) with check (mp_is_member(household_id));

-- Join any household you were invited to (matched on your sign-in email), else return your current one.
create or replace function public.mp_accept_invites() returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email'); hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into mp_members (household_id, user_id, email)
    select household_id, auth.uid(), me from mp_invites where lower(email) = me
    on conflict do nothing;
  delete from mp_invites where lower(email) = me;
  select household_id into hid from mp_members where user_id = auth.uid() order by created_at limit 1;
  return hid;
end $$;

-- Create a household for a new user (or return the one they already have).
create or replace function public.mp_create_household(p_name text default 'Our household') returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select household_id into hid from mp_members where user_id = auth.uid() order by created_at limit 1;
  if hid is not null then return hid; end if;
  insert into mp_households (name) values (coalesce(nullif(p_name, ''), 'Our household')) returning id into hid;
  insert into mp_members (household_id, user_id, email, role) values (hid, auth.uid(), lower(auth.jwt() ->> 'email'), 'owner');
  return hid;
end $$;

revoke all on function public.mp_accept_invites() from public, anon;
revoke all on function public.mp_create_household(text) from public, anon;
revoke all on function public.mp_is_member(uuid) from public, anon;
grant execute on function public.mp_accept_invites() to authenticated;
grant execute on function public.mp_create_household(text) to authenticated;
grant execute on function public.mp_is_member(uuid) to authenticated;

-- Live updates when your spouse edits the plan
do $$ begin
  alter publication supabase_realtime add table public.mp_plans;
exception when duplicate_object then null; end $$;

-- If the project allows guest (anonymous) sign-ins, keep guests out of the planner.
create or replace function public.mp_is_member(hid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (select 1 from mp_members where household_id = hid and user_id = auth.uid());
$$;
create or replace function public.mp_create_household(p_name text default 'Our household') returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'sign in with an email account'; end if;
  select household_id into hid from mp_members where user_id = auth.uid() order by created_at limit 1;
  if hid is not null then return hid; end if;
  insert into mp_households (name) values (coalesce(nullif(p_name, ''), 'Our household')) returning id into hid;
  insert into mp_members (household_id, user_id, email, role) values (hid, auth.uid(), lower(auth.jwt() ->> 'email'), 'owner');
  return hid;
end $$;
revoke all on function public.mp_create_household(text) from public, anon;
grant execute on function public.mp_create_household(text) to authenticated;

-- Some projects don't auto-grant new tables to the API roles. RLS above still limits rows to household members.
grant select, update on public.mp_households to authenticated;
grant select, delete on public.mp_members to authenticated;
grant select, insert, delete on public.mp_invites to authenticated;
grant select, insert, update on public.mp_plans to authenticated;
revoke all on public.mp_households, public.mp_members, public.mp_invites, public.mp_plans from anon;
