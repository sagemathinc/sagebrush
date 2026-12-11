-- One client of one authorization server is one registration: no two registrations may hold the same
-- client_id for audiences on the same origin (token_aud, or the token endpoint when there is none; both stored as
-- normalized https URLs, so the origin is the href up to its first path slash). An assertion is only accepted at its
-- audience's origin, so this is what keeps one registration from signing for another's server. An index, so concurrent
-- writes can't both pass. Revoked rows keep holding their client. Before applying: no two rows may share them (the
-- PR's pre-deploy query lists any), or this statement fails and nothing changes.
CREATE UNIQUE INDEX registrations_client_aud ON registrations (
  client_id,
  substr(coalesce(json_extract(policy, '$.token_aud'), json_extract(policy, '$.token_endpoint')), 1,
         7 + instr(substr(coalesce(json_extract(policy, '$.token_aud'), json_extract(policy, '$.token_endpoint')), 9), '/'))
) WHERE client_id IS NOT NULL AND policy IS NOT NULL;
