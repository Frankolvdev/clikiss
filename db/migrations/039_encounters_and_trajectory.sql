CREATE TABLE encounters (
 id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 user_low text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 user_high text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 requested_by text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','declined','withdrawn','invalidated')),
 low_confirmed_at timestamptz, high_confirmed_at timestamptz, confirmed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 0,
 invalidation_reason text, reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
 CHECK(user_low<user_high),CHECK(requested_by IN(user_low,user_high)),
 CHECK(status<>'confirmed' OR (confirmed_at IS NOT NULL AND low_confirmed_at IS NOT NULL AND high_confirmed_at IS NOT NULL)),
 UNIQUE(user_low,user_high)
);
CREATE INDEX encounters_low ON encounters(user_low,created_at DESC);
CREATE INDEX encounters_high ON encounters(user_high,created_at DESC);
ALTER TABLE review_invitations ADD COLUMN encounter_id uuid REFERENCES encounters(id) ON DELETE CASCADE;
ALTER TABLE review_invitations DROP CONSTRAINT review_invitations_owner_id_recipient_id_key;
CREATE UNIQUE INDEX review_invitations_legacy_pair ON review_invitations(owner_id,recipient_id) WHERE encounter_id IS NULL;
CREATE UNIQUE INDEX review_invitations_encounter_pair ON review_invitations(encounter_id,owner_id,recipient_id) WHERE encounter_id IS NOT NULL;
CREATE INDEX review_invitations_owner ON review_invitations(owner_id);
CREATE INDEX review_invitations_recipient ON review_invitations(recipient_id);
ALTER TABLE reviews ADD COLUMN moderated_at timestamptz;

CREATE TABLE vip_restrictions (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 active boolean NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>=8),
 revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by text REFERENCES "user"(id) ON DELETE SET NULL
);
CREATE TABLE vip_trajectory_states (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 level text NOT NULL CHECK(level IN ('none','vip','vip-plus')),checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE reputation_queue (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 due_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reputation_queue_due ON reputation_queue(due_at,user_id);

CREATE FUNCTION review_is_public(review_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id
 LEFT JOIN encounters e ON e.id=i.encounter_id
 WHERE r.id=review_id AND r.hidden_at IS NULL AND r.moderation_state='approved'
 AND identity_can_publish(i.recipient_id)
 AND (i.encounter_id IS NULL OR (e.status='confirmed' AND
 (now()>=e.confirmed_at+interval '7 days' OR
 (SELECT count(*) FROM reviews r2 JOIN review_invitations i2 ON i2.id=r2.invitation_id WHERE i2.encounter_id=e.id)=2))))
$$;

CREATE FUNCTION vip_progress(actor text) RETURNS jsonb LANGUAGE sql STABLE AS $$
 WITH account AS (
  SELECT u.id,GREATEST(0,floor(extract(epoch FROM(now()-u."createdAt"))/86400))::int AS days,
  identity_verified_without_exemption(u.id) AND NOT p.synthetic AS verified,
  (p.suspended_at IS NOT NULL OR COALESCE(v.active,false)) AS restricted
  FROM "user" u JOIN profiles p ON p.user_id=u.id LEFT JOIN vip_restrictions v ON v.user_id=u.id WHERE u.id=actor
 ), scores AS (
  SELECT count(*)::int AS total,
  count(*) FILTER(WHERE COALESCE(r.moderated_at,r.created_at)>=now()-interval '6 months')::int AS recent,
  COALESCE(avg(r.stars),0) AS average
  FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id
  JOIN encounters e ON e.id=i.encounter_id
  JOIN profiles author ON author.user_id=i.recipient_id
  WHERE i.owner_id=actor AND e.status='confirmed' AND NOT author.synthetic
  AND identity_verified_without_exemption(i.recipient_id) AND author.suspended_at IS NULL
  AND review_is_public(r.id)
 )
 SELECT jsonb_build_object('level',CASE WHEN a.verified AND NOT a.restricted AND a.days>=90 AND s.total>=15 AND s.recent>=5 AND s.average>=4.7 THEN 'vip-plus'
 WHEN a.verified AND NOT a.restricted AND a.days>=30 AND s.total>=5 AND s.recent>=2 AND s.average>=4.5 THEN 'vip' ELSE 'none' END,
 'verified',a.verified,'restricted',a.restricted,'accountDays',a.days,'validReviews',s.total,'recentReviews',s.recent,
 'average',round(s.average,2),'source','trajectory','visibilityActive',false)
 FROM account a CROSS JOIN scores s
$$;

CREATE FUNCTION queue_reputation_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text; other_actor text;
BEGIN
 IF TG_TABLE_NAME='reviews' THEN
  SELECT i.owner_id,i.recipient_id INTO actor,other_actor FROM review_invitations i WHERE i.id=NEW.invitation_id;
 ELSIF TG_TABLE_NAME='encounters' THEN actor:=NEW.user_low;other_actor:=NEW.user_high;
 ELSE actor:=NEW.user_id; END IF;
 IF actor IS NOT NULL THEN
  INSERT INTO reputation_queue(user_id) VALUES(actor) ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 END IF;
 IF other_actor IS NOT NULL THEN
  INSERT INTO reputation_queue(user_id) VALUES(other_actor) ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 END IF;
 IF TG_TABLE_NAME IN ('profiles','identity_verifications') THEN
  INSERT INTO reputation_queue(user_id) SELECT DISTINCT i.owner_id FROM review_invitations i WHERE i.recipient_id=actor
  ON CONFLICT(user_id) DO UPDATE SET due_at=LEAST(reputation_queue.due_at,now());
 END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER reviews_reputation AFTER INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION queue_reputation_changes();
CREATE TRIGGER encounters_reputation AFTER INSERT OR UPDATE ON encounters FOR EACH ROW EXECUTE FUNCTION queue_reputation_changes();
CREATE TRIGGER identity_reputation AFTER INSERT OR UPDATE ON identity_verifications FOR EACH ROW EXECUTE FUNCTION queue_reputation_changes();
CREATE TRIGGER profile_reputation AFTER INSERT OR UPDATE OF suspended_at,synthetic ON profiles FOR EACH ROW EXECUTE FUNCTION queue_reputation_changes();
CREATE TRIGGER restrictions_reputation AFTER INSERT OR UPDATE ON vip_restrictions FOR EACH ROW EXECUTE FUNCTION queue_reputation_changes();
INSERT INTO reputation_queue(user_id) SELECT user_id FROM profiles;

-- Private invalidation: send only account IDs, never encounter/review details.
CREATE FUNCTION notify_encounter_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('conecta_notifications',json_build_object('type','notification','userId',NEW.user_low)::text);
 PERFORM pg_notify('conecta_notifications',json_build_object('type','notification','userId',NEW.user_high)::text);
 RETURN NULL;
END;
$$;
CREATE TRIGGER encounter_account_updates AFTER INSERT OR UPDATE ON encounters FOR EACH ROW EXECUTE FUNCTION notify_encounter_account();
