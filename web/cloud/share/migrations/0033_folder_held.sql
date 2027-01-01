-- A computer may have more than one folder here, and one of them may be held: it's no longer on the computer's disk, or about to
-- leave it, so its copy may be the only one (web/cloud/hostdrive, web/cloud/store/held.ts). What holds it is an object in the
-- store. These columns are the site's note of that; they are made again from it where they're older, or missing.
ALTER TABLE host_drives ADD COLUMN folder TEXT NOT NULL DEFAULT '';  -- which of its folders, a random id; '': the one it saves all the time
ALTER TABLE host_drives ADD COLUMN held TEXT;           -- the hold's id, or NULL: not held
ALTER TABLE host_drives ADD COLUMN held_state TEXT;     -- 'begun' | 'final'
ALTER TABLE host_drives ADD COLUMN held_n INTEGER;      -- the store's count of changes at this note; stays when a hold has ended
ALTER TABLE host_drives ADD COLUMN held_since INTEGER;  -- seconds
ALTER TABLE host_drives ADD COLUMN held_head TEXT;      -- sha256 of the HEAD that is held, hex
ALTER TABLE host_drives ADD COLUMN held_copied INTEGER; -- seconds: when the second copy said that it has that one, or NULL
ALTER TABLE host_drives ADD COLUMN held_read TEXT;      -- what it read for that: {sum, files, bytes, from, number, word: the signed bytes in base64}, for the computer to compare
ALTER TABLE host_drives ADD COLUMN held_told INTEGER;   -- seconds: when the Worker that writes the second copy's records last took down that it's held
DROP INDEX host_drives_of;
CREATE UNIQUE INDEX host_drives_of ON host_drives(account_id, host, folder) WHERE deleting IS NULL;
CREATE INDEX host_drives_held ON host_drives(held) WHERE held IS NOT NULL;
