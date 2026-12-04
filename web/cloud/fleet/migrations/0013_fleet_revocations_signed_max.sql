-- The fleet database (FLEET_DB): fleet_revocations rebuilt so a signed object may be up to SIGNED_MAX = 1,000,000 bytes (the core's
-- canonical.mjs: half of D1's 2,000,000-byte value bound), not 65,536. SQLite can't alter a CHECK, so the table is
-- rebuilt: created anew, every row copied, the counts proven equal, the old one dropped and the new one renamed. Every
-- other column and constraint is exactly as before; the table has no index, trigger or foreign key of its own.
-- (every revocation ever applied, its exact signed text in bytes)
-- One file, one table: applied DEV first, then PROD with its own OK, after a time-travel bookmark is noted.
-- The file runs as one transaction: any failure below (a CHECK, the count proof) changes nothing.

PRAGMA defer_foreign_keys = on;

CREATE TABLE fleet_revocations_new (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  kind TEXT NOT NULL CHECK (kind IN ('host', 'agent')),
  id TEXT NOT NULL CHECK (length(CAST(id AS BLOB)) = 26 AND instr(id, char(0)) = 0 AND id NOT GLOB '*[^a-z2-7]*'),
  bytes TEXT NOT NULL CHECK (length(CAST(bytes AS BLOB)) BETWEEN 1 AND 1000000 AND instr(bytes, char(0)) = 0),
  PRIMARY KEY (fleet, kind, id)
) STRICT;

INSERT INTO fleet_revocations_new (fleet, kind, id, bytes) SELECT fleet, kind, id, bytes FROM fleet_revocations;

-- (the count proof: a row whose CHECK holds only when both tables hold the same number of rows)
CREATE TABLE fleet_migration_count_check (diff INTEGER NOT NULL CHECK (diff = 0)) STRICT;
INSERT INTO fleet_migration_count_check (diff) SELECT (SELECT COUNT(*) FROM fleet_revocations) - (SELECT COUNT(*) FROM fleet_revocations_new);
DROP TABLE fleet_migration_count_check;

DROP TABLE fleet_revocations;
ALTER TABLE fleet_revocations_new RENAME TO fleet_revocations;

-- (informational: it returns rows and fails nothing; none of these tables has a foreign key)
PRAGMA foreign_key_check;
