-- One durable event, independent read receipts for each staff member.
CREATE TABLE backoffice_notification_types (
 kind text PRIMARY KEY,title text NOT NULL,body text NOT NULL,section text NOT NULL,
 roles text[] NOT NULL
);
INSERT INTO backoffice_notification_types VALUES
 ('user.registered','Nuevo registro','Se ha creado una cuenta en Clikiss.','users',ARRAY['superadmin','admin','moderator','support']),
 ('identity.started','Verificación iniciada','Un usuario ha iniciado su formulario de identidad.','identity-review',ARRAY['superadmin','admin','moderator']),
 ('identity.submitted','Identidad pendiente de revisión','Se ha enviado un formulario de identidad completo.','identity-review',ARRAY['superadmin','admin','moderator']),
 ('media.pending','Archivo pendiente de revisión','Hay una imagen o un video listo para moderar.','media-review',ARRAY['superadmin','admin','moderator']),
 ('text.pending','Texto pendiente de revisión','Hay un comentario o una reseña que requiere moderación.','text-review',ARRAY['superadmin','admin','moderator']),
 ('report.created','Nuevo reporte','Un usuario ha enviado un reporte.','reports',ARRAY['superadmin','admin','moderator','support']);
CREATE TABLE backoffice_notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL REFERENCES backoffice_notification_types(kind),
 actor_id text REFERENCES "user"(id) ON DELETE CASCADE,
 entity_id text NOT NULL,event_key text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backoffice_notifications_kind_id ON backoffice_notifications(kind,id DESC);
CREATE TABLE backoffice_notification_reads (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 notification_id bigint NOT NULL REFERENCES backoffice_notifications(id) ON DELETE CASCADE,
 read_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,notification_id)
);
CREATE FUNCTION emit_backoffice_notification(event_kind text,actor text,entity text,deduplication_key text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO backoffice_notifications(kind,actor_id,entity_id,event_key)
 VALUES(event_kind,actor,entity,deduplication_key) ON CONFLICT(event_key) DO NOTHING;
$$;
CREATE FUNCTION capture_backoffice_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_row jsonb:=to_jsonb(NEW); previous_row jsonb; actor text; kind text; revision text;
BEGIN
 IF TG_OP='UPDATE' THEN previous_row:=to_jsonb(OLD); END IF;
 IF TG_TABLE_NAME='user' THEN actor:=NEW.id;kind:='user.registered';
 ELSIF TG_TABLE_NAME='identity_submissions' THEN
  actor:=NEW.user_id;
  IF TG_OP='INSERT' AND NEW.status='draft' THEN kind:='identity.started';
  ELSIF NEW.status='pending' AND previous_row->>'status' IS DISTINCT FROM 'pending' THEN kind:='identity.submitted';END IF;
 ELSIF TG_TABLE_NAME='media_assets' THEN
  actor:=NEW.owner_id;
  IF NEW.status='ready' AND NEW.review_state='pending' AND (TG_OP='INSERT' OR previous_row->>'status' IS DISTINCT FROM 'ready' OR previous_row->>'review_state' IS DISTINCT FROM 'pending' OR previous_row->>'review_revision' IS DISTINCT FROM current_row->>'review_revision') THEN kind:='media.pending';END IF;
 ELSIF TG_TABLE_NAME IN ('comments','reviews') THEN
  actor:=current_row->>'author_id';
  IF TG_TABLE_NAME='reviews' THEN SELECT recipient_id INTO actor FROM review_invitations WHERE id=NEW.invitation_id; END IF;
  IF NEW.moderation_state='pending' AND (TG_OP='INSERT' OR previous_row->>'moderation_state' IS DISTINCT FROM 'pending' OR previous_row->>'moderation_revision' IS DISTINCT FROM current_row->>'moderation_revision') THEN kind:='text.pending';END IF;
 ELSIF TG_TABLE_NAME='reports' THEN actor:=NEW.reporter_id;kind:='report.created';
 END IF;
 IF kind IS NOT NULL THEN
  revision:=COALESCE(current_row->>'review_revision',current_row->>'moderation_revision',current_row->>'revision','0');
  PERFORM emit_backoffice_notification(kind,actor,current_row->>'id',TG_TABLE_NAME||':'||(current_row->>'id')||':'||kind||':'||revision);
 END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER backoffice_user_registered AFTER INSERT ON "user" FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
CREATE TRIGGER backoffice_identity_changed AFTER INSERT OR UPDATE ON identity_submissions FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
CREATE TRIGGER backoffice_media_changed AFTER INSERT OR UPDATE ON media_assets FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
CREATE TRIGGER backoffice_comment_changed AFTER INSERT OR UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
CREATE TRIGGER backoffice_review_changed AFTER INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
CREATE TRIGGER backoffice_report_created AFTER INSERT ON reports FOR EACH ROW EXECUTE FUNCTION capture_backoffice_notification();
-- Surface work already waiting, without flooding the panel with old registrations.
SELECT emit_backoffice_notification('identity.submitted',user_id,id::text,'identity_submissions:'||id||':identity.submitted:'||revision) FROM identity_submissions WHERE status='pending';
SELECT emit_backoffice_notification('media.pending',owner_id,id::text,'media_assets:'||id||':media.pending:'||review_revision) FROM media_assets WHERE status='ready' AND review_state='pending';
SELECT emit_backoffice_notification('text.pending',author_id,id::text,'comments:'||id||':text.pending:'||moderation_revision) FROM comments WHERE moderation_state='pending';
SELECT emit_backoffice_notification('text.pending',i.recipient_id,r.id::text,'reviews:'||r.id||':text.pending:'||r.moderation_revision) FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id WHERE r.moderation_state='pending';
