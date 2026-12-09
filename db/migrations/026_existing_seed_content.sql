-- Historical test-account uploads can predate the folder provenance table.
-- Repair them once; this does not automatically approve future uploads.
DO $$ DECLARE fixture record;
 BEGIN
  FOR fixture IN SELECT t.user_id,array_agg(m.id) AS assets FROM test_accounts t
   JOIN media_assets m ON m.owner_id=t.user_id
   WHERE is_seed_account(t.user_id) AND m.review_state='pending' GROUP BY t.user_id
  LOOP PERFORM approve_seed_fixtures(fixture.user_id,fixture.assets); END LOOP;
 END;
$$;
