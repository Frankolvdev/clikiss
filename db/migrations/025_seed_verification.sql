-- Test fixtures are explicitly sandbox data, never human identity approvals.
ALTER TABLE identity_verifications DROP CONSTRAINT identity_verifications_provider_check;
ALTER TABLE identity_verifications ADD CONSTRAINT identity_verifications_provider_check CHECK(provider IN ('didit','manual','seed'));

CREATE FUNCTION is_seed_account(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM test_accounts t JOIN test_batches b ON b.id=t.batch_id
 JOIN profiles p ON p.user_id=t.user_id JOIN "user" u ON u.id=t.user_id
 WHERE t.user_id=actor AND p.synthetic AND u.email LIKE '%@example.test'
 AND p.birth_date<=CURRENT_DATE-interval '18 years' AND b.status NOT IN ('deleting','deleted'))
$$;

CREATE OR REPLACE FUNCTION identity_can_publish(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_verifications k WHERE k.user_id=actor
 AND k.status='approved' AND k.is_adult AND k.valid_until>now() AND (
  (k.provider='seed' AND k.environment='sandbox' AND is_seed_account(actor)) OR
  (k.provider='manual' AND k.environment='live'
   AND EXISTS(SELECT 1 FROM adult_consents a WHERE a.user_id=actor AND a.policy_version='adult-terms-2026-v1')
   AND EXISTS(SELECT 1 FROM identity_submissions s WHERE s.id=k.session_id AND s.user_id=actor
    AND s.status='approved' AND s.valid_until>now() AND s.purged_at IS NULL))))
$$;

CREATE FUNCTION approve_seed_fixtures(actor text, assets uuid[]) RETURNS void LANGUAGE plpgsql AS $$
 DECLARE reference uuid; affected integer;
 BEGIN
  IF NOT is_seed_account(actor) THEN RAISE EXCEPTION 'NOT_A_SEED_ACCOUNT'; END IF;
  INSERT INTO identity_verifications(user_id,session_id,environment,status,provider,is_adult,valid_until,checked_at)
  VALUES(actor,gen_random_uuid(),'sandbox','approved','seed',true,now()+interval '100 years',now())
  ON CONFLICT(user_id) DO UPDATE SET provider='seed',environment='sandbox',status='approved',is_adult=true,
   session_id=CASE WHEN identity_verifications.provider='seed' THEN identity_verifications.session_id ELSE EXCLUDED.session_id END,
   valid_until=EXCLUDED.valid_until,checked_at=now(),updated_at=now(),workflow_id=NULL,launch_url=NULL
  RETURNING session_id INTO reference;
  -- Only explicit IDs passed by trusted generators. Later uploads stay pending.
  UPDATE media_assets m SET review_state='approved',review_session_id=reference,reviewed_by=NULL,reviewed_at=now(),
   review_reason='Contenido sintético aprobado por el generador de pruebas; no es una verificación humana.',
   review_revision=review_revision+1,participants_declared=true,approved_participants_revision=participants_revision
  WHERE m.owner_id=actor AND m.id=ANY(assets) AND m.review_state='pending' AND m.participant_count=0
   AND NOT EXISTS(SELECT 1 FROM content_participants c WHERE c.asset_id=m.id);
  GET DIAGNOSTICS affected=ROW_COUNT;
  UPDATE posts SET publication_started_at=COALESCE(publication_started_at,created_at)
   WHERE author_id=actor AND media_id=ANY(assets);
  IF affected>0 THEN
   INSERT INTO audit_events(actor_id,action,target_id,details) VALUES(NULL,'seed.fixtures-approved',actor,jsonb_build_object('provider','seed','assets',affected));
  END IF;
 END;
$$;

-- Repair only content whose provenance is the existing catalog/folder seed.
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
