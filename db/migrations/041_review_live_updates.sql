CREATE FUNCTION notify_review_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_actor text;author_actor text;
BEGIN
 SELECT owner_id,recipient_id INTO owner_actor,author_actor FROM review_invitations WHERE id=NEW.invitation_id;
 IF owner_actor IS NOT NULL THEN PERFORM pg_notify('conecta_notifications',json_build_object('type','notification','userId',owner_actor)::text);END IF;
 IF author_actor IS NOT NULL THEN PERFORM pg_notify('conecta_notifications',json_build_object('type','notification','userId',author_actor)::text);END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER review_account_updates AFTER INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION notify_review_accounts();
CREATE FUNCTION queue_deleted_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO reputation_queue(user_id) SELECT i.owner_id FROM review_invitations i JOIN "user" u ON u.id=i.owner_id WHERE i.id=OLD.invitation_id
 ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 RETURN NULL;
END;
$$;
CREATE TRIGGER deleted_review_reputation AFTER DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION queue_deleted_review();
