-- Safe additive migration: add Cloudinary metadata columns to public.videos
-- Keeps all existing video rows and columns intact so old videos continue playing.
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS secure_url TEXT;
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS public_id TEXT;
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS duration NUMERIC;
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS width INTEGER;
ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS height INTEGER;

-- Backfill secure_url/thumbnail_url safely for existing rows where missing
UPDATE public.videos
SET secure_url = video_url
WHERE secure_url IS NULL AND video_url IS NOT NULL;

UPDATE public.videos
SET thumbnail_url = cover_url
WHERE thumbnail_url IS NULL AND cover_url IS NOT NULL;
