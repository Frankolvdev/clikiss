ALTER TABLE wallet_entitlements ADD COLUMN expiry_notified_at timestamptz;
CREATE INDEX wallet_entitlement_expiry ON wallet_entitlements(expires_at) WHERE expiry_notified_at IS NULL;
CREATE TRIGGER wallet_benefit_updates AFTER INSERT OR UPDATE ON wallet_entitlements FOR EACH ROW EXECUTE FUNCTION notify_wallet_account();
CREATE TRIGGER wallet_restriction_updates AFTER UPDATE OF debt,frozen ON wallets FOR EACH ROW EXECUTE FUNCTION notify_wallet_account();
CREATE FUNCTION notify_dispute_wallet() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text;
BEGIN
 SELECT user_id INTO actor FROM centenario_orders WHERE id=NEW.order_id;
 IF actor IS NOT NULL THEN PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',actor)::text); END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER wallet_dispute_updates AFTER INSERT OR UPDATE ON centenario_disputes FOR EACH ROW EXECUTE FUNCTION notify_dispute_wallet();
