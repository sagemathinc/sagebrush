// Production's interim sync plan, until a plan source lands: with WorkOS sign-in nothing of CoCalc's is bound, and
// DEV's fixed plan is DEV's only.  DEV's fixed plan for an account whose WorkOS identity has a stored verified address
// on SYNC_EMAILS (account.ts emailLimits, planOf).  Cloud-only: web/sync/env.ts stays the core copy, byte for byte.
import type { SyncEnv } from "../../sync/env.ts";
import { CLASSES_OF, CLASS_EMAIL_FRESH_S, FREE_STORAGE_BYTES, grantTotals } from "../share/grants.ts";

/** sync's environment with the interim plan's list (a secret, set by hand; production only): comma-separated email
 * addresses.  An account gets DEV's fixed plan while one of its WorkOS identities has a stored verified address on it */
export type InterimEnv = SyncEnv & { SYNC_EMAILS?: string };

/** Sync's refusal when no plan is available here, for either gate (the allow-list or the plan): shown as is */
export const NOT_YET = "Sync isn't available yet";

/** Whether no plan source exists here but the interim list: no CoCalc to ask, and not DEV (whose fixed plan applies) */
export function noPlanSource(env: InterimEnv): boolean {
  return !(env.COCALC_ORIGIN && env.COCALC_CLIENT_SECRET) && env.SHARE_DEV !== "1";
}

/** an identity's address counts only while WorkOS confirmed it within this long (seconds): a session's absolute life */
const EMAIL_FRESH_S = 31 * 86400;

/**
 * Whether `account` is on the interim plan's list: "listed" when one of its WorkOS identities has a stored verified
 * address (written only from WorkOS's own answer, trimmed and lowercased, kept fresh by each refresh) that is exactly
 * an entry of SYNC_EMAILS, compared lowercased, never by domain or pattern; "not" when none is (or the list is empty
 * or unset); "unknown" when D1 can't say (unbound, or the read failed): the caller then grants nothing new.
 */
export async function emailListed(env: InterimEnv, account: string): Promise<"listed" | "not" | "unknown"> {
  const list = (env.SYNC_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) return "not";
  if (!env.SHARE_DB) return "unknown";
  try {
    const r = await env.SHARE_DB.prepare("SELECT email FROM identities WHERE account_id = ?1 AND email IS NOT NULL AND email_at > ?2")
      .bind(account, Math.floor(Date.now() / 1000) - EMAIL_FRESH_S).all<{ email: string }>();
    return (r.results ?? []).some((x) => typeof x.email === "string" && list.includes(x.email)) ? "listed" : "not";
  } catch {
    return "unknown";
  }
}

/**
 * Whether `account` is on an active class's list (sagebrush#4142, migration 0020), and if so the storage sync gives it:
 * exactly the share server's limit for the account (grants.ts grantTotals: the largest of its own grants and its classes,
 * over the free plan's floor), so one account has one storage budget in sharing and sync (sync design §6.1).  The match
 * is grants.ts CLASSES_OF (an exact, verified address confirmed within CLASS_EMAIL_FRESH_S).  null when no active class
 * lists it; "unknown" when D1 can't say (unbound, or a read failed, which includes a deployment where 0020 isn't
 * applied): the caller then grants nothing new.
 */
export async function classStorage(env: InterimEnv, account: string): Promise<number | null | "unknown"> {
  if (!env.SHARE_DB) return "unknown";
  try {
    const t = Math.floor(Date.now() / 1000);
    const r = await env.SHARE_DB.prepare(`SELECT COUNT(DISTINCT g.id) AS n ${CLASSES_OF("?1", "?3", "?2")}`).bind(account, t, t - CLASS_EMAIL_FRESH_S).first<{ n: number }>();
    if (!r || !Number.isSafeInteger(r.n)) return "unknown";
    if (r.n === 0) return null;
    const g = await grantTotals(env.SHARE_DB, account, t);
    return Math.max(FREE_STORAGE_BYTES, g.storage_bytes ?? 0);
  } catch {
    return "unknown";
  }
}
