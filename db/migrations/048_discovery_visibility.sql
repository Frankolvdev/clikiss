CREATE TABLE visibility_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),enabled boolean NOT NULL DEFAULT true,
 boost_extra numeric NOT NULL DEFAULT 2 CHECK(boost_extra BETWEEN 0.5 AND 10),
 free_percent integer NOT NULL DEFAULT 25 CHECK(free_percent BETWEEN 20 AND 50),
 rotation_minutes integer NOT NULL DEFAULT 10 CHECK(rotation_minutes BETWEEN 5 AND 60),
 revision integer NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO visibility_settings(id) VALUES(true);
ALTER TABLE wallet_entitlements DROP CONSTRAINT wallet_entitlements_benefit_check;
ALTER TABLE wallet_entitlements ADD CHECK(benefit IN('plus','filters','customization','vip','vip-plus','featured'));
CREATE TABLE visibility_daily (
 day date NOT NULL DEFAULT CURRENT_DATE,source text NOT NULL CHECK(source IN('free','vip','vip-plus','featured')),
 selections bigint NOT NULL DEFAULT 0,PRIMARY KEY(day,source)
);
CREATE FUNCTION visibility_earned_level(actor text) RETURNS text LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT COALESCE((SELECT level FROM vip_trajectory_states s WHERE s.user_id=actor AND s.checked_at>now()-interval '75 minutes'
 AND NOT EXISTS(SELECT 1 FROM reputation_queue q WHERE q.user_id=actor AND q.due_at<=now())),'none')
$$;
CREATE FUNCTION discovery_bonus(actor text) RETURNS numeric LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN NOT s.enabled OR NOT p.published OR p.synthetic OR p.suspended_at IS NOT NULL
 OR NOT identity_verified_without_exemption(actor) OR NOT (media_is_public(p.avatar_id) OR media_is_public(p.card_photo_id)) THEN 0
 ELSE GREATEST(
  CASE WHEN wallet_has_benefit(actor,'featured') THEN s.boost_extra ELSE 0 END,
  CASE WHEN public.visibility_earned_level(actor)='vip-plus' OR wallet_vip(actor)->>'level'='vip-plus' THEN s.boost_extra
       WHEN public.visibility_earned_level(actor)='vip' OR wallet_vip(actor)->>'level'='vip' THEN s.boost_extra/2 ELSE 0 END)
 END FROM profiles p CROSS JOIN visibility_settings s WHERE p.user_id=actor
$$;
