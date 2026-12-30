// Every SQL statement the admin page runs (admin-visibility-plan r1d §3, §4), as constants: every
// prepared statement under web/cloud/site/src/admin is one of these (web/cloud/site/test-admin.mjs checks it), and no
// statement names a column that holds content or a name, or selects every column.  An email only in EMAIL_SQL's
// statements, and only the verified identities.email (the account browser, admin-account-browse r2): never
// accounts.email or accounts.name, never an identity's subject.
// `now` is in seconds.

export const SQL = {
  // Q-O1: accounts (?1 = now - 1 day, ?2 = now - 7 days, ?3 = now - 30 days); last_active is an hour bucket
  O1: `SELECT COUNT(*) AS accounts,
       COALESCE(SUM(deleting IS NOT NULL), 0) AS deleting,
       COALESCE(SUM(last_active >= ?1), 0) AS active_1d,
       COALESCE(SUM(last_active >= ?2), 0) AS active_7d,
       COALESCE(SUM(last_active >= ?3), 0) AS active_30d,
       COALESCE(SUM(last_login >= ?3), 0) AS signed_in_30d
FROM accounts`,
  // Q-O2: sharing's totals
  O2: `SELECT (SELECT COUNT(*) FROM collections) AS collections,
       (SELECT COUNT(*) FROM versions) AS versions,
       (SELECT COALESCE(SUM(size), 0) FROM holdings) AS held_bytes,
       (SELECT COALESCE(SUM(manifest_bytes), 0) FROM versions) AS manifest_bytes,
       (SELECT COUNT(*) FROM tombstones) AS tombstones,
       (SELECT COUNT(*) FROM r2_deletes) AS r2_delete_backlog`,
  // Q-O3: sync by state
  O3: `SELECT state, COUNT(*) AS n, COALESCE(SUM(claim_bytes), 0) AS claim_bytes
FROM sync_accounts GROUP BY state`,
  // Q-O4: purges of the last 30 days (?1 = now - 30 days)
  O4: `SELECT kind, status, COUNT(*) AS n FROM purges WHERE created >= ?1 GROUP BY kind, status`,
  // Q-A1: a page of accounts (?1 = now, ?2 = 50, ?3 = page * 50); <ORDER> is one of ORDER's strings (orderedA1)
  A1: `WITH hb AS (SELECT account_id, SUM(size) AS b FROM holdings GROUP BY account_id),
     vb AS (SELECT owner, SUM(manifest_bytes) AS b FROM versions GROUP BY owner),
     cn AS (SELECT owner, COUNT(*) AS n FROM collections GROUP BY owner),
     sn AS (SELECT account_id, COUNT(*) AS n FROM sessions WHERE expires > ?1 GROUP BY account_id)
SELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.disabled,
       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,
       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions
FROM accounts a
LEFT JOIN hb ON hb.account_id = a.account_id
LEFT JOIN vb ON vb.owner = a.account_id
LEFT JOIN cn ON cn.owner = a.account_id
LEFT JOIN sn ON sn.account_id = a.account_id
ORDER BY <ORDER>
LIMIT ?2 OFFSET ?3`,
  // Q-A2: one account (?1 = now, ?4 = its id)
  A2: `WITH hb AS (SELECT account_id, SUM(size) AS b FROM holdings GROUP BY account_id),
     vb AS (SELECT owner, SUM(manifest_bytes) AS b FROM versions GROUP BY owner),
     cn AS (SELECT owner, COUNT(*) AS n FROM collections GROUP BY owner),
     sn AS (SELECT account_id, COUNT(*) AS n FROM sessions WHERE expires > ?1 GROUP BY account_id)
SELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.disabled,
       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,
       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions
FROM accounts a
LEFT JOIN hb ON hb.account_id = a.account_id
LEFT JOIN vb ON vb.owner = a.account_id
LEFT JOIN cn ON cn.owner = a.account_id
LEFT JOIN sn ON sn.account_id = a.account_id
WHERE a.account_id = ?4`,
  // whether an account exists, is being deleted and is blocked, before it is blocked or unblocked (?1 = its id)
  STATE: `SELECT deleting, disabled FROM accounts WHERE account_id = ?1`,
  // what we have of one account's VAT number, and whether it waits to buy (vat.ts; ?1 = its id).  The number itself is at Stripe
  VAT: `SELECT b.customer_id AS customer, v.mark, v.state, v.at, v.ok_at, (b.subscription_id IS NULL OR b.over_id IS b.subscription_id) AS buys
FROM billing_vat v JOIN billing_accounts b ON b.account_id = v.account_id WHERE v.account_id = ?1`,
  // Q-A3: sync's rows for the shown accounts (?1 = a JSON array of their hashes)
  A3: `SELECT account_hash, state, generation, claim_bytes FROM sync_accounts
WHERE account_hash IN (SELECT value FROM json_each(?1))`,
  // (Q-A4, the cached CoCalc tier of the shown accounts, from limits_cache, is gone with CoCalc's limits: the table is
  // retired, and no tier is shown)
  // Q-A5: one account's purges (?1 = its hash)
  A5: `SELECT kind, status, created, finished, collections, bytes FROM purges
WHERE account_hash = ?1 ORDER BY created DESC LIMIT 20`,
  // Q-A6: one account's sync admin requests (?1 = its hash)
  A6: `SELECT state, created, finished, docs, bytes FROM sync_admin_requests
WHERE account_hash = ?1 ORDER BY rowid DESC LIMIT 20`,
  // §4: the audit row of a view, written before anything is read (?1 = now, ?2 = the admin, ?3 = the view,
  // ?4 = the target's hash or NULL, ?5 = the detail or NULL)
  // (?6 and ?7, factor_at and fresh_until: NULL since admission is the ADMIN_ACCOUNTS list, not a cocalc.ai grant;
  // the columns stay for the rows written before.  Never a credential, token or session hash)
  AUDIT: `INSERT INTO admin_views (at, admin_id, view, target_hash, detail, factor_at, fresh_until) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id`,
  // the account browser (r2 §5): the accounts a view showed, by hash, after its read and before its page (?1 = the
  // view's admin_views id, ?2 = a JSON array of the hashes); one statement, so all of them or none
  TARGETS: `INSERT INTO admin_view_targets (view_id, target_hash) SELECT ?1, value FROM json_each(?2)`,
  // the access log (r2 §5): the latest views, with how many accounts each showed (?1 = 50, ?2 = page * 50)
  LOG1: `SELECT v.id, v.at, v.admin_id, v.view, v.detail, (SELECT COUNT(*) FROM admin_view_targets g WHERE g.view_id = v.id) AS shown
FROM admin_views v ORDER BY v.id DESC LIMIT ?1 OFFSET ?2`,
  // the access log of one account: the views that showed it (?1 = its hash, ?2 = 50, ?3 = page * 50)
  LOG2: `SELECT v.id, v.at, v.admin_id, v.view FROM admin_view_targets g JOIN admin_views v ON v.id = g.view_id
WHERE g.target_hash = ?1 ORDER BY v.id DESC LIMIT ?2 OFFSET ?3`,
  // active users (plan r1 §4, r2): the days in [?1, ?2] (YYYY-MM-DD), whole rows, read through the day-leading key
  ACT1: `SELECT day, population, client, first_day, first_week, first_month, new_accounts
FROM activity_days WHERE day >= ?1 AND day <= ?2 ORDER BY day, population, client`,
  // the country table (country addendum r2 §3): [?1, ?2] summed per country and population (a range ≤ 366 days)
  ACT2: `SELECT country, population, SUM(first_day) AS first_day, SUM(first_week) AS first_week, SUM(first_month) AS first_month
FROM activity_country_days WHERE day >= ?1 AND day <= ?2 GROUP BY country, population ORDER BY country, population`,
  // §4: a refused view, about once an hour per account (best-effort: no unique key) (?1 = now, ?2 = the account,
  // ?3 = not-admin; check-failed in rows written before ADMIN_ACCOUNTS)
  // /admin/lti's single-use form tokens (migration 0021; lti.ts): expired ones swept, then at most FORM_TOKENS_MAX of an
  // account's kept (the newest), when the page issues new ones
  FT_SWEEP: `DELETE FROM admin_form_tokens WHERE expires < ?1`,
  FT_CAP: `DELETE FROM admin_form_tokens WHERE account_id = ?1 AND form_id NOT IN (SELECT form_id FROM admin_form_tokens WHERE account_id = ?1 ORDER BY expires DESC LIMIT ?2)`,
  FT_ISSUE: `INSERT INTO admin_form_tokens (form_id, account_id, session, form, expires) VALUES (?1, ?2, ?3, ?4, ?5)`,
  // (a POST takes its token once: this account's, this session's, this form's, unexpired; nothing else matches)
  FT_TAKE: `DELETE FROM admin_form_tokens WHERE form_id = ?1 AND account_id = ?2 AND session = ?3 AND form = ?4 AND expires >= ?5 RETURNING form_id`,
  DENIED: `INSERT INTO admin_views (at, admin_id, view, detail)
SELECT ?1, ?2, 'denied', ?3
WHERE NOT EXISTS (SELECT 1 FROM admin_views WHERE admin_id = ?2 AND view = 'denied' AND at > ?1 - 3600)`,
} as const;

/** The account browser's statements (r2 §3, §4): the only ones that may name an email, and only identities.email. */
export const EMAIL_SQL = {
  // the verified emails of the shown accounts (?1 = a JSON array of their ids), at most 5 per account
  A1E: `SELECT account_id, email FROM (SELECT i.account_id, i.email, ROW_NUMBER() OVER (PARTITION BY i.account_id ORDER BY i.created, i.identity_id) AS k
FROM identities i WHERE i.email IS NOT NULL AND i.account_id IN (SELECT value FROM json_each(?1))) WHERE k <= 5 ORDER BY account_id, k`,
  // one account's sign-in methods (?1 = its id): the provider, its verified email, when added and last used; never
  // the subject
  IDS: `SELECT i.issuer, i.email, i.created, i.last_used FROM identities i WHERE i.account_id = ?1 ORDER BY i.created, i.identity_id LIMIT 20`,
  // a page of the accounts with a verified email containing ?4 (lowercased), newest first; each account once, however
  // many of its identities match (?1 = now, ?2 = 50 + 1, ?3 = page * 50).  instr, not LIKE: % and _ are themselves
  SEARCH: `WITH hb AS (SELECT account_id, SUM(size) AS b FROM holdings GROUP BY account_id),
     vb AS (SELECT owner, SUM(manifest_bytes) AS b FROM versions GROUP BY owner),
     cn AS (SELECT owner, COUNT(*) AS n FROM collections GROUP BY owner),
     sn AS (SELECT account_id, COUNT(*) AS n FROM sessions WHERE expires > ?1 GROUP BY account_id)
SELECT a.account_id, a.created, a.last_login, a.last_active, a.deleting, a.disabled,
       COALESCE(hb.b, 0) + COALESCE(vb.b, 0) AS shared_bytes,
       COALESCE(cn.n, 0) AS shares, COALESCE(sn.n, 0) AS sessions
FROM accounts a
LEFT JOIN hb ON hb.account_id = a.account_id
LEFT JOIN vb ON vb.owner = a.account_id
LEFT JOIN cn ON cn.owner = a.account_id
LEFT JOIN sn ON sn.account_id = a.account_id
WHERE EXISTS (SELECT 1 FROM identities i WHERE i.account_id = a.account_id AND i.email IS NOT NULL AND instr(i.email, ?4) > 0)
ORDER BY a.created DESC, a.account_id
LIMIT ?2 OFFSET ?3`,
} as const;

/** The accounts table's orders: fixed strings, chosen by the page's `sort`, never built from it. */
export const ORDER = {
  active: "a.last_active IS NULL, a.last_active DESC, a.account_id",
  created: "a.created DESC, a.account_id",
  shared: "shared_bytes DESC, a.account_id",
  id: "a.account_id",
} as const;
export type Sort = keyof typeof ORDER;
