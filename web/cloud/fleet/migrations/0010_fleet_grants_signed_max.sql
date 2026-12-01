-- The fleet database (FLEET_DB): fleet_grants rebuilt so a signed object may be up to SIGNED_MAX = 1,000,000 bytes (the core's
-- canonical.mjs: half of D1's 2,000,000-byte value bound), not 65,536. SQLite can't alter a CHECK, so the table is
-- rebuilt: created anew, every row copied, the counts proven equal, the old one dropped and the new one renamed. Every
-- other column and constraint is exactly as before; the table has no index, trigger or foreign key of its own.
-- (each grant the service accepted, by host and generation)
-- It also gains bytes_len, the grant's stored UTF-8 bytes, so the person's lineage page is cut by bytes in SQL
-- (person.ts lineage) and a read never loads more than its bound plus one grant.
-- One file, one table: applied DEV first, then PROD with its own OK, after a time-travel bookmark is noted.
-- The file runs as one transaction: any failure below (a CHECK, the count proof) changes nothing.

PRAGMA defer_foreign_keys = on;

CREATE TABLE fleet_grants_new (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  host TEXT NOT NULL CHECK (length(CAST(host AS BLOB)) = 26 AND instr(host, char(0)) = 0 AND host NOT GLOB '*[^a-z2-7]*'),
  gen INTEGER NOT NULL CHECK (gen BETWEEN 1 AND 9007199254740991),
  hash TEXT NOT NULL CHECK (length(CAST(hash AS BLOB)) = 43 AND instr(hash, char(0)) = 0 AND hash NOT GLOB '*[^A-Za-z0-9_-]*'),
  bytes TEXT NOT NULL CHECK (length(CAST(bytes AS BLOB)) BETWEEN 1 AND 1000000 AND instr(bytes, char(0)) = 0),
  bytes_len INTEGER GENERATED ALWAYS AS (length(CAST(bytes AS BLOB))) STORED,
  PRIMARY KEY (fleet, host, gen)
) STRICT;

INSERT INTO fleet_grants_new (fleet, host, gen, hash, bytes) SELECT fleet, host, gen, hash, bytes FROM fleet_grants;

-- (the count proof: a row whose CHECK holds only when both tables hold the same number of rows)
CREATE TABLE fleet_migration_count_check (diff INTEGER NOT NULL CHECK (diff = 0)) STRICT;
INSERT INTO fleet_migration_count_check (diff) SELECT (SELECT COUNT(*) FROM fleet_grants) - (SELECT COUNT(*) FROM fleet_grants_new);
DROP TABLE fleet_migration_count_check;

DROP TABLE fleet_grants;
ALTER TABLE fleet_grants_new RENAME TO fleet_grants;

-- (the lineage page's byte cut reads only this index)
CREATE INDEX fleet_grants_by_len ON fleet_grants (fleet, host, gen, bytes_len);

-- (informational: it returns rows and fails nothing; none of these tables has a foreign key)
PRAGMA foreign_key_check;
