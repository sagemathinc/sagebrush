-- Run before deploying migration 0007 (read-only). Each origin is computed exactly as 0007 computes it: "https://" in
-- any letter case, the authority up to its first "/", "?" or "#", lower case, ":443" dropped; and only for a plain host
-- (letters, digits, dots and hyphens, ending in a letter), the one form SQL reads as the URL parser does.
WITH r AS (
  SELECT rid, client_id, staff_digest, approved_digest,
    coalesce(json_extract(policy,'$.token_aud'), json_extract(policy,'$.token_endpoint')) AS a,
    json_extract(policy,'$.token_endpoint') AS e
  FROM registrations WHERE policy IS NOT NULL
), s AS (
  SELECT *,
    CASE WHEN lower(substr(a,1,8)) = 'https://' THEN substr(a,9) END AS a0,
    CASE WHEN lower(substr(e,1,8)) = 'https://' THEN substr(e,9) END AS e0
  FROM r
), c1 AS (
  SELECT *,
    CASE WHEN instr(a0,'/') > 0 THEN substr(a0,1,instr(a0,'/')-1) ELSE a0 END AS a1,
    CASE WHEN instr(e0,'/') > 0 THEN substr(e0,1,instr(e0,'/')-1) ELSE e0 END AS e1
  FROM s
), c2 AS (
  SELECT *,
    CASE WHEN instr(a1,'?') > 0 THEN substr(a1,1,instr(a1,'?')-1) ELSE a1 END AS a2,
    CASE WHEN instr(e1,'?') > 0 THEN substr(e1,1,instr(e1,'?')-1) ELSE e1 END AS e2
  FROM c1
), c3 AS (
  SELECT *,
    lower(CASE WHEN instr(a2,'#') > 0 THEN substr(a2,1,instr(a2,'#')-1) ELSE a2 END) AS a3,
    lower(CASE WHEN instr(e2,'#') > 0 THEN substr(e2,1,instr(e2,'#')-1) ELSE e2 END) AS e3
  FROM c2
), h AS (
  SELECT *,
    CASE WHEN a3 LIKE '%:443' THEN substr(a3,1,length(a3)-4) ELSE a3 END AS ah,
    CASE WHEN e3 LIKE '%:443' THEN substr(e3,1,length(e3)-4) ELSE e3 END AS eh
  FROM c3
), o AS (
  SELECT *,
    (ah IS NOT NULL AND eh IS NOT NULL AND ah <> '' AND eh <> ''
      AND trim(ah,'abcdefghijklmnopqrstuvwxyz0123456789.-') = '' AND trim(eh,'abcdefghijklmnopqrstuvwxyz0123456789.-') = ''
      AND substr(ah,-1) GLOB '[a-z]' AND substr(eh,-1) GLOB '[a-z]' AND substr(ah,1,1) GLOB '[a-z0-9]' AND substr(eh,1,1) GLOB '[a-z0-9]') AS plain,
    'https://' || ah AS ao, 'https://' || eh AS eo
  FROM h
)
SELECT 'not a plain host: 0007 fails until staff edit this URL to a plain spelling (or delete the row)' AS why, rid FROM o WHERE NOT plain
UNION ALL
SELECT 'passback stops until staff approve', rid FROM o
  WHERE plain AND ao <> eo AND NOT (staff_digest IS NOT NULL AND staff_digest = approved_digest)
UNION ALL
SELECT 'shares a client at one audience origin: 0007 fails until one row is edited or deleted', rid FROM o
  WHERE plain AND client_id IS NOT NULL AND (client_id, ao) IN (SELECT client_id, ao FROM o WHERE plain AND client_id IS NOT NULL GROUP BY client_id, ao HAVING count(*) > 1)
UNION ALL
SELECT 'shares a client at one token endpoint origin: 0007 fails until one row is edited or deleted', rid FROM o
  WHERE plain AND client_id IS NOT NULL AND (client_id, eo) IN (SELECT client_id, eo FROM o WHERE plain AND client_id IS NOT NULL GROUP BY client_id, eo HAVING count(*) > 1)
ORDER BY 1, 2;
