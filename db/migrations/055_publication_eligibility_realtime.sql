-- Publication eligibility also changes when identity, suspension or staff exemptions change.
CREATE FUNCTION notify_publication_eligibility_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 actor text;
 recipient text;
BEGIN
 actor := CASE WHEN TG_OP='DELETE' THEN OLD.user_id ELSE NEW.user_id END;
 FOR recipient IN
  SELECT actor
  UNION
  SELECT m.owner_id FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
   WHERE c.user_id=actor AND c.declaration_revision=m.participants_revision
  UNION
  SELECT c.user_id FROM content_participants c JOIN media_assets m ON m.id=c.asset_id
   WHERE m.owner_id=actor AND c.declaration_revision=m.participants_revision
 LOOP
  IF recipient IS NOT NULL THEN
   PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',recipient)::text);
  END IF;
 END LOOP;
 RETURN NULL;
END;
$$;

CREATE TRIGGER publication_identity_updates
 AFTER INSERT OR UPDATE OR DELETE ON identity_verifications
 FOR EACH ROW EXECUTE FUNCTION notify_publication_eligibility_accounts();
CREATE TRIGGER publication_profile_eligibility_updates
 AFTER UPDATE OF published,suspended_at ON profiles
 FOR EACH ROW EXECUTE FUNCTION notify_publication_eligibility_accounts();
CREATE TRIGGER publication_staff_exemption_updates
 AFTER INSERT OR UPDATE OR DELETE ON staff_roles
 FOR EACH ROW EXECUTE FUNCTION notify_publication_eligibility_accounts();
