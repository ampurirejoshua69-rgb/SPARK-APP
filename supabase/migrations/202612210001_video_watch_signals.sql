-- SPARK Phase 1: private per-user video recommendation signals.
-- The app will begin writing to this table after real Supabase Auth is connected.
create table if not exists public.video_watch_signals (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  creator_id text not null,
  category text not null,
  hashtags text[] not null default '{}',
  sound_id text,
  watch_seconds integer not null default 0 check (watch_seconds >= 0),
  watch_percentage numeric(5,2) not null default 0 check (watch_percentage >= 0 and watch_percentage <= 100),
  completed boolean not null default false,
  rewatch_count integer not null default 0 check (rewatch_count >= 0),
  skipped_quickly boolean not null default false,
  liked boolean not null default false,
  commented boolean not null default false,
  shared boolean not null default false,
  saved boolean not null default false,
  followed_creator boolean not null default false,
  not_interested boolean not null default false,
  impressions integer not null default 0 check (impressions >= 0),
  last_watched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

create index if not exists video_watch_signals_user_recent_idx
  on public.video_watch_signals (user_id, last_watched_at desc);

alter table public.video_watch_signals enable row level security;
revoke all on table public.video_watch_signals from anon;
grant select, insert, update, delete on table public.video_watch_signals to authenticated;

drop policy if exists "Users can read their own watch signals" on public.video_watch_signals;
create policy "Users can read their own watch signals"
  on public.video_watch_signals for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own watch signals" on public.video_watch_signals;
create policy "Users can create their own watch signals"
  on public.video_watch_signals for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own watch signals" on public.video_watch_signals;
create policy "Users can update their own watch signals"
  on public.video_watch_signals for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own watch signals" on public.video_watch_signals;
create policy "Users can delete their own watch signals"
  on public.video_watch_signals for delete
  to authenticated
  using (auth.uid() = user_id);
