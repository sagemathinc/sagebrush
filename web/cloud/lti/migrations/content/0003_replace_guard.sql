-- A kept row can't be replaced.  An INSERT OR REPLACE onto an existing primary key deletes the old row without its
-- delete triggers (SQLite runs them on a REPLACE only with recursive_triggers on), then inserts the new one with its
-- insert triggers.  On assignment_revisions that swaps the current revision's bundle under its pins, and the bundle
-- and quota counters drift; on assignments it resets the current state (rev, revs) and counts the row twice.  No code
-- path writes either table that way (both are plain INSERTs), so these refuse only a statement that would break them.
-- An existing revision is refused as 'stale_rev', the answer the primary key gave before: a revise whose draft is
-- stale with the current rev exactly expected_rev + 1 reaches this insert, and the tool already answers it 409.
-- bundles and pins aren't guarded here: their writers' INSERT … ON CONFLICT DO NOTHING runs BEFORE INSERT triggers
-- too, so an existing-row abort would refuse every repeat reserve and placement pin.
CREATE TRIGGER revisions_kept BEFORE INSERT ON assignment_revisions
BEGIN
  SELECT RAISE(ABORT, 'stale_rev') WHERE EXISTS (SELECT 1 FROM assignment_revisions WHERE aid = NEW.aid AND rev = NEW.rev);
END;
CREATE TRIGGER assignments_kept BEFORE INSERT ON assignments
BEGIN
  SELECT RAISE(ABORT, 'assignment_kept') WHERE EXISTS (SELECT 1 FROM assignments WHERE aid = NEW.aid);
END;
