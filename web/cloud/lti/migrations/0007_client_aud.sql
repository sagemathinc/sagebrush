-- One client of one authorization server is one registration (security finding F1). Each registration keeps its
-- policy's two origins beside it, as the URL parser reads them (written by every path that writes a policy, through
-- policy.ts originsOf): the audience's (token_aud, or the token endpoint when there is none) and the token endpoint's.
-- No two registrations, revoked ones included, may hold one client_id at one audience origin, or at one token endpoint
-- origin: an assertion is accepted at its audience's origin, and is sent to the token endpoint. Unique indexes, so
-- concurrent writes can't both pass.
ALTER TABLE registrations ADD COLUMN aud_origin TEXT CHECK (aud_origin IS NULL OR length(CAST(aud_origin AS BLOB)) <= 300);
ALTER TABLE registrations ADD COLUMN te_origin TEXT CHECK (te_origin IS NULL OR length(CAST(te_origin AS BLOB)) <= 300);
-- The rows from before this migration. SQL reproduces the URL parser's origin only for a plain spelling: "https://"
-- (any letter case), then a host of letters, digits, dots and hyphens ending in a letter (no %-escape, no IP, no
-- userinfo, no port but :443), then "/", "?", "#" or the end. For those, the origin is "https://", the host in lower case.
-- Any other spelling can't be read here the way the parser reads it, so this migration FAILS on it (the guard below),
-- storing nothing, rather than store a key new writes would compute differently: the pre-deploy query lists such rows,
-- and staff edit such a URL to a plain spelling (or delete the row) first. Only the hosts are ever written, so a URL of any
-- length fits.
CREATE TABLE m0007_hosts (rid TEXT PRIMARY KEY, a TEXT, e TEXT);
INSERT INTO m0007_hosts (rid, a, e)
  SELECT rid, coalesce(json_extract(policy, '$.token_aud'), json_extract(policy, '$.token_endpoint')), json_extract(policy, '$.token_endpoint')
  FROM registrations WHERE policy IS NOT NULL;
-- (the scheme: exactly "https://", in any letter case; anything else is no host)
UPDATE m0007_hosts SET a = CASE WHEN lower(substr(a, 1, 8)) = 'https://' THEN substr(a, 9) END, e = CASE WHEN lower(substr(e, 1, 8)) = 'https://' THEN substr(e, 9) END;
-- (the authority, up to its first "/", "?" or "#")
UPDATE m0007_hosts SET a = substr(a, 1, instr(a, '/') - 1) WHERE instr(a, '/') > 0;
UPDATE m0007_hosts SET a = substr(a, 1, instr(a, '?') - 1) WHERE instr(a, '?') > 0;
UPDATE m0007_hosts SET a = substr(a, 1, instr(a, '#') - 1) WHERE instr(a, '#') > 0;
UPDATE m0007_hosts SET e = substr(e, 1, instr(e, '/') - 1) WHERE instr(e, '/') > 0;
UPDATE m0007_hosts SET e = substr(e, 1, instr(e, '?') - 1) WHERE instr(e, '?') > 0;
UPDATE m0007_hosts SET e = substr(e, 1, instr(e, '#') - 1) WHERE instr(e, '#') > 0;
-- (lower case, and the default port dropped)
UPDATE m0007_hosts SET a = lower(a), e = lower(e);
UPDATE m0007_hosts SET a = substr(a, 1, length(a) - 4) WHERE a LIKE '%:443';
UPDATE m0007_hosts SET e = substr(e, 1, length(e) - 4) WHERE e LIKE '%:443';
-- (the guard: a row whose host isn't a plain one fails the whole migration, here, before anything is written to
-- registrations; a CHECK, so it fails in every SQLite, D1 included)
CREATE TABLE m0007_guard (plain INTEGER NOT NULL CHECK (plain = 1));
INSERT INTO m0007_guard (plain)
  SELECT CASE WHEN a IS NOT NULL AND e IS NOT NULL AND a <> '' AND e <> ''
    AND trim(a, 'abcdefghijklmnopqrstuvwxyz0123456789.-') = '' AND trim(e, 'abcdefghijklmnopqrstuvwxyz0123456789.-') = ''
    AND substr(a, -1) GLOB '[a-z]' AND substr(e, -1) GLOB '[a-z]' AND substr(a, 1, 1) GLOB '[a-z0-9]' AND substr(e, 1, 1) GLOB '[a-z0-9]'
    THEN 1 ELSE 0 END
  FROM m0007_hosts;
UPDATE registrations SET
  aud_origin = (SELECT 'https://' || a FROM m0007_hosts m WHERE m.rid = registrations.rid),
  te_origin = (SELECT 'https://' || e FROM m0007_hosts m WHERE m.rid = registrations.rid)
  WHERE policy IS NOT NULL;
DROP TABLE m0007_guard;
DROP TABLE m0007_hosts;
CREATE UNIQUE INDEX registrations_client_aud ON registrations (client_id, aud_origin) WHERE client_id IS NOT NULL AND aud_origin IS NOT NULL;
CREATE UNIQUE INDEX registrations_client_te ON registrations (client_id, te_origin) WHERE client_id IS NOT NULL AND te_origin IS NOT NULL;
