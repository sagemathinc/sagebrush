-- The fleet database (FLEET_DB): an index on lease_nonces (created_ms), so the lease batch's sweep (store.ts
-- ISSUE_SQL.sweep) finds the oldest expired nonce rows without a scan. Before it, no lease nonce was ever deleted.
-- (The sweep's first run drains any backlog by up to LEASE_NONCE_SWEEP - 1 rows per decision.)
-- Applied DEV first, then PROD with its own OK, in the batch with 0009-0013, after a time-travel bookmark is noted.
CREATE INDEX IF NOT EXISTS lease_nonces_by_created ON lease_nonces (created_ms);
