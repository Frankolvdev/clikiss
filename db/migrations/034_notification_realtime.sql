-- Transactional invalidations only: never broadcast notification text or identity evidence.
CREATE FUNCTION notify_account_inbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('conecta_notifications',json_build_object('type','notification','userId',NEW.user_id)::text);
 RETURN NULL;
END;
$$;
CREATE TRIGGER account_inbox_realtime AFTER INSERT OR UPDATE OF read_at ON account_notifications FOR EACH ROW EXECUTE FUNCTION notify_account_inbox();
CREATE FUNCTION notify_backoffice_inbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.actor_id IS NULL OR NOT is_seed_account(NEW.actor_id) THEN
  PERFORM pg_notify('conecta_notifications',json_build_object('type','admin-notification','kind',NEW.kind)::text);
 END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER backoffice_inbox_realtime AFTER INSERT ON backoffice_notifications FOR EACH ROW EXECUTE FUNCTION notify_backoffice_inbox();
CREATE FUNCTION notify_backoffice_inbox_read() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('conecta_notifications',json_build_object('type','admin-notification-read','userId',NEW.user_id)::text);
 RETURN NULL;
END;
$$;
CREATE TRIGGER backoffice_inbox_read_realtime AFTER INSERT ON backoffice_notification_reads FOR EACH ROW EXECUTE FUNCTION notify_backoffice_inbox_read();
