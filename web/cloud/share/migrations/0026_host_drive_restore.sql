-- A host's copy put back on a host (web/cloud/hostdrive): the SHA-256 of a grant that lets it be read, by the host the
-- person gives it to, and when that ends.  Never the grant.  Additive only: read by no older code.
ALTER TABLE host_drives ADD COLUMN restore_hash TEXT;      -- sha256(grant), hex; NULL: none
ALTER TABLE host_drives ADD COLUMN restore_until INTEGER;  -- seconds
CREATE UNIQUE INDEX host_drives_restore ON host_drives(restore_hash) WHERE restore_hash IS NOT NULL;
