-- A host's own revocation (POST /api/fleet/v1/host/revoke; core host-revoke-service.mjs): the receipt of the first
-- self-revoke request a host's pairing made, so the person's host list can show why a host went away. One row a host
-- (a host id's keys never change: writers.ts pairHost never rebinds an id), kept with the key that signed and the
-- request's generation. fleet_hosts.revoked is the revocation itself; this row only records that the host asked.
CREATE TABLE fleet_host_self_revocations (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  sign_key TEXT NOT NULL CHECK (length(CAST(sign_key AS BLOB)) = 43 AND instr(sign_key, char(0)) = 0 AND sign_key NOT GLOB '*[^A-Za-z0-9_-]*'),
  gen INTEGER NOT NULL CHECK (gen >= 1),
  at_ms INTEGER NOT NULL CHECK (at_ms >= 0),
  PRIMARY KEY (fleet, host)
) STRICT;
