-- Late joiners get their shifts, approved covers move the shift on the boss's
-- roster, and swaps. Run 008 first. Safe to run twice. Deletes no old data.

-- ------------------------------------------------------------------
-- Swap: the coworker's shift the student takes in return (all null = the
-- coworker just covers).
-- ------------------------------------------------------------------
alter table public.cover_requests add column if not exists return_date date;
alter table public.cover_requests add column if not exists return_start_time time;
alter table public.cover_requests add column if not exists return_end_time time;
alter table public.cover_requests add column if not exists return_location text;

alter table public.cover_requests drop constraint if exists cover_requests_return_complete;
alter table public.cover_requests add constraint cover_requests_return_complete check (
  (return_date is null and return_start_time is null and return_end_time is null)
  or (return_date is not null and return_start_time is not null and return_end_time is not null)
);

grant insert (return_date, return_start_time, return_end_time, return_location)
  on table public.cover_requests to authenticated;

-- When the boss's roster was changed for this request. Students can't set it.
alter table public.requests add column if not exists roster_moved_at timestamptz;

-- ------------------------------------------------------------------
-- Same rule as lib/staff-name.ts: ignore case and extra spaces.
-- ------------------------------------------------------------------
create or replace function public.norm_staff_name(p_name text) returns text
language sql immutable
set search_path = public, pg_temp
as $$ select lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')) $$;

-- ------------------------------------------------------------------
-- Put one roster shift on its member's calendar. If the student already has
-- the same shift, link it instead of copying it (same as publishing).
-- ------------------------------------------------------------------
create or replace function public.link_roster_shift(p_shift_id uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  s record;
  v_event uuid;
begin
  select w.id, w.date, w.start_time, w.end_time, w.location, m.user_id, p.name into s
    from workplace_shifts w
    join workplace_members m on m.id = w.member_id
    join workplaces p on p.id = w.workplace_id
    where w.id = p_shift_id;
  if not found then return; end if;
  if exists (select 1 from events where user_id = s.user_id and workplace_shift_id = s.id) then return; end if;

  select e.id into v_event from events e
    where e.user_id = s.user_id and e.kind = 'shift' and e.workplace_shift_id is null
      and e.date = s.date and e.start_time = s.start_time and e.end_time = s.end_time
    order by e.created_at
    limit 1;
  if found then
    update events set workplace_shift_id = s.id, created_by_roster = false where id = v_event;
  else
    insert into events (user_id, kind, title, location, date, start_time, end_time, workplace_shift_id, created_by_roster)
      values (s.user_id, 'shift', s.name, s.location, s.date, s.start_time, s.end_time, s.id, true);
  end if;
end;
$$;

-- ------------------------------------------------------------------
-- Join, and collect the upcoming shifts already published under that name.
-- Returns how many. A name that is taken fails with 23505 (unique).
-- ------------------------------------------------------------------
create or replace function public.join_workplace(
  p_workplace_id uuid,
  p_user_id uuid,
  p_staff_name text
) returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_member uuid;
  v_shift uuid;
  v_count integer := 0;
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform 1 from workplaces where id = p_workplace_id for update;
  if not found then raise exception 'Workplace not found'; end if;
  insert into workplace_members (workplace_id, user_id, staff_name, staff_name_norm)
    values (p_workplace_id, p_user_id, btrim(p_staff_name), norm_staff_name(p_staff_name))
    returning id into v_member;

  for v_shift in
    update workplace_shifts set member_id = v_member, updated_at = now()
      where workplace_id = p_workplace_id and member_id is null and date >= v_today
        and norm_staff_name(staff_name) = norm_staff_name(p_staff_name)
      returning id
  loop
    perform link_roster_shift(v_shift);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ------------------------------------------------------------------
-- Move an approved cover (or swap) on the boss's roster and on the
-- calendars of whoever has joined. Only for the workplace's owner: students
-- can see their own /r/<token> link, so a link alone must never do this.
-- false = this shift isn't on the roster, so there is nothing to move.
-- ------------------------------------------------------------------
create or replace function public.apply_request_cover(
  p_request_id uuid,
  p_owner uuid
) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r record;
  c record;
  me record;
  mate record;
  w record;       -- the student's shift, going to the coworker
  b record;       -- the coworker's shift, going to the student (swap)
  v_mate uuid;    -- null = the coworker hasn't joined
  v_mate_name text;
  v_return uuid;
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  -- Same lock as publishing, joining and leaving.
  perform 1 from workplaces p join requests q on q.workplace_id = p.id
    where q.id = p_request_id and p.owner_id = p_owner for update of p;
  if not found then return false; end if;
  select * into r from requests where id = p_request_id and status = 'approved';
  if not found then return false; end if;

  select * into c from cover_requests
    where id = r.cover_id and user_id = r.user_id and status = 'accepted' and shift_date = r.request_date;
  if not found then return false; end if;
  select * into me from workplace_members where workplace_id = r.workplace_id and user_id = r.user_id;
  if not found then return false; end if;
  select s.* into w from events e join workplace_shifts s on s.id = e.workplace_shift_id
    where e.id = c.shift_event_id and e.user_id = r.user_id
      and s.workplace_id = r.workplace_id and s.member_id = me.id and s.date >= v_today
      and s.date = c.shift_date and s.start_time = c.start_time and s.end_time = c.end_time;
  if not found then return false; end if;

  v_mate_name := btrim(c.coworker_name);
  select * into mate from workplace_members
    where workplace_id = r.workplace_id and staff_name_norm = norm_staff_name(c.coworker_name);
  if found then
    if mate.id = me.id then return false; end if;
    v_mate := mate.id;
    v_mate_name := mate.staff_name;
  end if;

  if c.return_date is not null then
    select s.* into b from workplace_shifts s
      where s.workplace_id = r.workplace_id and s.date >= v_today
        and s.date = c.return_date and s.start_time = c.return_start_time and s.end_time = c.return_end_time
        and (s.member_id = v_mate
             or (s.member_id is null and norm_staff_name(s.staff_name) = norm_staff_name(c.coworker_name)))
      order by s.created_at
      limit 1;
    if not found then raise exception 'cover:return_missing'; end if;
    v_return := b.id;
    if exists (
      select 1 from workplace_shifts s
        where s.workplace_id = r.workplace_id and s.member_id = me.id and s.id <> w.id
          and s.date between b.date - 1 and b.date + 1
          and (s.date + s.start_time, s.date + s.end_time + case when s.end_time < s.start_time then interval '1 day' else interval '0' end)
              overlaps
              (b.date + b.start_time, b.date + b.end_time + case when b.end_time < b.start_time then interval '1 day' else interval '0' end)
    ) then raise exception 'cover:student_busy'; end if;
  end if;

  if exists (
    select 1 from workplace_shifts s
      where s.workplace_id = r.workplace_id and s.id is distinct from v_return
        and (s.member_id = v_mate
             or (s.member_id is null and norm_staff_name(s.staff_name) = norm_staff_name(c.coworker_name)))
        and s.date between w.date - 1 and w.date + 1
        and (s.date + s.start_time, s.date + s.end_time + case when s.end_time < s.start_time then interval '1 day' else interval '0' end)
            overlaps
            (w.date + w.start_time, w.date + w.end_time + case when w.end_time < w.start_time then interval '1 day' else interval '0' end)
  ) then raise exception 'cover:coworker_busy'; end if;

  delete from events where workplace_shift_id = w.id or workplace_shift_id = v_return;
  update workplace_shifts set member_id = v_mate, staff_name = v_mate_name, updated_at = now() where id = w.id;
  perform link_roster_shift(w.id);
  if v_return is not null then
    update workplace_shifts set member_id = me.id, staff_name = me.staff_name, updated_at = now() where id = v_return;
    perform link_roster_shift(v_return);
  end if;
  update requests set roster_moved_at = now() where id = r.id;
  return true;
end;
$$;

-- ------------------------------------------------------------------
-- The boss's answer, and everything that follows from it, in one
-- transaction. p_owner = the signed-in owner (null when answered by link);
-- p_move = false approves without touching the roster.
-- Returns null when the request was already answered.
-- ------------------------------------------------------------------
create or replace function public.decide_request(
  p_request_id uuid,
  p_decision text,
  p_note text,
  p_owner uuid,
  p_move boolean
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r record;
  c record;
  v_moved boolean := false;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  if p_owner is not null then
    perform 1 from workplaces p join requests q on q.workplace_id = p.id
      where q.id = p_request_id and p.owner_id = p_owner for update of p;
    if not found then raise exception 'Not the owner of this workplace'; end if;
  end if;

  update requests set status = p_decision, boss_note = p_note, responded_at = now()
    where id = p_request_id and status = 'pending'
    returning * into r;
  if not found then return null; end if;

  if p_decision = 'approved' and r.cover_id is not null then
    select * into c from cover_requests
      where id = r.cover_id and user_id = r.user_id and status = 'accepted' and shift_date = r.request_date;
    if found then
      if exists (
        select 1 from requests q join cover_requests d on d.id = q.cover_id
          where q.user_id = r.user_id and q.status = 'approved' and d.id <> c.id and d.status = 'accepted'
            and d.user_id = c.user_id and d.shift_date = c.shift_date
            and d.start_time = c.start_time and d.end_time = c.end_time
      ) then raise exception 'cover:already_covered'; end if;

      if p_owner is not null and p_move then v_moved := apply_request_cover(r.id, p_owner); end if;

      -- A swap without a roster change: the student still needs the shift
      -- they took on their own calendar.
      if not v_moved and c.return_date is not null and not exists (
        select 1 from events where user_id = r.user_id and kind = 'shift'
          and date = c.return_date and start_time = c.return_start_time and end_time = c.return_end_time
      ) then
        insert into events (user_id, kind, title, location, date, start_time, end_time)
          values (
            r.user_id, 'shift',
            coalesce((select title from events where id = c.shift_event_id and user_id = r.user_id), 'Shift'),
            c.return_location, c.return_date, c.return_start_time, c.return_end_time
          );
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'id', r.id, 'status', r.status, 'boss_note', r.boss_note, 'responded_at', r.responded_at, 'roster_moved', v_moved
  );
end;
$$;

revoke all on function public.norm_staff_name(text) from public, anon, authenticated;
revoke all on function public.link_roster_shift(uuid) from public, anon, authenticated;
revoke all on function public.join_workplace(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.apply_request_cover(uuid, uuid) from public, anon, authenticated;
revoke all on function public.decide_request(uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.norm_staff_name(text) to service_role;
grant execute on function public.link_roster_shift(uuid) to service_role;
grant execute on function public.join_workplace(uuid, uuid, text) to service_role;
grant execute on function public.apply_request_cover(uuid, uuid) to service_role;
grant execute on function public.decide_request(uuid, text, text, uuid, boolean) to service_role;
