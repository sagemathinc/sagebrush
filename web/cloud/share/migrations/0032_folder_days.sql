-- A saved folder's deletion waits (web/cloud/hostdrive): the person's press, and the day it goes. Until then "Keep it" takes
-- the press back; `deleting` begins only after it, and is never taken back.
-- `press`: whose press it is, as signed: {at, signer, sig}; NULL for an account without a key chain.
-- `put_back`: the life of the site's database at the press (siteLife). In another life now, the database was set back to an earlier time
-- since, and the press counts for nothing until it's made anew; nor does a deletion that had begun go on.
ALTER TABLE host_drives ADD COLUMN asked INTEGER;    -- seconds, or NULL
ALTER TABLE host_drives ADD COLUMN goes INTEGER;     -- seconds, or NULL
ALTER TABLE host_drives ADD COLUMN press TEXT;
ALTER TABLE host_drives ADD COLUMN put_back TEXT;
-- After the database was set back, a copy it still lists may have lost files: its deletion had begun since. The first object to go is
-- always HEAD, so that one's place tells. `seen`: the life in which it was looked at; `doubt`: when it was found missing (seconds):
-- the copy may not be whole, until one of the account's devices has read it whole.
ALTER TABLE host_drives ADD COLUMN seen TEXT;
ALTER TABLE host_drives ADD COLUMN doubt INTEGER;
-- (a deletion that had begun before this: of the site's first life. After the database was ever set back it stands still)
UPDATE host_drives SET put_back = '1' WHERE deleting IS NOT NULL;
CREATE INDEX host_drives_goes ON host_drives(goes) WHERE goes IS NOT NULL;
-- Every volume that is gone, for good: written after its last object was seen to be gone, in one step with the end of its row,
-- for a press, and for an account that was deleted. A second copy lets go of a volume by this alone.
CREATE TABLE host_drives_gone (
  volume TEXT PRIMARY KEY,
  asked INTEGER,             -- seconds: the press, or NULL (an account deleted, a place never used)
  gone INTEGER NOT NULL,     -- seconds
  press TEXT                 -- as above
);
