// The built-in sign-in's database work: synchronous SQLite transactions on the share database (the same file and
// handle the portable server's D1 uses), so each step is atomic and nothing else in this process runs inside it.
// Everything slow (scrypt) happens before a transaction, never inside one.  Sessions are core's own rows (kind
// 'local', with an idle limit), so sharing, sync and sign-out treat them as every session.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { FRESH_DEFAULT_MS } from "../../auth/fresh-grant.ts";
import type { Verifier } from "./password.ts";

/** A session's life: 30 days at most (core's SESSION_DAYS), and 14 days without its holder's activity */
export const SESSION_ABS_S = 30 * 86400, SESSION_IDLE_S = 14 * 86400;
/** At most this many sessions per account (core's SESSIONS_MAX): a sign-in at the cap is refused, nothing evicted */
export const SESSIONS_MAX = 20;
/** A one-time password's life, and a forced change's restricted session's */
export const OTP_S = 7 * 86400, PENDING_S = 15 * 60;

export const nowS = () => Math.floor(Date.now() / 1000);
export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export type Role = "admin" | "user";
export type Status = "active" | "locked" | "disabled";
export interface SelfAccount {
  email_canon: string; account_id: string; role: Role; status: Status; credential_generation: number;
  verifier: Verifier | null; must_change: boolean; otp_expires: number | null; workos_linked: string | null;
  pending_op: string | null;
}
type Row = Record<string, unknown>;
const toAccount = (r: Row | null): SelfAccount | null =>
  r ? {
    email_canon: String(r.email_canon), account_id: String(r.account_id), role: r.role as Role, status: r.status as Status,
    credential_generation: Number(r.credential_generation),
    verifier: r.verifier_version === null ? null : { version: Number(r.verifier_version), salt: Buffer.from(r.verifier_salt as Uint8Array), key: Buffer.from(r.verifier_key as Uint8Array) },
    must_change: Number(r.must_change) === 1, otp_expires: r.otp_expires === null ? null : Number(r.otp_expires),
    workos_linked: (r.workos_linked as string | null) ?? null, pending_op: (r.pending_op as string | null) ?? null,
  } : null;

export const byEmail = (db: Database, email: string) => toAccount(db.query("SELECT * FROM selfhost_accounts WHERE email_canon = ?").get(email) as Row | null);
export const byId = (db: Database, id: string) => toAccount(db.query("SELECT * FROM selfhost_accounts WHERE account_id = ?").get(id) as Row | null);
export function audit(db: Database, actor: string, action: string, target: string | null) {
  db.query("INSERT INTO selfhost_audit (at, actor, action, target) VALUES (?, ?, ?, ?)").run(nowS(), actor, action, target);
}

/** core's accounts.disabled, set (locked or disabled) or cleared (active), always with the status in one transaction */
function mirror(db: Database, account: string, status: Status) {
  db.query("UPDATE accounts SET disabled = ? WHERE account_id = ?").run(status === "active" ? null : nowS(), account);
}

/**
 * A new account, in one transaction: core's accounts row and this site's.  `v` is the verifier of the one-time
 * password the caller made (built-in sign-in, must_change), or null (WorkOS admission: invited, no password).  Throws
 * "exists" if the email has an account.
 */
export function insertAccount(db: Database, a: { email: string; role: Role; actor: string; v: Verifier | null; action?: string }): string {
  const id = randomUUID();
  const t = nowS();
  db.transaction(() => {
    if (db.query("SELECT 1 FROM selfhost_accounts WHERE email_canon = ?").get(a.email)) throw new Error("exists");
    db.query("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?, ?, NULL, ?, NULL)").run(id, a.email, t);
    db.query(`INSERT INTO selfhost_accounts (email_canon, account_id, role, status, credential_generation, verifier_version, verifier_salt, verifier_key, must_change, otp_expires, created_by, created, updated)
      VALUES (?, ?, ?, 'active', 0, ?, ?, ?, ?, ?, ?, ?, ?)`).run(a.email, id, a.role, a.v?.version ?? null, a.v?.salt ?? null, a.v?.key ?? null, a.v ? 1 : 0, a.v ? t + OTP_S : null, a.actor, t, t);
    audit(db, a.actor, a.action ?? "create", a.email);
  })();
  return id;
}

/**
 * A user account its own person makes (sign-up): their name, their password's verifier, nothing to change, and signed in,
 * all in one transaction.  Always role 'user'.  "exists" if the email has an account in any state (invited and disabled
 * ones too): nothing about that account changes.
 */
export function signUp(db: Database, a: { email: string; name: string | null; v: Verifier }): { token: string; expires: number } | "exists" {
  let out: { token: string; expires: number } | "exists" = "exists";
  db.transaction(() => {
    if (db.query("SELECT 1 FROM selfhost_accounts WHERE email_canon = ?").get(a.email)) return;
    const id = insertAccount(db, { email: a.email, role: "user", actor: "signup", v: a.v, action: "signup" });
    db.query("UPDATE selfhost_accounts SET must_change = 0, otp_expires = NULL WHERE account_id = ?").run(id);
    db.query("UPDATE accounts SET name = ? WHERE account_id = ?").run(a.name, id);
    const s = insertSession(db, id);
    if (!s) throw new Error("a new account with no room for a session");
    out = s;
  })();
  return out;
}

/**
 * The first admin, once: inserts selfhost_meta's 'bootstrapped' row (its primary key makes one winner) and the admin in
 * one transaction.  False if the site was already bootstrapped.
 */
export function bootstrap(db: Database, email: string, v: Verifier | null): boolean {
  try {
    db.transaction(() => {
      db.query("INSERT INTO selfhost_meta (k, v) VALUES ('bootstrapped', ?)").run(String(nowS()));
      insertAccount(db, { email, role: "admin", actor: "init", v, action: "bootstrap" });
    })();
    return true;
  } catch (e) {
    if (String(e).includes("UNIQUE") || String(e).includes("constraint")) return false;
    throw e;
  }
}

/** The session cookie's name, core's */
export const SESSION = "__Host-sb_session", PENDING = "__Host-sb_pending";

/**
 * A normal session for `account`, as core's own rows are: the token's SHA-256 stored, kind 'local', an idle limit, its
 * absolute end, and now as its last confirmed sign-in (reauth_ms: every caller has just checked, or set, the person's
 * password; /auth/login signs in anew each time, so that is also how one confirms it), which counts for the default time
 * (fresh_until: a password never gets a longer one); in the same transaction as `also`
 * (e.g. consuming a pending session).  Refused (null) at
 * SESSIONS_MAX: nothing is evicted, so no live session ever loses its row without its sockets' revocation.
 */
export function insertSession(db: Database, account: string, also?: () => boolean): { token: string; expires: number } | null {
  const token = newToken();
  const t = nowS();
  let ok = false;
  db.transaction(() => {
    if (also && !also()) return;
    const n = Number((db.query("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ? AND expires > ?").get(account, t) as Row).n);
    if (n >= SESSIONS_MAX) throw new Error("cap");
    // (its generation the account's now: an account-wide change bumps the account's, which ends it)
    db.query("INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, idle_s, last_used, generation, reauth_ms, fresh_until, fresh_ms, fresh_factor) SELECT ?1, ?2, ?3, ?4, 'local', ?5, ?6, ?3, generation, ?7, ?7 + ?8, ?8, 'password' FROM accounts WHERE account_id = ?2")
      .run(sha256Hex(token), account, t, t + SESSION_IDLE_S, t + SESSION_ABS_S, SESSION_IDLE_S, Date.now(), FRESH_DEFAULT_MS);
    db.query("UPDATE accounts SET last_login = ? WHERE account_id = ?").run(t, account);
    ok = true;
  })();
  return ok ? { token, expires: t + SESSION_IDLE_S } : null;
}

/**
 * The one test of a live normal session, core's own conditions for kind 'local': the session's idle and absolute
 * ends both ahead, its account neither disabled (locked or disabled here) nor being deleted.  Every check of a
 * session's authority uses it, inside the transaction that acts on it.  ?1 is the token's hash, ?2 the time.
 */
/** core's whole-row check of a 'local' session (LOCAL_KINDS, sessionKinds with AUTH_PROVIDER "local", web/cloud/share/server.ts),
 * byte for byte: auth-machine.ts compares the two at core.lock, so they can't drift */
export const CORE_LOCAL = ` AND s.kind = 'local' AND s.idle_s >= 600 AND s.idle_s <= 7776000 AND s.last_used IS NOT NULL AND s.last_used <= ?2 AND s.abs_expires IS NOT NULL AND s.expires <= s.abs_expires AND s.expires <= s.last_used + s.idle_s AND a.disabled IS NULL AND s.abs_expires > ?2`;
/** ...plus what core's sessionResult adds (unexpired, the account not being deleted) and the generation fence (plan
 * 1.7: an account-wide change bumps accounts.generation, which ends every session made before it) */
const LIVE = `FROM sessions s JOIN accounts a ON a.account_id = s.account_id
  WHERE s.token_hash = ?1 AND s.expires > ?2 AND a.deleting IS NULL AND s.generation = a.generation${CORE_LOCAL}`;

/** The live normal session a token names, or null */
export function liveSession(db: Database, token: string | undefined): { account: string; hash: string } | null {
  if (!token) return null;
  const h = sha256Hex(token);
  const r = db.query(`SELECT s.account_id ${LIVE}`).get(h, nowS()) as Row | null;
  return r ? { account: String(r.account_id), hash: h } : null;
}
/** core's touch interval for an idle limit (touchEvery): at most hourly, at most half the limit */
const touchEvery = (idle: number) => Math.min(3600, Math.max(1, Math.floor(idle / 2)));
/**
 * A request this site's own routes authenticated (the admin page, a password change) is its holder's activity, as
 * core's sessionResult counts it: the live session's last_used moved, its end MIN(abs_expires, now + idle_s), at most
 * once per touchEvery, in one compare-and-set with the whole check (so a concurrent touch writes once and the absolute
 * end never moves).  The session as live after it, or null (a failure throws: the request fails closed).
 */
export function touchSession(db: Database, token: string | undefined): { account: string; hash: string } | null {
  const who = liveSession(db, token);
  if (!who) return null;
  const t = nowS();
  const r = db.query(`SELECT s.idle_s, s.last_used ${LIVE}`).get(who.hash, t) as { idle_s: number; last_used: number } | null;
  if (!r) return null;
  if (r.last_used <= t - touchEvery(r.idle_s))
    db.query(`UPDATE sessions SET last_used = ?2, expires = MIN(abs_expires, ?2 + idle_s) WHERE token_hash = ?1 AND last_used = ?3 AND rowid IN (SELECT s.rowid ${LIVE})`).run(who.hash, t, r.last_used);
  return liveSession(db, token);
}
/** Whether the session with this hash is live and `account`'s (call inside the acting transaction) */
export const sessionLive = (db: Database, hash: string, account: string) =>
  (db.query(`SELECT s.account_id ${LIVE}`).get(hash, nowS()) as Row | null)?.account_id === account;

/** When this account's live session with this hash ends unless it's used (ms), or null: it isn't live */
export const sessionEnd = (db: Database, hash: string, account: string): number | null => {
  const r = db.query(`SELECT s.account_id, s.expires ${LIVE}`).get(hash, nowS()) as Row | null;
  return r?.account_id === account ? Number(r.expires) * 1000 : null;
};

/** What a sign-in verified: the account and its credential generation as read before scrypt */
export interface Verified { account_id: string; credential_generation: number }
/** Whether the account is still exactly as verified (call inside the issuing transaction): active, no change in
 * progress, the same credential generation, and core's row neither disabled nor being deleted */
function stillAsVerified(db: Database, v: Verified, mustChange: boolean, t: number): boolean {
  const x = byId(db, v.account_id);
  if (!x || x.status !== "active" || x.pending_op !== null || x.credential_generation !== v.credential_generation || x.must_change !== mustChange) return false;
  if (mustChange && (x.otp_expires ?? 0) <= t) return false;
  return !!db.query("SELECT 1 FROM accounts WHERE account_id = ? AND disabled IS NULL AND deleting IS NULL").get(v.account_id);
}

/**
 * A sign-in's normal session, issued after its password verified: one transaction that re-reads the account and issues
 * only if it is still as verified (a reset, disable or change that finished during scrypt bumped the generation or
 * changed the status, so nothing is issued).  "stale" or "cap" (SESSIONS_MAX) otherwise.  `replaces`: the hash of the
 * session this browser held, ended with it as core's re-authentication ends one, so confirming never fills the cap.
 */
export function issueSession(db: Database, v: Verified, replaces?: string): { token: string; expires: number } | "stale" | "cap" {
  let out: { token: string; expires: number } | "stale" | "cap" = "stale";
  try {
    db.transaction(() => {
      if (!stillAsVerified(db, v, false, nowS())) return;
      if (replaces) {
        db.query("DELETE FROM admin_grants WHERE session = ?").run(replaces);
        db.query("DELETE FROM sessions WHERE token_hash = ?").run(replaces);
      }
      out = insertSession(db, v.account_id) ?? "cap";
    })();
  } catch (e) {
    if (String(e).includes("cap")) return "cap";
    throw e;
  }
  return out;
}

/** At most this many unexpired pending sessions per account, and on the site: at either, a new one is refused (none
 * live is ever evicted); expired rows are reclaimed by every issuance */
export const PENDING_PER_ACCOUNT = 4, PENDING_MAX = 1000;
/**
 * A restricted session for a forced change (its token's SHA-256, the account's credential generation, 15 minutes),
 * issued after the one-time password verified: one transaction that reclaims expired rows, re-reads the account
 * (still as verified, must_change, its one-time password unexpired) and holds the bounds.  "stale" or "full" otherwise.
 */
export function issuePending(db: Database, v: Verified): string | "stale" | "full" {
  const token = newToken();
  let out: string = "stale";
  db.transaction(() => {
    const t = nowS();
    db.query("DELETE FROM selfhost_pending WHERE expires <= ?").run(t);
    if (!stillAsVerified(db, v, true, t)) return;
    const mine = Number((db.query("SELECT COUNT(*) AS n FROM selfhost_pending WHERE account_id = ?").get(v.account_id) as Row).n);
    const all = Number((db.query("SELECT COUNT(*) AS n FROM selfhost_pending").get() as Row).n);
    if (mine >= PENDING_PER_ACCOUNT || all >= PENDING_MAX) {
      out = "full";
      return;
    }
    db.query("INSERT INTO selfhost_pending (token_hash, account_id, credential_generation, created, expires) VALUES (?, ?, ?, ?, ?)").run(sha256Hex(token), v.account_id, v.credential_generation, t, t + PENDING_S);
    out = token;
  })();
  return out;
}
/** The live pending session a token names (unexpired, its generation still the account's, the account active), or null */
export function livePending(db: Database, token: string | undefined): { account: string; hash: string; generation: number } | null {
  if (!token) return null;
  const h = sha256Hex(token);
  // (core's fence too: an account core has disabled, or is deleting, has no pending authority either)
  const r = db.query(`SELECT p.account_id, p.credential_generation FROM selfhost_pending p JOIN selfhost_accounts x ON x.account_id = p.account_id
    JOIN accounts a ON a.account_id = p.account_id
    WHERE p.token_hash = ? AND p.expires > ? AND p.credential_generation = x.credential_generation AND x.status = 'active' AND x.must_change = 1
    AND a.disabled IS NULL AND a.deleting IS NULL`).get(h, nowS()) as Row | null;
  return r ? { account: String(r.account_id), hash: h, generation: Number(r.credential_generation) } : null;
}
export const deletePending = (db: Database, hash: string) => db.query("DELETE FROM selfhost_pending WHERE token_hash = ?").run(hash).changes;

/**
 * A forced change's commit, one transaction: the pending row consumed (exactly once: changes = 1), its generation
 * still the account's, no normal session of the account live (a forced change follows creation or a reset, which
 * ended them); then the new verifier, must_change cleared, the generation bumped, the account's other pending rows
 * gone, and a new normal session.  Null if any condition fails: nothing is consumed or changed then.
 */
export function commitForcedChange(db: Database, pendingHash: string, account: string, generation: number, v: Verifier): { token: string; expires: number } | null {
  let out: { token: string; expires: number } | null = null;
  try {
    db.transaction(() => {
      const t = nowS();
      const x = byId(db, account);
      if (!x || x.status !== "active" || !x.must_change || x.credential_generation !== generation) throw new Error("stale");
      // (core's fence, again here, after scrypt: a disable or a deletion that began meanwhile changes nothing)
      if (!db.query("SELECT 1 FROM accounts WHERE account_id = ? AND disabled IS NULL AND deleting IS NULL").get(account)) throw new Error("fenced");
      if (db.query("SELECT 1 FROM sessions WHERE account_id = ? AND expires > ?").get(account, t)) throw new Error("live sessions");
      if (db.query("DELETE FROM selfhost_pending WHERE token_hash = ? AND account_id = ? AND credential_generation = ? AND expires > ?").run(pendingHash, account, generation, t).changes !== 1) throw new Error("consumed");
      db.query("UPDATE selfhost_accounts SET verifier_version = ?, verifier_salt = ?, verifier_key = ?, must_change = 0, otp_expires = NULL, credential_generation = credential_generation + 1, updated = ? WHERE account_id = ?")
        .run(v.version, v.salt, v.key, t, account);
      db.query("DELETE FROM selfhost_pending WHERE account_id = ?").run(account);
      audit(db, account, "password-set", x.email_canon);
      out = insertSession(db, account);
      if (!out) throw new Error("cap");
    })();
  } catch {
    return null;
  }
  return out;
}

export { mirror };
