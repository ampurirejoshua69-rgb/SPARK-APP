-- Persistent cross-device video likes + atomic toggle RPC
CREATE TABLE IF NOT EXISTS public.video_likes (
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, video_id)
);

CREATE INDEX IF NOT EXISTS video_likes_video_idx
  ON public.video_likes (video_id);

GRANT SELECT ON TABLE public.video_likes TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.video_likes TO authenticated;

ALTER TABLE public.video_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read video likes" ON public.video_likes;
CREATE POLICY "Allow public read video likes"
  ON public.video_likes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert own video like" ON public.video_likes;
CREATE POLICY "Allow authenticated insert own video like"
  ON public.video_likes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Allow authenticated delete own video like" ON public.video_likes;
CREATE POLICY "Allow authenticated delete own video like"
  ON public.video_likes FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id);

CREATE OR REPLACE FUNCTION public.toggle_video_like(
  p_video_id TEXT,
  p_desired_liked BOOLEAN DEFAULT NULL
)
RETURNS TABLE (liked BOOLEAN, likes_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_exists BOOLEAN;
  v_next_liked BOOLEAN;
  v_count INTEGER;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.video_likes
    WHERE user_id = v_uid AND video_id = p_video_id
  ) INTO v_exists;

  v_next_liked := COALESCE(p_desired_liked, NOT v_exists);

  IF v_next_liked AND NOT v_exists THEN
    INSERT INTO public.video_likes (user_id, video_id)
    VALUES (v_uid, p_video_id)
    ON CONFLICT (user_id, video_id) DO NOTHING;
  ELSIF NOT v_next_liked AND v_exists THEN
    DELETE FROM public.video_likes
    WHERE user_id = v_uid AND video_id = p_video_id;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.video_likes
  WHERE video_id = p_video_id;

  UPDATE public.videos
  SET likes = GREATEST(
    v_count,
    CASE
      WHEN v_next_liked AND NOT v_exists THEN COALESCE(likes, 0) + 1
      WHEN NOT v_next_liked AND v_exists THEN GREATEST(0, COALESCE(likes, 0) - 1)
      ELSE COALESCE(likes, 0)
    END
  )
  WHERE id = p_video_id
  RETURNING COALESCE(likes, v_count) INTO v_count;

  RETURN QUERY SELECT v_next_liked, COALESCE(v_count, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_video_like(TEXT, BOOLEAN) TO authenticated;
