ALTER TABLE centenario_refunds ADD COLUMN next_check_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE centenario_refunds ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE commerce_live.centenario_refunds ADD COLUMN next_check_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE commerce_live.centenario_refunds ADD COLUMN attempts integer NOT NULL DEFAULT 0;
CREATE INDEX centenario_refund_retry ON centenario_refunds(next_check_at) WHERE state IN('requested','pending');
CREATE INDEX centenario_refund_retry ON commerce_live.centenario_refunds(next_check_at) WHERE state IN('requested','pending');
CREATE TABLE commerce_launch_checks (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),webhook_verified_at timestamptz,
 provider_approval_reference text,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce_live.commerce_launch_checks (LIKE public.commerce_launch_checks INCLUDING ALL);
INSERT INTO commerce_launch_checks(id) VALUES(true);
INSERT INTO commerce_live.commerce_launch_checks(id) VALUES(true);
