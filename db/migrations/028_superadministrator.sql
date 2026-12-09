ALTER TABLE staff_roles DROP CONSTRAINT staff_roles_role_check;
ALTER TABLE staff_roles ADD CONSTRAINT staff_roles_role_check CHECK(role IN ('superadmin','admin','moderator','support'));
ALTER TABLE identity_verifications DROP CONSTRAINT identity_verifications_provider_check;
ALTER TABLE identity_verifications ADD CONSTRAINT identity_verifications_provider_check CHECK(provider IN ('didit','manual','seed','staff-exempt'));
CREATE FUNCTION has_staff_publication_exemption(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=s.user_id
 WHERE s.user_id=actor AND s.role='superadmin' AND u."emailVerified" AND p.suspended_at IS NULL AND NOT COALESCE(p.synthetic,false))
$$;
ALTER FUNCTION identity_can_publish(text) RENAME TO identity_verified_without_exemption;
CREATE FUNCTION identity_can_publish(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT has_staff_publication_exemption(actor) OR identity_verified_without_exemption(actor)
$$;
CREATE OR REPLACE FUNCTION participants_can_publish(asset uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM media_assets m WHERE m.id=asset AND m.participants_declared
 AND m.participant_count=(SELECT count(*) FROM content_participants c WHERE c.asset_id=m.id AND c.declaration_revision=m.participants_revision)
 AND NOT EXISTS(SELECT 1 FROM content_participants c LEFT JOIN identity_verifications k ON k.user_id=c.user_id
 WHERE c.asset_id=m.id AND c.declaration_revision=m.participants_revision
 AND (c.status<>'accepted' OR c.identity_session_id IS DISTINCT FROM k.session_id OR NOT identity_can_publish(c.user_id))))
$$;
CREATE OR REPLACE FUNCTION media_is_public(asset uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM media_assets m JOIN identity_verifications k ON k.user_id=m.owner_id
 WHERE m.id=asset AND m.status='ready' AND m.review_state='approved' AND m.review_session_id=k.session_id
 AND m.approved_participants_revision=m.participants_revision AND identity_can_publish(m.owner_id) AND participants_can_publish(m.id))
$$;
CREATE FUNCTION sync_staff_publication_exemption() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF TG_OP<>'DELETE' AND NEW.role='superadmin' THEN
   IF NOT has_staff_publication_exemption(NEW.user_id) THEN RAISE EXCEPTION 'SUPERADMIN_REQUIRES_REAL_VERIFIED_ACCOUNT'; END IF;
   INSERT INTO identity_verifications(user_id,session_id,environment,status,provider,is_adult,valid_until,checked_at)
   VALUES(NEW.user_id,gen_random_uuid(),'sandbox','approved','staff-exempt',false,now()+interval '100 years',now())
   ON CONFLICT(user_id) DO UPDATE SET session_id=CASE WHEN identity_verifications.provider='staff-exempt' THEN identity_verifications.session_id ELSE EXCLUDED.session_id END,
    provider='staff-exempt',environment='sandbox',status='approved',is_adult=false,valid_until=EXCLUDED.valid_until,workflow_id=NULL,launch_url=NULL,updated_at=now()
   WHERE NOT(identity_verifications.provider='manual' AND identity_verifications.status='approved' AND identity_verifications.valid_until>now());
  ELSE
   UPDATE identity_verifications SET status='declined',valid_until=NULL,updated_at=now() WHERE user_id=OLD.user_id AND provider='staff-exempt';
  END IF;
  RETURN NULL;
 END;
$$;
CREATE TRIGGER staff_publication_exemption AFTER INSERT OR UPDATE OR DELETE ON staff_roles FOR EACH ROW EXECUTE FUNCTION sync_staff_publication_exemption();
-- Explicitly designated by the owner; ordinary administrators are not exempt.
UPDATE staff_roles SET role='superadmin' WHERE user_id IN(SELECT id FROM "user" WHERE lower(email) IN ('clikiss@gmail.com','frank.olv.dev@gmail.com') AND "emailVerified");
INSERT INTO audit_events(action,target_id,details) SELECT 'staff.superadmin-designated',user_id,'{"source":"migration-028","identityExemption":true}'::jsonb FROM staff_roles WHERE role='superadmin';
