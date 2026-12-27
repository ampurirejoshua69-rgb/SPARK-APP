-- Run this SQL in your Supabase SQL Editor to create the `videos` table & storage bucket:
CREATE TABLE IF NOT EXISTS public.videos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  video_url TEXT NOT NULL,
  caption TEXT NOT NULL,
  hashtags TEXT[] NOT NULL DEFAULT ARRAY['#spark'],
  music TEXT NOT NULL DEFAULT 'No music',
  cover_url TEXT,
  likes INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  country TEXT DEFAULT 'Uganda',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'Uganda';

-- Enable public read and authenticated owner insert/update policies & grants
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON TABLE public.videos TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.videos TO authenticated;

ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read videos" ON public.videos;
CREATE POLICY "Allow public read videos"
  ON public.videos FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow insert videos" ON public.videos;
CREATE POLICY "Allow insert videos"
  ON public.videos FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid()::text);

DROP POLICY IF EXISTS "Allow owners update videos" ON public.videos;
CREATE POLICY "Allow owners update videos"
  ON public.videos FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid()::text)
  WITH CHECK (user_id = auth.uid()::text);

-- Storage bucket + policies for uploaded video files & cover frames
INSERT INTO storage.buckets (id, name, public)
VALUES ('videos', 'videos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Allow public read videos bucket" ON storage.objects;
CREATE POLICY "Allow public read videos bucket"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'videos');

DROP POLICY IF EXISTS "Allow public upload videos bucket" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated upload own videos bucket" ON storage.objects;
CREATE POLICY "Allow authenticated upload own videos bucket"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'videos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Optional shared state table for cross-instance persistence
CREATE TABLE IF NOT EXISTS public.spark_state (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Business enquiries submitted by clients to creators/workers
CREATE TABLE IF NOT EXISTS public.business_enquiries (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  what_wanted TEXT NOT NULL,
  when_needed TEXT NOT NULL,
  requirements TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Real Flutterwave payment receipts (Live Gifts, Coin Top-Ups, Boosts)
CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id TEXT PRIMARY KEY,
  tx_ref TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  recipient_id TEXT,
  purpose TEXT NOT NULL,
  method TEXT NOT NULL,
  country TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount_local NUMERIC NOT NULL,
  ugx_amount NUMERIC NOT NULL,
  fee_ugx NUMERIC NOT NULL DEFAULT 0,
  net_ugx NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Real platform analytics events
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  user_id TEXT,
  target_id TEXT,
  duration_sec NUMERIC,
  success BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

