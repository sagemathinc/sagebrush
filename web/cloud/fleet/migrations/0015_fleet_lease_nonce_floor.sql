-- The fleet database (FLEET_DB): the lease nonces' floor (#2539 SEC hold). One row: the newest cut any lease batch's
-- sweep has used. A sweep may have deleted any nonce row created before it, so a lease batch reserves its nonce only
-- while the floor is far enough below its own `now` that the row it would duplicate can't have been swept (store.ts
-- ISSUE_SQL.reserve). D1 serializes write batches, so the floor a batch reads is every earlier sweep's: a request that
-- stalled, or a batch queued in D1, writes nothing and is answered 503 unsigned.
-- Old Workers (#2688 SEC hold): a reserve may write a nonce row only if it carries v = 2, which only the floor-gated
-- reserve writes (store.ts). The trigger below refuses every other insert, so a Worker from before this file can never
-- recreate a swept nonce: not a version still serving during a deploy, not a request in flight, not a rollback. Its
-- lease batches fail whole (503, nothing signed) from the moment this file is applied.
-- DEPLOY: apply this file, then deploy the Worker that writes v = 2 within a few minutes: until then every lease
-- renewal answers 503, and hosts keep running only on leases already held (10 minutes, renewed every 2). Never roll
-- the Worker back past this file: roll forward.
-- Applied DEV first, then PROD with its own OK, in the batch with 0009-0014, after a time-travel bookmark is noted.
CREATE TABLE IF NOT EXISTS lease_nonce_floor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cut INTEGER NOT NULL CHECK (cut BETWEEN 0 AND 9007199254740991)
) STRICT;
INSERT OR IGNORE INTO lease_nonce_floor (id, cut) VALUES (1, 0);

ALTER TABLE lease_nonces ADD COLUMN v INTEGER;
CREATE TRIGGER IF NOT EXISTS lease_nonces_floor_gated BEFORE INSERT ON lease_nonces
WHEN NEW.v IS NOT 2
BEGIN
  SELECT RAISE(ABORT, 'lease_nonces: only the floor-gated reserve (v = 2) may insert');
END;
