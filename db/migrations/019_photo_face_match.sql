ALTER TABLE media_assets ADD COLUMN face_state text NOT NULL DEFAULT 'pending' CHECK(face_state IN ('pending','matched'));
ALTER TABLE media_assets ADD COLUMN face_session_id uuid;
ALTER TABLE media_assets ADD COLUMN face_request_id text;
ALTER TABLE media_assets ADD COLUMN face_checked_at timestamptz;

CREATE OR REPLACE FUNCTION media_is_public(asset uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM media_assets m JOIN identity_verifications k ON k.user_id=m.owner_id
 WHERE m.id=asset AND m.status='ready' AND m.review_state='approved' AND m.review_session_id=k.session_id
 AND (m.mime NOT LIKE 'image/%' OR (m.face_state='matched' AND m.face_session_id=k.session_id))
 AND k.status='approved' AND k.is_adult AND k.environment='live' AND k.valid_until>now())
$$;
