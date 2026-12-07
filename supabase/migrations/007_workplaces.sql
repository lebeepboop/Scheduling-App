-- Optional boss-side workplaces (Part C). Run 006 first.
-- Safe to run twice: IF NOT EXISTS / DROP IF EXISTS first, REVOKE/GRANT
-- idempotent. Do NOT run or change 002 — the live database still has events
-- with no owner.

-- ------------------------------------------------------------------
-- workplaces: one per boss account. owner_id is the ONLY source of boss
-- permission — never user_metadata, a role, or an id sent by the browser.
-- ------------------------------------------------------------------
create table if not exists public.workplaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users,
  name text not null,
  boss_name text not null,
  boss_phone text not null, -- normalized wa.me digits
  join_code text not null unique, -- long and random; replaced on rotation
  created_at timestamptz not null default now()
);

create index if not exists workplaces_owner_idx on public.workplaces (owner_id);

revoke all on table public.workplaces from anon, authenticated;

alter table public.workplaces enable row level security;

drop policy if exists "owners can read their workplace" on public.workplaces;
create policy "owners can read their workplace"
  on public.workplaces for select
  using (auth.uid() = owner_id);

grant select on table public.workplaces to authenticated;
grant select, insert, update, delete on table public.workplaces to service_role;
-- anon gets nothing. Insert/update/delete happen only through server routes
-- (setup, join-code rotation) after the session is checked.

-- ------------------------------------------------------------------
-- workplace_members: the boss's staff. staff_name_norm backs the
-- case/space-insensitive unique staff name per workplace.
-- ------------------------------------------------------------------
create table if not exists public.workplace_members (
  id uuid primary key default gen_random_uuid(),
  workplace_id uuid not null references public.workplaces on delete cascade,
  user_id uuid not null references auth.users,
  staff_name text not null,
  staff_name_norm text not null, -- lowercase, spaces collapsed
  joined_at timestamptz not null default now(),
  unique (workplace_id, user_id),
  unique (workplace_id, staff_name_norm)
);

create index if not exists workplace_members_user_idx on public.workplace_members (user_id);
create index if not exists workplace_members_workplace_idx on public.workplace_members (workplace_id);

revoke all on table public.workplace_members from anon, authenticated;

alter table public.workplace_members enable row level security;

-- Students read only their own memberships.
drop policy if exists "students can read own memberships" on public.workplace_members;
create policy "students can read own memberships"
  on public.workplace_members for select
  using (auth.uid() = user_id);

-- Owners read the members of their own workplace. This refers to
-- workplaces, and workplaces' policy does NOT refer back to members —
-- no loop.
drop policy if exists "owners can read their workplace members" on public.workplace_members;
create policy "owners can read their workplace members"
  on public.workplace_members for select
  using (
    exists (
      select 1 from public.workplaces w
      where w.id = workplace_id and w.owner_id = auth.uid()
    )
  );

grant select on table public.workplace_members to authenticated;
grant select, insert, delete, update on table public.workplace_members to service_role;
-- Joining, leaving, removing members happen only through server routes
-- (checked against the session), so no insert/delete policies here.

-- ------------------------------------------------------------------
-- requests.workplace_id: links a request to the boss's workplace.
-- NEVER connect requests to a boss by phone number — phone numbers are
-- not verified.
-- ------------------------------------------------------------------
alter table public.requests add column if not exists workplace_id uuid references public.workplaces on delete set null;

grant insert (workplace_id) on table public.requests to authenticated;

-- Database-level guard: a student may attach only a workplace they belong
-- to. SECURITY DEFINER so the check works despite RLS on members.
create or replace function public.check_request_workplace()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.workplace_id is not null then
    if not exists (
      select 1 from public.workplace_members m
      where m.workplace_id = new.workplace_id and m.user_id = new.user_id
    ) then
      raise exception 'You can only save a request for a workplace you belong to';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists requests_workplace_guard on public.requests;
create trigger requests_workplace_guard
  before insert on public.requests
  for each row execute function public.check_request_workplace();
