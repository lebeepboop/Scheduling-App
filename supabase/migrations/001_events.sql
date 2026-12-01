-- Module 1 needs the events table. Module 2 owns the rest of the schema
-- (users/auth, requests table) — coordinate before changing this file.

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users default auth.uid(),
  kind text not null check (kind in ('class', 'shift')),
  title text not null,
  location text,
  date date not null,
  start_time time not null,
  end_time time not null,
  raw_source text,
  created_at timestamptz not null default now()
);

-- Module 2's clash detection will query by user + date
create index if not exists events_user_date_idx on public.events (user_id, date);

-- RLS: a student sees only their own events. Module 2 may tighten this further.
alter table public.events enable row level security;

create policy "users can read own events"
  on public.events for select
  using (auth.uid() = user_id);

create policy "users can insert own events"
  on public.events for insert
  with check (auth.uid() = user_id);

create policy "users can update own events"
  on public.events for update
  using (auth.uid() = user_id);

create policy "users can delete own events"
  on public.events for delete
  using (auth.uid() = user_id);
