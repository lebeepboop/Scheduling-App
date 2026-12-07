-- Boss roster upload. Run 007 first. Safe to run twice.
-- Does not touch old events that have no owner (see 002, which is not run on
-- the live database).

-- ------------------------------------------------------------------
-- workplace_shifts: the roster a boss has published. Only the server
-- (service_role) reads or writes it, after checking workplaces.owner_id.
-- ------------------------------------------------------------------
create table if not exists public.workplace_shifts (
  id uuid primary key default gen_random_uuid(),
  workplace_id uuid not null references public.workplaces on delete cascade,
  member_id uuid references public.workplace_members on delete set null,
  staff_name text not null,
  date date not null,
  start_time time not null,
  end_time time not null, -- earlier than start_time = ends the next day
  location text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workplace_shifts_workplace_date_idx on public.workplace_shifts (workplace_id, date);
create index if not exists workplace_shifts_member_idx on public.workplace_shifts (member_id);

revoke all on table public.workplace_shifts from anon, authenticated;
alter table public.workplace_shifts enable row level security;
grant select, insert, update, delete on table public.workplace_shifts to service_role;

-- ------------------------------------------------------------------
-- events: link a student's shift to the boss's roster.
-- created_by_roster = publishing made this event (so it may delete it);
-- false = the student already had the shift and it was only linked.
-- ------------------------------------------------------------------
alter table public.events add column if not exists workplace_shift_id uuid references public.workplace_shifts on delete set null;
alter table public.events add column if not exists created_by_roster boolean not null default false;

create unique index if not exists events_user_workplace_shift_idx on public.events (user_id, workplace_shift_id);
create index if not exists events_workplace_shift_idx on public.events (workplace_shift_id);

-- Students can't change or delete a shift while it is on their boss's
-- roster, and can't mark their own events as coming from a roster.
drop policy if exists "users can insert own events" on public.events;
create policy "users can insert own events"
  on public.events for insert
  with check (auth.uid() = user_id and workplace_shift_id is null and not created_by_roster);

drop policy if exists "users can update own events" on public.events;
create policy "users can update own events"
  on public.events for update
  using (auth.uid() = user_id and workplace_shift_id is null)
  with check (auth.uid() = user_id and workplace_shift_id is null);

drop policy if exists "users can delete own events" on public.events;
create policy "users can delete own events"
  on public.events for delete
  using (auth.uid() = user_id and workplace_shift_id is null);

-- ------------------------------------------------------------------
-- Publish: replaces ONE workplace's shifts between two dates. A function is
-- one transaction, so any error leaves everything as it was. Unchanged
-- shifts keep their ids, so linked requests and covers still work.
-- ------------------------------------------------------------------
create or replace function public.publish_workplace_roster(
  p_workplace_id uuid,
  p_start date,
  p_end date,
  p_shifts jsonb
) returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_name text;
  s record;
  v_user uuid;
  v_shift uuid;
  v_event uuid;
  v_kept uuid[] := '{}';
  v_stale uuid[];
begin
  -- Lock the workplace so two publishes can't mix.
  select name into v_name from workplaces where id = p_workplace_id for update;
  if not found then raise exception 'Workplace not found'; end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 30 then
    raise exception 'Roster dates must cover 1 to 31 days';
  end if;

  for s in
    select * from jsonb_to_recordset(p_shifts)
      as x(member_id uuid, staff_name text, date date, start_time time, end_time time, location text)
  loop
    if s.date is null or s.date < p_start or s.date > p_end then
      raise exception 'A shift is outside the roster dates';
    end if;

    v_user := null;
    if s.member_id is not null then
      select user_id into v_user from workplace_members
        where id = s.member_id and workplace_id = p_workplace_id;
      if not found then raise exception 'A staff member is not in this workplace'; end if;
    end if;

    select w.id into v_shift from workplace_shifts w
      where w.workplace_id = p_workplace_id
        and w.date = s.date and w.start_time = s.start_time and w.end_time = s.end_time
        and w.id <> all (v_kept)
        and w.member_id is not distinct from s.member_id
        and (s.member_id is not null or lower(w.staff_name) = lower(s.staff_name))
      order by w.created_at
      limit 1;
    if found then
      update workplace_shifts
        set staff_name = s.staff_name, location = s.location, updated_at = now()
        where id = v_shift;
    else
      insert into workplace_shifts (workplace_id, member_id, staff_name, date, start_time, end_time, location)
        values (p_workplace_id, s.member_id, s.staff_name, s.date, s.start_time, s.end_time, s.location)
        returning id into v_shift;
    end if;
    v_kept := v_kept || v_shift;

    if v_user is not null then
      update events
        set title = case when created_by_roster then v_name else title end,
            location = case when created_by_roster then s.location else location end
        where user_id = v_user and workplace_shift_id = v_shift;
      if not found then
        -- The student may have added this shift already: link it, don't copy it.
        select e.id into v_event from events e
          where e.user_id = v_user and e.kind = 'shift' and e.workplace_shift_id is null
            and e.date = s.date and e.start_time = s.start_time and e.end_time = s.end_time
          order by e.created_at
          limit 1;
        if found then
          update events set workplace_shift_id = v_shift, created_by_roster = false where id = v_event;
        else
          insert into events (user_id, kind, title, location, date, start_time, end_time, workplace_shift_id, created_by_roster)
            values (v_user, 'shift', v_name, s.location, s.date, s.start_time, s.end_time, v_shift, true);
        end if;
      end if;
    end if;
  end loop;

  -- Shifts no longer on the roster.
  select coalesce(array_agg(id), '{}') into v_stale from workplace_shifts
    where workplace_id = p_workplace_id and date between p_start and p_end and id <> all (v_kept);
  delete from events where workplace_shift_id = any (v_stale) and created_by_roster;
  update events set workplace_shift_id = null where workplace_shift_id = any (v_stale);
  delete from workplace_shifts where id = any (v_stale);

  return coalesce(array_length(v_kept, 1), 0);
end;
$$;

-- ------------------------------------------------------------------
-- A member leaves or is removed: upcoming shifts that publishing created
-- disappear; everything else stays and becomes the student's own again.
-- ------------------------------------------------------------------
create or replace function public.remove_workplace_member(
  p_workplace_id uuid,
  p_user_id uuid
) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_member uuid;
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform 1 from workplaces where id = p_workplace_id for update;
  select id into v_member from workplace_members
    where workplace_id = p_workplace_id and user_id = p_user_id;
  if not found then return; end if;

  delete from events e using workplace_shifts w
    where e.workplace_shift_id = w.id and w.workplace_id = p_workplace_id
      and e.user_id = p_user_id and e.created_by_roster and e.date >= v_today;
  update events e set workplace_shift_id = null, created_by_roster = false
    from workplace_shifts w
    where e.workplace_shift_id = w.id and w.workplace_id = p_workplace_id and e.user_id = p_user_id;
  delete from workplace_members where id = v_member;
end;
$$;

revoke all on function public.publish_workplace_roster(uuid, date, date, jsonb) from public, anon, authenticated;
revoke all on function public.remove_workplace_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_workplace_roster(uuid, date, date, jsonb) to service_role;
grant execute on function public.remove_workplace_member(uuid, uuid) to service_role;
