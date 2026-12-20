-- Only previously/currently public posts invalidate the public feed. Private uploads
-- and identity submissions never broadcast their existence or their contents.
CREATE TABLE public_feed_visibility (
 post_id uuid PRIMARY KEY,
 expires_at timestamptz
);
CREATE INDEX public_feed_next_expiry ON public_feed_visibility(expires_at) WHERE expires_at IS NOT NULL;

CREATE FUNCTION refresh_public_feed_posts(affected uuid[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
 was_public boolean;
 public_count integer;
BEGIN
 IF affected IS NULL OR cardinality(affected)=0 THEN RETURN; END IF;
 SELECT EXISTS(SELECT 1 FROM public_feed_visibility WHERE post_id=ANY(affected)) INTO was_public;
 DELETE FROM public_feed_visibility WHERE post_id=ANY(affected);
 INSERT INTO public_feed_visibility(post_id,expires_at)
 SELECT p.id,LEAST(p.expires_at,
  (SELECT min(k.valid_until) FROM identity_verifications k
   WHERE NOT has_staff_publication_exemption(k.user_id) AND
   (k.user_id=p.author_id OR EXISTS(SELECT 1 FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
     WHERE c.asset_id=p.media_id AND c.user_id=k.user_id AND c.declaration_revision=m.participants_revision))))
 FROM posts p JOIN profiles pr ON pr.user_id=p.author_id
 WHERE p.id=ANY(affected) AND pr.published AND pr.suspended_at IS NULL
 AND p.deleted_at IS NULL AND p.hidden_at IS NULL AND (p.expires_at IS NULL OR p.expires_at>now())
 AND media_is_public(p.media_id)
 ORDER BY p.id
 ON CONFLICT(post_id) DO UPDATE SET expires_at=EXCLUDED.expires_at;
 GET DIAGNOSTICS public_count = ROW_COUNT;
 IF was_public OR public_count>0 THEN
  PERFORM pg_notify('clikiss_public_feed','{"type":"feed"}');
 END IF;
END;
$$;

CREATE FUNCTION notify_public_feed_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 item jsonb;
 previous jsonb;
 actor text;
 affected uuid[];
BEGIN
 item:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 previous:=CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
 IF TG_TABLE_NAME='posts' THEN
  affected:=ARRAY[(item->>'id')::uuid];
 ELSIF TG_TABLE_NAME='media_assets' THEN
  SELECT array_agg(p.id) INTO affected FROM posts p
   WHERE p.media_id=(item->>'id')::uuid OR EXISTS(SELECT 1 FROM profiles pr WHERE pr.user_id=p.author_id AND pr.avatar_id=(item->>'id')::uuid);
 ELSIF TG_TABLE_NAME='content_participants' THEN
  SELECT array_agg(p.id) INTO affected FROM posts p WHERE p.media_id=(item->>'asset_id')::uuid;
 ELSIF TG_TABLE_NAME IN('comments','post_likes') THEN
  IF TG_TABLE_NAME='comments' AND item->>'moderation_state'<>'approved' AND COALESCE(previous->>'moderation_state','')<>'approved' THEN RETURN NULL; END IF;
  affected:=ARRAY[(item->>'post_id')::uuid];
 ELSE
  actor:=item->>'user_id';
  SELECT array_agg(p.id) INTO affected FROM posts p WHERE p.author_id=actor
   OR EXISTS(SELECT 1 FROM comments c WHERE c.post_id=p.id AND c.author_id=actor AND c.moderation_state='approved')
   OR EXISTS(SELECT 1 FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
    WHERE c.asset_id=p.media_id AND c.user_id=actor AND c.declaration_revision=m.participants_revision);
 END IF;
 PERFORM refresh_public_feed_posts(affected);
 RETURN NULL;
END;
$$;

CREATE TRIGGER public_feed_posts AFTER INSERT OR UPDATE OR DELETE ON posts FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_media AFTER UPDATE OR DELETE ON media_assets FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_participants AFTER INSERT OR UPDATE OR DELETE ON content_participants FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_profiles AFTER UPDATE OR DELETE ON profiles FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_identity AFTER INSERT OR UPDATE OR DELETE ON identity_verifications FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_staff AFTER INSERT OR UPDATE OR DELETE ON staff_roles FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_likes AFTER INSERT OR DELETE ON post_likes FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
CREATE TRIGGER public_feed_comments AFTER INSERT OR UPDATE OR DELETE ON comments FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();

-- Blocks and saved posts are personal changes. Notify the affected accounts only.
CREATE FUNCTION notify_personal_feed_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item jsonb;
BEGIN
 item:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',item->>'user_id')::text);
 IF TG_TABLE_NAME='user_blocks' THEN
  PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',item->>'target_id')::text);
 END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER personal_feed_blocks AFTER INSERT OR DELETE ON user_blocks FOR EACH ROW EXECUTE FUNCTION notify_personal_feed_change();
CREATE TRIGGER personal_feed_saves AFTER INSERT OR DELETE ON post_saves FOR EACH ROW EXECUTE FUNCTION notify_personal_feed_change();

SELECT refresh_public_feed_posts(array_agg(id)) FROM posts;
