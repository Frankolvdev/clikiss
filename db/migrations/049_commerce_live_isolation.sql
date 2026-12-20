-- Empty production economy. No test credits, orders, rewards or memberships are copied.
CREATE SCHEMA commerce_live;
DO $$
DECLARE tab text; fk record; definition text; func text;
 tables text[]:=ARRAY['wallets','wallet_movements','wallet_lots','wallet_purchases','wallet_allocations','wallet_entitlements',
 'wallet_special_likes','wallet_customization','wallet_referrals','centenario_orders','centenario_refunds','centenario_webhooks','centenario_disputes','visibility_settings','visibility_daily'];
BEGIN
 FOREACH tab IN ARRAY tables LOOP
  EXECUTE format('CREATE TABLE commerce_live.%I (LIKE public.%I INCLUDING ALL)',tab,tab);
 END LOOP;
 FOR fk IN SELECT c.conname,c.conrelid::regclass AS relation,a.relname AS tab,b.relname AS target,c.oid
  FROM pg_constraint c JOIN pg_class a ON a.oid=c.conrelid JOIN pg_class b ON b.oid=c.confrelid
  WHERE c.contype='f' AND a.relnamespace='public'::regnamespace AND a.relname=ANY(tables)
 LOOP
  definition:=pg_get_constraintdef(fk.oid);
  definition:=regexp_replace(definition,'REFERENCES [^ (]+',format('REFERENCES %I.%I',CASE WHEN fk.target=ANY(tables) THEN 'commerce_live' ELSE 'public' END,fk.target));
  EXECUTE format('ALTER TABLE commerce_live.%I ADD CONSTRAINT %I %s',fk.tab,fk.conname,definition);
 END LOOP;
 FOREACH tab IN ARRAY ARRAY['wallets','centenario_orders'] LOOP
  FOR fk IN SELECT conname FROM pg_constraint WHERE conrelid=format('commerce_live.%I',tab)::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%environment%' LOOP
   EXECUTE format('ALTER TABLE commerce_live.%I DROP CONSTRAINT %I',tab,fk.conname);
  END LOOP;
  EXECUTE format('ALTER TABLE commerce_live.%I ALTER COLUMN environment SET DEFAULT ''live''',tab);
  EXECUTE format('ALTER TABLE commerce_live.%I ADD CHECK(environment=''live'')',tab);
 END LOOP;
 -- Bind SQL functions to the selected economy; never rely on a caller's search_path.
 FOREACH func IN ARRAY ARRAY['wallet_has_benefit','wallet_vip','discovery_bonus'] LOOP
  FOR fk IN SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=func LOOP
   definition:=pg_get_functiondef(fk.oid);
   definition:=replace(definition,format('FUNCTION public.%s(',func),format('FUNCTION commerce_live.%s(',func));
   definition:=replace(definition,'AS $function$',E'SET search_path TO commerce_live, public\nAS $function$');
   EXECUTE definition;
   EXECUTE format('ALTER FUNCTION public.%I(%s) SET search_path TO public',func,pg_get_function_identity_arguments(fk.oid));
  END LOOP;
 END LOOP;
END;
$$;
INSERT INTO commerce_live.visibility_settings(id) VALUES(true);
CREATE TRIGGER wallet_movement_updates AFTER INSERT ON commerce_live.wallet_movements FOR EACH ROW EXECUTE FUNCTION public.notify_wallet_account();
CREATE TRIGGER wallet_benefit_updates AFTER INSERT OR UPDATE ON commerce_live.wallet_entitlements FOR EACH ROW EXECUTE FUNCTION public.notify_wallet_account();
CREATE TRIGGER wallet_restriction_updates AFTER UPDATE OF debt,frozen ON commerce_live.wallets FOR EACH ROW EXECUTE FUNCTION public.notify_wallet_account();
CREATE FUNCTION commerce_live.notify_dispute_wallet() RETURNS trigger LANGUAGE plpgsql SET search_path=commerce_live,public AS $$
DECLARE actor text;
BEGIN
 SELECT user_id INTO actor FROM centenario_orders WHERE id=NEW.order_id;
 IF actor IS NOT NULL THEN PERFORM pg_notify('conecta_notifications',json_build_object('type','account','userId',actor)::text); END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER wallet_dispute_updates AFTER INSERT OR UPDATE ON commerce_live.centenario_disputes FOR EACH ROW EXECUTE FUNCTION commerce_live.notify_dispute_wallet();
