-- The gpu-course liveness expiry (Open in Sagebrush, W3's backstop): a host the service marked gpu-course at its approval
-- holds a row here, and only such a host (a personal machine has none, and keeps today's behaviour). seen_ms is the
-- time of its last host-signed request whose nonce was newly spent (store.ts spendRequestNonce), starting at the
-- approval. A row unseen for more than 24 h is expired by the sweep (store.ts expireQuietHosts), which revokes the
-- host in the same batch: fleet_hosts.revoked stays the revocation itself, and expired_ms records why and when.
CREATE TABLE fleet_host_liveness (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL PRIMARY KEY CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  kind TEXT NOT NULL CHECK (kind = 'gpu-course'),
  seen_ms INTEGER NOT NULL CHECK (seen_ms >= 0),
  expired_ms INTEGER CHECK (expired_ms IS NULL OR expired_ms >= 0)
) STRICT;
-- (the sweep's check on every fleet request, kind = 'gpu-course' AND expired_ms IS NULL AND seen_ms < cut: a search of
--  this index alone, never a scan of the table; test-fleet-liveness.mjs pins the plan)
CREATE INDEX fleet_host_liveness_due ON fleet_host_liveness (kind, seen_ms) WHERE expired_ms IS NULL;
