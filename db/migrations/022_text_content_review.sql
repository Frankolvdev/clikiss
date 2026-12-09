ALTER TABLE comments ADD COLUMN moderation_state text NOT NULL DEFAULT 'pending' CHECK(moderation_state IN ('pending','approved','rejected'));
ALTER TABLE comments ADD COLUMN moderation_revision integer NOT NULL DEFAULT 0;
ALTER TABLE comments ADD COLUMN moderation_reason text;
ALTER TABLE comments ADD COLUMN moderated_by text REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE reviews ADD COLUMN moderation_state text NOT NULL DEFAULT 'pending' CHECK(moderation_state IN ('pending','approved','rejected'));
ALTER TABLE reviews ADD COLUMN moderation_revision integer NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN moderation_reason text;
ALTER TABLE reviews ADD COLUMN moderated_by text REFERENCES "user"(id) ON DELETE SET NULL;
