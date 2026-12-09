-- Do not overwrite historical age declarations or fabricate acceptance of new terms.
CREATE TABLE legal_acceptances (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 terms_version text NOT NULL,privacy_notice_version text NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),UNIQUE(user_id,terms_version)
);
ALTER TABLE identity_submissions ADD COLUMN consent_version text;
ALTER TABLE identity_submissions ADD COLUMN consented_at timestamptz;
