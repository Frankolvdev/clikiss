-- Cascading account deletion can update dependent records after the account is gone.
-- Only enqueue accounts that still exist.
CREATE OR REPLACE FUNCTION queue_reputation_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text; other_actor text;
BEGIN
 IF TG_TABLE_NAME='reviews' THEN
  SELECT i.owner_id,i.recipient_id INTO actor,other_actor FROM review_invitations i WHERE i.id=NEW.invitation_id;
 ELSIF TG_TABLE_NAME='encounters' THEN actor:=NEW.user_low;other_actor:=NEW.user_high;
 ELSE actor:=NEW.user_id; END IF;
 INSERT INTO reputation_queue(user_id)
 SELECT id FROM "user" WHERE id=actor OR id=other_actor
 ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 IF TG_TABLE_NAME IN ('profiles','identity_verifications') THEN
  INSERT INTO reputation_queue(user_id)
  SELECT DISTINCT u.id FROM review_invitations i JOIN "user" u ON u.id=i.owner_id WHERE i.recipient_id=actor
  ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 END IF;
 RETURN NULL;
END;
$$;
