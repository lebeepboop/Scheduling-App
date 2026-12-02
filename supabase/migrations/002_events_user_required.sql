-- Imported events saved before login was wired up have user_id = null and are
-- invisible to their owner behind RLS. Drop them, then require an owner.
delete from public.events where user_id is null;
alter table public.events alter column user_id set not null;
