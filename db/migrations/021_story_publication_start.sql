ALTER TABLE posts ADD COLUMN publication_started_at timestamptz;
COMMENT ON COLUMN posts.publication_started_at IS 'First manual approval; pending stories receive their full 24 hours when approved.';
