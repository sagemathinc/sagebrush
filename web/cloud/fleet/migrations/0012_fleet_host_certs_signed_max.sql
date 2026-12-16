-- The fleet database (FLEET_DB): fleet_host_certs rebuilt so a signed object may be up to SIGNED_MAX = 1,000,000 bytes (the core's
-- canonical.mjs: half of D1's 2,000,000-byte value bound), not 65,536. SQLite can't alter a CHECK, so the table is
-- rebuilt: created anew, every row copied, the counts proven equal, the old one dropped and the new one renamed. Every
-- other column and constraint is exactly as before; the table has no index, trigger or foreign key of its own.
-- (each host's pairing certificate, its exact signed text in bytes)
-- One file, one table: applied DEV first, then PROD with its own OK, after a time-travel bookmark is noted.
-- The file runs as one transaction: any failure below (a CHECK, the count proof) changes nothing.

PRAGMA defer_foreign_keys = on;

CREATE TABLE fleet_host_certs_new (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  cert TEXT NOT NULL CHECK (length(CAST(cert AS BLOB)) = 43 AND instr(cert, char(0)) = 0 AND cert NOT GLOB '*[^A-Za-z0-9_-]*'),
  bytes TEXT NOT NULL CHECK (length(CAST(bytes AS BLOB)) BETWEEN 1 AND 1000000 AND instr(bytes, char(0)) = 0),
  PRIMARY KEY (fleet, host)
) STRICT;

INSERT INTO fleet_host_certs_new (fleet, host, cert, bytes) SELECT fleet, host, cert, bytes FROM fleet_host_certs;

-- (the count proof: a row whose CHECK holds only when both tables hold the same number of rows)
CREATE TABLE fleet_migration_count_check (diff INTEGER NOT NULL CHECK (diff = 0)) STRICT;
INSERT INTO fleet_migration_count_check (diff) SELECT (SELECT COUNT(*) FROM fleet_host_certs) - (SELECT COUNT(*) FROM fleet_host_certs_new);
DROP TABLE fleet_migration_count_check;

DROP TABLE fleet_host_certs;
ALTER TABLE fleet_host_certs_new RENAME TO fleet_host_certs;

-- (informational: it returns rows and fails nothing; none of these tables has a foreign key)
PRAGMA foreign_key_check;
