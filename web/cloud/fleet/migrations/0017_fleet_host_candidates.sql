-- The fleet database (FLEET_DB): each host's newest signed candidate list (sb.host-candidates.v1; fleet reachability r2.2
-- §9 #2), kept by the core's candidate routes (candidates-service.mjs). STRICT, NOT NULL and CHECKed as the other
-- tables (byte-exact and NUL-free); the key includes the fleet. 0016 is left unused: it was a paused relay draft's
-- number, never applied anywhere, and the relay is gone (r2.2).
-- One file, one table: applied DEV first, then PROD with its own OK.

-- (the newest list a host published under its certificate `cert` (sha256b64 of the certificate's signed bytes), its exact
-- signed text; replaced in one statement by a higher rev under the same certificate, or by any list under another one)
CREATE TABLE fleet_host_candidates (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  cert TEXT NOT NULL CHECK (length(CAST(cert AS BLOB)) = 43 AND instr(cert, char(0)) = 0 AND cert NOT GLOB '*[^A-Za-z0-9_-]*'),
  rev INTEGER NOT NULL CHECK (rev BETWEEN 1 AND 9007199254740991),
  bytes TEXT NOT NULL CHECK (length(CAST(bytes AS BLOB)) BETWEEN 1 AND 393216 AND instr(bytes, char(0)) = 0),
  not_after_ms INTEGER NOT NULL CHECK (not_after_ms BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (fleet, host)
) STRICT;
