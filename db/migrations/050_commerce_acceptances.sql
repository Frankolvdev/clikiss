CREATE TABLE commerce_acceptances (
 user_id text PRIMARY KEY REFERENCES wallets(user_id) ON DELETE CASCADE,
 version text NOT NULL,accepted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce_live.commerce_acceptances (
 user_id text PRIMARY KEY REFERENCES commerce_live.wallets(user_id) ON DELETE CASCADE,
 version text NOT NULL,accepted_at timestamptz NOT NULL DEFAULT now()
);
