-- Registration stores intent; public availability always checks live verification.
ALTER TABLE "user" ADD COLUMN "adventureOnRegistration" boolean NOT NULL DEFAULT false;
CREATE FUNCTION adventure_is_available(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM profiles p WHERE p.user_id=actor AND p.adventure_available
 AND p.published AND p.suspended_at IS NULL AND identity_can_publish(actor))
$$;
