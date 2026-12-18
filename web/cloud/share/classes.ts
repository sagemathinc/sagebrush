// Classes (sagebrush#4142; the pilot class plan r1; William, Dec 5 2026): a course is a grant with seats, its term's
// end, its storage per student, its list of student addresses and its instructors (migration 0020), and the admin
// routes that make and edit it.  Only with AUTH_PROVIDER "workos", behind the grant routes' own checks (grants.ts
// adminGate: a live session, the exact allow-list, a fresh re-authentication, same-origin for a write), and the same
// rate.  A class gives each listed student its storage (grants.ts grantTotals), and nothing to its holder.
//
//   POST /api/admin/classes                      { request_id, holder, title, seats, term_ends_at, storage_bytes?,
//                                                  valid_from? } -> { class }
//   GET  /api/admin/classes/<id>                 -> { class, students: [{ email, added_at, signed_in }], instructors }
//   POST /api/admin/classes/<id>/emails          { add?: [address], remove?: [address] } -> { listed, added, removed }
//   POST /api/admin/classes/<id>/instructors     { add?: [{ account_id, role? }], remove?: [account_id] } -> { instructors }
//   POST /api/admin/classes/<id>/storage         { storage_bytes } -> { class }: raised only
//
// Ending a class early is its grant's revocation (POST /api/admin/grants/<id>/revoke).  A class's grant ends 30 days
// after its term (CLASS_GRACE_S), so students can still fetch their work after grades are in; its list's addresses are
// replaced with 'removed' 90 days after it ends (server.ts scheduled, CLASS_RETENTION_S).
//
// Every edit is one D1 batch, all or nothing (Codex #4634 r1): its first statement aborts the batch unless, at the
// write (D1's own clock, unixepoch()), the class is still open (not revoked, its window not over) and the admin's
// session still live; the edit's rows; its event row; and for the list, a last statement that aborts the batch if the
// class would list more addresses than its seats.  An aborted batch writes nothing, and the answer says why, from a
// fresh read: 409 for an ended class, the seats or a lower storage, 401 for an ended session.
import type { D1 } from "./server.ts";
import {
  ACCOUNT, ACTOR_LIVE, ADMIN_BODY_MAX, GRANT_ID, GRANT_STORAGE_MAX, GRANT_WINDOW_MAX_S, REQUEST_ID,
  actorLive, adminGate, json, jsonBody, newGrantId, rateHit, signedOut, type Actor, type AdminDeps,
} from "./grants.ts";

/** after a class's term ends, how long its students keep its storage (seconds) */
export const CLASS_GRACE_S = 30 * 86400;
/** after a class ends (its window or a revocation), how long its list keeps the addresses (seconds) */
export const CLASS_RETENTION_S = 90 * 86400;
/** a class's storage per student unless the request says otherwise (bytes) */
export const CLASS_STORAGE_DEFAULT = 1024 ** 3;
/** a list edit's body: room for 1000 addresses */
export const CLASS_BODY_MAX = 65536;
/** the most addresses one edit may add and remove in all, and the most instructors one edit may change */
export const CLASS_EDIT_MAX = 1000;
export const INSTRUCTOR_EDIT_MAX = 50;
/** the latest term end a class may have (2100-01-01): its window's end stays a safe integer */
export const TERM_END_MAX = 4102444800;

// (RFC 5322's dot-atom, lowercased: atext runs separated by single dots, so no leading, trailing or doubled dot; a
// domain of at least two DNS labels.  No quoted local parts, comments or address literals: a school's address is none
// of those)
const ATEXT = "[a-z0-9!#$%&'*+/=?^_`{|}~-]";
const EMAIL = new RegExp(`^${ATEXT}+(?:\\.${ATEXT}+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$`);

/** One address as a list keeps it: trimmed and lowercased, then a plain address (a dot-atom local part of at most 64
 * characters, @, a domain of DNS labels), at most 254 characters.  null for anything else. */
export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  if (e.length < 3 || e.length > 254 || e.indexOf("@") > 64) return null;
  return EMAIL.test(e) ? e : null;
}

const CLASS_COLS = "g.id, g.account_id AS holder, g.note AS title, g.seats, g.valid_from, g.valid_until, g.created_at, g.created_by, g.revoked_at, g.revoked_by, g.revoke_reason, c.term_ends_at, c.storage_bytes";
const changes = (r: unknown) => Number((r as { meta?: { changes?: number } })?.meta?.changes ?? 0);
/** SQL: class ?1 can still be edited, at D1's own clock: not revoked, its window not over (an upcoming class can be set up) */
const OPEN_NOW = "EXISTS (SELECT 1 FROM grants g WHERE g.id = ?1 AND g.revoked_at IS NULL AND unixepoch() < g.valid_until)";
/** A statement that aborts its batch when `cond` is false: its insert breaks grant_class_events' CHECK on action (a
 * value outside its closed set), so D1 rolls the whole batch back.  When `cond` holds it inserts nothing. */
const abortUnless = (db: D1, cond: string, ...binds: unknown[]) =>
  db.prepare(`INSERT INTO grant_class_events (grant_id, at, actor, action, detail) SELECT 'abort', 0, 'abort', 'abort', NULL WHERE NOT (${cond})`).bind(...binds);

/** The class routes (/api/admin/classes...), or null for any other path. `adminsRaw`: SAGEBRUSH_ADMINS. */
export async function handleClassesAdmin(req: Request, url: URL, db: D1, adminsRaw: string | undefined, deps: AdminDeps): Promise<Response | null> {
  const p = url.pathname;
  const m = /^\/api\/admin\/classes(?:\/([^/]+)(?:\/(emails|instructors|storage))?)?$/.exec(p);
  if (!m) return null;
  const [, rawId, sub] = m;
  const write = req.method === "POST";
  // (POST makes a class (no id) or edits one (an id and a part); GET reads one (an id, no part))
  if (write ? (rawId === undefined) !== (sub === undefined) : !(req.method === "GET" && rawId !== undefined && sub === undefined)) return json(405, { error: "method not allowed" });
  const g = await adminGate(req, adminsRaw, deps, write);
  if (g instanceof Response) return g;
  const { actor, tS } = g;
  let id = "";
  if (rawId !== undefined) {
    try { id = decodeURIComponent(rawId); } catch { return json(404, { error: "no such class" }); }
    if (!GRANT_ID.test(id)) return json(404, { error: "no such class" });
  }
  if (!write) return readClass(db, id);
  const b = await jsonBody(req, sub === "emails" ? CLASS_BODY_MAX : ADMIN_BODY_MAX);
  if (b instanceof Response) return b;
  if (sub === undefined) return createClass(db, actor, b, tS, deps);
  if (sub === "emails") return editEmails(db, actor, id, b, tS, deps);
  if (sub === "instructors") return editInstructors(db, actor, id, b, tS, deps);
  return raiseStorage(db, actor, id, b, tS, deps);
}

/** The class with its list and instructors, for an admin; signed_in says whether some account's verified address has
 * ever matched the entry (sagebrush#4646: a badge that stays, however long ago it was confirmed; the entry still stops
 * counting for storage after grants.ts CLASS_EMAIL_FRESH_S), and never which account. */
async function readClass(db: D1, id: string): Promise<Response> {
  const cls = await db.prepare(`SELECT ${CLASS_COLS} FROM grants g JOIN grant_classes c ON c.grant_id = g.id WHERE g.id = ?1`).bind(id).first();
  if (!cls) return json(404, { error: "no such class" });
  const students = (await db.prepare(`SELECT e.email, e.added_at, EXISTS (SELECT 1 FROM identities i WHERE i.email = e.email) AS signed_in
    FROM grant_emails e WHERE e.grant_id = ?1 AND e.removed_at IS NULL ORDER BY e.email`).bind(id).all<{ email: string; added_at: number; signed_in: number }>()).results
    .map((r) => ({ email: r.email, added_at: r.added_at, signed_in: r.signed_in === 1 }));
  const instructors = (await db.prepare("SELECT account_id, role, added_at FROM grant_instructors WHERE grant_id = ?1 AND removed_at IS NULL ORDER BY added_at, id").bind(id).all()).results;
  return json(200, { class: cls, students, instructors });
}

/** A class's grant and its row, in one batch; an exact retry of its request_id answers the same class. */
async function createClass(db: D1, actor: Actor, b: Record<string, unknown>, t: number, deps: AdminDeps): Promise<Response> {
  const bad = (what: string) => json(400, { error: what });
  const known = new Set(["request_id", "holder", "title", "seats", "term_ends_at", "storage_bytes", "valid_from"]);
  const extra = Object.keys(b).find((k) => !known.has(k));
  if (extra !== undefined) return bad(`unknown field: ${extra.slice(0, 40)}`);
  if (typeof b.request_id !== "string" || !REQUEST_ID.test(b.request_id)) return bad("request_id: 8 to 64 of A-Z a-z 0-9 _ -");
  if (typeof b.holder !== "string" || !ACCOUNT.test(b.holder)) return bad("holder: an account id (the instructor, or the admin making it)");
  if (!(typeof b.title === "string" && b.title.trim().length >= 1 && b.title.length <= 500)) return bad("title: the course's name, 1 to 500 characters, and no personal data");
  if (!(Number.isSafeInteger(b.seats) && (b.seats as number) >= 1 && (b.seats as number) <= 1000)) return bad("seats: the most students it may list, 1 to 1000");
  if (!(Number.isSafeInteger(b.term_ends_at) && (b.term_ends_at as number) >= 0 && (b.term_ends_at as number) <= TERM_END_MAX)) return bad("term_ends_at: the term's last day, whole seconds, before 2100");
  const storage = b.storage_bytes ?? CLASS_STORAGE_DEFAULT;
  if (!(Number.isSafeInteger(storage) && (storage as number) >= 0 && (storage as number) <= GRANT_STORAGE_MAX)) return bad(`storage_bytes: per student, a whole number, 0 to ${GRANT_STORAGE_MAX}`);
  if (b.valid_from !== undefined && b.valid_from !== null && !(Number.isSafeInteger(b.valid_from) && (b.valid_from as number) >= 0)) return bad("valid_from: whole seconds");
  const until = (b.term_ends_at as number) + CLASS_GRACE_S;
  const hash = await deps.sha256Hex(JSON.stringify(["class", b.holder, b.title, b.seats, b.term_ends_at, storage, b.valid_from ?? null]));
  // (one read decides a retry: the grant under this request_id and its class row, written in one batch, so never seen apart)
  const prior = async () => {
    const r = await db.prepare(`SELECT ${CLASS_COLS}, g.request_hash, c.grant_id AS class_id FROM grants g LEFT JOIN grant_classes c ON c.grant_id = g.id WHERE g.source = 'admin' AND g.source_ref = ?1`)
      .bind(b.request_id).first<Record<string, unknown>>();
    if (!r) return null;
    if (r.class_id === null) return json(409, { error: "this request_id was used for another grant" });
    const { request_hash, class_id: _c, ...cls } = r;
    return request_hash === hash ? json(200, { class: cls, retried: true }) : json(409, { error: "this request_id was used for another class" });
  };
  const p = await prior();
  if (p) return p;
  const from = (b.valid_from ?? t) as number;
  if (!(until > from && until - from <= GRANT_WINDOW_MAX_S)) return bad("term_ends_at: after valid_from, and its end plus 30 days at most 2 years after it");
  if (!(until > t)) return bad("term_ends_at: its end plus 30 days must be in the future");
  const limited = await rateHit(db, actor, t);
  if (limited) return limited;
  const id = newGrantId();
  if (deps.beforeWrite) await deps.beforeWrite();
  try {
    await db.batch([
      db.prepare(`INSERT INTO grants (id, account_id, storage_bytes, private_links, remote, gpu, seats, valid_from, valid_until, source, source_ref, request_hash, note, created_at, created_by)
        SELECT ?1, ?2, NULL, NULL, NULL, NULL, ?3, ?4, ?5, 'admin', ?6, ?7, ?8, ?9, ?10
        WHERE EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2 AND deleting IS NULL AND disabled IS NULL) AND ${ACTOR_LIVE("?11", "?10")}`)
        .bind(id, b.holder, b.seats, from, until, b.request_id, hash, (b.title as string).trim(), t, actor.id, actor.session),
      db.prepare("INSERT INTO grant_classes (grant_id, term_ends_at, storage_bytes, created_at) SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM grants WHERE id = ?1)").bind(id, b.term_ends_at, storage, t),
      db.prepare("INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT ?1, ?2, ?3, 'create', 'class' WHERE EXISTS (SELECT 1 FROM grants WHERE id = ?1)").bind(id, t, actor.id),
    ]);
  } catch {
    // (a concurrent request with the same request_id won: read it as a retry)
    return (await prior()) ?? json(503, { error: "the class couldn't be written; try again" });
  }
  const row = await db.prepare(`SELECT ${CLASS_COLS} FROM grants g JOIN grant_classes c ON c.grant_id = g.id WHERE g.id = ?1`).bind(id).first();
  if (row) return json(201, { class: row });
  return (await actorLive(db, actor)) ? json(404, { error: "no such account, or it can't hold a class" }) : signedOut();
}

type Open = { seats: number; storage_bytes: number; listed: number };
/** The class `id` if it exists and can still be edited at t (an edit's precondition, checked again by the write itself
 * at D1's clock), with what an edit's batch needs; else the refusal. */
async function openClass(db: D1, id: string, t: number): Promise<Open | Response> {
  const c = await db.prepare(`SELECT g.seats, c.storage_bytes, (g.revoked_at IS NULL AND ?2 < g.valid_until) AS open,
    (SELECT COUNT(*) FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL) AS listed
    FROM grants g JOIN grant_classes c ON c.grant_id = g.id WHERE g.id = ?1`).bind(id, t).first<Open & { open: number }>();
  if (!c) return json(404, { error: "no such class" });
  if (c.open !== 1) return json(409, { error: "this class has ended (or was revoked): it can't change" });
  return c;
}

/** Why an edit's batch aborted, from a fresh read: the class ended, the session ended, or the caller's own reason. */
async function aborted(db: D1, actor: Actor, id: string, own: () => Promise<Response | null>): Promise<Response> {
  const open = await db.prepare(`SELECT 1 AS x WHERE ${OPEN_NOW}`).bind(id).first().catch(() => undefined);
  if (open === undefined) return json(503, { error: "the change couldn't be written; try again" });
  if (!open) return json(409, { error: "this class has ended (or was revoked): it can't change" });
  if (!(await actorLive(db, actor))) return signedOut();
  return (await own()) ?? json(503, { error: "the change couldn't be written; try again" });
}

/** A list of addresses from a request field: each normalized, or the lines refused (index and why). */
function addresses(v: unknown, field: string): { ok: string[] } | { refused: { field: string; line: number; why: string }[] } | { bad: string } {
  if (v === undefined || v === null) return { ok: [] };
  if (!Array.isArray(v)) return { bad: `${field}: a list of addresses` };
  const refused: { field: string; line: number; why: string }[] = [], ok = new Set<string>();
  v.forEach((x, i) => {
    const e = normalizeEmail(x);
    if (e === null) refused.push({ field, line: i + 1, why: "not a plain email address" });
    else ok.add(e);
  });
  return refused.length ? { refused } : { ok: [...ok] };
}

/** Add and remove students' addresses, all or nothing.  Any malformed address refuses the whole edit; adding one
 * already listed, or removing one not listed, changes nothing, so a retry is safe; an edit that would list more than
 * the class's seats, judged at the write, changes nothing and is 409. */
async function editEmails(db: D1, actor: Actor, id: string, b: Record<string, unknown>, t: number, deps: AdminDeps): Promise<Response> {
  const extra = Object.keys(b).find((k) => k !== "add" && k !== "remove");
  if (extra !== undefined) return json(400, { error: `unknown field: ${extra.slice(0, 40)}` });
  const n = (Array.isArray(b.add) ? b.add.length : 0) + (Array.isArray(b.remove) ? b.remove.length : 0);
  if (n > CLASS_EDIT_MAX) return json(400, { error: `add and remove: at most ${CLASS_EDIT_MAX} addresses in all` });
  const add = addresses(b.add, "add"), remove = addresses(b.remove, "remove");
  for (const x of [add, remove]) if ("bad" in x) return json(400, { error: x.bad });
  const refused = [...("refused" in add ? add.refused : []), ...("refused" in remove ? remove.refused : [])];
  if (refused.length) return json(400, { error: "some lines aren't plain email addresses; nothing was changed", refused });
  const adds = (add as { ok: string[] }).ok, removes = new Set((remove as { ok: string[] }).ok);
  if (adds.some((e) => removes.has(e))) return json(400, { error: "an address can't be both added and removed in one edit" });
  if (adds.length === 0 && removes.size === 0) return json(400, { error: "add or remove at least one address" });
  const c = await openClass(db, id, t);
  if (c instanceof Response) return c;
  // (the seats, before any write, as a quick answer: the write judges them again)
  const listed = new Set((await db.prepare("SELECT email FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL").bind(id).all<{ email: string }>()).results.map((r) => r.email));
  const seatsAfter = (l: Set<string>) => l.size - [...removes].filter((e) => l.has(e)).length + adds.filter((e) => !l.has(e)).length;
  const seatsRefusal = (after: number, now: number) => json(409, { error: `this would list ${after} students; the class has ${c.seats} seats; nothing was changed`, seats: c.seats, listed: now });
  if (seatsAfter(listed) > c.seats) return seatsRefusal(seatsAfter(listed), listed.size);
  const limited = await rateHit(db, actor, t);
  if (limited) return limited;
  if (deps.beforeWrite) await deps.beforeWrite();
  // (this edit's own id, on every row it adds or removes: its event counts exactly those rows, whatever else happens in
  // the same second)
  const edit = newGrantId();
  const stmts = [
    abortUnless(db, `${OPEN_NOW} AND ${ACTOR_LIVE("?2", "?3")}`, id, actor.session, actor.id),
    // (removals first, so an edit that swaps addresses at a full class fits)
    ...[...removes].map((e) => db.prepare("UPDATE grant_emails SET removed_at = ?3, removed_by = ?4, removed_edit = ?5 WHERE grant_id = ?1 AND email = ?2 AND removed_at IS NULL").bind(id, e, t, actor.id, edit)),
    ...adds.map((e) => db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM grant_emails WHERE grant_id = ?1 AND email = ?2 AND removed_at IS NULL)").bind(id, e, t, actor.id, edit)),
    abortUnless(db, "(SELECT COUNT(*) FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL) <= (SELECT seats FROM grants WHERE id = ?1)", id),
    // (the event, in the same batch: the rows this edit added and removed, by its id)
    db.prepare(`INSERT INTO grant_class_events (grant_id, at, actor, action, detail) SELECT ?1, ?2, ?3, 'emails', 'added ' || a || ', removed ' || r FROM
      (SELECT (SELECT COUNT(*) FROM grant_emails WHERE grant_id = ?1 AND added_edit = ?4) AS a, (SELECT COUNT(*) FROM grant_emails WHERE grant_id = ?1 AND removed_edit = ?4) AS r) WHERE a + r > 0`)
      .bind(id, t, actor.id, edit),
  ];
  let res: unknown[];
  try {
    res = await db.batch(stmts);
  } catch {
    return aborted(db, actor, id, async () => {
      const l = new Set((await db.prepare("SELECT email FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL").bind(id).all<{ email: string }>()).results.map((r) => r.email));
      return seatsAfter(l) > c.seats ? seatsRefusal(seatsAfter(l), l.size) : null;
    });
  }
  const removed = res.slice(1, 1 + removes.size).reduce((k: number, r) => k + changes(r), 0), added = res.slice(1 + removes.size, 1 + removes.size + adds.length).reduce((k: number, r) => k + changes(r), 0);
  const k = await db.prepare("SELECT COUNT(*) AS n FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL").bind(id).first<{ n: number }>();
  return json(200, { listed: k?.n ?? null, added, removed });
}

/** Add, re-role or remove instructors and TAs (accounts by id), all or nothing.  An account that doesn't exist, is being
 * deleted or is disabled is not added, and keeps the role it has; a changed role is the old row's removal and a new row. */
async function editInstructors(db: D1, actor: Actor, id: string, b: Record<string, unknown>, t: number, deps: AdminDeps): Promise<Response> {
  const extra = Object.keys(b).find((k) => k !== "add" && k !== "remove");
  if (extra !== undefined) return json(400, { error: `unknown field: ${extra.slice(0, 40)}` });
  const add = b.add ?? [], remove = b.remove ?? [];
  if (!Array.isArray(add) || !Array.isArray(remove) || add.length + remove.length > INSTRUCTOR_EDIT_MAX) return json(400, { error: `add, remove: lists, at most ${INSTRUCTOR_EDIT_MAX} entries in all` });
  const adds: { account_id: string; role: string }[] = [];
  for (const a of add) {
    if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).some((k) => k !== "account_id" && k !== "role")) return json(400, { error: "add: entries { account_id, role? }" });
    const { account_id, role = "instructor" } = a as Record<string, unknown>;
    if (typeof account_id !== "string" || !ACCOUNT.test(account_id)) return json(400, { error: "add: account_id, an account id" });
    if (role !== "instructor" && role !== "ta") return json(400, { error: "add: role, 'instructor' or 'ta'" });
    adds.push({ account_id, role });
  }
  if (remove.some((r) => typeof r !== "string" || !ACCOUNT.test(r))) return json(400, { error: "remove: account ids" });
  if (new Set([...adds.map((a) => a.account_id), ...remove]).size !== adds.length + remove.length) return json(400, { error: "each account at most once per edit" });
  if (adds.length + remove.length === 0) return json(400, { error: "add or remove at least one account" });
  const c = await openClass(db, id, t);
  if (c instanceof Response) return c;
  const limited = await rateHit(db, actor, t);
  if (limited) return limited;
  if (deps.beforeWrite) await deps.beforeWrite();
  const eligible = "EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2 AND deleting IS NULL AND disabled IS NULL)";
  const edit = newGrantId();
  const stmts = [
    abortUnless(db, `${OPEN_NOW} AND ${ACTOR_LIVE("?2", "?3")}`, id, actor.session, actor.id),
    ...remove.map((a) => db.prepare("UPDATE grant_instructors SET removed_at = ?3, removed_by = ?4, removed_edit = ?5 WHERE grant_id = ?1 AND account_id = ?2 AND removed_at IS NULL").bind(id, a, t, actor.id, edit)),
    // (an added account already listed in another role: its old row is removed first, in the same batch, and only when
    // the new row can be added: an account that can't hold a role keeps the one it has)
    ...adds.flatMap((a) => [
      db.prepare(`UPDATE grant_instructors SET removed_at = ?3, removed_by = ?4, removed_edit = ?6 WHERE grant_id = ?1 AND account_id = ?2 AND removed_at IS NULL AND role <> ?5 AND ${eligible}`).bind(id, a.account_id, t, actor.id, a.role, edit),
      db.prepare(`INSERT INTO grant_instructors (grant_id, account_id, role, added_at, added_by, added_edit) SELECT ?1, ?2, ?5, ?3, ?4, ?6
        WHERE NOT EXISTS (SELECT 1 FROM grant_instructors WHERE grant_id = ?1 AND account_id = ?2 AND removed_at IS NULL) AND ${eligible}`).bind(id, a.account_id, t, actor.id, a.role, edit),
    ]),
    db.prepare(`INSERT INTO grant_class_events (grant_id, at, actor, action, detail) SELECT ?1, ?2, ?3, 'instructors', 'added ' || a || ', removed ' || r FROM
      (SELECT (SELECT COUNT(*) FROM grant_instructors WHERE grant_id = ?1 AND added_edit = ?4) AS a, (SELECT COUNT(*) FROM grant_instructors WHERE grant_id = ?1 AND removed_edit = ?4) AS r) WHERE a + r > 0`)
      .bind(id, t, actor.id, edit),
  ];
  try {
    await db.batch(stmts);
  } catch {
    return aborted(db, actor, id, async () => null);
  }
  const instructors = (await db.prepare("SELECT account_id, role, added_at FROM grant_instructors WHERE grant_id = ?1 AND removed_at IS NULL ORDER BY added_at, id").bind(id).all()).results;
  return json(200, { instructors });
}

/** Raise a class's storage per student (never lower it: William, Dec 5 2026, "maybe it can only be raised"), all or
 * nothing: a request below the storage at the write is 409, and the event records the value the write replaced. */
async function raiseStorage(db: D1, actor: Actor, id: string, b: Record<string, unknown>, t: number, deps: AdminDeps): Promise<Response> {
  const extra = Object.keys(b).find((k) => k !== "storage_bytes");
  if (extra !== undefined) return json(400, { error: `unknown field: ${extra.slice(0, 40)}` });
  const s = b.storage_bytes;
  if (!(Number.isSafeInteger(s) && (s as number) >= 0 && (s as number) <= GRANT_STORAGE_MAX)) return json(400, { error: `storage_bytes: a whole number, 0 to ${GRANT_STORAGE_MAX}` });
  const c = await openClass(db, id, t);
  if (c instanceof Response) return c;
  const lower = (now: number) => json(409, { error: "a class's storage can only be raised", storage_bytes: now });
  if ((s as number) < c.storage_bytes) return lower(c.storage_bytes);
  if ((s as number) > c.storage_bytes) {
    const limited = await rateHit(db, actor, t);
    if (limited) return limited;
    if (deps.beforeWrite) await deps.beforeWrite();
    try {
      await db.batch([
        abortUnless(db, `${OPEN_NOW} AND ${ACTOR_LIVE("?2", "?3")}`, id, actor.session, actor.id),
        abortUnless(db, "(SELECT storage_bytes FROM grant_classes WHERE grant_id = ?1) <= ?2", id, s),
        // (the event before the update, so its detail is the value the update replaces, read inside this batch)
        db.prepare("INSERT INTO grant_class_events (grant_id, at, actor, action, detail) SELECT ?1, ?2, ?3, 'storage', storage_bytes || ' -> ' || CAST(?4 AS INTEGER) FROM grant_classes WHERE grant_id = ?1 AND storage_bytes < ?4").bind(id, t, actor.id, s),
        db.prepare("UPDATE grant_classes SET storage_bytes = ?2 WHERE grant_id = ?1 AND storage_bytes < ?2").bind(id, s),
      ]);
    } catch {
      return aborted(db, actor, id, async () => {
        const now = await db.prepare("SELECT storage_bytes FROM grant_classes WHERE grant_id = ?1").bind(id).first<{ storage_bytes: number }>();
        return now && now.storage_bytes > (s as number) ? lower(now.storage_bytes) : null;
      });
    }
  }
  const row = await db.prepare(`SELECT ${CLASS_COLS} FROM grants g JOIN grant_classes c ON c.grant_id = g.id WHERE g.id = ?1`).bind(id).first();
  return json(200, { class: row });
}
