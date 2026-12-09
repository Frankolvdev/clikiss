CREATE TABLE identity_verifications (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 session_id uuid NOT NULL UNIQUE, workflow_id uuid NOT NULL,
 environment text NOT NULL CHECK(environment IN ('live','sandbox')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','review','declined','expired','sandbox')),
 is_adult boolean NOT NULL DEFAULT false, valid_until timestamptz,
 consent_at timestamptz NOT NULL DEFAULT now(), checked_at timestamptz,
 launch_url text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identity_webhook_events (
 event_id uuid PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE media_assets ADD COLUMN review_state text NOT NULL DEFAULT 'pending'
 CHECK(review_state IN ('pending','approved','rejected'));
ALTER TABLE media_assets ADD COLUMN review_session_id uuid;
ALTER TABLE media_assets ADD COLUMN reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE media_assets ADD COLUMN reviewed_at timestamptz;
ALTER TABLE media_assets ADD COLUMN review_revision integer NOT NULL DEFAULT 0;
CREATE INDEX media_pending_review ON media_assets(created_at,id) WHERE review_state='pending';

CREATE FUNCTION identity_can_publish(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_verifications k WHERE k.user_id=actor
 AND k.status='approved' AND k.is_adult AND k.environment='live' AND k.valid_until>now())
$$;
CREATE FUNCTION media_is_public(asset uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM media_assets m JOIN identity_verifications k ON k.user_id=m.owner_id
 WHERE m.id=asset AND m.status='ready' AND m.review_state='approved' AND m.review_session_id=k.session_id
 AND k.status='approved' AND k.is_adult AND k.environment='live' AND k.valid_until>now())
$$;
