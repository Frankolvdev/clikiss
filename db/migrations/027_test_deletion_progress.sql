ALTER TABLE test_batches ADD COLUMN deletion_total integer NOT NULL DEFAULT 0 CHECK(deletion_total>=0);
UPDATE test_batches SET deletion_total=GREATEST(created,(SELECT count(*) FROM test_accounts t WHERE t.batch_id=test_batches.id)) WHERE status IN ('deleting','deleted');
CREATE TABLE worker_heartbeats(name text PRIMARY KEY,last_seen timestamptz NOT NULL DEFAULT now());
