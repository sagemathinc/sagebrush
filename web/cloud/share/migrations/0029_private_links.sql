-- Private links (design/e2e-encryption.md §5): what kind of share a collection is, decided as it's made and never changed.
--   'public'   its files, title and author as they are: anybody with the link can read them, and so can the server
--   'private'  sealed in the browser that made it; the key is in the link, after the #, and never comes here.  Its title is ''
-- Additive only: every collection from before is public, and older code, which doesn't name the column, makes public ones.
ALTER TABLE collections ADD COLUMN kind TEXT NOT NULL DEFAULT 'public' CHECK (kind IN ('public', 'private'));
