// The site's own mails: each is written down first and then sent, once by its key, and tried again until it has gone.
//
//   put(db, mail, now)     a statement for the caller's own batch: what the mail is about and the mail are written together, or
//                          neither.  The same key again changes nothing.
//   sendDue(env)           sends what is due.  After a put: ctx.waitUntil(sendDue(env)).  It never throws.
//   sentAt(db, key)        when it went; null: it hasn't.
//   mailDaily(env)         the daily run: what is due, and addresses that were kept long enough.
//   stuck, stuckCount      what hasn't gone, for /admin and for a monitor.
//
// - A try takes the mail for some minutes in one statement, and gives up on the service well before they are over (CALL_S), so
//   that two runs don't send the same one at once.  If the service took a mail and its answer was lost, the next try has the same
//   id (provider.ts Letter.id).  A service that doesn't know ids can then send it twice: better than not at all.
// - A try can still end after a later one began (a server that stood still).  That the service took the mail stands, whichever
//   try says it and whenever; that it didn't is written only by the latest try, while the mail still waits.
// - They go to the site's people.  What we ourselves must know never depends on a mail of ours: it may be the mails that are stuck.
// - The address is in the row while the mail waits, for whoever can read the database, where the accounts' addresses are too.
//   It goes as the mail has gone, and nothing made from it is kept; for one that failed, after 60 days; and at once where the account is closed.  It is never in the log,
//   nor on /admin.
// - Only a site with AUTH_ENV "prod" writes to anybody.  Any other sends to the addresses in MAIL_ONLY_TO, and holds the rest.
import type { D1, D1Stmt } from "../share/server.ts";
import { type Answer, type Letter, type Post, provider } from "./provider.ts";
import { type Data, TEXTS, type What } from "./texts.ts";

export interface MailEnv {
  SHARE_DB?: D1;
  AUTH_ENV?: string;
  /** on a site that isn't "prod": the only addresses that it writes to, comma-separated */
  MAIL_ONLY_TO?: string;
}
type Deps = { post?: Post | null; nowS?: () => number; limit?: () => AbortSignal };

const HOUR = 3600, DAY = 24 * HOUR;
/** How long after each try the next one is (seconds); the last one from then on. */
export const AGAIN_S = [5 * 60, 15 * 60, HOUR, 4 * HOUR, 12 * HOUR] as const;
/** How long the service has to answer (seconds): far less than the shortest of those. */
export const CALL_S = 30;
/** A mail that hasn't gone after this is stuck (seconds). */
export const STUCK_S = HOUR;
/** How long a mail is tried where its caller doesn't say, and how long one that failed keeps its address (seconds). */
const TRIED_S = 14 * DAY, KEPT_S = 60 * DAY;
/** The most that one run sends, and after how many failures in a row it leaves the rest for the next. */
const MOST = 50, FAILS = 3;
/** (none of , ; < > ( ) " before the @: a mail service could read more than one address, or another one, out of such a line) */
const ADDRESS = /^(?!.*[,;<>()"].*@)[\x21-\x3f\x41-\x7e]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export interface Mail<K extends What> {
  /** what it is about, as "WHICH:ID OF THE PAYMENT".  Neither this nor `data` ever names the person or the account: they stay */
  key: string;
  what: K;
  data: Data[K];
  /** whose: the address is the one that the account menu shows, as of now */
  account: string;
  /** not after this (seconds) */
  until?: number;
}
export const put = <K extends What>(db: D1, m: Mail<K>, now: number): D1Stmt =>
  db.prepare(`INSERT INTO mails (key, what, data, account_id, address, created_at, until, next_at) VALUES (?1, ?2, ?3, ?4,
      COALESCE((SELECT email FROM accounts WHERE account_id = ?4), (SELECT email FROM identities WHERE account_id = ?4 AND email IS NOT NULL ORDER BY email_at DESC LIMIT 1)), ?5, ?6, ?5)
    ON CONFLICT (key) DO NOTHING`).bind(m.key, m.what, JSON.stringify(m.data), m.account, now, m.until ?? now + TRIED_S);

/** When the mail with this key went to the mail service, as that confirmed; null: it hasn't. */
export const sentAt = async (db: D1, key: string): Promise<number | null> =>
  (await db.prepare("SELECT sent_at FROM mails WHERE key = ?1 AND state = 'sent'").bind(key).first<{ sent_at: number }>())?.sent_at ?? null;

const say = (code: string, more: object) => console.log(JSON.stringify({ code, ...more }));
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
type Row = { key: string; what: string; data: string; address: string | null; until: number; tries: number };
type End = { state: "sent"; words: string; receipt: string } | { state: "waiting" | "failed" | "held"; why: string };

/** The service's answer; throws once `limit` is over, also where the call itself goes on. */
const within = (limit: AbortSignal, post: Post, l: Letter): Promise<Answer> =>
  Promise.race([post(l, limit), new Promise<never>((_, no) => limit.addEventListener("abort", () => no(new Error("no answer in time")), { once: true }))]);

async function send(env: MailEnv, post: Post, r: Row, now: number, limit: () => AbortSignal): Promise<End> {
  if (now > r.until) return { state: "failed", why: "too late" };
  const to = r.address?.trim();
  if (!to) return { state: "failed", why: "no address" };
  if (!ADDRESS.test(to)) return { state: "failed", why: "no address that can be written to" };
  if (env.AUTH_ENV !== "prod" && !(env.MAIL_ONLY_TO ?? "").split(",").some((x) => x.trim().toLowerCase() === to.toLowerCase())) return { state: "held", why: "a test site writes only to MAIL_ONLY_TO" };
  let words: string, letter: { subject: string; text: string };
  try {
    const t = TEXTS[r.what as What] as { words: string; make: (d: unknown) => { subject: string; text: string } };
    words = t.words;
    letter = t.make(JSON.parse(r.data));
  } catch {
    return { state: "failed", why: "its text can't be made" };
  }
  try {
    const l = { id: await hex("mail\n" + r.key), to, ...letter }, a = await within(limit(), post, l);
    return a.ok ? { state: "sent", words, receipt: a.receipt.slice(0, 200) } : { state: a.final ? "failed" : "waiting", why: a.why.replace(/[^\s<>"'(]+@[^\s<>"'),]+/g, "(address)").slice(0, 100) };
  } catch {
    return { state: "waiting", why: "the mail service wasn't reached" };
  }
}

/** Sends what is due; how many went. */
export async function sendDue(env: MailEnv, deps: Deps = {}): Promise<number> {
  const db = env.SHARE_DB, post = deps.post === undefined ? provider(env) : deps.post, nowS = deps.nowS ?? (() => Math.floor(Date.now() / 1000)), limit = deps.limit ?? (() => AbortSignal.timeout(CALL_S * 1000));
  if (!db || !post) return 0;
  let went = 0;
  try {
    for (let n = 0, fails = 0; n < MOST && fails < FAILS; n++) {
      const now = nowS(), steps = AGAIN_S.map((s, i) => (i < AGAIN_S.length - 1 ? `WHEN ${i} THEN ${s}` : `ELSE ${s}`)).join(" ");
      const r = await db.prepare(`UPDATE mails SET next_at = ?1 + CASE tries ${steps} END, tries = tries + 1
        WHERE key = (SELECT key FROM mails WHERE state = 'waiting' AND next_at <= ?1 ORDER BY next_at, key LIMIT 1) RETURNING key, what, data, address, until, tries`).bind(now).first<Row>();
      if (!r) break;
      const e = await send(env, post, r, now, limit);
      if (e.state === "sent") {
        if (await db.prepare("UPDATE mails SET state = 'sent', address = NULL, why = NULL, words = ?2, receipt = ?3, sent_at = ?4 WHERE key = ?1 AND state <> 'sent' RETURNING key").bind(r.key, e.words, e.receipt, nowS()).first()) went++;
        fails = 0;
      } else {
        const mine = await db.prepare("UPDATE mails SET state = ?2, why = ?3, address = CASE ?2 WHEN 'held' THEN NULL ELSE address END WHERE key = ?1 AND state = 'waiting' AND tries = ?4 RETURNING key").bind(r.key, e.state, e.why, r.tries).first();
        if (e.state === "waiting") fails++;
        if (mine && e.state !== "held") say("mail_not_sent", { what: r.what, state: e.state, why: e.why });
      }
    }
  } catch {
    // (its row says "waiting" still: the next run tries it again)
    say("mail_run_failed", { went });
  }
  return went;
}

export async function mailDaily(env: MailEnv, deps: Deps = {}): Promise<void> {
  if (!env.SHARE_DB) return;
  const now = deps.nowS?.() ?? Math.floor(Date.now() / 1000);
  await env.SHARE_DB.prepare("UPDATE mails SET address = NULL WHERE state = 'failed' AND address IS NOT NULL AND created_at < ?1").bind(now - KEPT_S).run();
  const went = await sendDue(env, deps), n = await stuckCount(env.SHARE_DB, STUCK_S, now);
  if (went || n) say("mail_daily", { went, stuck: n });
}

/** For closing an account: what it was still to get isn't sent any more, and its address goes with that; what was sent is known by
 * its hash.  Who still has to be told something about money is on the payments' own list, for a person. */
export const closeMails = (db: D1, account: string, hash: string): D1Stmt[] => [
  db.prepare("DELETE FROM mails WHERE account_id = ?1 AND state IN ('waiting', 'failed')").bind(account),
  db.prepare("UPDATE mails SET account_id = ?2 WHERE account_id = ?1").bind(account, hash),
];

// (one that failed is shown for as long as it has its address)
const OPEN = `created_at <= ?1 AND (state = 'waiting' OR (state = 'failed' AND created_at >= ?2))`;
/** How many mails haven't gone `forS` seconds after they were written down, those that failed among them. */
export const stuckCount = async (db: D1, forS: number, now: number): Promise<number> =>
  Number((await db.prepare(`SELECT COUNT(*) AS n FROM mails WHERE ${OPEN}`).bind(now - forS, now - KEPT_S).first<{ n: number }>())?.n ?? 0);
export interface Stuck { what: string; state: "waiting" | "failed"; why: string | null; n: number; since: number }
/** The same, for /admin: how many of which mail, why, and since when. */
export const stuck = async (db: D1, now: number, forS = STUCK_S): Promise<Stuck[]> =>
  (await db.prepare(`SELECT what, state, why, COUNT(*) AS n, MIN(created_at) AS since FROM mails WHERE ${OPEN} GROUP BY what, state, why ORDER BY since, what LIMIT 50`).bind(now - forS, now - KEPT_S).all<Stuck>()).results;
