-- Permanent cross-device persistence for LIKES, FOLLOWS, COMMENTS, and dynamic verification badge color.
-- Safe and idempotent to run in Supabase SQL Editor.

-- ---------------------------------------------------------------------------
-- 1. LIKES TABLE (unique per user_id + video_id)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.likes (
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT likes_user_video_unique UNIQUE (user_id, video_id),
  PRIMARY KEY (user_id, video_id)
);

CREATE INDEX IF NOT EXISTS likes_video_id_idx ON public.likes (video_id);
CREATE INDEX IF NOT EXISTS likes_user_id_idx ON public.likes (user_id);

-- Migrate any existing rows from legacy public.video_likes if present
DO $$
BEGIN
  IF to_regclass('public.video_likes') IS NOT NULL THEN
    INSERT INTO public.likes (user_id, video_id, created_at)
    SELECT user_id::text, video_id::text, COALESCE(created_at, NOW())
    FROM public.video_likes
    ON CONFLICT (user_id, video_id) DO NOTHING;
  END IF;
END $$;

GRANT SELECT ON TABLE public.likes TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.likes TO authenticated;

ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read likes" ON public.likes;
CREATE POLICY "Allow public read likes"
  ON public.likes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert own like" ON public.likes;
CREATE POLICY "Allow authenticated insert own like"
  ON public.likes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Allow authenticated delete own like" ON public.likes;
CREATE POLICY "Allow authenticated delete own like"
  ON public.likes FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id);

-- ---------------------------------------------------------------------------
-- 2. FOLLOWS TABLE (unique per follower_id + following_id)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.follows (
  follower_id TEXT NOT NULL,
  following_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT follows_no_self_follow CHECK (follower_id <> following_id),
  CONSTRAINT follows_pair_unique UNIQUE (follower_id, following_id),
  PRIMARY KEY (follower_id, following_id)
);

CREATE INDEX IF NOT EXISTS follows_following_id_idx ON public.follows (following_id);
CREATE INDEX IF NOT EXISTS follows_follower_id_idx ON public.follows (follower_id);

-- Migrate any existing rows from legacy public.user_follows so zero follows are lost
DO $$
BEGIN
  IF to_regclass('public.user_follows') IS NOT NULL THEN
    INSERT INTO public.follows (follower_id, following_id, created_at)
    SELECT follower_id::text, following_id::text, COALESCE(created_at, NOW())
    FROM public.user_follows
    WHERE follower_id::text <> following_id::text
    ON CONFLICT (follower_id, following_id) DO NOTHING;
  END IF;
END $$;

GRANT SELECT ON TABLE public.follows TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.follows TO authenticated;

ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read follows" ON public.follows;
CREATE POLICY "Allow public read follows"
  ON public.follows FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert own follow" ON public.follows;
CREATE POLICY "Allow authenticated insert own follow"
  ON public.follows FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = follower_id AND follower_id <> following_id);

DROP POLICY IF EXISTS "Allow authenticated delete own follow" ON public.follows;
CREATE POLICY "Allow authenticated delete own follow"
  ON public.follows FOR DELETE
  TO authenticated
  USING (auth.uid()::text = follower_id);

-- ---------------------------------------------------------------------------
-- 3. COMMENTS TABLE
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  user_name TEXT,
  user_handle TEXT,
  user_avatar TEXT,
  parent_id TEXT,
  reply_to_user_id TEXT,
  reply_to_username TEXT,
  likes_count INTEGER NOT NULL DEFAULT 0,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS comments_video_id_idx ON public.comments (video_id, created_at ASC);
CREATE INDEX IF NOT EXISTS comments_user_id_idx ON public.comments (user_id);

-- Migrate any existing rows from legacy public.video_comments
DO $$
BEGIN
  IF to_regclass('public.video_comments') IS NOT NULL THEN
    INSERT INTO public.comments (
      id, user_id, video_id, text, created_at,
      user_name, user_handle, user_avatar,
      parent_id, reply_to_user_id, reply_to_username,
      likes_count, is_deleted
    )
    SELECT
      id::text, user_id::text, video_id::text, text, COALESCE(created_at, NOW()),
      user_name, user_handle, user_avatar,
      parent_id::text, reply_to_user_id::text, reply_to_username,
      COALESCE(likes_count, 0), COALESCE(is_deleted, FALSE)
    FROM public.video_comments
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

GRANT SELECT ON TABLE public.comments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.comments TO authenticated;

ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read comments" ON public.comments;
CREATE POLICY "Allow public read comments"
  ON public.comments FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert own comment" ON public.comments;
CREATE POLICY "Allow authenticated insert own comment"
  ON public.comments FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Allow authenticated update own comment" ON public.comments;
CREATE POLICY "Allow authenticated update own comment"
  ON public.comments FOR UPDATE
  TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Allow authenticated delete own comment" ON public.comments;
CREATE POLICY "Allow authenticated delete own comment"
  ON public.comments FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id);

-- Comment likes table + atomic RPC
CREATE TABLE IF NOT EXISTS public.video_comment_likes (
  user_id TEXT NOT NULL,
  comment_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, comment_id)
);

GRANT SELECT ON TABLE public.video_comment_likes TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.video_comment_likes TO authenticated;

ALTER TABLE public.video_comment_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read comment likes" ON public.video_comment_likes;
CREATE POLICY "Allow public read comment likes"
  ON public.video_comment_likes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert own comment like" ON public.video_comment_likes;
CREATE POLICY "Allow authenticated insert own comment like"
  ON public.video_comment_likes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Allow authenticated delete own comment like" ON public.video_comment_likes;
CREATE POLICY "Allow authenticated delete own comment like"
  ON public.video_comment_likes FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id);

-- ---------------------------------------------------------------------------
-- 4. PROFILE SOCIAL COUNTS & DYNAMIC VERIFICATION BADGE COLOR
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS followers_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS following_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_likes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS verification_badge_color TEXT;

-- ---------------------------------------------------------------------------
-- 5. ATOMIC SECURITY DEFINER RPCS (COUNTS ALWAYS DERIVED FROM SOURCE TABLES)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.toggle_video_like(
  p_video_id TEXT,
  p_desired_liked BOOLEAN DEFAULT NULL
)
RETURNS TABLE (liked BOOLEAN, like_count INTEGER, likes_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_exists BOOLEAN;
  v_next_liked BOOLEAN;
  v_count INTEGER;
  v_creator_id TEXT;
  v_creator_likes INTEGER;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.likes
    WHERE user_id = v_uid AND video_id = p_video_id
  ) INTO v_exists;

  v_next_liked := COALESCE(p_desired_liked, NOT v_exists);

  IF v_next_liked THEN
    INSERT INTO public.likes (user_id, video_id)
    VALUES (v_uid, p_video_id)
    ON CONFLICT (user_id, video_id) DO NOTHING;
  ELSE
    DELETE FROM public.likes
    WHERE user_id = v_uid AND video_id = p_video_id;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.likes
  WHERE video_id = p_video_id;

  UPDATE public.videos
  SET likes = v_count
  WHERE id::text = p_video_id
  RETURNING user_id::text INTO v_creator_id;

  IF v_creator_id IS NOT NULL AND v_creator_id <> '' THEN
    SELECT COUNT(*)::INTEGER INTO v_creator_likes
    FROM public.likes l
    INNER JOIN public.videos v ON v.id::text = l.video_id
    WHERE v.user_id::text = v_creator_id;

    UPDATE public.profiles
    SET total_likes = COALESCE(v_creator_likes, 0)
    WHERE id::text = v_creator_id;
  END IF;

  RETURN QUERY SELECT v_next_liked, v_count, v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_video_like(TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.toggle_spark_follow(
  p_following_id TEXT,
  p_desired_following BOOLEAN DEFAULT NULL
)
RETURNS TABLE (
  following BOOLEAN,
  followers_count INTEGER,
  following_count INTEGER,
  is_verified BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_exists BOOLEAN;
  v_next_following BOOLEAN;
  v_target_followers INTEGER;
  v_my_following INTEGER;
  v_verified BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_following_id IS NULL OR p_following_id = '' OR p_following_id = v_uid THEN
    RAISE EXCEPTION 'Invalid target user';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.follows
    WHERE follower_id = v_uid AND following_id = p_following_id
  ) INTO v_exists;

  v_next_following := COALESCE(p_desired_following, NOT v_exists);

  IF v_next_following THEN
    INSERT INTO public.follows (follower_id, following_id)
    VALUES (v_uid, p_following_id)
    ON CONFLICT (follower_id, following_id) DO NOTHING;

    IF to_regclass('public.user_follows') IS NOT NULL THEN
      BEGIN
        EXECUTE 'INSERT INTO public.user_follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT (follower_id, following_id) DO NOTHING'
        USING v_uid, p_following_id;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;
  ELSE
    DELETE FROM public.follows
    WHERE follower_id = v_uid AND following_id = p_following_id;

    IF to_regclass('public.user_follows') IS NOT NULL THEN
      BEGIN
        DELETE FROM public.user_follows
        WHERE follower_id::text = v_uid AND following_id::text = p_following_id;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_target_followers
  FROM public.follows
  WHERE following_id = p_following_id;

  SELECT COUNT(*)::INTEGER INTO v_my_following
  FROM public.follows
  WHERE follower_id = v_uid;

  UPDATE public.profiles
  SET followers_count = v_target_followers,
      is_verified = (COALESCE(is_verified, FALSE) OR v_target_followers >= 1000000)
  WHERE id::text = p_following_id
  RETURNING is_verified INTO v_verified;

  UPDATE public.profiles
  SET following_count = v_my_following
  WHERE id::text = v_uid;

  RETURN QUERY SELECT v_next_following, v_target_followers, v_my_following, COALESCE(v_verified, v_target_followers >= 1000000);
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_spark_follow(TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.toggle_video_comment_like(p_comment_id TEXT)
RETURNS TABLE (liked BOOLEAN, likes_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_exists BOOLEAN;
  v_count INTEGER;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.video_comment_likes
    WHERE user_id = v_uid AND comment_id = p_comment_id
  ) INTO v_exists;

  IF v_exists THEN
    DELETE FROM public.video_comment_likes
    WHERE user_id = v_uid AND comment_id = p_comment_id;
  ELSE
    INSERT INTO public.video_comment_likes (user_id, comment_id)
    VALUES (v_uid, p_comment_id)
    ON CONFLICT (user_id, comment_id) DO NOTHING;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.video_comment_likes
  WHERE comment_id = p_comment_id;

  UPDATE public.comments
  SET likes_count = v_count
  WHERE id = p_comment_id;

  IF to_regclass('public.video_comments') IS NOT NULL THEN
    UPDATE public.video_comments
    SET likes_count = v_count
    WHERE id::text = p_comment_id;
  END IF;

  RETURN QUERY SELECT (NOT v_exists), v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_video_comment_like(TEXT) TO authenticated;

-- Returns videos with exact DB-counted like_count, comment_count, and is_liked_by_me
CREATE OR REPLACE FUNCTION public.get_videos_with_social(
  p_limit INTEGER DEFAULT 60,
  p_user_id TEXT DEFAULT NULL
)
RETURNS TABLE (
  id TEXT,
  user_id TEXT,
  video_url TEXT,
  caption TEXT,
  hashtags TEXT[],
  music TEXT,
  cover_url TEXT,
  views INTEGER,
  country TEXT,
  created_at TIMESTAMPTZ,
  like_count INTEGER,
  comment_count INTEGER,
  is_liked_by_me BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    v.id::text,
    v.user_id::text,
    v.video_url,
    v.caption,
    v.hashtags,
    v.music,
    v.cover_url,
    COALESCE(v.views, 0)::INTEGER,
    v.country,
    v.created_at,
    (SELECT COUNT(*)::INTEGER FROM public.likes l WHERE l.video_id = v.id::text) AS like_count,
    (SELECT COUNT(*)::INTEGER FROM public.comments c WHERE c.video_id = v.id::text AND NOT COALESCE(c.is_deleted, FALSE)) AS comment_count,
    EXISTS (
      SELECT 1 FROM public.likes l2
      WHERE l2.video_id = v.id::text AND l2.user_id = auth.uid()::text
    ) AS is_liked_by_me
  FROM public.videos v
  WHERE p_user_id IS NULL OR v.user_id::text = p_user_id
  ORDER BY v.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 60), 200));
$$;

GRANT EXECUTE ON FUNCTION public.get_videos_with_social(INTEGER, TEXT) TO anon, authenticated;

-- Returns creator profile social stats derived straight from likes & follows tables
CREATE OR REPLACE FUNCTION public.get_profile_with_social(p_profile_id TEXT)
RETURNS TABLE (
  id TEXT,
  followers_count INTEGER,
  following_count INTEGER,
  total_likes INTEGER,
  is_following_by_me BOOLEAN,
  is_verified BOOLEAN,
  verification_badge_color TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id::text,
    (SELECT COUNT(*)::INTEGER FROM public.follows f WHERE f.following_id = p.id::text) AS followers_count,
    (SELECT COUNT(*)::INTEGER FROM public.follows f2 WHERE f2.follower_id = p.id::text) AS following_count,
    (
      SELECT COUNT(*)::INTEGER
      FROM public.likes l
      INNER JOIN public.videos v ON v.id::text = l.video_id
      WHERE v.user_id::text = p.id::text
    ) AS total_likes,
    EXISTS (
      SELECT 1 FROM public.follows f3
      WHERE f3.follower_id = auth.uid()::text AND f3.following_id = p.id::text
    ) AS is_following_by_me,
    (
      COALESCE(p.is_verified, FALSE)
      OR (SELECT COUNT(*) FROM public.follows f4 WHERE f4.following_id = p.id::text) >= 1000000
    ) AS is_verified,
    p.verification_badge_color
  FROM public.profiles p
  WHERE p.id::text = p_profile_id
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_profile_with_social(TEXT) TO anon, authenticated;

-- Ask PostgREST to reload schema immediately so the app sees new tables and RPCs right away
NOTIFY pgrst, 'reload schema';
