-- Transactional invalidations for private publication lists. No content or evidence is broadcast.
CREATE FUNCTION notify_publication_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 item jsonb;
 asset uuid;
 owner_actor text;
 recipient text;
BEGIN
 item := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 IF TG_TABLE_NAME='media_assets' THEN
  asset := (item->>'id')::uuid;
  owner_actor := item->>'owner_id';
  FOR recipient IN
   SELECT owner_actor
   UNION
   SELECT c.user_id FROM content_participants c
    WHERE c.asset_id=asset AND c.declaration_revision=(item->>'participants_revision')::integer
  LOOP
   IF recipient IS NOT NULL THEN
    PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',recipient)::text);
   END IF;
  END LOOP;
 ELSE
  asset := (item->>'asset_id')::uuid;
  SELECT m.owner_id INTO owner_actor FROM media_assets m WHERE m.id=asset;
  IF owner_actor IS NOT NULL THEN
   PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',owner_actor)::text);
  END IF;
  PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',item->>'user_id')::text);
  IF TG_OP='UPDATE' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
   PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',OLD.user_id)::text);
  END IF;
 END IF;
 RETURN NULL;
END;
$$;

CREATE TRIGGER publication_media_updates
 AFTER INSERT OR UPDATE OF status,review_state,review_revision,participants_revision,participants_declared OR DELETE
 ON media_assets FOR EACH ROW EXECUTE FUNCTION notify_publication_accounts();

CREATE TRIGGER publication_participant_updates
 AFTER INSERT OR UPDATE OR DELETE ON content_participants
 FOR EACH ROW EXECUTE FUNCTION notify_publication_accounts();
