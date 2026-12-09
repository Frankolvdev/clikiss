CREATE TABLE account_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 event_key text NOT NULL UNIQUE,kind text NOT NULL,title varchar(150) NOT NULL,body text NOT NULL,link text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz
);
CREATE INDEX account_notifications_inbox ON account_notifications(user_id,created_at DESC,id DESC);
CREATE INDEX account_notifications_unread ON account_notifications(user_id) WHERE read_at IS NULL;
CREATE TABLE notification_mail_queue (
 notification_id uuid PRIMARY KEY REFERENCES account_notifications(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','sent','skipped','failed')),
 attempts integer NOT NULL DEFAULT 0,next_attempt_at timestamptz NOT NULL DEFAULT now(),locked_at timestamptz,sent_at timestamptz,last_error text
);
CREATE INDEX notification_mail_pending ON notification_mail_queue(next_attempt_at) WHERE status IN ('pending','processing');
