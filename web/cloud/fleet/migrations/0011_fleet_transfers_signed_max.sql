-- The fleet database (FLEET_DB): fleet_transfers rebuilt so a signed object may be up to SIGNED_MAX = 1,000,000 bytes (the core's
-- canonical.mjs: half of D1's 2,000,000-byte value bound), not 65,536. SQLite can't alter a CHECK, so the table is
-- rebuilt: created anew, every row copied, the counts proven equal, the old one dropped and the new one renamed. Every
-- other column and constraint is exactly as before; the table has no index, trigger or foreign key of its own.
-- (each applied transfer, kept for the fleet's life)
-- One file, one table: applied DEV first, then PROD with its own OK, after a time-travel bookmark is noted.
-- The file runs as one transaction: any failure below (a CHECK, the count proof) changes nothing.

PRAGMA defer_foreign_keys = on;

CREATE TABLE fleet_transfers_new (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  nonce TEXT NOT NULL CHECK (length(CAST(nonce AS BLOB)) = 22 AND instr(nonce, char(0)) = 0 AND nonce NOT GLOB '*[^A-Za-z0-9_-]*'),
  agent TEXT NOT NULL CHECK (length(CAST(agent AS BLOB)) = 26 AND instr(agent, char(0)) = 0 AND agent NOT GLOB '*[^a-z2-7]*'),
  from_host TEXT NOT NULL CHECK (length(CAST(from_host AS BLOB)) = 26 AND instr(from_host, char(0)) = 0 AND from_host NOT GLOB '*[^a-z2-7]*'),
  from_gen INTEGER NOT NULL CHECK (from_gen BETWEEN 1 AND 9007199254740991),
  to_host TEXT NOT NULL CHECK (length(CAST(to_host AS BLOB)) = 26 AND instr(to_host, char(0)) = 0 AND to_host NOT GLOB '*[^a-z2-7]*'),
  gen INTEGER NOT NULL CHECK (gen BETWEEN 1 AND 9007199254740991),
  transfer TEXT NOT NULL CHECK (length(CAST(transfer AS BLOB)) = 43 AND instr(transfer, char(0)) = 0 AND transfer NOT GLOB '*[^A-Za-z0-9_-]*'),
  receipt TEXT NOT NULL CHECK (length(CAST(receipt AS BLOB)) BETWEEN 1 AND 1000000 AND instr(receipt, char(0)) = 0),
  applied_ms INTEGER NOT NULL CHECK (applied_ms BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (fleet, nonce),
  UNIQUE (fleet, transfer)
) STRICT;

INSERT INTO fleet_transfers_new (fleet, nonce, agent, from_host, from_gen, to_host, gen, transfer, receipt, applied_ms) SELECT fleet, nonce, agent, from_host, from_gen, to_host, gen, transfer, receipt, applied_ms FROM fleet_transfers;

-- (the count proof: a row whose CHECK holds only when both tables hold the same number of rows)
CREATE TABLE fleet_migration_count_check (diff INTEGER NOT NULL CHECK (diff = 0)) STRICT;
INSERT INTO fleet_migration_count_check (diff) SELECT (SELECT COUNT(*) FROM fleet_transfers) - (SELECT COUNT(*) FROM fleet_transfers_new);
DROP TABLE fleet_migration_count_check;

DROP TABLE fleet_transfers;
ALTER TABLE fleet_transfers_new RENAME TO fleet_transfers;

-- (informational: it returns rows and fails nothing; none of these tables has a foreign key)
PRAGMA foreign_key_check;
