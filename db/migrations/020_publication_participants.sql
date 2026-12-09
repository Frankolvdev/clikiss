CREATE TABLE adult_consents (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 policy_version text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE media_assets ADD COLUMN participants_declared boolean NOT NULL DEFAULT false;
ALTER TABLE media_assets ADD COLUMN participant_count integer NOT NULL DEFAULT 0 CHECK(participant_count BETWEEN 0 AND 10);
ALTER TABLE media_assets ADD COLUMN participants_revision integer NOT NULL DEFAULT 0;
ALTER TABLE media_assets ADD COLUMN approved_participants_revision integer;
ALTER TABLE media_assets ADD COLUMN review_reason text;
CREATE TABLE content_participants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), asset_id uuid NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 declaration_revision integer NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','withdrawn')),
 identity_session_id uuid, consent_version text, responded_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(asset_id,user_id)
);
CREATE INDEX content_participant_inbox ON content_participants(user_id,status,created_at);
CREATE OR REPLACE FUNCTION identity_can_publish(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_verifications k JOIN adult_consents a ON a.user_id=k.user_id
 WHERE k.user_id=actor AND a.policy_version='adult-terms-2026-v1'
 AND k.status='approved' AND k.is_adult AND k.environment='live' AND k.valid_until>now())
$$;
CREATE FUNCTION participants_can_publish(asset uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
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
