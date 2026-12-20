-- Account deletion must not erase captured payments or their reconciliation history.
ALTER TABLE commerce_live.wallets ADD COLUMN closed_at timestamptz;
ALTER TABLE commerce_live.wallets DROP CONSTRAINT wallets_user_id_fkey;
ALTER TABLE wallet_special_likes DROP CONSTRAINT wallet_special_likes_target_id_fkey;
ALTER TABLE commerce_live.wallet_special_likes DROP CONSTRAINT wallet_special_likes_target_id_fkey;
CREATE FUNCTION close_deleted_account_wallet() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 UPDATE commerce_live.wallets SET closed_at=now(),frozen=true,freeze_reason='Cuenta eliminada; historial comercial conservado para conciliación y reclamaciones' WHERE user_id=OLD.id;
 RETURN OLD;
END;
$$;
CREATE TRIGGER retain_deleted_account_payments BEFORE DELETE ON "user" FOR EACH ROW EXECUTE FUNCTION close_deleted_account_wallet();
