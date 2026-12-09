ALTER TABLE identity_verifications ADD COLUMN provider text NOT NULL DEFAULT 'didit' CHECK(provider IN ('didit','manual'));
ALTER TABLE identity_verifications ALTER COLUMN workflow_id DROP NOT NULL;
ALTER TABLE identity_verifications ALTER COLUMN launch_url DROP NOT NULL;
CREATE TABLE identity_submissions (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending','approved','rejected','resubmit','revoked')),
 revision integer NOT NULL DEFAULT 0, challenge text NOT NULL, challenge_expires_at timestamptz NOT NULL,
 details_encrypted bytea, document_type text CHECK(document_type IN ('national-id','passport','driver-license')),
 created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz, reviewed_at timestamptz,
 reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
 reason text, valid_until timestamptz, purge_after timestamptz NOT NULL DEFAULT now()+interval '1 day', purged_at timestamptz
);
CREATE UNIQUE INDEX identity_one_open_request ON identity_submissions(user_id) WHERE status IN ('draft','pending');
CREATE INDEX identity_review_queue ON identity_submissions(status,created_at);
CREATE TABLE identity_documents (
 submission_id uuid NOT NULL REFERENCES identity_submissions(id) ON DELETE CASCADE,
 slot text NOT NULL CHECK(slot IN ('front','back','selfie')), object_key text NOT NULL UNIQUE,
 bytes integer NOT NULL, PRIMARY KEY(submission_id,slot)
);
ALTER TABLE media_deletions ADD COLUMN identity_evidence boolean NOT NULL DEFAULT false;
CREATE FUNCTION enqueue_identity_document_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN INSERT INTO media_deletions(object_key,identity_evidence) VALUES(OLD.object_key,true) ON CONFLICT(object_key) DO UPDATE SET identity_evidence=true; RETURN OLD; END;
$$;
CREATE TRIGGER identity_document_deletion AFTER DELETE ON identity_documents FOR EACH ROW EXECUTE FUNCTION enqueue_identity_document_deletion();
CREATE OR REPLACE FUNCTION identity_can_publish(actor text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_verifications k JOIN adult_consents a ON a.user_id=k.user_id
 JOIN identity_submissions s ON s.id=k.session_id AND s.user_id=k.user_id
 WHERE k.user_id=actor AND k.provider='manual' AND a.policy_version='adult-terms-2026-v1'
 AND k.status='approved' AND k.is_adult AND k.environment='live' AND k.valid_until>now()
 AND s.status='approved' AND s.valid_until>now() AND s.purged_at IS NULL)
$$;
