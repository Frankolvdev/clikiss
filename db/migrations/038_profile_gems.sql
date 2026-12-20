-- A gemstone is freely chosen intent. Verification still controls public Aventura access.
ALTER TABLE "user" ADD COLUMN "gemOnRegistration" text
 CHECK ("gemOnRegistration" IN ('quartz','ruby','emerald','tiger-eye','brilliant','diamond'));
ALTER TABLE profiles ADD COLUMN gem text
 CHECK (gem IN ('quartz','ruby','emerald','tiger-eye','brilliant','diamond'));
UPDATE profiles SET gem='tiger-eye' WHERE adventure_available;
ALTER TABLE preferences ADD COLUMN gem text
 CHECK (gem IN ('quartz','ruby','emerald','tiger-eye','brilliant','diamond'));
CREATE INDEX profiles_gem_discovery ON profiles(gem,created_at DESC,user_id)
 WHERE published AND suspended_at IS NULL;

-- Keep older clients, seeds and new gemstone clients consistent in the same write.
CREATE FUNCTION sync_profile_gem() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.gem IS NULL AND NEW.adventure_available THEN NEW.gem:='tiger-eye'; END IF;
 ELSIF NEW.gem IS NOT DISTINCT FROM OLD.gem AND NEW.adventure_available IS DISTINCT FROM OLD.adventure_available THEN
  IF NEW.adventure_available THEN NEW.gem:='tiger-eye';
  ELSIF NEW.gem='tiger-eye' THEN NEW.gem:=NULL; END IF;
 END IF;
 NEW.adventure_available:=COALESCE(NEW.gem='tiger-eye',false);
 RETURN NEW;
END;
$$;
CREATE TRIGGER profile_gem_sync BEFORE INSERT OR UPDATE OF gem,adventure_available ON profiles
 FOR EACH ROW EXECUTE FUNCTION sync_profile_gem();

ALTER TABLE profiles ADD CONSTRAINT profile_gem_adventure_consistent
 CHECK (adventure_available = COALESCE(gem='tiger-eye',false));
