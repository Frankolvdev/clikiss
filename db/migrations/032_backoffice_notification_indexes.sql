-- Keep account/event deletion proportional to the affected rows.
CREATE INDEX backoffice_notifications_actor ON backoffice_notifications(actor_id);
CREATE INDEX backoffice_notification_reads_event ON backoffice_notification_reads(notification_id);
