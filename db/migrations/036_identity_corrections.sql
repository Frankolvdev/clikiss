ALTER TABLE identity_submissions ADD COLUMN requested_parts text[] NOT NULL DEFAULT '{}'
 CHECK(requested_parts <@ ARRAY['details','front','back','selfie']::text[]);
ALTER TABLE identity_submissions ADD COLUMN capture_protocol text NOT NULL DEFAULT 'guided-video-v1'
 CHECK(capture_protocol IN ('guided-video-v1','guided-video-v2'));
