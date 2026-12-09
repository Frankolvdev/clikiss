-- Historical paper/selfie submissions remain reviewable with their original checklist.
ALTER TABLE identity_documents ADD COLUMN mime text NOT NULL DEFAULT 'image/webp'
 CHECK(mime IN ('image/webp','video/mp4'));
