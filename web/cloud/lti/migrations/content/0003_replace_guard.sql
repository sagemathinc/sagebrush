-- A kept row can't be replaced.  An INSERT OR REPLACE onto an existing primary key deletes the old row without its
-- delete triggers (SQLite runs them on a REPLACE only with recursive_triggers on), then inserts the new one with its
-- insert triggers.  On assignment_revisions that swaps the current revision's bundle under its pins, and the bundle
-- and quota counters drift; on assignments it resets the current state (rev, revs) and counts the row twice.  No code
-- path writes either table that way (both are plain INSERTs), so these refuse only a statement that would break them.
-- An existing revision is refused as 'stale_rev', the answer the primary key gave before: a revise whose draft is
-- stale with the current rev exactly expected_rev + 1 reaches this insert, and the tool already answers it 409.
-- (bundles and pins, below, can't take an ABORT for an existing key: their writers' ON CONFLICT DO NOTHING runs BEFORE
-- INSERT triggers too, so it would refuse every repeat reserve and placement pin.)
CREATE TRIGGER revisions_kept BEFORE INSERT ON assignment_revisions
BEGIN
  SELECT RAISE(ABORT, 'stale_rev') WHERE EXISTS (SELECT 1 FROM assignment_revisions WHERE aid = NEW.aid AND rev = NEW.rev);
END;
CREATE TRIGGER assignments_kept BEFORE INSERT ON assignments
BEGIN
  SELECT RAISE(ABORT, 'assignment_kept') WHERE EXISTS (SELECT 1 FROM assignments WHERE aid = NEW.aid);
END;

-- The rows whose writers already skip an existing key (INSERT OR IGNORE, ON CONFLICT DO NOTHING) skip it here too,
-- with RAISE(IGNORE): a repeat write still changes nothing, and so does a REPLACE, which otherwise deletes the row
-- and writes it again.  On quota that resets a counter to 0; on owners it does the same to all three of the owner's
-- counters with no statement naming quota, because a statement's conflict mode overrides the one on the statements
-- its triggers run (owners_inserted's quota INSERT runs as a REPLACE).
CREATE TRIGGER quota_kept BEFORE INSERT ON quota
WHEN EXISTS (SELECT 1 FROM quota WHERE scope = NEW.scope AND kind = NEW.kind)
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER owners_kept BEFORE INSERT ON owners
WHEN EXISTS (SELECT 1 FROM owners WHERE owner_ref = NEW.owner_ref)
BEGIN
  SELECT RAISE(IGNORE);
END;
-- A bundle's (owner, sha) the same way, as the reserve's DO NOTHING.  Its second key, the token, is refused outright:
-- a REPLACE of another (owner, sha) carrying an existing token would delete the bundle that holds it.
CREATE TRIGGER bundles_kept BEFORE INSERT ON bundles
WHEN EXISTS (SELECT 1 FROM bundles WHERE owner_ref = NEW.owner_ref AND sha = NEW.sha)
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER bundles_token_kept BEFORE INSERT ON bundles
BEGIN
  SELECT RAISE(ABORT, 'bundle_token') WHERE EXISTS (SELECT 1 FROM bundles WHERE token = NEW.token AND NOT (owner_ref = NEW.owner_ref AND sha = NEW.sha));
END;
-- An existing pin: a placement pin is kept as the launch's DO NOTHING keeps it; a deep-link pin is refused, as its
-- primary key refused it before (pinDeepLinks answers not_available).  The revision check comes first, so a skipped
-- placement re-pin is still refused for a missing revision whichever trigger SQLite runs first (pins_insert's rule).
CREATE TRIGGER pins_kept BEFORE INSERT ON pins
WHEN EXISTS (SELECT 1 FROM pins WHERE kind = NEW.kind AND rid = NEW.rid AND item = NEW.item)
BEGIN
  SELECT RAISE(ABORT, 'no_revision') WHERE NOT EXISTS (SELECT 1 FROM assignment_revisions WHERE aid = NEW.aid AND rev = NEW.rev);
  SELECT RAISE(ABORT, 'pin_kept') WHERE NEW.kind = 'dl';
  SELECT RAISE(IGNORE);
END;
