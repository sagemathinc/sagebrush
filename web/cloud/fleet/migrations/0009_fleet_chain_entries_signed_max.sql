-- The fleet database (FLEET_DB): fleet_chain_entries rebuilt with its entries bounded by their own type's maximum,
-- CHAIN_ENTRY_MAX = 9,000 bytes (the core's chain-service.mjs: an sb.device-chain.v1 envelope at its schema maximum),
-- so a chain page's bound holds by construction even against a store bug. The core's SIGNED_MAX, 1,000,000, bounds a
-- signed object of any type; a chain entry is far under it. SQLite can't alter a CHECK, so the table is
-- rebuilt: created anew, every row copied, the counts proven equal, the old one dropped and the new one renamed. Every
-- other column and constraint is exactly as before; the table has no index, trigger or foreign key of its own.
-- (a fleet's device chain, entry by entry)
-- It also gains bytes_len, the entry's stored UTF-8 bytes, computed by SQLite on every write: a chain page is cut by
-- bytes with a window sum over it, so a read loads only the entries it serves (store.ts chainPage).
-- One file, one table: applied DEV first, then PROD with its own OK, after a time-travel bookmark is noted.
-- The file runs as one transaction: any failure below (a CHECK, the count proof) changes nothing.

PRAGMA defer_foreign_keys = on;

CREATE TABLE fleet_chain_entries_new (
  fleet TEXT NOT NULL CHECK (length(CAST(fleet AS BLOB)) = 26 AND instr(fleet, char(0)) = 0 AND fleet NOT GLOB '*[^a-z2-7]*'),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 0 AND 9007199254740991),
  bytes TEXT NOT NULL CHECK (length(CAST(bytes AS BLOB)) BETWEEN 1 AND 9000 AND instr(bytes, char(0)) = 0),
  bytes_len INTEGER GENERATED ALWAYS AS (length(CAST(bytes AS BLOB))) STORED,
  PRIMARY KEY (fleet, seq)
) STRICT;

INSERT INTO fleet_chain_entries_new (fleet, seq, bytes) SELECT fleet, seq, bytes FROM fleet_chain_entries;

-- (the count proof: a row whose CHECK holds only when both tables hold the same number of rows)
CREATE TABLE fleet_migration_count_check (diff INTEGER NOT NULL CHECK (diff = 0)) STRICT;
INSERT INTO fleet_migration_count_check (diff) SELECT (SELECT COUNT(*) FROM fleet_chain_entries) - (SELECT COUNT(*) FROM fleet_chain_entries_new);
DROP TABLE fleet_migration_count_check;

DROP TABLE fleet_chain_entries;
ALTER TABLE fleet_chain_entries_new RENAME TO fleet_chain_entries;

-- (the page's byte cut reads only this index: fleet, seq and each entry's bytes, never the entries themselves)
CREATE INDEX fleet_chain_entries_by_len ON fleet_chain_entries (fleet, seq, bytes_len);

-- (informational: it returns rows and fails nothing; none of these tables has a foreign key)
PRAGMA foreign_key_check;
