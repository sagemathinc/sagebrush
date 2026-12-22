-- "What changed" (/changes, /deploys.json; web/deploys-db.ts): the site's deploys, and the notes for the pull requests
-- they brought.  New tables only: nothing existing is read or altered, and a Worker from before them ignores them.
-- Both are written only by the deploy workflow (web/cloud/deploy/site-changes.mjs), never by a request, and hold only
-- what the public page shows: no account, address or token.
--
-- One row per deploy: GitHub's id of its record, the workflow run that made it, when, the commit and release it serves, the commit before it, and
-- its pull requests, [{"number": N, "merged_at": "<ISO time>"}].
CREATE TABLE site_deploys (
  id INTEGER PRIMARY KEY CHECK (id >= 1),
  run_id TEXT NOT NULL CHECK (length(run_id) BETWEEN 1 AND 20 AND run_id NOT GLOB '*[^0-9]*'),
  env TEXT NOT NULL CHECK (env IN ('dev', 'prod')),
  at_ms INTEGER NOT NULL CHECK (at_ms > 0),
  core TEXT NOT NULL CHECK (length(core) = 40 AND core NOT GLOB '*[^0-9a-f]*'),
  previous_core TEXT CHECK (previous_core IS NULL OR (length(previous_core) = 40 AND previous_core NOT GLOB '*[^0-9a-f]*')),
  n INTEGER NOT NULL CHECK (n >= 1),
  prs TEXT NOT NULL CHECK (json_valid(prs) AND json_type(prs) = 'array')
);
CREATE INDEX site_deploys_at ON site_deploys (at_ms);
-- One row per pull request with a note (scripts/change-notes/notes.mjs: checked and gated before it is written).
CREATE TABLE change_notes (
  number INTEGER PRIMARY KEY CHECK (number >= 1),
  headline TEXT NOT NULL CHECK (length(headline) BETWEEN 1 AND 100),
  summary TEXT NOT NULL CHECK (length(summary) <= 450),
  tags TEXT NOT NULL CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  audience TEXT NOT NULL CHECK (audience IN ('user', 'internal'))
);
