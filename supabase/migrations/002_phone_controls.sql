-- Phone playback controls (play / pause / stop from a guest's phone).
-- Run once in the Supabase SQL Editor on an existing database. Safe to run again.

alter table public.karaoke_sessions
  add column if not exists remote_command text
    check (remote_command in ('play', 'pause', 'stop'));

alter table public.karaoke_sessions
  add column if not exists remote_command_at timestamptz;

-- Hosts can lock the phone controls from the host screen.
alter table public.karaoke_sessions
  add column if not exists guest_controls boolean not null default true;

-- Make PostgREST see the new columns immediately.
notify pgrst, 'reload schema';
