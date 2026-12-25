-- The copies of people's hosts' folders (web/cloud/hostdrive): one volume of the store per account and host.  The site
-- keeps which volume it is and the SHA-256 of the host's grant (what lets it ask for short-lived write access); never
-- the grant, a store credential, a key of the volume or a name of the person's.
-- `deleting`: its objects are being removed; the row goes with the last of them.  A deleted account's rows have no
-- account or host any more, only the volume still to be emptied.
-- Additive only: one new table, read by no older code.
CREATE TABLE host_drives (
  volume TEXT PRIMARY KEY,      -- the store's name for it
  account_id TEXT NOT NULL,     -- '' once the account is deleted
  host TEXT NOT NULL,           -- the host's id (its relay id), '' once the account is deleted
  grant_hash TEXT UNIQUE,       -- sha256(grant), hex; NULL: the host may not write
  created INTEGER NOT NULL,     -- seconds
  last_used INTEGER,            -- seconds: when the host last asked for access
  deleting INTEGER              -- seconds, or NULL
);
CREATE UNIQUE INDEX host_drives_of ON host_drives(account_id, host) WHERE deleting IS NULL;
CREATE INDEX host_drives_deleting ON host_drives(deleting) WHERE deleting IS NOT NULL;
