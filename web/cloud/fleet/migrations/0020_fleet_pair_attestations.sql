-- The pairing attestations an approve was given (P1', Open in Sagebrush on a GPU machine; pairing.ts approve,
-- attestation.ts): one row per attested approve, written in the pairing's own batch (writers.ts pairHost), so it
-- exists exactly when the host was paired under it. The row is both the attestation's single use (jti, its primary
-- key: a repeat is refused) and the host's G3 record (the GPU machine and incarnation control attested, mch and inc).
-- A host is paired once (an id is never rebound), so a host has at most one row; rows are bounded by the fleet's host
-- rows (writers.ts HOST_ROWS_MAX).
CREATE TABLE fleet_pair_attestations (
  jti TEXT NOT NULL PRIMARY KEY CHECK (length(CAST(jti AS BLOB)) = 22 AND instr(jti, char(0)) = 0 AND jti NOT GLOB '*[^A-Za-z0-9_-]*'),
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL UNIQUE CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  kid TEXT NOT NULL CHECK (length(CAST(kid AS BLOB)) BETWEEN 1 AND 64 AND instr(kid, char(0)) = 0 AND kid NOT GLOB '*[^A-Za-z0-9_-]*'),
  mch TEXT NOT NULL CHECK (length(CAST(mch AS BLOB)) BETWEEN 1 AND 128 AND instr(mch, char(0)) = 0 AND mch NOT GLOB '*[^!-~]*'),
  inc TEXT NOT NULL CHECK (length(CAST(inc AS BLOB)) BETWEEN 1 AND 64 AND instr(inc, char(0)) = 0 AND inc NOT GLOB '*[^!-~]*'),
  exp_s INTEGER NOT NULL CHECK (exp_s >= 0),
  at_ms INTEGER NOT NULL CHECK (at_ms >= 0)
) STRICT;
