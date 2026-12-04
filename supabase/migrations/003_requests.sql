-- Module 3: off-day / shift-change requests the student sends to their boss
-- over WhatsApp. The boss has no account: they approve/reject via a public
-- /r/[token] link (see pages/api/requests/by-token).

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  shift_event_id uuid references public.events on delete set null,
  clash_event_id uuid references public.events on delete set null,
  request_date date not null,
  reason text not null,
  boss_name text not null,
  boss_phone text not null, -- normalized wa.me digits, e.g. 60123456789
  message text not null,
  language text not null default 'en' check (language in ('en', 'bm', 'manglish')),
  token text unique not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  boss_note text,
  responded_at timestamptz,
  nudged_at timestamptz,
  nudge_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists requests_user_status_idx on public.requests (user_id, status);

-- RLS: a student sees only their own requests (same pattern as 001_events.sql).
alter table public.requests enable row level security;

create policy "users can read own requests"
  on public.requests for select
  using (auth.uid() = user_id);

create policy "users can insert own requests"
  on public.requests for insert
  with check (auth.uid() = user_id);

create policy "users can update own requests"
  on public.requests for update
  using (auth.uid() = user_id);

create policy "users can delete own requests"
  on public.requests for delete
  using (auth.uid() = user_id);
