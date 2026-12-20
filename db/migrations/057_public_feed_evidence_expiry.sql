-- Include every expiry that can remove a visible post or an approved comment.
CREATE OR REPLACE FUNCTION refresh_public_feed_posts(affected uuid[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE was_public boolean; public_count integer;
BEGIN
 IF affected IS NULL OR cardinality(affected)=0 THEN RETURN; END IF;
 SELECT EXISTS(SELECT 1 FROM public_feed_visibility WHERE post_id=ANY(affected)) INTO was_public;
 DELETE FROM public_feed_visibility WHERE post_id=ANY(affected);
 INSERT INTO public_feed_visibility(post_id,expires_at)
 SELECT p.id,LEAST(p.expires_at,
  (SELECT min(LEAST(k.valid_until,CASE WHEN k.provider='manual' THEN
   (SELECT s.valid_until FROM identity_submissions s WHERE s.id=k.session_id) END))
   FROM identity_verifications k WHERE NOT has_staff_publication_exemption(k.user_id) AND (
    k.user_id=p.author_id OR EXISTS(SELECT 1 FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
     WHERE c.asset_id=p.media_id AND c.user_id=k.user_id AND c.declaration_revision=m.participants_revision)
    OR EXISTS(SELECT 1 FROM comments c WHERE c.post_id=p.id AND c.author_id=k.user_id AND c.moderation_state='approved'
     AND identity_can_publish(c.author_id) AND NOT EXISTS(SELECT 1 FROM profiles cp WHERE cp.user_id=c.author_id AND cp.suspended_at IS NOT NULL)))))
 FROM posts p JOIN profiles pr ON pr.user_id=p.author_id
 WHERE p.id=ANY(affected) AND pr.published AND pr.suspended_at IS NULL
 AND p.deleted_at IS NULL AND p.hidden_at IS NULL AND (p.expires_at IS NULL OR p.expires_at>now())
 AND media_is_public(p.media_id) ORDER BY p.id
 ON CONFLICT(post_id) DO UPDATE SET expires_at=EXCLUDED.expires_at;
 GET DIAGNOSTICS public_count=ROW_COUNT;
 IF was_public OR public_count>0 THEN PERFORM pg_notify('clikiss_public_feed','{"type":"feed"}'); END IF;
END;
$$;

CREATE FUNCTION notify_public_feed_evidence_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text; affected uuid[];
BEGIN
 -- Drafts and unrelated evidence do not invalidate or disclose public activity.
 IF NOT EXISTS(SELECT 1 FROM identity_verifications k WHERE k.session_id=NEW.id) THEN RETURN NULL; END IF;
 actor:=NEW.user_id;
 SELECT array_agg(p.id) INTO affected FROM posts p WHERE p.author_id=actor
  OR EXISTS(SELECT 1 FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
   WHERE c.asset_id=p.media_id AND c.user_id=actor AND c.declaration_revision=m.participants_revision)
  OR EXISTS(SELECT 1 FROM comments c WHERE c.post_id=p.id AND c.author_id=actor AND c.moderation_state='approved');
 PERFORM refresh_public_feed_posts(affected);
 RETURN NULL;
END;
$$;
CREATE TRIGGER public_feed_evidence AFTER UPDATE OF status,valid_until,purged_at ON identity_submissions FOR EACH ROW EXECUTE FUNCTION notify_public_feed_evidence_change();
CREATE TRIGGER public_feed_adult_consent AFTER INSERT OR DELETE ON adult_consents FOR EACH ROW EXECUTE FUNCTION notify_public_feed_change();
SELECT refresh_public_feed_posts(array_agg(id)) FROM posts;
