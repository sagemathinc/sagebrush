-- The fleet database (FLEET_DB): the lease nonces' floor (#2539 SEC hold). One row: the newest cut any lease batch's
-- sweep has used. A sweep may have deleted any nonce row created before it, so a lease batch reserves its nonce only
-- while the floor is far enough below its own `now` that the row it would duplicate can't have been swept (store.ts
-- ISSUE_SQL.reserve). D1 serializes write batches, so the floor a batch reads is every earlier sweep's: a request that
-- stalled, or a batch queued in D1, writes nothing and is answered 503 unsigned.
-- Applied DEV first, then PROD with its own OK, in the batch with 0009-0014, after a time-travel bookmark is noted; it
-- must be applied before the Worker that reads it is deployed (without the table every lease answers 503).
CREATE TABLE IF NOT EXISTS lease_nonce_floor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cut INTEGER NOT NULL CHECK (cut BETWEEN 0 AND 9007199254740991)
) STRICT;
INSERT OR IGNORE INTO lease_nonce_floor (id, cut) VALUES (1, 0);
