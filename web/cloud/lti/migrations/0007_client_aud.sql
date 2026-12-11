-- One client of one authorization server is one registration (security finding F1). Each registration keeps its
-- policy's two origins beside it, as the URL parser reads them (written by every path that writes a policy): the
-- audience's (token_aud, or the token endpoint when there is none) and the token endpoint's. No two registrations,
-- revoked ones included, may hold one client_id at one audience origin, or at one token endpoint origin: an assertion
-- is accepted at its audience's origin, and is sent to the token endpoint. Unique indexes, so concurrent writes can't
-- both pass.
ALTER TABLE registrations ADD COLUMN aud_origin TEXT CHECK (aud_origin IS NULL OR length(CAST(aud_origin AS BLOB)) <= 300);
ALTER TABLE registrations ADD COLUMN te_origin TEXT CHECK (te_origin IS NULL OR length(CAST(te_origin AS BLOB)) <= 300);
-- The rows from before this migration, in SQL as the URL parser would read them: lower case, the slashes after "https:"
-- ignored, the host up to its first "/", "?" or "#", a ":443" port dropped. (The pre-deploy query lists any pair this
-- would make collide, so staff resolve it first: otherwise the indexes below fail and the migration changes nothing.)
UPDATE registrations SET
  te_origin = 'https://' || ltrim(substr(lower(trim(json_extract(policy, '$.token_endpoint'))), 7), '/'),
  aud_origin = 'https://' || ltrim(substr(lower(trim(coalesce(json_extract(policy, '$.token_aud'), json_extract(policy, '$.token_endpoint')))), 7), '/')
  WHERE policy IS NOT NULL;
UPDATE registrations SET te_origin = substr(te_origin, 1, 7 + instr(substr(te_origin, 9), '/')) WHERE instr(substr(te_origin, 9), '/') > 0;
UPDATE registrations SET te_origin = substr(te_origin, 1, 7 + instr(substr(te_origin, 9), '?')) WHERE instr(substr(te_origin, 9), '?') > 0;
UPDATE registrations SET te_origin = substr(te_origin, 1, 7 + instr(substr(te_origin, 9), '#')) WHERE instr(substr(te_origin, 9), '#') > 0;
UPDATE registrations SET te_origin = substr(te_origin, 1, length(te_origin) - 4) WHERE te_origin LIKE '%:443';
UPDATE registrations SET aud_origin = substr(aud_origin, 1, 7 + instr(substr(aud_origin, 9), '/')) WHERE instr(substr(aud_origin, 9), '/') > 0;
UPDATE registrations SET aud_origin = substr(aud_origin, 1, 7 + instr(substr(aud_origin, 9), '?')) WHERE instr(substr(aud_origin, 9), '?') > 0;
UPDATE registrations SET aud_origin = substr(aud_origin, 1, 7 + instr(substr(aud_origin, 9), '#')) WHERE instr(substr(aud_origin, 9), '#') > 0;
UPDATE registrations SET aud_origin = substr(aud_origin, 1, length(aud_origin) - 4) WHERE aud_origin LIKE '%:443';
CREATE UNIQUE INDEX registrations_client_aud ON registrations (client_id, aud_origin) WHERE client_id IS NOT NULL AND aud_origin IS NOT NULL;
CREATE UNIQUE INDEX registrations_client_te ON registrations (client_id, te_origin) WHERE client_id IS NOT NULL AND te_origin IS NOT NULL;
