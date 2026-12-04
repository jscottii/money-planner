-- Money Planner: run this once in the Supabase SQL editor (Dashboard > SQL Editor > New query).
-- One household per couple; the whole plan is one JSON document per household.
-- Row-level security: only members of a household can read or change it.

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our household',
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.household_invites (
  household_id uuid not null references public.households on delete cascade,
  email text not null,
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (household_id, email)
);

create table if not exists public.plans (
  household_id uuid primary key references public.households on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.plans enable row level security;

create or replace function public.is_member(hid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from household_members where household_id = hid and user_id = auth.uid());
$$;

drop policy if exists "members read household" on public.households;
create policy "members read household" on public.households for select to authenticated using (is_member(id));
drop policy if exists "members rename household" on public.households;
create policy "members rename household" on public.households for update to authenticated using (is_member(id)) with check (is_member(id));

drop policy if exists "members see members" on public.household_members;
create policy "members see members" on public.household_members for select to authenticated using (is_member(household_id));
drop policy if exists "members remove members" on public.household_members;
create policy "members remove members" on public.household_members for delete to authenticated using (is_member(household_id));

drop policy if exists "members manage invites" on public.household_invites;
create policy "members manage invites" on public.household_invites for all to authenticated
  using (is_member(household_id)) with check (is_member(household_id));

drop policy if exists "members read plan" on public.plans;
create policy "members read plan" on public.plans for select to authenticated using (is_member(household_id));
drop policy if exists "members write plan" on public.plans;
create policy "members write plan" on public.plans for insert to authenticated with check (is_member(household_id));
drop policy if exists "members update plan" on public.plans;
create policy "members update plan" on public.plans for update to authenticated using (is_member(household_id)) with check (is_member(household_id));

-- Join any household you were invited to (matched on your sign-in email), else return your current one.
create or replace function public.accept_invites() returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email'); hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into household_members (household_id, user_id, email)
    select household_id, auth.uid(), me from household_invites where lower(email) = me
    on conflict do nothing;
  delete from household_invites where lower(email) = me;
  select household_id into hid from household_members where user_id = auth.uid() order by created_at limit 1;
  return hid;
end $$;

-- Create a household for a new user (or return the one they already have).
create or replace function public.create_household(p_name text default 'Our household') returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select household_id into hid from household_members where user_id = auth.uid() order by created_at limit 1;
  if hid is not null then return hid; end if;
  insert into households (name) values (coalesce(nullif(p_name, ''), 'Our household')) returning id into hid;
  insert into household_members (household_id, user_id, email, role) values (hid, auth.uid(), lower(auth.jwt() ->> 'email'), 'owner');
  return hid;
end $$;

revoke all on function public.accept_invites() from public, anon;
revoke all on function public.create_household(text) from public, anon;
grant execute on function public.accept_invites() to authenticated;
grant execute on function public.create_household(text) to authenticated;

-- Live updates when your spouse edits the plan
do $$ begin
  alter publication supabase_realtime add table public.plans;
exception when duplicate_object then null; end $$;
