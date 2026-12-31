-- A relay token is for one host alone (web/cloud/hostrelay/tokens.ts): the first host that registers with it is the one
-- it belongs to from then on. A token from before has one_host NULL and goes on working for any host of its person's.
-- Additive only: three columns, read by no older code.
ALTER TABLE relay_tokens ADD COLUMN one_host INTEGER;   -- 1: made for one host
ALTER TABLE relay_tokens ADD COLUMN bound_host TEXT;    -- that host's relay id, once it has registered; never changed after
ALTER TABLE relay_tokens ADD COLUMN signs INTEGER;      -- seconds: when that host first said it signs as a client too; never taken back
