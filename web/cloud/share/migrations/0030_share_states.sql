-- What may be shown of a share (web/cloud/share/shown.ts, the one place that reads these).
-- A version's own state, since every version has its own address, and its files have theirs:
--   'waiting'  only its author sees it, until it has been looked at
--   'shown'    whoever has the link
--   'refused'  only its author, with why
-- A private link's versions don't depend on it.  A version written without a state waits, so that forgetting one shows
-- nothing; every version from before is shown.  'waiting' holds a version back only while approval is on (meta
-- share_approval 'on', no row: off), so what an older server writes between this migration and the next deploy is shown.
-- Additive.  Required before the site and the files host that read it are deployed.
ALTER TABLE versions ADD COLUMN state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'shown', 'refused'));
ALTER TABLE versions ADD COLUMN state_at INTEGER;   -- when it was decided; null: never looked at
ALTER TABLE versions ADD COLUMN state_why TEXT;     -- refused: why, for its author
UPDATE versions SET state = 'shown';
CREATE INDEX versions_waiting ON versions(created) WHERE state = 'waiting';
-- A whole share taken down, of either kind: shown to nobody until it is undone.  Nothing is deleted.
ALTER TABLE collections ADD COLUMN taken_at INTEGER;
ALTER TABLE collections ADD COLUMN taken_why TEXT;  -- for its author
-- (whether anything is held back from readers, which a deploy asks first: shown.ts HELD)
CREATE INDEX versions_refused ON versions(created) WHERE state = 'refused';
CREATE INDEX collections_taken ON collections(taken_at) WHERE taken_at IS NOT NULL;
