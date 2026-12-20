ALTER TABLE reviews ADD COLUMN release_notified_at timestamptz;
-- Existing legacy reviews remain visible without generating a historical mail flood.
UPDATE reviews r SET release_notified_at=now() FROM review_invitations i WHERE i.id=r.invitation_id AND i.encounter_id IS NULL;
CREATE INDEX reviews_release_pending ON reviews(created_at,id)
 WHERE moderation_state='approved' AND hidden_at IS NULL AND release_notified_at IS NULL;
