-- By which sign-in a relay token or key was made (web/cloud/hostrelay/server.ts), for the person's own list after a browser is
-- lost: when that sign-in began, and the browser and system that it said it was, in words ("Firefox on Linux"), never the whole of
-- what it sent. Null: made before this. No address, session or place. They go with the token's row.
-- Additive. Required before the site that writes them is deployed.
ALTER TABLE relay_tokens ADD COLUMN signed_in INTEGER;  -- seconds: sessions.created
ALTER TABLE relay_tokens ADD COLUMN browser TEXT;
