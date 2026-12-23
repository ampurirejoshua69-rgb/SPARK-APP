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

-- SPARK E2E Encrypted Business Chat & Real-Time Inbox Notifications
-- Public ECDH P-256 keys only (private keys never leave the user's device)
create table if not exists public.e2e_public_keys (
  user_id text primary key,
  public_jwk jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.e2e_public_keys enable row level security;
revoke all on table public.e2e_public_keys from anon;
grant select, insert, update on table public.e2e_public_keys to authenticated;

drop policy if exists "Authenticated users can read E2E public keys" on public.e2e_public_keys;
create policy "Authenticated users can read E2E public keys"
  on public.e2e_public_keys for select
  to authenticated
  using (true);

drop policy if exists "Users can upsert their own E2E public key" on public.e2e_public_keys;
create policy "Users can upsert their own E2E public key"
  on public.e2e_public_keys for insert
  to authenticated
  with check (auth.uid()::text = user_id);

drop policy if exists "Users can update their own E2E public key" on public.e2e_public_keys;
create policy "Users can update their own E2E public key"
  on public.e2e_public_keys for update
  to authenticated
  using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

-- Ciphertext-only encrypted business messages (Supabase never stores plaintext)
create table if not exists public.business_messages (
  id text primary key,
  thread_id text not null,
  sender_id text not null,
  recipient_id text not null,
  sender_public_key jsonb,
  recipient_public_key jsonb,
  key_mode text not null default 'ecdh',
  ciphertext text not null,
  iv text not null,
  encrypted_attachments jsonb not null default '[]'::jsonb,
  status text not null default 'sent' check (status in ('sent', 'delivered', 'read')),
  created_at timestamptz not null default now()
);

create index if not exists business_messages_thread_idx
  on public.business_messages (thread_id, created_at asc);
create index if not exists business_messages_recipient_idx
  on public.business_messages (recipient_id, created_at desc);

alter table public.business_messages enable row level security;
revoke all on table public.business_messages from anon;
grant select, insert, update on table public.business_messages to authenticated;

drop policy if exists "Participants can read encrypted business messages" on public.business_messages;
create policy "Participants can read encrypted business messages"
  on public.business_messages for select
  to authenticated
  using (auth.uid()::text = sender_id or auth.uid()::text = recipient_id);

drop policy if exists "Sender can insert encrypted business messages" on public.business_messages;
create policy "Sender can insert encrypted business messages"
  on public.business_messages for insert
  to authenticated
  with check (auth.uid()::text = sender_id);

drop policy if exists "Recipient can update delivery/read ticks" on public.business_messages;
create policy "Recipient can update delivery/read ticks"
  on public.business_messages for update
  to authenticated
  using (auth.uid()::text = recipient_id)
  with check (auth.uid()::text = recipient_id);

-- Real-time Inbox notifications (metadata + optional encrypted preview only, never plaintext)
create table if not exists public.inbox_notifications (
  id text primary key,
  recipient_id text not null,
  sender_id text not null,
  sender_name text not null,
  sender_avatar text,
  thread_id text not null,
  type text not null default 'message',
  title text not null default 'New Business Message',
  preview_ciphertext text,
  preview_iv text,
  sender_public_key jsonb,
  has_attachment boolean not null default false,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists inbox_notifications_recipient_idx
  on public.inbox_notifications (recipient_id, created_at desc);

alter table public.inbox_notifications enable row level security;
revoke all on table public.inbox_notifications from anon;
grant select, insert, update on table public.inbox_notifications to authenticated;

drop policy if exists "Recipients can read their inbox notifications" on public.inbox_notifications;
create policy "Recipients can read their inbox notifications"
  on public.inbox_notifications for select
  to authenticated
  using (auth.uid()::text = recipient_id);

drop policy if exists "Senders can create inbox notifications" on public.inbox_notifications;
create policy "Senders can create inbox notifications"
  on public.inbox_notifications for insert
  to authenticated
  with check (auth.uid()::text = sender_id);

drop policy if exists "Recipients can mark inbox notifications read" on public.inbox_notifications;
create policy "Recipients can mark inbox notifications read"
  on public.inbox_notifications for update
  to authenticated
  using (auth.uid()::text = recipient_id)
  with check (auth.uid()::text = recipient_id);

do $$
begin
  alter publication supabase_realtime add table public.business_messages;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.inbox_notifications;
exception when duplicate_object then null;
end $$;

