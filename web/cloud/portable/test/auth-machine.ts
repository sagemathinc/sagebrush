// The built-in sign-in's state machine and store rules, on a real share database (migrations applied): a revoke that
// fails leaves the account locked (closed, its old verifier and sessions unusable) and the change resumes later; a
// second change can't overwrite one in progress; authority is checked inside the transaction (a demoted or signed-out
// admin can't act); the startup check is directional (locked/disabled forced on, active-but-disabled is drift, never
// enabled); a forced change refuses while a normal session is live and after a reset (stale generation); one pending
// session has one winner; the session cap refuses instead of evicting; limits survive a reopen and ignore success
// for the address.  And, through handleAuth on the same database: a sign-in whose account changed while its password
// was being checked gets nothing; one live-session test (core's own, plus the generation) for every actor; the
// auth-owned routes count as activity; pending sessions bounded; one scrypt gate for every online derivation; the
// site-wide failure limit and the failure table's cap.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/auth-machine.ts <run-dir>
import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { migrate, ownMigrations, type Migration } from "../migrate";
import { bootstrap, byEmail, commitForcedChange, CORE_LOCAL, insertAccount, insertSession, issuePending, livePending, liveSession, nowS, PENDING_MAX, PENDING_PER_ACCOUNT, sha256Hex, SESSION_IDLE_S, SESSIONS_MAX, touchSession } from "../auth/store";
import { change, enable, finish, lock, OpRefused, promote, reconcile, resumeAll, setLimit } from "../auth/machine";
import { blocked, EMAIL_FAILS, fail, Gate, GLOBAL_FAILS, MAX_ROWS, succeeded } from "../auth/limits";
import { makeOtp, makeVerifier, normalizeOtp, SCRYPT_GATE, verify } from "../auth/password";
import { handleAuth, type AuthDeps } from "../auth/http";
import { FRESH_MS, freshCovers } from "../../auth/fresh";
import { runCommand } from "../auth/control";

const dir = process.argv[2];
if (!dir) throw new Error("usage: auth-machine.ts <run-dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const refused = (f: () => unknown) => {
  try {
    f();
    return false;
  } catch (e) {
    return e instanceof OpRefused || String(e).length > 0;
  }
};
const file = join(dir, "share.sqlite");
const open = async () => {
  const db = new Database(file, { create: true });
  const { migrations } = await import("../../share/migrations.mjs");
  migrate(db, [{ prefix: "share", files: migrations() as Migration[] }, { prefix: "selfhost", files: ownMigrations(join(import.meta.dir, "..", "auth", "migrations")) }]);
  return db;
};
let db = await open();
const v = await makeVerifier("first admin password!!");
bootstrap(db, "admin@example.org", v);
const admin = byEmail(db, "admin@example.org")!;
db.query("UPDATE selfhost_accounts SET must_change = 0 WHERE account_id = ?").run(admin.account_id);
const userId = insertAccount(db, { email: "user@example.org", role: "user", actor: "test", v: await makeVerifier("user password long!!") });
db.query("UPDATE selfhost_accounts SET must_change = 0 WHERE account_id = ?").run(userId);
const s1 = insertSession(db, userId)!;
const s2 = insertSession(db, userId)!;
const adminSess = insertSession(db, admin.account_id)!;
{
  const at = (token: string) => (db.query("SELECT reauth_ms, fresh_until FROM sessions WHERE token_hash = ?").get(sha256Hex(token)) as { reauth_ms: number | null; fresh_until: number | null });
  const s = at(s1.token);
  ok(s.reauth_ms !== null && freshCovers(s.reauth_ms) && s.reauth_ms <= Date.now() && s.fresh_until === null, "a session made by a password is a sign-in confirmed then, and no wider grant");
  db.query("UPDATE sessions SET reauth_ms = reauth_ms - ? WHERE token_hash = ?").run(FRESH_MS + 1, sha256Hex(s1.token));
  db.query("UPDATE sessions SET last_used = last_used - 7200, expires = expires - 7200 WHERE token_hash = ?").run(sha256Hex(s1.token));
  touchSession(db, s1.token);
  ok(!freshCovers(at(s1.token).reauth_ms), "\u2026and only then: using it doesn't confirm it again");
}
const web = { kind: "web" as const, account: admin.account_id, session: sha256Hex(adminSess.token), password: true };

// ---- a revoke that fails: locked, closed, nothing irreversible; resumed later
lock(db, userId, "reset", web);
ok(byEmail(db, "user@example.org")!.status === "locked", "lock: the account is locked");
ok(liveSession(db, s1.token) === null && liveSession(db, s2.token) === null, "locked: its sessions are unusable at once (core's fence)");
// (core's own routes don't read the generation: for them the lock is accounts.disabled, its mirror, checked with core's
// whole-row test, which CORE_LOCAL is byte for byte (compared below))
const coreSees = (tok: string) => !!db.query(`SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?1 AND s.expires > ?2 AND a.deleting IS NULL${CORE_LOCAL}`).get(sha256Hex(tok), nowS());
ok(!coreSees(s1.token) && !coreSees(s2.token), "locked: core's own session check refuses them too (accounts.disabled mirrored in the lock's transaction)");
ok(refused(() => lock(db, userId, "disable", web)), "a second change while one is in progress is refused, never overwriting it");
let threw = false;
const revoked: string[] = [];
try {
  await finish(db, userId, async (_a, s) => {
    revoked.push(s);
    if (revoked.length === 2) throw new Error("revoke failed (test)");
  });
} catch {
  threw = true;
}
const mid = byEmail(db, "user@example.org")!;
ok(threw && mid.status === "locked" && mid.pending_op !== null, "a failed revoke leaves the account locked with its change recorded");
ok(await verify("user password long!!", mid.verifier) && !mid.must_change, "and its old verifier unchanged (nothing irreversible)");
ok(JSON.parse(mid.pending_op!).revoked.length === 1, "the revoke that succeeded is recorded");
const again: string[] = [];
// (at startup a reset isn't finished: its one-time password would be shown to nobody; it stays locked, reported)
const left = await resumeAll(db, async (_a, s) => void again.push(s));
ok(left.includes(userId) && byEmail(db, "user@example.org")!.status === "locked" && again.length === 0, "startup leaves an unfinished reset locked and reports it (its one-time password would be seen by nobody)");
ok(refused(() => lock(db, userId, "disable", web)), "…and another change still can't start");
await change(db, userId, "disable", web, async () => {}).then(() => ok(false, "a different change finishes a pending reset"), (e) => ok(e instanceof OpRefused && /unfinished reset/.test(e.message), "asking for a different change names the unfinished reset"));
const otpResumed = await change(db, userId, "reset", web, async (_a, s) => void again.push(s));
const done = byEmail(db, "user@example.org")!;
ok(typeof otpResumed === "string" && done.status === "active" && done.must_change && done.pending_op === null, "the admin asks for the reset again: it finishes, and its one-time password is shown to that admin");
ok(again.length === 1 && !again.includes(revoked[0]), "the resume revoked only what was left");
ok(db.query("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").get(userId)!.n === 0, "and the account's sessions are gone");

// ---- authority inside the transaction
const other = insertAccount(db, { email: "other@example.org", role: "admin", actor: "test", v });
db.query("UPDATE selfhost_accounts SET must_change = 0 WHERE account_id = ?").run(other);
const otherSess = insertSession(db, other)!;
const web2 = { kind: "web" as const, account: other, session: sha256Hex(otherSess.token), password: true };
lock(db, other, "demote", web);
await finish(db, other, async () => {});
ok(refused(() => lock(db, userId, "disable", web2)), "a demoted admin's own session (gone with the demotion) can't act");
ok(refused(() => lock(db, admin.account_id, "disable", web)), "the last active admin can't be disabled");
ok(refused(() => lock(db, admin.account_id, "demote", web)), "nor demoted");

// ---- the forced change
const uNow = byEmail(db, "user@example.org")!;
const pend = issuePending(db, { account_id: userId, credential_generation: uNow.credential_generation });
const lp = livePending(db, pend)!;
const live = insertSession(db, userId)!;
ok(commitForcedChange(db, lp.hash, userId, lp.generation, await makeVerifier("new password long!!")) === null, "a forced change while a normal session is live is refused");
ok(livePending(db, pend) !== null, "and consumes nothing");
db.query("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(live.token));
const nv = await makeVerifier("new password long!!");
const [x1, x2] = [commitForcedChange(db, lp.hash, userId, lp.generation, nv), commitForcedChange(db, lp.hash, userId, lp.generation, nv)];
ok((x1 === null) !== (x2 === null), "one pending session, two changes: exactly one wins");
// (a pending session from before a reset is dead: its generation is old)
const genBefore = byEmail(db, "user@example.org")!.credential_generation;
lock(db, userId, "reset", web);
await finish(db, userId, async () => {});
// (a pending row with the generation from before the reset, as one issued just before it would carry)
ok(issuePending(db, { account_id: userId, credential_generation: genBefore }) === "stale", "a pending session for the generation before a reset isn't issued");
const pendOld = "old-pending-token";
db.query("INSERT INTO selfhost_pending (token_hash, account_id, credential_generation, created, expires) VALUES (?, ?, ?, ?, ?)").run(sha256Hex(pendOld), userId, genBefore, nowS(), nowS() + 900);
ok(livePending(db, pendOld) === null, "and one issued just before it is refused (generation)");

// ---- the session cap refuses, never evicts
db.query("UPDATE selfhost_accounts SET must_change = 0 WHERE account_id = ?").run(userId);
const tokens = Array.from({ length: SESSIONS_MAX }, () => insertSession(db, userId));
ok(tokens.every((t) => t !== null), `${SESSIONS_MAX} sessions are allowed`);
let capped = false;
try {
  capped = insertSession(db, userId) === null;
} catch {
  capped = true;
}
ok(capped && tokens.every((t) => liveSession(db, t!.token) !== null), "the next is refused, and no live session was evicted");

// ---- the startup check: directional, fail closed
db.query("UPDATE selfhost_accounts SET status = 'disabled' WHERE account_id = ?").run(userId);
db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(userId);
let rc = reconcile(db);
ok(rc.repaired === 1 && db.query("SELECT disabled FROM accounts WHERE account_id = ?").get(userId)!.disabled !== null, "disabled here but not in core: core's fence is forced on");
db.query("UPDATE selfhost_accounts SET status = 'active' WHERE account_id = ?").run(userId);
rc = reconcile(db);
ok(rc.drift.includes("user@example.org") && db.query("SELECT disabled FROM accounts WHERE account_id = ?").get(userId)!.disabled !== null, "active here but disabled in core: drift reported, never enabled");

// ---- limits survive a reopen; success clears only the address's count
for (let i = 0; i < 10; i++) fail(db, "victim@example.org", "10.0.0.1");
ok(blocked(db, "victim@example.org", "10.0.0.9"), "10 failures lock the address");
db.close();
db = await open();
ok(blocked(db, "victim@example.org", "10.0.0.9"), "and the lock survives a restart");
for (let i = 0; i < 30; i++) fail(db, null, "10.0.0.2");
succeeded(db, "someone@example.org");
ok(blocked(db, "anyone@example.org", "10.0.0.2"), "30 failures from one source lock it, malformed addresses included; another account's success doesn't clear it");

// ================================================================ through handleAuth, on this database
db.query("DELETE FROM selfhost_failures").run();
const ORIGIN = "https://site.example";
const noRevoke = async () => {};
const deps = (o: Partial<AuthDeps> = {}): AuthDeps => ({ db, revoke: noRevoke, origin: ORIGIN, addr: () => "192.0.2.10", next: async () => new Response("core", { status: 200 }), ...o });
const postTo = (d: AuthDeps, path: string, fields: Record<string, string>, cookie = "") =>
  handleAuth(new Request(ORIGIN + path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() }), d) as Promise<Response>;
const getAt = (d: AuthDeps, path: string, cookie = "") => handleAuth(new Request(ORIGIN + path, { headers: cookie ? { cookie } : {} }), d) as Promise<Response>;
const setCookies = (r: Response) => r.headers.getSetCookie?.() ?? [];
const issued = (r: Response, name: string) => setCookies(r).some((c) => c.startsWith(name + "=") && !c.startsWith(name + "=;"));
const sessionsOf = (id: string) => Number(db.query("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").get(id)!.n);
const pendingOf = (id: string) => Number(db.query("SELECT COUNT(*) AS n FROM selfhost_pending WHERE account_id = ?").get(id)!.n);
const host = { kind: "host" } as const;
/** An account with a password set (not a one-time one) */
const withPassword = async (email: string, pw: string, role: "user" | "admin" = "user") => {
  const id = insertAccount(db, { email, role, actor: "test", v: await makeVerifier(pw) });
  db.query("UPDATE selfhost_accounts SET must_change = 0, otp_expires = NULL WHERE account_id = ?").run(id);
  return id;
};
/**
 * A gate that runs the real scrypt through `inner` and then holds its answer until released: the derivation is done
 * (the password really verified) but the request hasn't continued yet, which is where an admin's change can land.
 */
class HoldGate extends Gate {
  computed!: Promise<void>;
  private done!: () => void;
  private release!: () => void;
  private held!: Promise<void>;
  constructor() {
    super();
    this.arm();
  }
  arm() {
    this.computed = new Promise((r) => (this.done = r));
    this.held = new Promise((r) => (this.release = r));
  }
  go() {
    this.release();
  }
  override async run<T>(f: () => Promise<T>): Promise<T | null> {
    const out = await super.run(f);
    this.done();
    await this.held;
    return out;
  }
}

/** Whether the held derivation ran within 30 s: one that bypasses the gate never reaches it, which fails here, not hangs */
const computedIn = (g: HoldGate) => Promise.race([g.computed.then(() => true), Bun.sleep(30_000).then(() => false)]);

// ---- core's whole-row check is this site's, byte for byte (at core.lock)
const core = await import("../../share/server.ts");
ok(core.LOCAL_KINDS === CORE_LOCAL, "store.ts's CORE_LOCAL is core's LOCAL_KINDS (sessionKinds for AUTH_PROVIDER \"local\"), exactly");

// ---- a sign-in that verified the old password while a reset finished gets nothing
{
  const PWR = "racer's old password!!";
  const id = await withPassword("racer@example.org", PWR);
  const g = new HoldGate();
  const login = postTo(deps({ gate: g }), "/auth/login", { email: "racer@example.org", password: PWR });
  ok(await computedIn(g), "(the derivation ran through the gate)");
  const otp = await change(db, id, "reset", host, noRevoke);
  g.go();
  const r = await login;
  ok(r.status === 200 && !issued(r, "__Host-sb_session") && !issued(r, "__Host-sb_pending") && sessionsOf(id) === 0 && pendingOf(id) === 0, `login racing a reset: verified the old password, but no session or pending session is issued (${r.status})`);
  ok(/changed while you were signing in/.test(await r.text()), "…the answer says the account changed");
  const viaOtp = await postTo(deps(), "/auth/login", { email: "racer@example.org", password: otp! });
  ok(viaOtp.status === 303 && viaOtp.headers.get("location") === "/auth/change-password" && issued(viaOtp, "__Host-sb_pending") && !issued(viaOtp, "__Host-sb_session"), "only the new one-time password works, and only toward the forced change");
  const old = await postTo(deps(), "/auth/login", { email: "racer@example.org", password: PWR });
  ok(old.status === 200 && !issued(old, "__Host-sb_session"), "the old password no longer does");
}
// ---- racing the account's own password change: still active, still no forced change; only the generation differs
{
  const PWP = "changing password old!!";
  const id = await withPassword("pwracer@example.org", PWP);
  const own = insertSession(db, id)!;
  const g = new HoldGate();
  const login = postTo(deps({ gate: g }), "/auth/login", { email: "pwracer@example.org", password: PWP });
  ok(await computedIn(g), "(the derivation ran through the gate)");
  lock(db, id, "password", { kind: "self", account: id, session: sha256Hex(own.token) }, (await makeVerifier("changing password new!!"))!);
  await finish(db, id, noRevoke);
  g.go();
  const r = await login;
  ok(r.status === 200 && !issued(r, "__Host-sb_session") && sessionsOf(id) === 0, "login racing the account's own password change: the old password verified, no session issued (the generation moved)");
}
// ---- the same, racing a disable: nothing issued, and nothing revived by a later enable
{
  const PWD = "disabled racer password!!";
  const id = await withPassword("dracer@example.org", PWD);
  const g = new HoldGate();
  const login = postTo(deps({ gate: g }), "/auth/login", { email: "dracer@example.org", password: PWD });
  ok(await computedIn(g), "(the derivation ran through the gate)");
  await change(db, id, "disable", host, noRevoke);
  g.go();
  const r = await login;
  ok(r.status === 200 && !issued(r, "__Host-sb_session") && sessionsOf(id) === 0, "login racing a disable: no session issued");
  enable(db, id, host);
  ok(sessionsOf(id) === 0, "…and the enable revives nothing");
  ok((await postTo(deps(), "/auth/login", { email: "dracer@example.org", password: PWD })).status === 303, "after the enable, the password signs in normally");
}
// ---- a pending session racing a reset: the one-time password verified, but none is issued
{
  const otp1 = makeOtp();
  const id = insertAccount(db, { email: "pracer@example.org", role: "user", actor: "test", v: await makeVerifier(normalizeOtp(otp1)) });
  const g = new HoldGate();
  const login = postTo(deps({ gate: g }), "/auth/login", { email: "pracer@example.org", password: otp1 });
  ok(await computedIn(g), "(the derivation ran through the gate)");
  const otp2 = await change(db, id, "reset", host, noRevoke);
  g.go();
  const r = await login;
  ok(r.status === 200 && !issued(r, "__Host-sb_pending") && pendingOf(id) === 0, "a one-time-password sign-in racing a reset: no pending session issued");
  ok((await postTo(deps(), "/auth/login", { email: "pracer@example.org", password: otp2! })).headers.get("location") === "/auth/change-password", "the reset's one-time password works");
}

// ---- pending sessions under core's fence: none live on an account core has disabled or is deleting, and a forced change
// whose account core fences while its new password is being derived changes nothing
for (const [what, set, clear] of [
  ["being deleted", "UPDATE accounts SET deleting = 1 WHERE account_id = ?", "UPDATE accounts SET deleting = NULL WHERE account_id = ?"],
  ["disabled in core", `UPDATE accounts SET disabled = ${nowS()} WHERE account_id = ?`, "UPDATE accounts SET disabled = NULL WHERE account_id = ?"],
] as const) {
  const otp = makeOtp();
  const id = insertAccount(db, { email: `fence-${what.length}@example.org`, role: "user", actor: "test", v: await makeVerifier(normalizeOtp(otp)) });
  const r1 = await postTo(deps(), "/auth/login", { email: `fence-${what.length}@example.org`, password: otp });
  const pendTok = setCookies(r1).find((c) => c.startsWith("__Host-sb_pending="))!.split(";")[0].split("=")[1];
  ok(livePending(db, pendTok) !== null, `(${what}) a pending session, live`);
  db.query(set).run(id);
  ok(livePending(db, pendTok) === null, `an account ${what}: its pending session isn't live`);
  db.query(clear).run(id);
  // (the race: the fence starts while the new password's verifier is being made)
  const verifierBefore = byEmail(db, `fence-${what.length}@example.org`)!.verifier!.key.toString("hex");
  const g = new HoldGate();
  const NEWPW = "the new password, long enough";
  const commit = postTo(deps({ gate: g }), "/auth/change-password", { password: NEWPW, confirm: NEWPW }, `__Host-sb_pending=${pendTok}`);
  ok(await computedIn(g), "(the derivation ran through the gate)");
  db.query(set).run(id);
  g.go();
  const r2 = await commit;
  const after = byEmail(db, `fence-${what.length}@example.org`)!;
  ok(!issued(r2, "__Host-sb_session") && sessionsOf(id) === 0 && after.must_change && after.verifier!.key.toString("hex") === verifierBefore && pendingOf(id) === 1,
    `${what} while the forced change's password was derived: no verifier, no session, the pending row not consumed`);
  db.query(clear).run(id);
}

// ---- one live-session test for every actor: a row core wouldn't count authorizes nothing
{
  const ADM = "tamper admin password!!";
  const adm = await withPassword("tamper@example.org", ADM, "admin");
  const target = await withPassword("target@example.org", "target password long!!");
  db.query("UPDATE selfhost_accounts SET status = 'disabled' WHERE account_id = ?").run(target);
  db.query("UPDATE accounts SET disabled = ? WHERE account_id = ?").run(nowS(), target);
  const t = nowS();
  const cases: [string, string][] = [
    ["a stale generation", "UPDATE sessions SET generation = generation + 1 WHERE token_hash = ?"],
    ["an absolute end past (idle end ahead)", `UPDATE sessions SET abs_expires = ${t - 1} WHERE token_hash = ?`],
    ["a last use in the future", `UPDATE sessions SET last_used = ${t + 120} WHERE token_hash = ?`],
    ["a partial row (no idle limit)", "UPDATE sessions SET idle_s = NULL WHERE token_hash = ?"],
    ["an inconsistent row (its end past last use + idle)", `UPDATE sessions SET expires = last_used + idle_s + 100, abs_expires = last_used + idle_s + 1000 WHERE token_hash = ?`],
  ];
  for (const [what, sql] of cases) {
    const sess = insertSession(db, adm)!;
    const h = sha256Hex(sess.token);
    db.query(sql).run(h);
    const actor = { kind: "web" as const, account: adm, session: h, password: true };
    ok(liveSession(db, sess.token) === null, `${what}: not a live session`);
    ok(refused(() => lock(db, target, "demote", actor)) && refused(() => enable(db, target, actor)) && refused(() => promote(db, target, actor)) && refused(() => setLimit(db, target, 10, 1, actor)), `${what}: lock, enable, promote and set-limit refused`);
    const r = await postTo(deps(), "/site-admin/accounts", { email: `made-${what.length}@example.org`, action: "create", password: ADM }, `__Host-sb_session=${sess.token}`);
    ok(r.status === 303 && !byEmail(db, `made-${what.length}@example.org`), `${what}: the admin page refuses, and creates nothing`);
    db.query("DELETE FROM sessions WHERE token_hash = ?").run(h);
  }
  // (and checked again after scrypt, inside the create's own transaction: the session ends while its verifier is made)
  const sess = insertSession(db, adm)!;
  const g = new HoldGate();
  const create = postTo(deps({ gate: g }), "/site-admin/accounts", { email: "late-create@example.org", action: "create", password: ADM }, `__Host-sb_session=${sess.token}`);
  ok(await computedIn(g), "(the derivation ran through the gate)");
  db.query("UPDATE sessions SET abs_expires = ? WHERE token_hash = ?").run(nowS() - 1, sha256Hex(sess.token));
  g.go();
  const r = await create;
  ok(/not allowed/.test(await r.text()) && !byEmail(db, "late-create@example.org"), "an admin session that ends while the create's scrypt runs: refused inside the create's transaction, nothing made");
  db.query("UPDATE selfhost_accounts SET status = 'active' WHERE account_id = ?").run(target);
  db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(target);
}

// ---- reset and relink refuse a disabled account (enable first), so neither enables it
{
  const id = await withPassword("off@example.org", "off account password!!");
  await change(db, id, "disable", host, noRevoke);
  for (const op of ["reset", "relink"] as const) {
    let msg = "";
    try {
      lock(db, id, op, host);
    } catch (e) {
      msg = String((e as Error).message);
    }
    ok(/enable it first/.test(msg) && byEmail(db, "off@example.org")!.status === "disabled", `${op} of a disabled account is refused, and it stays disabled`);
  }
}

// ---- the auth-owned routes are activity: last_used moves, coalesced, never past the absolute end
{
  const id = await withPassword("idle@example.org", "idle admin password!!", "admin");
  const sess = insertSession(db, id)!;
  const h = sha256Hex(sess.token);
  const row = () => db.query("SELECT last_used, expires, abs_expires FROM sessions WHERE token_hash = ?").get(h) as { last_used: number; expires: number; abs_expires: number };
  const age = (lastUsed: number, abs?: number) => db.query("UPDATE sessions SET last_used = ?2, expires = MIN(COALESCE(?3, abs_expires), ?2 + idle_s), abs_expires = COALESCE(?3, abs_expires) WHERE token_hash = ?1").run(h, lastUsed, abs ?? null);
  const cookie = `__Host-sb_session=${sess.token}`;
  age(nowS() - 7200);
  let r = await getAt(deps(), "/site-admin/accounts", cookie);
  let x = row();
  ok(r.status === 200 && x.last_used >= nowS() - 1 && x.expires === Math.min(x.abs_expires, x.last_used + SESSION_IDLE_S), "the admin page touches the session: last_used now, its end now + idle");
  const before = row();
  r = await getAt(deps(), "/site-admin/accounts", cookie);
  ok(r.status === 200 && row().last_used === before.last_used && row().expires === before.expires, "a second request within the hour writes nothing (coalesced)");
  age(nowS() - SESSION_IDLE_S + 20);
  ok(row().expires - nowS() <= 20, "a session 20 seconds from its idle end…");
  r = await getAt(deps(), "/site-admin/accounts", cookie);
  ok(r.status === 200 && row().expires - nowS() >= SESSION_IDLE_S - 2, "…is kept by an admin-page request: its end moves a full idle period on");
  age(nowS() - 7200, nowS() + 50);
  await getAt(deps(), "/site-admin/accounts", cookie);
  x = row();
  ok(x.expires === x.abs_expires && x.abs_expires <= nowS() + 50, "the touch never moves the end past the absolute end");
  age(nowS() - 7200, nowS() + 30 * 86400);
  // (a request refused before admission is no activity: a cross-site admin POST, or a non-admin at the admin page)
  age(nowS() - 7200, nowS() + 30 * 86400);
  const aged = row();
  const cross = await handleAuth(new Request(ORIGIN + "/site-admin/accounts", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded", cookie }, body: "email=x%40example.org&action=create" }), deps()) as Response;
  ok(cross.status === 403 && row().last_used === aged.last_used && row().expires === aged.expires, "a cross-site admin POST: refused (403), and the session's last_used and end unchanged");
  const userId2 = await withPassword("idleuser@example.org", "idle user password!!");
  const us = insertSession(db, userId2)!;
  db.query("UPDATE sessions SET last_used = ?2, expires = MIN(abs_expires, ?2 + idle_s) WHERE token_hash = ?1").run(sha256Hex(us.token), nowS() - 7200);
  const uBefore = db.query("SELECT last_used, expires FROM sessions WHERE token_hash = ?").get(sha256Hex(us.token)) as { last_used: number; expires: number };
  const nonAdmin = await getAt(deps(), "/site-admin/accounts", `__Host-sb_session=${us.token}`);
  const uAfter = db.query("SELECT last_used, expires FROM sessions WHERE token_hash = ?").get(sha256Hex(us.token)) as { last_used: number; expires: number };
  ok(nonAdmin.status === 303 && uAfter.last_used === uBefore.last_used && uAfter.expires === uBefore.expires, "a non-admin at the admin page: sent away, and its session untouched");
  r = await getAt(deps(), "/site-admin/accounts", cookie);
  ok(r.status === 200 && row().last_used >= nowS() - 1, "…while the admin's own same-origin request is activity");
  age(nowS() - 7200, nowS() + 30 * 86400);
  r = await postTo(deps(), "/auth/password", { current: "wrong wrong wrong!!", password: "a new long password!!", confirm: "a new long password!!" }, cookie);
  ok(r.status === 403 && row().last_used >= nowS() - 1, "a password change touches it too (authenticated before the check of the current password)");
}

// ---- pending sessions: bounded per account and on the site, expired rows reclaimed, nothing live evicted
{
  db.query("DELETE FROM selfhost_failures").run();
  const otp = makeOtp();
  const id = insertAccount(db, { email: "many@example.org", role: "user", actor: "test", v: await makeVerifier(normalizeOtp(otp)) });
  const d = deps({ addr: () => "192.0.2.77" });
  const results: number[] = [];
  for (let i = 0; i < PENDING_PER_ACCOUNT + 1; i++) results.push((await postTo(d, "/auth/login", { email: "many@example.org", password: otp })).status);
  ok(results.slice(0, PENDING_PER_ACCOUNT).every((x) => x === 303) && results[PENDING_PER_ACCOUNT] === 429 && pendingOf(id) === PENDING_PER_ACCOUNT, `the same correct one-time password, ${PENDING_PER_ACCOUNT + 1} times: ${PENDING_PER_ACCOUNT} pending sessions, then refused (${results.join(",")})`);
  db.query("UPDATE selfhost_pending SET expires = ? WHERE account_id = ?").run(nowS() - 1, id);
  const r = await postTo(d, "/auth/login", { email: "many@example.org", password: otp });
  ok(r.status === 303 && pendingOf(id) === 1, "once they expire, the next sign-in reclaims them: one row");
  const fill = db.query("INSERT INTO selfhost_pending (token_hash, account_id, credential_generation, created, expires) VALUES (?, ?, 0, ?, ?)");
  db.transaction(() => {
    for (let i = 0; i < PENDING_MAX; i++) fill.run(sha256Hex("fill" + i), "filler-" + (i % 997), nowS(), nowS() + 900);
  })();
  const total = () => Number(db.query("SELECT COUNT(*) AS n FROM selfhost_pending").get()!.n);
  const before = total();
  const full = await postTo(d, "/auth/login", { email: "many@example.org", password: otp });
  ok(full.status === 429 && total() === before && before >= PENDING_MAX, `the site's bound (${PENDING_MAX}): refused, no live row evicted (${full.status}, ${before} rows before and after)`);
  db.query("DELETE FROM selfhost_pending WHERE account_id LIKE 'filler-%'").run();
}

// ---- one scrypt gate for every online derivation: a sign-in, an admin's create, the host's reset at once
{
  db.query("DELETE FROM selfhost_failures").run();
  const PWS = "simultaneous password!!";
  await withPassword("sim@example.org", PWS);
  const victim = await withPassword("simreset@example.org", "reset me password!!");
  const admId = await withPassword("simadmin@example.org", "sim admin password!!", "admin");
  const adm = insertSession(db, admId)!;
  let active = 0, peak = 0, calls = 0;
  const orig = SCRYPT_GATE.run.bind(SCRYPT_GATE);
  SCRYPT_GATE.run = (<T>(f: () => Promise<T>) => orig(async () => {
    calls++;
    peak = Math.max(peak, ++active);
    try {
      return await f();
    } finally {
      active--;
    }
  })) as typeof SCRYPT_GATE.run;
  const [a, b, c] = await Promise.all([
    postTo(deps(), "/auth/login", { email: "sim@example.org", password: PWS }),
    postTo(deps(), "/site-admin/accounts", { email: "simnew@example.org", action: "create", password: "sim admin password!!" }, `__Host-sb_session=${adm.token}`),
    runCommand(db, noRevoke, { op: "reset", email: "simreset@example.org" }, "builtin"),
  ]);
  ok(a.status === 303 && /One-time password/.test(await b.text()) && c.ok && typeof (c as { otp?: string }).otp === "string", "a sign-in, an admin's create and the host's reset at once: all done");
  ok(calls === 4 && peak === 1, `…through the one gate, one derivation at a time (${calls} derivations, peak ${peak})`);
  ok(byEmail(db, "simreset@example.org")!.must_change && !!victim, "the reset's account must change its password");
  SCRYPT_GATE.run = orig;
  // (busy is a deterministic answer: the gate full, every path refuses before computing)
  let release!: () => void;
  const hold = new Promise<void>((r) => (release = r));
  const holders = Array.from({ length: 1 + SCRYPT_GATE.queue }, () => SCRYPT_GATE.run(() => hold));
  const busyLogin = await postTo(deps(), "/auth/login", { email: "sim@example.org", password: PWS });
  const busyCreate = await postTo(deps(), "/site-admin/accounts", { email: "busy@example.org", action: "create", password: "sim admin password!!" }, `__Host-sb_session=${adm.token}`);
  const busyCtl = await runCommand(db, noRevoke, { op: "create", email: "busy2@example.org" }, "builtin");
  const busyReset = await runCommand(db, noRevoke, { op: "reset", email: "sim@example.org" }, "builtin");
  ok(busyLogin.status === 429 && /busy/.test(await busyLogin.text()), "gate full: a sign-in is answered busy (429)");
  ok(/busy/.test(await busyCreate.text()) && !byEmail(db, "busy@example.org"), "an admin's create: busy, nothing made");
  ok(!busyCtl.ok && /busy/.test((busyCtl as { error: string }).error) && !byEmail(db, "busy2@example.org"), "the host's create: busy, nothing made");
  ok(!busyReset.ok && byEmail(db, "sim@example.org")!.status === "locked", "the host's reset: busy after its revokes, the account left locked (closed)");
  release();
  await Promise.all(holders);
  const again2 = await runCommand(db, noRevoke, { op: "reset", email: "sim@example.org" }, "builtin");
  ok(again2.ok && byEmail(db, "sim@example.org")!.status === "active", "the same reset again, the gate free: finished");
}

// ---- a change on the admin page takes the admin's own password, each time; the host's commands don't
{
  db.query("DELETE FROM selfhost_failures").run();
  const PW = "confirming admin password!!";
  const id = await withPassword("pw-confirm@example.org", PW, "admin");
  await withPassword("pw-second@example.org", "second admin password!!", "admin");
  await withPassword("pw-plain@example.org", "plain user password!!");
  await withPassword("pw-off@example.org", "off user password!!");
  await change(db, byEmail(db, "pw-off@example.org")!.account_id, "disable", host, noRevoke);
  const sess = insertSession(db, id)!, cookie = `__Host-sb_session=${sess.token}`;
  const d = deps({ addr: () => "192.0.2.90" });
  const all = () => JSON.stringify([db.query("SELECT * FROM selfhost_accounts ORDER BY email_canon").all(), db.query("SELECT * FROM account_limits ORDER BY account_id").all(), db.query("SELECT token_hash FROM sessions ORDER BY token_hash").all()]);
  const ask = async (email: string, action: string, password?: string) => await (await postTo(d, "/site-admin/accounts", { email, action, storage: "100", max_file: "10", ...(password === undefined ? {} : { password }) }, cookie)).text();
  const actions = [["pw-new@example.org", "create"], ["pw-new@example.org", "create-admin"], ["pw-plain@example.org", "reset"], ["pw-plain@example.org", "disable"], ["pw-off@example.org", "enable"], ["pw-plain@example.org", "promote"], ["pw-second@example.org", "demote"], ["pw-plain@example.org", "set-limit"]];
  const before = all();
  for (const [email, action] of actions) {
    const r = await ask(email, action);
    ok(/Type your own password too/.test(r) && !/class="otp"/.test(r) && all() === before, `${action} without the admin's password: refused, nothing changed`);
  }
  for (const [email, action] of actions) ok(/isn&#39;t your password/.test(await ask(email, action, "some other password!!")) && all() === before, `${action} with a wrong password: refused, nothing changed`);
  // (the rules themselves refuse too, whatever route asks)
  const bare = { kind: "web" as const, account: id, session: sha256Hex(sess.token) };
  const plain = byEmail(db, "pw-plain@example.org")!.account_id, offId = byEmail(db, "pw-off@example.org")!.account_id;
  ok(refused(() => lock(db, plain, "reset", bare)) && refused(() => enable(db, offId, bare)) && refused(() => promote(db, plain, bare)) && refused(() => setLimit(db, plain, 10, 1, bare)) && all() === before, "lock, enable, promote and set-limit refuse a web admin whose password wasn't typed");
  // (wrong tries count with the sign-in's)
  for (let i = actions.length; i < EMAIL_FAILS; i++) await ask("pw-plain@example.org", "reset", "some other password!!");
  ok(/Too many attempts/.test(await ask("pw-plain@example.org", "reset", PW)) && all() === before, `after ${EMAIL_FAILS} wrong tries the right password is refused too`);
  ok((await postTo(d, "/auth/login", { email: "pw-confirm@example.org", password: PW })).status === 429, "…and so is a sign-in: one count for both");
  db.query("DELETE FROM selfhost_failures").run();
  ok(/Your own password isn&#39;t reset here/.test(await ask("pw-confirm@example.org", "reset", PW)) && all() === before, "one's own account isn't reset on the page, with the password either");
  const r = await ask("pw-plain@example.org", "reset", PW);
  ok(/class="otp"/.test(r) && byEmail(db, "pw-plain@example.org")!.must_change, "with the password a reset is done, and its one-time password shown");
  for (const [email, action] of actions.filter(([, a]) => a !== "create-admin" && a !== "reset" && a !== "disable")) ok(!/class="e"/.test(await ask(email, action, PW)), `${action} with the password: done`);
  ok(byEmail(db, "pw-new@example.org")?.role === "user" && byEmail(db, "pw-off@example.org")!.status === "active" && byEmail(db, "pw-plain@example.org")!.role === "admin" && byEmail(db, "pw-second@example.org")!.role === "user", "…each of them as asked");
  const own = await runCommand(db, noRevoke, { op: "reset", email: "pw-confirm@example.org" }, "builtin");
  ok(own.ok && typeof (own as { otp?: string }).otp === "string", "the host's command resets any account, with no password asked");
}

// ---- changing one's own password: its form, the one there is now, and the same limit on wrong tries
{
  db.query("DELETE FROM selfhost_failures").run();
  const OLD = "own change old password!!", NEW = "own change new password!!";
  const id = await withPassword("own-change@example.org", OLD);
  const a = insertSession(db, id)!, cookie = `__Host-sb_session=${a.token}`;
  insertSession(db, id);
  const d = deps({ addr: () => "192.0.2.91" });
  const change1 = (current: string, confirm = NEW) => postTo(d, "/auth/password", { current, password: NEW, confirm }, cookie);
  const shown = await getAt(d, "/auth/password", cookie), html = await shown.text();
  ok(shown.status === 200 && ["current", "password", "confirm"].every((n) => html.includes(`name="${n}"`)) && /every browser/.test(html), "the form: the password now, the new one twice, and what it does");
  ok(/doesn't lock a browser out of your computers/.test(html) && /remove its browser at each computer/.test(html), "…and what it doesn't do: a paired browser is removed at each computer");
  ok((await getAt(d, "/auth/password", "")).headers.get("location") === "/auth/login", "signed out: to the sign-in");
  const differ = await change1(OLD, "another one, also long"), differs = await differ.text();
  ok(differ.status === 400 && /differ/.test(differs) && /name="current"/.test(differs) && sessionsOf(id) === 2, "two new passwords that differ: said above the form, nothing changed");
  for (let i = 0; i < EMAIL_FAILS; i++) ok((await change1("not the password now!!")).status === 403, `wrong try ${i + 1}: refused`);
  ok((await change1(OLD)).status === 429 && sessionsOf(id) === 2, `after ${EMAIL_FAILS} wrong tries the right password is refused too`);
  ok((await postTo(d, "/auth/login", { email: "own-change@example.org", password: OLD })).status === 429, "…and so is a sign-in: one count for both");
  db.query("DELETE FROM selfhost_failures").run();
  const r = await change1(OLD);
  ok(r.status === 303 && r.headers.get("location") === "/auth/login" && sessionsOf(id) === 0, "with the password there is now: changed, and every session of the account ended");
  ok((await postTo(d, "/auth/login", { email: "own-change@example.org", password: OLD })).status === 200 && issued(await postTo(d, "/auth/login", { email: "own-change@example.org", password: NEW }), "__Host-sb_session"), "the old password signs in no more, the new one does");
}

// ---- the site-wide failure limit, and the failure table's cap (fail closed, no live lockout evicted)
{
  db.query("DELETE FROM selfhost_failures").run();
  for (let i = 0; i < GLOBAL_FAILS; i++) fail(db, null, `198.51.${i >> 8}.${i & 255}`);
  ok(blocked(db, null, "203.0.113.200") && blocked(db, "fresh@example.org", "203.0.113.201"), `${GLOBAL_FAILS} failures across the site lock sign-in for everyone, a fresh address and email included`);
  db.query("DELETE FROM selfhost_failures").run();
  const ins = db.query("INSERT INTO selfhost_failures (k, window_start, count, locked_until) VALUES (?, ?, 10, ?)");
  db.transaction(() => {
    for (let i = 0; i < MAX_ROWS; i++) ins.run("e:full" + i + "@example.org", nowS(), nowS() + 900);
  })();
  ok(!fail(db, "newcomer@example.org", "203.0.113.50") && Number(db.query("SELECT COUNT(*) AS n FROM selfhost_failures").get()!.n) === MAX_ROWS && blocked(db, "full7@example.org", "x"), `the table full of live lockouts (${MAX_ROWS}): a new key is refused (fail closed), none evicted`);
  db.query("UPDATE selfhost_failures SET window_start = ?, locked_until = NULL").run(nowS() - 3600);
  ok(fail(db, "newcomer@example.org", "203.0.113.50") && Number(db.query("SELECT COUNT(*) AS n FROM selfhost_failures").get()!.n) < 10, "with the windows expired, they are reclaimed and the new key tracked");
  db.query("DELETE FROM selfhost_failures").run();
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
