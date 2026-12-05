-- Module 4 (boss side): read-path indexes for the no-login boss pages.
-- 003_requests.sql already creates `requests` with a unique constraint on
-- `token` (token lookups are covered by that unique index). Module 4 adds
-- the "who's off that day" and monthly-summary access path: same boss,
-- same date, approved status. No new columns needed — boss_phone is the
-- boss identifier and responded_at/boss_note already exist.

create index if not exists requests_boss_phone_date_approved_idx
  on public.requests (boss_phone, request_date)
  include (user_id)
  where status = 'approved';
