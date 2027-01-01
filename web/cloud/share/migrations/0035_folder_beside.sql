-- A computer's folder may get a new copy while the one before is still to be deleted (web/cloud/hostdrive).
-- `aside`: when that one made room for it (seconds): it is read, kept and deleted by that number, and never saved to again. NULL: the
-- one that the folder is saved to. `kept`: when "Keep it" last took a deletion back (seconds), to be said to whoever had asked for it.
ALTER TABLE host_drives ADD COLUMN aside INTEGER;
ALTER TABLE host_drives ADD COLUMN kept INTEGER;
DROP INDEX host_drives_of;
CREATE UNIQUE INDEX host_drives_of ON host_drives(account_id, host, folder, COALESCE(aside, 0)) WHERE deleting IS NULL;
