CREATE TABLE paypal_sandbox_orders (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 request_key uuid NOT NULL, package_id text NOT NULL,
 centenarios integer NOT NULL CHECK(centenarios>0),amount_minor integer NOT NULL CHECK(amount_minor>0),
 currency text NOT NULL CHECK(currency='MXN'),environment text NOT NULL DEFAULT 'sandbox' CHECK(environment='sandbox'),
 paypal_order_id text UNIQUE,capture_id text UNIQUE,
 state text NOT NULL DEFAULT 'creating' CHECK(state IN ('creating','created','pending','completed','declined','failed')),
 create_request_id uuid NOT NULL UNIQUE,capture_request_id uuid NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,request_key)
);
CREATE INDEX paypal_sandbox_orders_user ON paypal_sandbox_orders(user_id,created_at DESC);
