-- Keep trusted fixture approval independent of the importer process version.
CREATE FUNCTION verify_new_seed_account() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE avatar uuid;
 BEGIN
  IF is_seed_account(NEW.user_id) THEN
   SELECT p.avatar_id INTO avatar FROM profiles p JOIN test_batches b ON b.id=NEW.batch_id
    WHERE p.user_id=NEW.user_id AND b.source='legacy';
   PERFORM approve_seed_fixtures(NEW.user_id,CASE WHEN avatar IS NULL THEN '{}'::uuid[] ELSE ARRAY[avatar] END);
  END IF;
  RETURN NULL;
 END;
$$;
CREATE TRIGGER verify_seed_account AFTER INSERT ON test_accounts FOR EACH ROW EXECUTE FUNCTION verify_new_seed_account();

CREATE FUNCTION approve_imported_seed_asset() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF is_seed_account(NEW.user_id) THEN PERFORM approve_seed_fixtures(NEW.user_id,ARRAY[NEW.media_id]); END IF;
  RETURN NULL;
 END;
$$;
CREATE TRIGGER approve_seed_import AFTER INSERT OR UPDATE OF media_id ON test_import_assets FOR EACH ROW EXECUTE FUNCTION approve_imported_seed_asset();

DO $$ DECLARE fixture record;
 BEGIN
  FOR fixture IN SELECT t.user_id,COALESCE(array_agg(DISTINCT m.id) FILTER(WHERE m.id IS NOT NULL),'{}'::uuid[]) AS assets
   FROM test_accounts t JOIN test_batches b ON b.id=t.batch_id JOIN profiles p ON p.user_id=t.user_id
   LEFT JOIN media_assets m ON m.owner_id=t.user_id AND (
    EXISTS(SELECT 1 FROM test_import_assets a WHERE a.user_id=t.user_id AND a.media_id=m.id)
    OR (b.source='legacy' AND m.id=p.avatar_id))
   WHERE is_seed_account(t.user_id) GROUP BY t.user_id
  LOOP PERFORM approve_seed_fixtures(fixture.user_id,fixture.assets); END LOOP;
 END;
$$;
