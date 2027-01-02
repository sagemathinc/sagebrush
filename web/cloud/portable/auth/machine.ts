// An account-wide change (a reset, a disable, a password change, a demotion, a relink) as a durable state machine, so
// that no session or socket can slip through it:
//   1. lock: one transaction, a compare-and-set on (no change in progress, the status expected): status 'locked'
//      (mirrored to core's accounts.disabled, which refuses every session and sign-in), the generations bumped, the
//      pending sessions gone, and pending_op written: the op, its phase, the sessions it captured, and its target
//      (never a plaintext secret).  The actor's authority is checked inside this transaction.
//   2. revoke: each captured session's sockets ended through its sync account object (idempotent), recorded in
//      pending_op as it goes.  A failure leaves the account locked (closed) and reported; asking for the same change
//      again resumes it, from pending_op (and startup retries every one but a reset).
//   3. finish: one transaction: the sessions and admin grants gone, the target installed, the status set and mirrored,
//      pending_op cleared, the audit row written.  A reset's one-time password is made only now, after every revoke,
//      and shown only after this commits.
import type { Database } from "bun:sqlite";
import { audit, byId, mirror, nowS, OTP_S, sessionLive, type Role } from "./store.ts";
import { makeOtp, makeVerifier, normalizeOtp, SCRYPT_GATE, type Verifier } from "./password.ts";
import type { Gate } from "./limits.ts";
import { deletionBegun } from "./deletion-begun.ts";

export type OpKind = "reset" | "disable" | "password" | "demote" | "relink";
/** Who asks: the host's control socket, or a signed-in admin's session (checked inside the lock's transaction).
 * `password`: the admin typed their own with this request, and it was right */
export type Actor = { kind: "host" } | { kind: "web"; account: string; session: string; password?: boolean } | { kind: "self"; account: string; session: string };
interface PendingOp {
  op: OpKind;
  phase: "revoking";
  captured: { h: string; exp: number }[];
  revoked: string[];
  target: { verifier?: { version: number; salt: string; key: string } };
  actor: string;
}
/** Ends a session's sync sockets, durably (the sync account object's revoke); throws if it can't be recorded */
export type Revoke = ((account: string, session: string, expiresMs: number) => Promise<void>) & {
  /** Ends the relay's connections any session of the account opened, live or expired since; `all`: every one of the
   * account's, and its hosts' registrations (it is disabled).  Nothing to record: they end with the process too */
  account?(account: string, all: boolean): Promise<void>;
};

export class OpRefused extends Error {}

const actorName = (a: Actor) => (a.kind === "host" ? "host" : a.account);
/** The actor's authority, inside a transaction: the host always (the control socket's secret, checked before any
 * command: control.ts); a web admin only with a live session (store.ts's one test) of an active admin; an account
 * itself (its own password) only with its own live session */
function authorized(db: Database, a: Actor, target: string): boolean {
  if (a.kind === "host") return true;
  if (!sessionLive(db, a.session, a.account)) return false;
  if (a.kind === "self") return a.account === target;
  return !!db.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ? AND role = 'admin' AND status = 'active'").get(a.account);
}
export const CONFIRM = "Nothing was changed. Type your own password too.";
export const OWN_RESET = "Your own password isn't reset here. Change it at /auth/password; if you've forgotten it, run `admin reset` on the server.";
/** Throws OpRefused unless this actor may do this now, inside the acting transaction: the authority above, and a web admin
 * only with their own password typed with the request.  An open browser alone changes no account, and no web admin resets
 * their own.  The host's commands need neither. */
export function mayChange(db: Database, a: Actor, target: string, op?: OpKind) {
  if (!authorized(db, a, target)) throw new OpRefused("not allowed");
  if (a.kind !== "web") return;
  if (op === "reset" && a.account === target) throw new OpRefused(OWN_RESET);
  if (a.password !== true) throw new OpRefused(CONFIRM);
}

/**
 * Step 1.  Throws OpRefused (nothing changed) if the actor isn't allowed, the account isn't in the expected status,
 * another change is in progress, or it would leave no active admin.  For a password change, `verifier` is the new
 * password's (made by the caller before this, outside any transaction).
 */
export function lock(db: Database, account: string, op: OpKind, actor: Actor, verifier?: Verifier) {
  db.transaction(() => {
    mayChange(db, actor, account, op);
    const x = byId(db, account);
    if (!x) throw new OpRefused("no such account");
    if (x.pending_op !== null) throw new OpRefused("another change to this account is in progress");
    // (only an active account changes: a disabled one is enabled first, so a reset or relink never enables it)
    if (x.status === "disabled") throw new OpRefused(op === "disable" ? "this account is already disabled" : "this account is disabled: enable it first");
    if (x.status !== "active") throw new OpRefused("this account can't be changed that way now");
    if ((op === "disable" || op === "demote") && x.role === "admin" && x.status === "active") {
      const others = Number((db.query("SELECT COUNT(*) AS n FROM selfhost_accounts WHERE role = 'admin' AND status = 'active' AND account_id <> ?").get(account) as { n: number }).n);
      if (others === 0) throw new OpRefused("the last active admin can't be disabled or demoted");
    }
    const t = nowS();
    const captured = (db.query("SELECT token_hash AS h, expires AS exp FROM sessions WHERE account_id = ? AND expires > ?").all(account, t) as { h: string; exp: number }[]);
    const p: PendingOp = {
      op, phase: "revoking", captured, revoked: [], actor: actorName(actor),
      target: verifier ? { verifier: { version: verifier.version, salt: verifier.salt.toString("base64"), key: verifier.key.toString("base64") } } : {},
    };
    // (the compare-and-set: only from no change in progress, and the status read above)
    const ch = db.query("UPDATE selfhost_accounts SET status = 'locked', pending_op = ?, credential_generation = credential_generation + 1, updated = ? WHERE account_id = ? AND pending_op IS NULL AND status = ?")
      .run(JSON.stringify(p), t, account, x.status).changes;
    if (ch !== 1) throw new OpRefused("another change to this account is in progress");
    mirror(db, account, "locked");
    db.query("UPDATE accounts SET generation = generation + 1 WHERE account_id = ?").run(account);
    db.query("DELETE FROM selfhost_pending WHERE account_id = ?").run(account);
    audit(db, actorName(actor), op + ":lock", x.email_canon);
  })();
}

/** Steps 2 and 3, from whatever pending_op says (a fresh lock, or one a crash or a failed revoke left).  For a reset,
 * the one-time password made (to show once); otherwise null.  Throws if a revoke fails, or the scrypt gate is busy
 * for a reset's new verifier (the account stays locked; the same command again resumes it). */
export async function finish(db: Database, account: string, revoke: Revoke, gate: Gate = SCRYPT_GATE): Promise<string | null> {
  const x = byId(db, account);
  if (!x || x.pending_op === null) return null;
  const p = JSON.parse(x.pending_op) as PendingOp;
  // (first, so that a sync revoke that fails below doesn't leave these open)
  await revoke.account?.(account, p.op === "disable");
  for (const s of p.captured) {
    if (p.revoked.includes(s.h)) continue;
    await revoke(account, s.h, s.exp * 1000);
    p.revoked.push(s.h);
    db.query("UPDATE selfhost_accounts SET pending_op = ? WHERE account_id = ? AND pending_op IS NOT NULL").run(JSON.stringify(p), account);
  }
  // (a reset's secret is made only now, after every revoke: nothing secret was ever stored in pending_op)
  let otp: string | null = null;
  let v: Verifier | null = null;
  if (p.op === "reset") {
    otp = makeOtp();
    v = await makeVerifier(normalizeOtp(otp), gate);
    if (!v) throw new OpRefused("the site is busy: run the same reset again in a moment (the account stays locked until then)");
  } else if (p.op === "password" && p.target.verifier) {
    const tv = p.target.verifier;
    v = { version: tv.version, salt: Buffer.from(tv.salt, "base64"), key: Buffer.from(tv.key, "base64") };
  }
  db.transaction(() => {
    const t = nowS();
    const cur = byId(db, account);
    // (still this change: pending_op is rewritten as revokes are recorded, but never replaced by another op)
    if (!cur || cur.pending_op === null || (JSON.parse(cur.pending_op) as PendingOp).op !== p.op) throw new Error("the change was replaced");
    db.query("DELETE FROM admin_grants WHERE session IN (SELECT token_hash FROM sessions WHERE account_id = ?)").run(account);
    db.query("DELETE FROM sessions WHERE account_id = ?").run(account);
    db.query("DELETE FROM selfhost_pending WHERE account_id = ?").run(account);
    // (every change starts from an active account (lock), so it ends active, or disabled for a disable)
    let status: "active" | "disabled" = "active";
    let role: Role = cur.role;
    if (p.op === "disable") status = "disabled";
    if (p.op === "demote") role = "user";
    if (v) db.query("UPDATE selfhost_accounts SET verifier_version = ?, verifier_salt = ?, verifier_key = ?, must_change = ?, otp_expires = ? WHERE account_id = ?")
      .run(v.version, v.salt, v.key, p.op === "reset" ? 1 : 0, p.op === "reset" ? t + OTP_S : null, account);
    if (p.op === "relink") db.query("UPDATE selfhost_accounts SET workos_linked = NULL WHERE account_id = ?").run(account);
    if (p.op === "relink") db.query("DELETE FROM identities WHERE account_id = ?").run(account);
    db.query("UPDATE selfhost_accounts SET status = ?, role = ?, pending_op = NULL, updated = ? WHERE account_id = ?").run(status, role, t, account);
    mirror(db, account, status);
    audit(db, p.actor, p.op, cur.email_canon);
  })();
  return otp;
}

/**
 * One account-wide change, as an admin or the host asks for it: locked and finished; or, when a crash or a failed revoke
 * left the same change unfinished, resumed (the actor's authority checked again first).  An unfinished different
 * change is refused: it is finished by asking for it again.
 */
export async function change(db: Database, account: string, op: OpKind, actor: Actor, revoke: Revoke, gate: Gate = SCRYPT_GATE): Promise<string | null> {
  const x = byId(db, account);
  if (x && x.pending_op !== null) {
    const p = JSON.parse(x.pending_op) as PendingOp;
    if (p.op !== op) throw new OpRefused(`an unfinished ${p.op} of this account is pending: ask for the ${p.op} again to finish it first`);
    db.transaction(() => {
      mayChange(db, actor, account, op);
    })();
  } else lock(db, account, op, actor);
  return await finish(db, account, revoke, gate);
}

/**
 * At startup: every change a crash or a failed revoke left is finished now, except a reset, whose one-time password
 * nobody would see: a reset stays locked (closed) until an admin asks for it again, which finishes it and shows the
 * password.  The accounts still locked after it (a reset, or a revoke that failed again), by id.
 */
export async function resumeAll(db: Database, revoke: Revoke): Promise<string[]> {
  const left: string[] = [];
  for (const r of db.query("SELECT account_id, pending_op FROM selfhost_accounts WHERE pending_op IS NOT NULL").all() as { account_id: string; pending_op: string }[]) {
    if ((JSON.parse(r.pending_op) as PendingOp).op === "reset") {
      left.push(r.account_id);
      continue;
    }
    try {
      await finish(db, r.account_id, revoke);
    } catch {
      left.push(r.account_id);
    }
  }
  return left;
}

/**
 * The startup check of status against core's fence, directional and fail closed: a locked or disabled account's
 * accounts.disabled is set if it isn't; an active account whose accounts.disabled is set (no change in progress to
 * explain it) is drift, reported, and the server refuses to start until an offline repair.  Never enables anything.
 */
export function reconcile(db: Database): { repaired: number; drift: string[] } {
  let repaired = 0;
  const drift: string[] = [];
  db.transaction(() => {
    for (const r of db.query("SELECT x.account_id, x.status, a.disabled, x.email_canon FROM selfhost_accounts x JOIN accounts a ON a.account_id = x.account_id").all() as { account_id: string; status: string; disabled: number | null; email_canon: string }[]) {
      if (r.status !== "active" && r.disabled === null) {
        mirror(db, r.account_id, r.status as "locked");
        repaired++;
      } else if (r.status === "active" && r.disabled !== null) drift.push(r.email_canon);
    }
  })();
  return { repaired, drift };
}

/** Plain changes (no session to end): enable a disabled account, promote to admin, set an account's limits */
export function enable(db: Database, account: string, actor: Actor) {
  db.transaction(() => {
    mayChange(db, actor, "");
    const x = byId(db, account);
    if (!x || x.status !== "disabled" || x.pending_op !== null) throw new OpRefused("this account isn't disabled");
    if (deletionBegun(db, account)) throw new OpRefused("this account is being deleted: it can't be enabled again");
    db.query("UPDATE selfhost_accounts SET status = 'active', updated = ? WHERE account_id = ?").run(nowS(), account);
    mirror(db, account, "active");
    audit(db, actorName(actor), "enable", x.email_canon);
  })();
}
export function promote(db: Database, account: string, actor: Actor) {
  db.transaction(() => {
    mayChange(db, actor, "");
    const x = byId(db, account);
    if (!x || x.status !== "active" || x.role === "admin") throw new OpRefused("this account can't be promoted");
    db.query("UPDATE selfhost_accounts SET role = 'admin', updated = ? WHERE account_id = ?").run(nowS(), account);
    audit(db, actorName(actor), "promote", x.email_canon);
  })();
}
export function setLimit(db: Database, account: string, storage: number, maxFile: number, actor: Actor) {
  if (!Number.isSafeInteger(storage) || !Number.isSafeInteger(maxFile) || storage < 0 || maxFile < 0 || maxFile > storage) throw new OpRefused("limits: whole numbers of bytes, a file no larger than the storage");
  db.transaction(() => {
    mayChange(db, actor, "");
    const x = byId(db, account);
    if (!x) throw new OpRefused("no such account");
    db.query("INSERT INTO account_limits (account_id, storage_bytes, max_file_bytes) VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET storage_bytes = excluded.storage_bytes, max_file_bytes = excluded.max_file_bytes").run(account, storage, maxFile);
    audit(db, actorName(actor), `set-limit ${storage}/${maxFile}`, x.email_canon);
  })();
}
