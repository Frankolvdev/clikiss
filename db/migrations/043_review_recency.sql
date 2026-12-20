-- Re-moderating an old opinion cannot make it a new recent experience.
CREATE OR REPLACE FUNCTION vip_progress(actor text) RETURNS jsonb LANGUAGE sql STABLE AS $$
 WITH account AS (
  SELECT u.id,GREATEST(0,floor(extract(epoch FROM(now()-u."createdAt"))/86400))::int AS days,
  identity_verified_without_exemption(u.id) AND NOT p.synthetic AS verified,
  (p.suspended_at IS NOT NULL OR COALESCE(v.active,false)) AS restricted
  FROM "user" u JOIN profiles p ON p.user_id=u.id LEFT JOIN vip_restrictions v ON v.user_id=u.id WHERE u.id=actor
 ), scores AS (
  SELECT count(*)::int AS total,
  count(*) FILTER(WHERE r.created_at>=now()-interval '6 months')::int AS recent,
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
