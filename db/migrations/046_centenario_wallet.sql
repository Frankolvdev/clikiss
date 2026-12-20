-- Stage 3 is an isolated sandbox economy. Production activation is a later stage.
CREATE TABLE wallets (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 environment text NOT NULL DEFAULT 'sandbox' CHECK(environment='sandbox'),
 referral_code uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 debt integer NOT NULL DEFAULT 0 CHECK(debt>=0), frozen boolean NOT NULL DEFAULT false,
 freeze_reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE wallet_movements (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 event_key text NOT NULL UNIQUE, kind text NOT NULL, amount integer NOT NULL,
 description text NOT NULL, reference text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_movements_account ON wallet_movements(user_id,created_at DESC,id);
CREATE TABLE wallet_lots (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 source text NOT NULL CHECK(source IN('purchased','promotional')), original integer NOT NULL CHECK(original>0),
 remaining integer NOT NULL CHECK(remaining>=0 AND remaining<=original),
 event_key text NOT NULL UNIQUE, expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((source='purchased' AND expires_at IS NULL) OR (source='promotional' AND expires_at IS NOT NULL))
);
CREATE INDEX wallet_lots_spend ON wallet_lots(user_id,expires_at,created_at) WHERE remaining>0;
CREATE TABLE wallet_purchases (
 id uuid PRIMARY KEY,user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 request_key uuid NOT NULL,product_id text NOT NULL,cost integer NOT NULL CHECK(cost>0),
 units integer NOT NULL DEFAULT 1,expires_at timestamptz,status text NOT NULL DEFAULT 'active' CHECK(status IN('active','refunded')),
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(user_id,request_key)
);
CREATE TABLE wallet_allocations (
 purchase_id uuid NOT NULL REFERENCES wallet_purchases(id) ON DELETE CASCADE,
 lot_id uuid NOT NULL REFERENCES wallet_lots(id) ON DELETE CASCADE,
 amount integer NOT NULL CHECK(amount>0),PRIMARY KEY(purchase_id,lot_id)
);
CREATE TABLE wallet_entitlements (
 user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 benefit text NOT NULL CHECK(benefit IN('plus','filters','customization','vip','vip-plus')),
 expires_at timestamptz NOT NULL,PRIMARY KEY(user_id,benefit)
);
CREATE TABLE wallet_special_likes (
 id uuid PRIMARY KEY,user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 target_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 purchase_id uuid NOT NULL REFERENCES wallet_purchases(id) ON DELETE CASCADE,
 request_key uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,request_key),UNIQUE(user_id,target_id),CHECK(user_id<>target_id)
);
CREATE TABLE wallet_customization (
 user_id text PRIMARY KEY REFERENCES wallets(user_id) ON DELETE CASCADE,
 theme text NOT NULL CHECK(theme IN('rose','gold','violet','ocean'))
);
CREATE TABLE wallet_referrals (
 invitee_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 referrer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),rewarded_at timestamptz,
 CHECK(invitee_id<>referrer_id)
);
CREATE INDEX wallet_referrals_month ON wallet_referrals(referrer_id,rewarded_at);
CREATE TABLE centenario_orders (
 id uuid PRIMARY KEY,user_id text NOT NULL REFERENCES wallets(user_id) ON DELETE CASCADE,
 environment text NOT NULL DEFAULT 'sandbox' CHECK(environment='sandbox'),
 request_key uuid NOT NULL,package_id text NOT NULL,centenarios integer NOT NULL CHECK(centenarios>0),
 amount_minor integer NOT NULL CHECK(amount_minor>0),currency text NOT NULL CHECK(currency='MXN'),
 paypal_order_id text UNIQUE,capture_id text UNIQUE,state text NOT NULL DEFAULT 'creating'
 CHECK(state IN('creating','created','pending','completed','declined','refunded','reversed')),
 create_request_id uuid NOT NULL UNIQUE,capture_request_id uuid NOT NULL UNIQUE,
 credited_at timestamptz,refunded_units integer NOT NULL DEFAULT 0 CHECK(refunded_units>=0),
 attempts integer NOT NULL DEFAULT 0,next_check_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(user_id,request_key)
);
CREATE INDEX centenario_reconciliation ON centenario_orders(next_check_at) WHERE paypal_order_id IS NOT NULL;
CREATE TABLE centenario_refunds (
 id uuid PRIMARY KEY,order_id uuid NOT NULL REFERENCES centenario_orders(id) ON DELETE CASCADE,
 paypal_refund_id text UNIQUE,request_key uuid NOT NULL UNIQUE,amount_minor integer NOT NULL CHECK(amount_minor>0),
 state text NOT NULL CHECK(state IN('requested','pending','completed','failed')),
 reason text NOT NULL,actor_id text REFERENCES "user"(id) ON DELETE SET NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE centenario_webhooks (
 event_id text PRIMARY KEY,event_type text NOT NULL,resource_id text NOT NULL,
 processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE centenario_disputes (
 dispute_id text PRIMARY KEY,order_id uuid NOT NULL REFERENCES centenario_orders(id) ON DELETE CASCADE,
 status text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION wallet_has_benefit(actor text,requested text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM wallets w JOIN wallet_entitlements e ON e.user_id=w.user_id
 WHERE w.user_id=actor AND NOT w.frozen AND w.debt=0 AND e.expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id WHERE o.user_id=actor AND d.status<>'RESOLVED')
 AND (e.benefit=requested OR requested='filters' AND e.benefit='plus'))
$$;
CREATE FUNCTION wallet_vip(actor text) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN NOT identity_verified_without_exemption(actor)
 OR EXISTS(SELECT 1 FROM profiles WHERE user_id=actor AND (synthetic OR suspended_at IS NOT NULL))
 OR EXISTS(SELECT 1 FROM vip_restrictions WHERE user_id=actor AND active)
 THEN jsonb_build_object('level','none','source','membership')
 WHEN wallet_has_benefit(actor,'vip-plus') THEN jsonb_build_object('level','vip-plus','source','membership')
 WHEN wallet_has_benefit(actor,'vip') THEN jsonb_build_object('level','vip','source','membership')
 ELSE jsonb_build_object('level','none','source','membership') END
$$;
CREATE FUNCTION notify_wallet_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',NEW.user_id)::text);
 RETURN NULL;
END;
$$;
CREATE TRIGGER wallet_movement_updates AFTER INSERT ON wallet_movements FOR EACH ROW EXECUTE FUNCTION notify_wallet_account();
