// ci: web-sync.1 order=18
// Classes (web/cloud/share/classes.ts, migration 0020; sagebrush#4142) with WorkOS sign-in, in Miniflare with a real D1:
// a class made, retried and refused; its list edited (malformed lines refuse the whole edit, the seats bound it, a
// retry changes nothing); a listed student's limits (its fresh verified address, exactly; never its holder's); its
// storage raised and never lowered; its instructors; its end (removal, revocation, the window); the purge and the
// 90-day retention; and the admin checks shared with the grant routes.  Sessions are /auth/dev's (DEV), whose
// reauth_ms the rows move in D1 directly; identities and their verified addresses are written straight into D1.
//
//   node web/cloud/share/test-classes.mjs
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { migrations } from "./migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };

const SITE = "https://sagebrush.test";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ADMIN2 = "abababab-abab-4bab-8bab-abababababab", ADMIN3 = "acacacac-acac-4cac-8cac-acacacacacac", ADMIN4 = "adadadad-adad-4dad-8dad-adadadadadad";
const PROF = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", TA = "b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0";
const S1 = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1", S2 = "c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2", S3 = "c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3";
const STALE = "c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4", NOBODY = "c5c5c5c5-c5c5-4c5c-8c5c-c5c5c5c5c5c5", GONE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const GiB = 1024 ** 3, FREE = 256 * 1024 * 1024, DAY = 86400;
const nowS = () => Math.floor(Date.now() / 1000);
const sha = (s) => createHash("sha256").update(s).digest("hex");

// (classes.ts and grants.ts themselves, for the rows that call a route directly with a hook just before its write)
const tmp = mkdtempSync(join(tmpdir(), "classes-"));
writeFileSync(join(tmp, "classes.mjs"), execFileSync("bun", ["build", join(here, "classes.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
writeFileSync(join(tmp, "grants.mjs"), execFileSync("bun", ["build", join(here, "grants.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const K = await import(pathToFileURL(join(tmp, "classes.mjs")).href), G = await import(pathToFileURL(join(tmp, "grants.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

const script = execFileSync("bun", ["build", join(here, "test-identity-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
const base = { AUTH_PROVIDER: "workos", AUTH_ENV: "test", AUTH_ORIGIN: SITE, WORKOS_CLIENT_ID: "client_01TESTCLIENT", WORKOS_ISSUER: "https://api.workos.test/user_management/client_01TESTCLIENT", WORKOS_API_KEY: "sk_test_x",
  REFRESH_KEYS: `v1:${Buffer.alloc(32, 7).toString("base64")}`, SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", SAGEBRUSH_ADMINS: [ADMIN, ADMIN2, ADMIN3, ADMIN4].join(",") };
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "share", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings: base, outboundService: () => new Response("no", { status: 599 }) }] }));
const db = await mf.getD1Database("SHARE_DB");
for (const { path } of migrations())
  for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();

const fetchAt = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const cookieOf = (r) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
/** a DEV session for the account, re-authenticated `ago` ms ago (null: never) */
async function sessionFor(account, ago = 1000) {
  const r = await fetchAt("/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id: account }) });
  const c = cookieOf(r);
  await db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(sha(c.slice(c.indexOf("=") + 1)), ago === null ? null : Date.now() - ago).run();
  return c;
}
const post = (path, cookie, body, headers = {}) => fetchAt(path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...(cookie ? { cookie } : {}), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const get = (path, cookie) => fetchAt(path, { headers: cookie ? { cookie } : {} });
const body = async (r) => { try { return await r.json(); } catch { return null; } };
const limitsOf = async (cookie) => (await body(await get("/api/share/me", cookie)))?.limits;
let rq = 0;
const reqId = () => `class-${++rq}-${Date.now().toString(36)}`;
/** an identity of the account with a verified address, confirmed `ago` seconds ago */
let ident = 0;
const identity = (account, email, ago = 60) => db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, last_used, email, email_at, email_obs) VALUES (?1, 'https://api.workos.test', ?2, ?3, 1, 1, ?4, ?5, 1)")
  .bind(`ident-${++ident}`, `user_${ident}`, account, email, nowS() - ago).run();
const rows = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
const one = async (sql, ...a) => db.prepare(sql).bind(...a).first();

for (const a of [PROF, TA, S1, S2, S3, STALE, NOBODY, GONE]) await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(a).run();
await db.prepare("UPDATE accounts SET deleting = 1 WHERE account_id = ?1").bind(GONE).run();
await identity(S1, "ada@uni.test");
await identity(S2, "grace@uni.test");
await identity(S3, "s3@uni.test");
await identity(STALE, "stale@uni.test", 32 * DAY);
const admin = await sessionFor(ADMIN);
const term = nowS() + 60 * DAY;

// ---- C: making a class
let cls;
{
  const rid = reqId();
  const make = { request_id: rid, holder: PROF, title: "Math 101, winter", seats: 3, term_ends_at: term };
  const r = await post("/api/admin/classes", admin, make);
  const b = await body(r);
  cls = b?.class;
  ok(r.status === 201 && cls?.seats === 3 && cls.term_ends_at === term && cls.valid_until === term + 30 * DAY && cls.storage_bytes === GiB && cls.holder === PROF && cls.title === "Math 101, winter",
    `C1 a class: 201, its window the term plus 30 days, 1 GiB per student by default (${r.status})`, b);
  const g = await one("SELECT storage_bytes, seats, source, note FROM grants WHERE id = ?1", cls.id);
  ok(g?.storage_bytes === null && g.seats === 3 && g.source === "admin", "C1 its grant gives seats and nothing else to the holder", g);
  ok((await one("SELECT COUNT(*) AS n FROM grant_audit WHERE grant_id = ?1 AND action = 'create'", cls.id))?.n === 1, "C1 one create audit row");
  const again = await post("/api/admin/classes", admin, make);
  ok(again.status === 200 && (await body(again))?.class?.id === cls.id, `C2 an exact retry: the same class (${again.status})`);
  ok((await post("/api/admin/classes", admin, { ...make, seats: 4 })).status === 409, "C2 the same request_id with another body: 409");
  const plain = reqId();
  await post("/api/admin/grants", admin, { request_id: plain, account_id: PROF, storage_bytes: GiB, valid_until: nowS() + DAY });
  ok((await post("/api/admin/classes", admin, { ...make, request_id: plain })).status === 409, "C2 a request_id a plain grant used: 409, never a class's retry");
  const before = await one("SELECT (SELECT COUNT(*) FROM grants) g, (SELECT COUNT(*) FROM grant_classes) c");
  for (const [what, b2] of [
    ["no title", { ...make, request_id: reqId(), title: "  " }], ["no seats", { ...make, request_id: reqId(), seats: 0 }], ["1001 seats", { ...make, request_id: reqId(), seats: 1001 }],
    ["a term long over", { ...make, request_id: reqId(), term_ends_at: nowS() - 31 * DAY }], ["a window past 2 years", { ...make, request_id: reqId(), term_ends_at: nowS() + 800 * DAY }],
    ["a fractional term", { ...make, request_id: reqId(), term_ends_at: term + 0.5 }], ["an unknown field", { ...make, request_id: reqId(), gpu: true }],
    ["storage past 1 TiB", { ...make, request_id: reqId(), storage_bytes: 2 ** 41 }], ["a holder that isn't an id", { ...make, request_id: reqId(), holder: "prof" }],
  ]) ok((await post("/api/admin/classes", admin, b2)).status === 400, `C3 refused: ${what}`);
  ok((await post("/api/admin/classes", admin, { ...make, request_id: reqId(), holder: GONE })).status === 404, "C3 a holder being deleted: 404");
  const after = await one("SELECT (SELECT COUNT(*) FROM grants) g, (SELECT COUNT(*) FROM grant_classes) c");
  ok(after.g === before.g && after.c === before.c, "C3 every refusal wrote nothing", { before, after });
  ok((await limitsOf(await sessionFor(PROF)))?.storage_bytes === GiB, "C4 the holder's limits are its own grant's, never the class's (its plain 1 GiB grant)");
  // (a holder with no grant of its own: still the free plan, and not even a grant tier)
  ok((await post("/api/admin/classes", admin, { ...make, request_id: reqId(), holder: TA })).status === 201, "C4 a class held by an account with no grants");
  const t4 = await limitsOf(await sessionFor(TA));
  ok(t4?.tier === "free" && t4.storage_bytes === FREE, "C4 holding a class gives its holder nothing: the free plan, its tier free", t4);
}

// ---- A: the admin checks, shared with the grant routes (grants.ts adminGate)
{
  const path = `/api/admin/classes/${cls.id}/emails`, edit = { add: ["x@uni.test"] };
  ok((await post(path, null, edit)).status === 401, "A1 no session: 401");
  ok((await post(path, await sessionFor(S1), edit)).status === 403, "A1 not an admin: 403");
  ok((await post(path, await sessionFor(ADMIN2, 10 * 60_000), edit)).status === 401, "A1 an admin whose re-authentication is stale: 401");
  ok((await post(path, admin, edit, { origin: "https://evil.test" })).status === 403, "A1 another origin: 403");
  ok((await get(`/api/admin/classes/${cls.id}`, await sessionFor(S2))).status === 403, "A1 a read, not an admin: 403");
  ok((await rows("SELECT 1 FROM grant_emails WHERE grant_id = ?1", cls.id)).length === 0, "A1 nothing was listed");
  ok((await fetchAt("/api/admin/classes", { method: "DELETE", headers: { cookie: admin } })).status === 405, "A2 another method: 405");
  ok((await get("/api/admin/classes", admin)).status === 405, "A2 GET without an id: 405");
  ok((await post(`/api/admin/classes/${"a".repeat(26)}/emails`, admin, edit)).status === 404, "A2 no such class: 404");
  ok((await post(`/api/admin/classes/${cls.id}/other`, admin, edit)).status === 404, "A2 another part: the router's 404");
}

// ---- E: editing the list
{
  const path = `/api/admin/classes/${cls.id}/emails`;
  let r = await post(path, admin, { add: ["ada@uni.test", "not an address", "@uni.test", "grace@uni.test", "uni.test"] });
  let b = await body(r);
  ok(r.status === 400 && b?.refused?.map((x) => x.line).join() === "2,3,5", `E1 malformed lines refuse the whole edit, by line (${r.status})`, b);
  ok((await rows("SELECT 1 FROM grant_emails WHERE grant_id = ?1", cls.id)).length === 0, "E1 nothing was listed");
  r = await post(path, admin, { add: ["  Ada@Uni.TEST ", "grace@uni.test", "grace@uni.test"] });
  b = await body(r);
  ok(r.status === 200 && b?.listed === 2 && b.added === 2, `E2 added, trimmed and lowercased, duplicates once (${r.status})`, b);
  ok((await rows("SELECT email FROM grant_emails WHERE grant_id = ?1 ORDER BY email", cls.id)).map((x) => x.email).join() === "ada@uni.test,grace@uni.test", "E2 the rows");
  b = await body(await post(path, admin, { add: ["ada@uni.test"], remove: ["nobody@uni.test"] }));
  ok(b?.added === 0 && b.removed === 0 && b.listed === 2, "E3 adding one listed and removing one not listed change nothing (a retry is safe)", b);
  r = await post(path, admin, { add: ["s3@uni.test", "x1@uni.test"] });
  ok(r.status === 409 && (await rows("SELECT 1 FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL", cls.id)).length === 2, `E4 past the seats (2 + 2 > 3): 409, nothing listed (${r.status})`);
  ok((await post(path, admin, { add: ["s3@uni.test"] })).status === 200, "E4 to the seats exactly: fine");
  b = await body(await post(path, admin, { add: ["x2@uni.test"], remove: ["grace@uni.test"] }));
  ok(b?.added === 1 && b.removed === 1 && b.listed === 3, "E4 a swap at a full class fits (removals first)", b);
  ok((await post(path, admin, { add: ["a@uni.test"], remove: ["a@uni.test"] })).status === 400, "E5 one address both added and removed: 400");
  ok((await post(path, admin, {})).status === 400, "E5 an empty edit: 400");
  ok((await post(path, admin, { add: Array.from({ length: 1001 }, (_, i) => `u${i}@uni.test`) })).status === 400, "E5 more than 1000 at once: 400");
  ok((await post(path, admin, { add: "ada@uni.test" })).status === 400, "E5 not a list: 400");
  const big = JSON.stringify({ add: Array.from({ length: 1000 }, (_, i) => `student-number-${i}@a-long-school-domain-name.test`) });
  ok(big.length > 4096 && big.length < 65536 && (await post(path, admin, big)).status === 409, "E6 a 1000-address body past the grant routes' 4 KiB is read (and refused for the seats)");
  ok((await post(path, admin, JSON.stringify({ add: ["a".repeat(70000) + "@x.test"] }))).status === 413, "E6 past 64 KiB: 413");
  ok((await rows("SELECT action, detail FROM grant_class_events WHERE grant_id = ?1 AND action = 'emails'", cls.id)).length === 3, "E7 one event per edit that changed something, none for the rest");
  ok(!(await rows("SELECT detail FROM grant_class_events WHERE grant_id = ?1", cls.id)).some((x) => (x.detail ?? "").includes("@")), "E7 no address in any event");
  // (back to: ada, s3, x2)
}

// ---- L: a listed student's limits
{
  ok((await limitsOf(await sessionFor(S1)))?.storage_bytes === GiB, "L1 a listed student (its verified address, written in another case): the class's 1 GiB");
  ok((await limitsOf(await sessionFor(S2)))?.storage_bytes === FREE, "L1 a removed address: the free plan");
  ok((await limitsOf(await sessionFor(S3)))?.storage_bytes === GiB, "L1 another listed student: 1 GiB");
  await post(`/api/admin/classes/${cls.id}/emails`, admin, { remove: ["x2@uni.test"], add: ["stale@uni.test"] });
  ok((await limitsOf(await sessionFor(STALE)))?.storage_bytes === FREE, "L2 an address confirmed 32 days ago doesn't count");
  await db.prepare("UPDATE identities SET email_at = ?2 WHERE account_id = ?1").bind(STALE, nowS() - 60).run();
  ok((await limitsOf(await sessionFor(STALE)))?.storage_bytes === GiB, "L2 control: confirmed again, it counts");
  await identity(NOBODY, "ada@uni.test.evil");
  ok((await limitsOf(await sessionFor(NOBODY)))?.storage_bytes === FREE, "L3 an address that only contains a listed one: never");
  await db.prepare("UPDATE identities SET email = 'ADA@uni.test' WHERE account_id = ?1").bind(NOBODY).run();
  ok((await limitsOf(await sessionFor(NOBODY)))?.storage_bytes === FREE, "L3 a stored address not lowercased (never written so) doesn't match");
}

// ---- S: storage per student, raised only
{
  const path = `/api/admin/classes/${cls.id}/storage`;
  let r = await post(path, admin, { storage_bytes: 2 * GiB });
  ok(r.status === 200 && (await body(r))?.class?.storage_bytes === 2 * GiB, `S1 raised to 2 GiB (${r.status})`);
  ok((await limitsOf(await sessionFor(S1)))?.storage_bytes === 2 * GiB, "S1 the student sees it at its next request");
  r = await post(path, admin, { storage_bytes: GiB });
  ok(r.status === 409 && (await one("SELECT storage_bytes FROM grant_classes WHERE grant_id = ?1", cls.id))?.storage_bytes === 2 * GiB, `S2 lowered: 409, unchanged (${r.status})`);
  ok((await post(path, admin, { storage_bytes: 2 * GiB })).status === 200, "S2 the same value: 200, nothing written");
  { const ev = (await rows("SELECT detail FROM grant_class_events WHERE grant_id = ?1 AND action = 'storage'", cls.id)).map((x) => x.detail).join(); ok(ev === `${GiB} -> ${2 * GiB}`, "S3 one storage event", ev); }
}

// ---- I: instructors and TAs
{
  const path = `/api/admin/classes/${cls.id}/instructors`;
  let b = await body(await post(path, admin, { add: [{ account_id: PROF }, { account_id: TA, role: "ta" }, { account_id: GONE }] }));
  ok(b?.instructors?.map((x) => `${x.account_id === PROF ? "prof" : "ta"}:${x.role}`).join() === "prof:instructor,ta:ta", "I1 an instructor and a TA; an account being deleted isn't added", b);
  b = await body(await post(path, admin, { add: [{ account_id: TA, role: "instructor" }] }));
  ok(b?.instructors?.find((x) => x.account_id === TA)?.role === "instructor" && (await rows("SELECT 1 FROM grant_instructors WHERE account_id = ?1", TA)).length === 2, "I2 a changed role: the old row removed, a new row", b);
  b = await body(await post(path, admin, { remove: [TA] }));
  ok(b?.instructors?.length === 1, "I3 removed", b);
  ok((await post(path, admin, { add: [{ account_id: PROF, role: "owner" }] })).status === 400, "I4 a role outside instructor and ta: 400");
  ok((await post(path, admin, { add: [{ account_id: PROF }], remove: [PROF] })).status === 400, "I4 one account twice: 400");
  const g = await body(await get(`/api/admin/classes/${cls.id}`, admin));
  ok(g?.students?.map((x) => `${x.email}:${x.signed_in}`).join() === "ada@uni.test:true,s3@uni.test:true,stale@uni.test:true" && !JSON.stringify(g.students).includes(S1),
    "I5 the read: each student's address and whether it has signed in, never an account id", g?.students);
  // (sagebrush#4646: signed_in is a badge that stays; an address confirmed 32 days ago no longer counts for storage, as
  // L2, yet still reads as signed in; and an identity without a verified address doesn't)
  await db.prepare("UPDATE identities SET email_at = ?2 WHERE account_id = ?1").bind(STALE, nowS() - 32 * DAY).run();
  const g2 = await body(await get(`/api/admin/classes/${cls.id}`, admin));
  ok(g2?.students?.map((x) => `${x.email}:${x.signed_in}`).join() === "ada@uni.test:true,s3@uni.test:true,stale@uni.test:true"
    && (await limitsOf(await sessionFor(STALE)))?.storage_bytes === FREE, "I5 an address confirmed 32 days ago: still signed in, but no storage", g2?.students);
  await db.prepare("UPDATE identities SET email = NULL WHERE account_id = ?1").bind(STALE).run();
  const g3 = await body(await get(`/api/admin/classes/${cls.id}`, admin));
  ok(g3?.students?.find((x) => x.email === "stale@uni.test")?.signed_in === false, "I5 control: no identity has the address, not signed in", g3?.students);
  await db.prepare("UPDATE identities SET email = 'stale@uni.test', email_at = ?2 WHERE account_id = ?1").bind(STALE, nowS() - 60).run();
}

// ---- N: a class ends
{
  const path = `/api/admin/classes/${cls.id}/emails`;
  await post(path, admin, { remove: ["s3@uni.test"] });
  ok((await limitsOf(await sessionFor(S3)))?.storage_bytes === FREE, "N1 an address removed: the free plan at the next request");
  const r = await post(`/api/admin/grants/${cls.id}/revoke`, admin, { reason: "end of term" });
  ok(r.status === 200, `N2 "end the course" is the grant's revocation (${r.status})`);
  ok((await limitsOf(await sessionFor(S1)))?.storage_bytes === FREE, "N2 a revoked class gives nothing");
  ok((await post(path, admin, { add: ["new@uni.test"] })).status === 409, "N2 a revoked class's list can't change");
  ok((await post(`/api/admin/classes/${cls.id}/storage`, admin, { storage_bytes: 3 * GiB })).status === 409, "N2 nor its storage");
  // (a class whose window passed: made, then moved back in D1)
  const b = await body(await post("/api/admin/classes", await sessionFor(ADMIN3), { request_id: reqId(), holder: PROF, title: "Old", seats: 2, term_ends_at: term }));
  await post(`/api/admin/classes/${b.class.id}/emails`, await sessionFor(ADMIN3), { add: ["ada@uni.test"] });
  ok((await limitsOf(await sessionFor(S1)))?.storage_bytes === GiB, "N3 control: listed in another class, 1 GiB");
  await db.prepare("UPDATE grants SET valid_from = ?2, valid_until = ?3 WHERE id = ?1").bind(b.class.id, nowS() - 200 * DAY, nowS() - 100 * DAY).run();
  ok((await limitsOf(await sessionFor(S1)))?.storage_bytes === FREE, "N3 a class whose window passed gives nothing");
  // (retention: the old class ended 100 days ago, the revoked one 10 days ago, well inside its 90)
  await db.prepare("UPDATE grants SET revoked_at = ?2 WHERE id = ?1").bind(cls.id, nowS() - 10 * DAY).run();
  await fetchAt("/__scheduled", { method: "POST" });
  ok((await rows("SELECT email FROM grant_emails WHERE grant_id = ?1", b.class.id)).every((x) => x.email === "removed"), "R1 90 days after a class ended, its addresses become 'removed'");
  ok((await rows("SELECT 1 FROM grant_class_events WHERE grant_id = ?1 AND action = 'retention'", b.class.id)).length === 1, "R1 with one retention event");
  ok((await rows("SELECT email FROM grant_emails WHERE grant_id = ?1 AND email <> 'removed'", cls.id)).length > 0, "R1 a class that ended 10 days ago keeps its list");
  await fetchAt("/__scheduled", { method: "POST" });
  ok((await rows("SELECT 1 FROM grant_class_events WHERE grant_id = ?1 AND action = 'retention'", b.class.id)).length === 1, "R1 a second run adds nothing");
}

// ---- P: the purge
{
  const a = await sessionFor(ADMIN3);
  const b = await body(await post("/api/admin/classes", a, { request_id: reqId(), holder: PROF, title: "Purge", seats: 5, term_ends_at: term }));
  await post(`/api/admin/classes/${b.class.id}/emails`, a, { add: ["grace@uni.test", "other@uni.test"] });
  await post(`/api/admin/classes/${b.class.id}/instructors`, a, { add: [{ account_id: S2, role: "ta" }] });
  const s = await sessionFor(S2);
  const r = await post("/api/share/delete-everything", s, { confirm: "delete" });
  ok(r.status < 300, `P1 the student deletes everything (${r.status})`);
  const left = await rows("SELECT email, removed_by FROM grant_emails WHERE grant_id = ?1 ORDER BY id", b.class.id);
  ok(left[0]?.email === "removed" && left[0].removed_by === "purge" && left[1]?.email === "other@uni.test", "P1 its address leaves the list ('removed'); the others stay", left);
  ok((await rows("SELECT 1 FROM grant_emails WHERE email LIKE 'grace@%'")).length === 0, "P1 its address is nowhere in any list");
  ok((await rows("SELECT 1 FROM grant_instructors WHERE account_id = ?1", S2)).length === 0 && (await rows("SELECT 1 FROM grant_instructors WHERE grant_id = ?1 AND removed_by = 'purge'", b.class.id)).length === 1,
    "P2 its instructor row is removed and no longer names it");
}

// ---- H: the holder's purge leaves its classes to their students
{
  const a = await sessionFor(ADMIN3);
  const HOLDER = "c6c6c6c6-c6c6-4c6c-8c6c-c6c6c6c6c6c6", KID = "c7c7c7c7-c7c7-4c7c-8c7c-c7c7c7c7c7c7";
  for (const x of [HOLDER, KID]) await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(x).run();
  await identity(KID, "kid@uni.test");
  const c = (await body(await post("/api/admin/classes", a, { request_id: reqId(), holder: HOLDER, title: "Kept", seats: 2, term_ends_at: term }))).class;
  await post(`/api/admin/classes/${c.id}/emails`, a, { add: ["kid@uni.test"] });
  ok((await limitsOf(await sessionFor(KID)))?.storage_bytes === GiB, "H1 control: listed, 1 GiB");
  const r = await post("/api/share/delete-everything", await sessionFor(HOLDER), { confirm: "delete" });
  ok(r.status < 300, `H1 the holder deletes everything (${r.status})`);
  const g = await one("SELECT account_id, revoked_at, note, source_ref FROM grants WHERE id = ?1", c.id);
  ok(g?.revoked_at === null && g.account_id !== HOLDER && g.note === "removed" && g.source_ref === `purged:${c.id}`, "H1 the class isn't revoked; its holder and title are anonymized", g);
  ok((await limitsOf(await sessionFor(KID)))?.storage_bytes === GiB, "H1 its student keeps the class storage");
  ok((await rows("SELECT 1 FROM grant_audit WHERE grant_id = ?1 AND action = 'revoke'", c.id)).length === 0, "H1 no revoke audit row for it");
}

// ---- X: Codex #4634 round 1, each item's row
{
  const ADMINX = ADMIN2;
  const live = await sessionFor(ADMINX);
  const h = sha(live.slice(live.indexOf("=") + 1));
  const deps = (beforeWrite) => ({ session: async () => ({ kind: "ok", id: ADMINX, session: h, reauthMs: Date.now(), freshUntil: Date.now() + 900_000 }), now: () => Date.now(), sha256Hex: async (x) => sha(x), sameSite: () => true, beforeWrite });
  const call = (path, b, before) => K.handleClassesAdmin(new Request(SITE + path, { method: "POST", headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(JSON.stringify(b))) }, body: JSON.stringify(b) }), new URL(SITE + path), db, ADMINX, deps(before));
  const make = async (over = {}) => (await body(await call("/api/admin/classes", { request_id: reqId(), holder: PROF, title: "X", seats: 2, term_ends_at: term, ...over }))).class;
  const listOf = async (id) => (await rows("SELECT email FROM grant_emails WHERE grant_id = ?1 AND removed_at IS NULL ORDER BY email", id)).map((x) => x.email).join();
  const events = async (id) => (await rows("SELECT action, detail FROM grant_class_events WHERE grant_id = ?1 ORDER BY id", id)).map((x) => `${x.action}:${x.detail}`);

  // (1) the read's cost doesn't grow with unrelated grants
  const meta = [];
  const metered = { prepare: (sql) => ({ bind: (...a) => ({ first: async () => { const r = await db.prepare(sql).bind(...a).all(); meta.push(r.meta); return r.results[0] ?? null; } }) }) };
  await G.grantTotals(metered, S1, nowS());
  const before = meta.pop()?.rows_read;
  for (let i = 0; i < 400; i++) await db.prepare("INSERT INTO grants (id, account_id, storage_bytes, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 1, ?4, ?3, 'admin', ?1, 1, 'x')")
    .bind(String(i).padStart(26, "q").replace(/[0-9]/g, (d) => "abcdefghij"[d]), TA, nowS() + DAY, nowS() - 60).run();
  await G.grantTotals(metered, S1, nowS());
  const after = meta.pop()?.rows_read;
  ok(Number.isSafeInteger(before) && after - before < 20, `X1 an account's limits read doesn't scan unrelated grants (rows read ${before} -> ${after} with 400 more grants)`);

  // (2) a swap that would pass the seats when it reaches D1: 409, nothing changed
  let c = await make();
  await call(`/api/admin/classes/${c.id}/emails`, { add: ["one@uni.test"] });
  let r = await call(`/api/admin/classes/${c.id}/emails`, { remove: ["one@uni.test"], add: ["two@uni.test", "three@uni.test"] },
    async () => { await db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, 'filler@uni.test', 1, 'x', 'seed')").bind(c.id).run(); });
  ok(r.status === 409 && (await listOf(c.id)) === "filler@uni.test,one@uni.test", `X2 a concurrent fill makes the swap pass the seats: 409, both addresses stay (${r.status}, ${await listOf(c.id)})`);

  // (3) the class's window ends while edits are in flight: three 409s, nothing changed
  c = await make();
  const expire = async () => { await db.prepare("UPDATE grants SET valid_from = ?2, valid_until = ?3 WHERE id = ?1").bind(c.id, nowS() - 60, nowS() - 1).run(); };
  const restore = async () => db.prepare("UPDATE grants SET valid_until = ?2 WHERE id = ?1").bind(c.id, term + 30 * DAY).run();
  const s3 = [];
  for (const [part, b] of [["emails", { add: ["late@uni.test"] }], ["instructors", { add: [{ account_id: TA }] }], ["storage", { storage_bytes: 2 * GiB }]]) {
    await restore();
    s3.push((await call(`/api/admin/classes/${c.id}/${part}`, b, expire)).status);
  }
  await restore();
  const st = await one("SELECT storage_bytes FROM grant_classes WHERE grant_id = ?1", c.id);
  ok(s3.join() === "409,409,409" && (await listOf(c.id)) === "" && (await rows("SELECT 1 FROM grant_instructors WHERE grant_id = ?1", c.id)).length === 0 && st.storage_bytes === GiB,
    `X3 edits reaching D1 after the window ends: 409 each, nothing changed (${s3})`);

  // (4) the class is revoked while edits are in flight: three 409s
  const s4 = [];
  for (const [part, b] of [["emails", { add: ["late@uni.test"] }], ["instructors", { add: [{ account_id: TA }] }], ["storage", { storage_bytes: 2 * GiB }]]) {
    c = await make();
    s4.push((await call(`/api/admin/classes/${c.id}/${part}`, b, async () => { await db.prepare("UPDATE grants SET revoked_at = 1, revoked_by = 'x' WHERE id = ?1").bind(c.id).run(); })).status);
  }
  ok(s4.join() === "409,409,409", `X4 edits reaching D1 after a revocation: 409 each (${s4})`);

  // (5) the event can't be written: the edit isn't either, and its retry writes both
  c = await make();
  const breakEvents = async () => { await db.prepare("ALTER TABLE grant_class_events RENAME TO grant_class_events_off").run(); };
  r = await call(`/api/admin/classes/${c.id}/emails`, { add: ["atomic@uni.test"] }, breakEvents);
  await db.prepare("ALTER TABLE grant_class_events_off RENAME TO grant_class_events").run();
  ok(r.status === 503 && (await listOf(c.id)) === "", `X5 an event that can't be written: 503 and no address (${r.status})`);
  r = await call(`/api/admin/classes/${c.id}/emails`, { add: ["atomic@uni.test"] });
  ok(r.status === 200 && (await listOf(c.id)) === "atomic@uni.test" && (await events(c.id)).join() === "emails:added 1, removed 0", "X5 its retry writes the address and its event", await events(c.id));
  r = await call(`/api/admin/classes/${c.id}/instructors`, { add: [{ account_id: TA }] }, breakEvents);
  await db.prepare("ALTER TABLE grant_class_events_off RENAME TO grant_class_events").run();
  ok(r.status === 503 && (await rows("SELECT 1 FROM grant_instructors WHERE grant_id = ?1", c.id)).length === 0, `X5 an instructor edit whose event can't be written: 503, no row (${r.status})`);

  // (6) storage raised concurrently: the event names the value replaced; a request below the value at the write: 409
  c = await make();
  r = await call(`/api/admin/classes/${c.id}/storage`, { storage_bytes: 3 * GiB }, async () => { await db.prepare("UPDATE grant_classes SET storage_bytes = ?2 WHERE grant_id = ?1").bind(c.id, 2 * GiB).run(); });
  ok(r.status === 200 && (await events(c.id)).join() === `storage:${2 * GiB} -> ${3 * GiB}`, "X6 the event records the value the write replaced", await events(c.id));
  r = await call(`/api/admin/classes/${c.id}/storage`, { storage_bytes: 4 * GiB }, async () => { await db.prepare("UPDATE grant_classes SET storage_bytes = ?2 WHERE grant_id = ?1").bind(c.id, 5 * GiB).run(); });
  ok(r.status === 409 && (await body(r))?.storage_bytes === 5 * GiB, `X6 a raise below the storage at the write: 409 (${r.status})`);

  // (7) re-roling a disabled instructor keeps its role
  c = await make();
  await call(`/api/admin/classes/${c.id}/instructors`, { add: [{ account_id: TA, role: "instructor" }] });
  await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(TA).run();
  await call(`/api/admin/classes/${c.id}/instructors`, { add: [{ account_id: TA, role: "ta" }] });
  await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(TA).run();
  ok((await rows("SELECT role FROM grant_instructors WHERE grant_id = ?1 AND removed_at IS NULL", c.id)).map((x) => x.role).join() === "instructor", "X7 a disabled instructor re-roled keeps its instructor role");

  // (9) addresses: dot-atoms only
  c = await make({ seats: 10 });
  r = await call(`/api/admin/classes/${c.id}/emails`, { add: ["valid@uni.test", "a..b@uni.test", ".@uni.test", ".lead@uni.test", "trail.@uni.test", "x@uni..test", "x@-uni.test"] });
  ok(r.status === 400 && (await body(r))?.refused?.map((x) => x.line).join() === "2,3,4,5,6,7" && (await listOf(c.id)) === "", `X9 doubled, leading and trailing dots, a bad domain: refused by line (${r.status})`);
  ok((await call(`/api/admin/classes/${c.id}/emails`, { add: ["o'neil@uni.test", "first.last+tag@sub.uni.test"] })).status === 200, "X9 an apostrophe, a dot and a plus in the local part are valid");

  // (10) the 1000-address cap counts adds and removes together
  r = await call(`/api/admin/classes/${c.id}/emails`, { add: Array.from({ length: 501 }, (_, i) => `a${i}@uni.test`), remove: Array.from({ length: 500 }, (_, i) => `r${i}@uni.test`) });
  ok(r.status === 400, `X10 501 additions and 500 removals: 400 (${r.status})`);

  // (backlog) an upcoming class can be set up; a term past 2100 is refused
  c = await make({ valid_from: nowS() + 10 * DAY });
  ok((await call(`/api/admin/classes/${c.id}/emails`, { add: ["early@uni.test"] })).status === 200, "B1 an upcoming class's list can be set up before it starts");
  ok((await call("/api/admin/classes", { request_id: reqId(), holder: PROF, title: "X", seats: 2, term_ends_at: 9007199254740991, valid_from: 9007199254654591 })).status === 400, "B2 a term end past 2100: 400");

  // (final round 1) each event counts exactly its own edit's rows: a retry in the same second writes no event, and two
  // overlapping edits each count their own row.  (Another admin from here: the rows above spent ADMIN2's rate)
  {
  const live4 = await sessionFor(ADMIN4);
  const h4 = sha(live4.slice(live4.indexOf("=") + 1));
  const deps4 = (beforeWrite) => ({ session: async () => ({ kind: "ok", id: ADMIN4, session: h4, reauthMs: Date.now(), freshUntil: Date.now() + 900_000 }), now: () => Date.now(), sha256Hex: async (x) => sha(x), sameSite: () => true, beforeWrite });
  const call = (path, b, before) => K.handleClassesAdmin(new Request(SITE + path, { method: "POST", headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(JSON.stringify(b))) }, body: JSON.stringify(b) }), new URL(SITE + path), db, ADMIN4, deps4(before));
  const make = async (over = {}) => (await body(await call("/api/admin/classes", { request_id: reqId(), holder: PROF, title: "F", seats: 2, term_ends_at: term, ...over }))).class;
  let c, r;
  c = await make({ seats: 5 });
  await call(`/api/admin/classes/${c.id}/emails`, { add: ["keep@uni.test", "drop@uni.test"] });
  r = await call(`/api/admin/classes/${c.id}/emails`, { remove: ["drop@uni.test"] });
  const again = await body(await call(`/api/admin/classes/${c.id}/emails`, { remove: ["drop@uni.test"] }));
  ok(again?.removed === 0 && (await events(c.id)).join() === "emails:added 2, removed 0,emails:added 0, removed 1", "F1 a same-second retry of a removal writes no second event", await events(c.id));
  r = await call(`/api/admin/classes/${c.id}/emails`, { add: ["outer@uni.test"] }, async () => { await call(`/api/admin/classes/${c.id}/emails`, { add: ["inner@uni.test"] }); });
  ok((await events(c.id)).slice(2).join() === "emails:added 1, removed 0,emails:added 1, removed 0", "F1 two overlapping edits: each event counts its own one address", await events(c.id));
  await call(`/api/admin/classes/${c.id}/instructors`, { add: [{ account_id: TA }] });
  await call(`/api/admin/classes/${c.id}/instructors`, { remove: [TA] });
  await call(`/api/admin/classes/${c.id}/instructors`, { remove: [TA] });
  ok((await events(c.id)).filter((e) => e.startsWith("instructors")).join() === "instructors:added 1, removed 0,instructors:added 0, removed 1", "F1 an instructor removal retried writes no second event", await events(c.id));

  // (final round 2) a revoked class's reason is erased when its holder is purged, as every grant's is
  const HOLD2 = "c8c8c8c8-c8c8-4c8c-8c8c-c8c8c8c8c8c8";
  await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(HOLD2).run();
  c = await make({ holder: HOLD2 });
  await post(`/api/admin/grants/${c.id}/revoke`, live4, { reason: "free text that may name someone" });
  ok((await one("SELECT revoke_reason FROM grants WHERE id = ?1", c.id))?.revoke_reason === "free text that may name someone", "F2 control: the reason as written");
  await post("/api/share/delete-everything", await sessionFor(HOLD2), { confirm: "delete" });
  ok((await one("SELECT revoke_reason FROM grants WHERE id = ?1", c.id))?.revoke_reason === "removed", "F2 the holder's purge erases a revoked class's reason");
  }

  // (11) retention: due at exactly 90 days, and every due class in one sweep
  const due = nowS() - 90 * DAY, ids = [];
  // (written straight into D1, past the admin rate: 51 ended well before the cutoff, the last exactly at it)
  for (let i = 0; i < 52; i++) {
    const k = ("ret" + String(i).padStart(23, "a")).replace(/[0-9]/g, (d) => "bcdefghijk"[d]);
    await db.batch([
      db.prepare("INSERT INTO grants (id, account_id, seats, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 5, ?3, ?4, 'admin', ?1, 1, 'x')").bind(k, PROF, due - 200 * DAY, i === 51 ? due : due - DAY),
      db.prepare("INSERT INTO grant_classes (grant_id, term_ends_at, created_at) VALUES (?1, 1, 1)").bind(k),
      db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, ?2, 1, 'x', 'seed')").bind(k, `r${i}@uni.test`),
    ]);
    ids.push(k);
  }
  await fetchAt("/__scheduled", { method: "POST" });
  const left = (await rows(`SELECT COUNT(*) AS n FROM grant_emails WHERE email <> 'removed' AND grant_id IN (${ids.map(() => "?").join(",")})`, ...ids))[0].n;
  ok(left === 0, `X11 one sweep clears all 52 due classes, the one at the 90-day cutoff included (${left} left)`);
  // (the other side: a class that ended 89 days ago keeps its list; the cutoff itself, <=, isn't pinned to the second
  // here, since the sweep reads its own clock)
  const young = "youngclassaaaaaaaaaaaaaaaa";
  await db.batch([
    db.prepare("INSERT INTO grants (id, account_id, seats, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 5, ?3, ?4, 'admin', ?1, 1, 'x')").bind(young, PROF, nowS() - 200 * DAY, nowS() - 89 * DAY),
    db.prepare("INSERT INTO grant_classes (grant_id, term_ends_at, created_at) VALUES (?1, 1, 1)").bind(young),
    db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, 'young@uni.test', 1, 'x', 'seed')").bind(young),
  ]);
  await fetchAt("/__scheduled", { method: "POST" });
  ok((await listOf(young)) === "young@uni.test", "X11 a class that ended 89 days ago keeps its list");
}

await mf.dispose();
console.log(failures ? `${failures} of ${count} class checks failed` : `${count}/${count} class checks passed`);
process.exit(failures ? 1 : 0);
