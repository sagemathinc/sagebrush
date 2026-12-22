// The host's control endpoint: a Unix socket in the data directory (0600, in a 0700 directory), answering the CLI's
// admin commands while the server runs, authenticated by the control secret from the 0600 config file (never argv).
// Every change runs the same code as the web admin (machine.ts), as actor 'host', and is audited.
import type { Database } from "bun:sqlite";
import { timingSafeEqual } from "node:crypto";
import { canonEmail } from "./email.ts";
import { makeOtp, makeVerifier, normalizeOtp } from "./password.ts";
import { byEmail, insertAccount } from "./store.ts";
import { change, enable, OpRefused, promote, setLimit, type OpKind, type Revoke } from "./machine.ts";
import { readBounded } from "./body.ts";

/** A command's JSON, at most this many bytes (auth/body.ts) */
const COMMAND_MAX = 4096;

export interface ControlRequest { op: string; email?: string; role?: "admin" | "user"; storage?: number; max_file?: number }
export type ControlAnswer = { ok: true; otp?: string; accounts?: { email: string; role: string; status: string; must_change: boolean }[] } | { ok: false; error: string };

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** One admin command, as the host: create (with its one-time password), reset (its new one), disable, enable,
 * promote, demote, set-limit, list.  Throws nothing: refusals are answers. */
export async function runCommand(db: Database, revoke: Revoke, c: ControlRequest, mode: "builtin" | "workos"): Promise<ControlAnswer> {
  const host = { kind: "host" } as const;
  try {
    if (c.op === "list") {
      const rows = db.query("SELECT email_canon, role, status, must_change FROM selfhost_accounts ORDER BY email_canon").all() as { email_canon: string; role: string; status: string; must_change: number }[];
      return { ok: true, accounts: rows.map((r) => ({ email: r.email_canon, role: r.role, status: r.status, must_change: r.must_change === 1 })) };
    }
    const email = canonEmail(c.email ?? "");
    if (!email) return { ok: false, error: "that isn't an email address this site accepts (plain ASCII)" };
    if (c.op === "create") {
      // (built-in sign-in: a one-time password, shown once; WorkOS: an invited row, no password)
      const otp = mode === "builtin" ? makeOtp() : null;
      // (the process's one scrypt gate, as every online derivation: busy is an answer, nothing made)
      const v = otp ? await makeVerifier(normalizeOtp(otp)) : null;
      if (otp && !v) return { ok: false, error: "the site is busy: try again in a moment" };
      insertAccount(db, { email, role: c.role === "admin" ? "admin" : "user", actor: "host", v });
      return otp ? { ok: true, otp } : { ok: true };
    }
    const x = byEmail(db, email);
    if (!x) return { ok: false, error: "no account has that email" };
    if (c.op === "enable") return enable(db, x.account_id, host), { ok: true };
    if (c.op === "promote") return promote(db, x.account_id, host), { ok: true };
    if (c.op === "set-limit") return setLimit(db, x.account_id, Number(c.storage), Number(c.max_file), host), { ok: true };
    const op: OpKind | null = c.op === "reset" ? "reset" : c.op === "disable" ? "disable" : c.op === "demote" ? "demote" : null;
    if (!op) return { ok: false, error: `unknown command ${JSON.stringify(c.op)}` };
    if (op === "reset" && mode !== "builtin") return { ok: false, error: "reset is for built-in sign-in; with WorkOS, passwords are WorkOS's" };
    // (a change left by a failed revoke or a crash is resumed by the same command; a different one is refused)
    const otp = await change(db, x.account_id, op, host, revoke);
    return otp ? { ok: true, otp } : { ok: true };
  } catch (e) {
    if (e instanceof OpRefused) return { ok: false, error: e.message };
    if (String(e).includes("exists")) return { ok: false, error: "an account with that email exists" };
    return { ok: false, error: "that couldn't be finished; if an account was locked, it stays locked until the same command succeeds" };
  }
}

/** The control endpoint's handler: POST / with the control secret as a bearer token and one command as JSON */
export function controlHandler(db: Database, revoke: Revoke, secret: string, mode: "builtin" | "workos") {
  return async (req: Request): Promise<Response> => {
    const auth = req.headers.get("authorization") ?? "";
    if (req.method !== "POST" || !auth.startsWith("Bearer ") || !same(auth.slice(7), secret)) return Response.json({ ok: false, error: "not allowed" }, { status: 403 });
    const buf = await readBounded(req, COMMAND_MAX);
    let c: ControlRequest | null = null;
    try {
      c = buf ? (JSON.parse(new TextDecoder().decode(buf)) as ControlRequest) : null;
    } catch {}
    if (!c || typeof c !== "object" || typeof c.op !== "string") return Response.json({ ok: false, error: "a command is required" }, { status: 400 });
    return Response.json(await runCommand(db, revoke, c, mode));
  };
}
