-- Classes (sagebrush#4142; the pilot class plan r1; William, Dec 5 2026): a course is a grant (0019) with seats, plus
-- the three tables below.  The grant row holds what it always does (seats, the window, its holder, the note that is the
-- course's name) and is edited only by its revocation; what a class adds lives here.  A student is an exact,
-- lowercased address on the class's list, matched against an account's WorkOS-verified, fresh address (identities.email,
-- as the interim sync plan matches SYNC_EMAILS), never by domain or pattern.  Additive only.  The purge (server.ts
-- grantsPurge) and the scheduled retention sweep write these tables in every auth mode, so this must be applied before
-- this server is deployed in any mode.
--
-- Every number is a whole one, CHECKed by its stored type (typeof), as in 0019.

-- One row per class grant: its term's end (seconds; the grant's valid_until is it plus 30 days, written by the route
-- in the batch that makes both), and the storage each listed student gets (bytes; 1 GiB unless set; only ever raised).
CREATE TABLE grant_classes (
  grant_id TEXT PRIMARY KEY REFERENCES grants(id),
  term_ends_at INTEGER NOT NULL CHECK (typeof(term_ends_at) = 'integer' AND term_ends_at >= 0),
  storage_bytes INTEGER NOT NULL DEFAULT 1073741824 CHECK (typeof(storage_bytes) = 'integer' AND storage_bytes >= 0 AND storage_bytes <= 1099511627776),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer')
);

-- A class's students: one row per address added, never edited but by its removal (or the purge and retention, which
-- replace the address with 'removed').  added_edit and removed_edit name the edit (a random id per request) that added
-- and removed the row, so an edit's event counts exactly its own rows.  At most one active row per (class, address); the seat cap is the route's,
-- inside each insert.
CREATE TABLE grant_emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grant_id TEXT NOT NULL REFERENCES grants(id),
  email TEXT NOT NULL CHECK (email = 'removed' OR (length(email) BETWEEN 3 AND 254 AND email = lower(trim(email)) AND instr(email, '@') > 1)),
  added_at INTEGER NOT NULL CHECK (typeof(added_at) = 'integer'),
  added_by TEXT NOT NULL CHECK (length(added_by) BETWEEN 1 AND 100),
  removed_at INTEGER CHECK (removed_at IS NULL OR typeof(removed_at) = 'integer'),
  removed_by TEXT CHECK (removed_by IS NULL OR length(removed_by) BETWEEN 1 AND 100),
  added_edit TEXT NOT NULL CHECK (length(added_edit) BETWEEN 1 AND 64),
  removed_edit TEXT CHECK (removed_edit IS NULL OR length(removed_edit) BETWEEN 1 AND 64),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL)),
  CHECK (email <> 'removed' OR removed_at IS NOT NULL)
);
CREATE UNIQUE INDEX grant_emails_active ON grant_emails(grant_id, email) WHERE removed_at IS NULL;
CREATE INDEX grant_emails_email ON grant_emails(email) WHERE removed_at IS NULL;

-- A class's instructors and TAs, accounts by id: an instructor may edit the list (a later route), a TA only reads it.
-- Never edited but by removal (or the purge, which replaces the account with its hash).
CREATE TABLE grant_instructors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grant_id TEXT NOT NULL REFERENCES grants(id),
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),
  role TEXT NOT NULL DEFAULT 'instructor' CHECK (role IN ('instructor', 'ta')),
  added_at INTEGER NOT NULL CHECK (typeof(added_at) = 'integer'),
  added_by TEXT NOT NULL CHECK (length(added_by) BETWEEN 1 AND 100),
  removed_at INTEGER CHECK (removed_at IS NULL OR typeof(removed_at) = 'integer'),
  removed_by TEXT CHECK (removed_by IS NULL OR length(removed_by) BETWEEN 1 AND 100),
  added_edit TEXT NOT NULL CHECK (length(added_edit) BETWEEN 1 AND 64),
  removed_edit TEXT CHECK (removed_edit IS NULL OR length(removed_edit) BETWEEN 1 AND 64),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);
CREATE UNIQUE INDEX grant_instructors_active ON grant_instructors(grant_id, account_id) WHERE removed_at IS NULL;
CREATE INDEX grant_instructors_account ON grant_instructors(account_id) WHERE removed_at IS NULL;

-- What changed in a class after it was made, and who changed it: list edits (counts only, never an address), instructor
-- edits and storage raises.  grant_audit's actions are 0019's closed set, so a class's own changes are logged here.
CREATE TABLE grant_class_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grant_id TEXT NOT NULL REFERENCES grants(id),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer'),
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 100),
  action TEXT NOT NULL CHECK (action IN ('emails', 'instructors', 'storage', 'retention')),
  detail TEXT CHECK (detail IS NULL OR length(detail) <= 200)
);
CREATE INDEX grant_class_events_grant ON grant_class_events(grant_id, at);
