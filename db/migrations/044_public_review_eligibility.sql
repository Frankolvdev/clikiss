CREATE OR REPLACE FUNCTION review_is_public(review_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id
 LEFT JOIN encounters e ON e.id=i.encounter_id
 WHERE r.id=review_id AND r.hidden_at IS NULL AND r.moderation_state='approved'
 AND identity_can_publish(i.recipient_id)
 AND NOT EXISTS(SELECT 1 FROM profiles author WHERE author.user_id=i.recipient_id AND author.suspended_at IS NOT NULL)
 AND (i.encounter_id IS NULL OR (e.status='confirmed' AND identity_verified_without_exemption(i.recipient_id) AND
 (now()>=e.confirmed_at+interval '7 days' OR
 (SELECT count(*) FROM reviews r2 JOIN review_invitations i2 ON i2.id=r2.invitation_id WHERE i2.encounter_id=e.id)=2))))
$$;
