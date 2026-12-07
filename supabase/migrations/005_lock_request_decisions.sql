-- Lock down who can change request decisions. 003_requests.sql's RLS checks
-- row ownership, so a signed-in student could call Supabase directly and set
-- status = 'approved' on their own row. Column-level grants fix that: the
-- student API inserts a pending row and may only update the nudge bookkeeping;
-- status / boss_note / responded_at are boss-route (service_role) territory.
--
-- Safe to run twice: REVOKE / GRANT are idempotent. Policies, SELECT and
-- DELETE are untouched, and service_role (used by the boss routes) is never
-- revoked, so table-level grants don't restrict it.

-- Students may no longer INSERT/UPDATE every column (anon had no grants).
revoke insert, update on table public.requests from anon, authenticated;

-- Creating a request: identity + request content + the generated token only.
-- status is NOT grantable — it defaults to 'pending' in the table.
grant insert (
  user_id,
  shift_event_id,
  clash_event_id,
  request_date,
  reason,
  boss_name,
  boss_phone,
  message,
  language,
  token
) on table public.requests to authenticated;

-- The student can only record that a nudge was sent, nothing else.
grant update (nudged_at, nudge_count) on table public.requests to authenticated;
