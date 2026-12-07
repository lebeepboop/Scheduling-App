-- Cover feature (Module 3 extension). Run 005 first: 005 revokes table-level
-- INSERT/UPDATE on public.requests from authenticated, and 006 re-grants the
-- new cover_id column. If 005 is ever run again, run 006 again too, because
-- 005 removes the cover_id grant.
--
-- Safe to run twice: every statement is IF NOT EXISTS / DROP IF EXISTS first,
-- and REVOKE/GRANT are idempotent. For EACH new table the order is:
-- create table → revoke all from anon + authenticated → grants. Supabase
-- gives full rights on new public tables by default, so revoking before the
-- grants is what makes the column-level grants actually limit anything.

-- ------------------------------------------------------------------
-- roster_shifts: coworkers' shifts from the student's own imports.
-- Used only to suggest who can cover a shift.
-- ------------------------------------------------------------------
create table if not exists public.roster_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  staff_name text not null,
  date date not null,
  start_time time not null,
  end_time time not null,
  location text,
  created_at timestamptz not null default now()
);

create index if not exists roster_shifts_user_date_idx on public.roster_shifts (user_id, date);

revoke all on table public.roster_shifts from anon, authenticated;

alter table public.roster_shifts enable row level security;

drop policy if exists "students can read own roster_shifts" on public.roster_shifts;
create policy "students can read own roster_shifts"
  on public.roster_shifts for select
  using (auth.uid() = user_id);

drop policy if exists "students can insert own roster_shifts" on public.roster_shifts;
create policy "students can insert own roster_shifts"
  on public.roster_shifts for insert
  with check (auth.uid() = user_id);

drop policy if exists "students can delete own roster_shifts" on public.roster_shifts;
create policy "students can delete own roster_shifts"
  on public.roster_shifts for delete
  using (auth.uid() = user_id);

grant select, insert, delete on table public.roster_shifts to authenticated;
grant select, insert, delete on table public.roster_shifts to service_role;
-- anon gets nothing on roster_shifts.

-- ------------------------------------------------------------------
-- cover_requests: a cover ask the student sends to one coworker.
-- status / responded_at are written only by the coworker route (service
-- role) — students get INSERT with content columns only and NO UPDATE
-- grant, mirroring migration 005.
-- ------------------------------------------------------------------
create table if not exists public.cover_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  shift_event_id uuid references public.events on delete set null,
  clash_event_id uuid references public.events on delete set null,
  shift_date date not null,
  start_time time not null,
  end_time time not null,
  location text,
  coworker_name text not null,
  coworker_phone text not null, -- normalized wa.me digits, e.g. 60123456789
  message text not null,
  language text not null default 'en' check (language in ('en', 'bm', 'manglish')),
  token text unique not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists cover_requests_user_idx on public.cover_requests (user_id, created_at);

revoke all on table public.cover_requests from anon, authenticated;

alter table public.cover_requests enable row level security;

drop policy if exists "students can read own cover_requests" on public.cover_requests;
create policy "students can read own cover_requests"
  on public.cover_requests for select
  using (auth.uid() = user_id);

drop policy if exists "students can insert own cover_requests" on public.cover_requests;
create policy "students can insert own cover_requests"
  on public.cover_requests for insert
  with check (auth.uid() = user_id);

grant select on table public.cover_requests to authenticated;
grant insert (user_id, shift_event_id, clash_event_id, shift_date, start_time, end_time, location, coworker_name, coworker_phone, message, language, token)
  on table public.cover_requests to authenticated;
grant select, insert, update on table public.cover_requests to service_role;
-- No UPDATE for authenticated: they can never set status or responded_at.
-- anon gets nothing on cover_requests.

-- ------------------------------------------------------------------
-- requests.cover_id: link an approved off-day request to the cover that
-- made it possible.
-- ------------------------------------------------------------------
alter table public.requests add column if not exists cover_id uuid references public.cover_requests on delete set null;

grant insert (cover_id) on table public.requests to authenticated;
