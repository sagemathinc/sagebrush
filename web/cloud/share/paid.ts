// What "paid" means: the one place that decides it.  Whatever only a paid account may do asks here, with paidNow for a
// page or a request, or with PAID inside the statement that writes, where the answer has to hold as the write happens.
//
// An account is paid while one of these holds, and it is neither blocked nor being closed:
//   plan    its subscription or its trial: a grant of its own that billing wrote (web/cloud/billing/plan.ts)
//   grant   one that an admin gave it, with room or with private links
//   site    one of its verified addresses is of a domain that has a site licence
// A class that lists it, or that it holds, never makes it paid.  Nothing here is kept between two
// questions: a revocation, a block, or a domain taken off the list counts at once.
import type { D1 } from "./server.ts";
import { ACTIVE, CLASS_EMAIL_FRESH_S, CLASSES_OF, FREE_STORAGE_BYTES, GRANT_STORAGE_MAX } from "./grants.ts";

/** The site licences: the domains (siteDomains) and the room each account of theirs has. */
export interface Sites { domains: readonly string[]; storage_bytes: number }
export const NO_SITES: Sites = Object.freeze({ domains: Object.freeze([]) as readonly string[], storage_bytes: 0 });

export interface Paid {
  /** paid now: private links, among other things */
  paid: boolean;
  /** by what; where several hold, the first of plan, grant, site */
  by: "plan" | "grant" | "site" | null;
  /** whether a site licence holds now, by whatever else it is paid too */
  site: boolean;
  /** when it ends, if nothing changes (seconds): the latest end of all that hold; null where it isn't paid */
  until: number | null;
  /** its room for synced files: 0 where it isn't paid; else the largest that anything gives it, never a sum, and at least
   * FREE_STORAGE_BYTES.  For new files alone: reading and downloading what is there never ask whether it's paid */
  storage_bytes: number;
  /** whether it may use the Linux relay: every paid account, by whatever it is paid, and one with a grant of its own for
   * the relay alone */
  remote: boolean;
}

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const UNREADABLE = "the list can't be read";
/**
 * The domains that have a site licence, from their setting: separated by commas, each trimmed, empty ones dropped, in
 * small letters.  Exactly these: a subdomain is another domain.  An entry that is no domain counts for nobody, and
 * the others count: `why` says which it is by its place in the setting (from 1, empty ones not counted), never its text.
 */
export function siteDomains(raw: string | undefined): { domains: readonly string[]; why: string | null } {
  if (typeof (raw ?? "") !== "string") return { domains: [], why: UNREADABLE };
  const all = (raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => s !== "");
  const bad = all.flatMap((s, i) => (DOMAIN.test(s) ? [] : [i + 1])), last = bad.at(-1);
  const why = bad.length === 0 ? null : bad.length === 1 ? `entry ${last} isn't a domain` : `entries ${bad.slice(0, -1).join(", ")} and ${last} aren't domains`;
  return { domains: [...new Set(all.filter((s) => DOMAIN.test(s)))], why };
}

export interface SiteSettings { SITE_LICENCE_DOMAINS?: string; PLAN_BYTES?: string }
/** The site licences of this deployment, from its settings; the room of each account is the paid plan's, PLAN_BYTES.
 * `why` says what is wrong, naming no domain.  `off`: for that, no site licences at all, where the list can't be read or
 * there is no right number for the room; else only an entry of the list doesn't count. */
export function siteSetting(env: SiteSettings): { sites: Sites; why: string | null; off: boolean } {
  const { domains, why } = siteDomains(env.SITE_LICENCE_DOMAINS);
  if (domains.length === 0) return { sites: NO_SITES, why, off: why === UNREADABLE };
  const raw = env.PLAN_BYTES, room = typeof raw === "string" && /^[1-9][0-9]{0,15}$/.test(raw) ? Number(raw) : 0;
  if (room > 0 && room <= GRANT_STORAGE_MAX) return { sites: { domains, storage_bytes: room }, why, off: false };
  return { sites: NO_SITES, why: "PLAN_BYTES isn't a number of bytes", off: true };
}
/** The same for every caller that asks whether an account is paid: what it passes as `sites`; the log says what is wrong. */
export function sitesOf(env: SiteSettings): Sites {
  const { sites, why, off } = siteSetting(env);
  if (why) console.log(`site licences${off ? " off" : ""}: ${why}`);
  return sites;
}

/** The bound value that PAID's ?d is. */
export const domainsValue = (sites: Sites): string => JSON.stringify(sites.domains);
/** What PAID's ?f is, at t: an address confirmed after it still counts. */
export const freshAfter = (t: number): number => t - CLASS_EMAIL_FRESH_S;

const OPEN = (a: string) => `EXISTS (SELECT 1 FROM accounts x WHERE x.account_id = ${a} AND x.disabled IS NULL AND x.deleting IS NULL)`;
// (its own active grants; a class's holder gets nothing from holding it)
const OWN = (a: string, t: string) => `FROM grants g WHERE g.account_id = ${a} AND ${ACTIVE(t)} AND NOT EXISTS (SELECT 1 FROM grant_classes c WHERE c.grant_id = g.id)`;
const GIVEN = "(g.private_links = 1 OR g.storage_bytes > 0)";
/** What a grant that an admin makes opens while it is active, for the answer that the admin gets: with room or private
 * links the account is paid, and has all that a paid account has.  (GIVEN, for one row.) */
export function gives(g: Record<string, unknown>): { paid: boolean; storage_bytes: number; private_links: boolean; remote: boolean } {
  const paid = g.private_links === 1 || Number(g.storage_bytes) > 0;
  return { paid, storage_bytes: paid ? Math.max(FREE_STORAGE_BYTES, Number(g.storage_bytes)) : 0, private_links: paid, remote: paid || g.remote === 1 };
}
const PAYS = `(g.source = 'stripe' OR ${GIVEN})`;
// (what follows the first @, exactly: an address with a second one matches no domain)
const SITE = (a: string, f: string, d: string) => `FROM identities i WHERE i.account_id = ${a} AND i.email IS NOT NULL AND i.email_at > ${f}
  AND instr(i.email, '@') > 1 AND substr(i.email, instr(i.email, '@') + 1) IN (SELECT value FROM json_each(${d}))`;

/**
 * SQL, a condition: account ?a is paid at ?t (seconds).  For a write that only a paid account may make, in the write's own
 * statement.  ?f is freshAfter(t), ?d is domainsValue(sites).
 */
export const PAID = (a: string, t: string, f: string, d: string) => `(${OPEN(a)} AND (EXISTS (SELECT 1 ${OWN(a, t)} AND ${PAYS}) OR EXISTS (SELECT 1 ${SITE(a, f, d)})))`;

/**
 * What the account has at t (seconds), read from the primary each time.  Throws when it can't be read: the caller answers
 * 503, and takes it neither for a yes nor for a no.
 */
export async function paidNow(db: D1, account: string, t: number, sites: Sites): Promise<Paid> {
  if (!Number.isSafeInteger(sites.storage_bytes) || sites.storage_bytes < 0 || sites.storage_bytes > GRANT_STORAGE_MAX) throw new Error("a site licence's room must be a number of bytes");
  const r = await db.prepare(`SELECT ${OPEN("?1")} AS open,
    (SELECT MAX(g.valid_until) ${OWN("?1", "?2")} AND g.source = 'stripe') AS plan,
    (SELECT MAX(g.valid_until) ${OWN("?1", "?2")} AND g.source <> 'stripe' AND ${GIVEN}) AS given,
    (SELECT MAX(i.email_at) ${SITE("?1", "?3", "?4")}) AS seen,
    (SELECT MAX(g.storage_bytes) ${OWN("?1", "?2")}) AS room,
    (SELECT MAX(c.storage_bytes) ${CLASSES_OF("?1", "?3", "?2")}) AS class_room,
    EXISTS (SELECT 1 ${OWN("?1", "?2")} AND g.remote = 1) AS remote`)
    .bind(account, t, freshAfter(t), domainsValue(sites))
    .first<{ open: number; plan: number | null; given: number | null; seen: number | null; room: number | null; class_room: number | null; remote: number }>();
  const n = (v: unknown) => v === null || Number.isSafeInteger(v);
  if (!r || (r.open !== 0 && r.open !== 1) || (r.remote !== 0 && r.remote !== 1) || ![r.plan, r.given, r.seen, r.room, r.class_room].every(n)) throw new Error("grants unreadable");
  if (r.open === 0) return { paid: false, by: null, site: false, until: null, storage_bytes: 0, remote: false };
  const site = r.seen === null ? null : r.seen + CLASS_EMAIL_FRESH_S;
  const by = r.plan !== null ? "plan" : r.given !== null ? "grant" : site !== null ? "site" : null;
  return {
    paid: by !== null, by, site: site !== null, until: by === null ? null : Math.max(r.plan ?? 0, r.given ?? 0, site ?? 0),
    storage_bytes: by === null ? 0 : Math.max(FREE_STORAGE_BYTES, r.room ?? 0, r.class_room ?? 0, site === null ? 0 : sites.storage_bytes),
    remote: by !== null || r.remote === 1,
  };
}

/** How long an account's private links go on opening for others once it isn't paid any more (seconds); after that for their
 * owner only.  They never become public. */
export const LINKS_GO_ON_S = 30 * 86400;
/**
 * SQL, a condition: account ?a is paid at ?t, or was at some moment after ?s (seconds).  ?f is freshAfter(s), not of t; ?d
 * as in PAID.  Never for an account that is blocked or being closed.  A domain taken off the list ends what it gave at
 * once: nobody wrote down when that was.
 */
export const PAID_LATELY = (a: string, t: string, s: string, f: string, d: string) => `(${OPEN(a)} AND (EXISTS (SELECT 1 FROM grants g WHERE g.account_id = ${a} AND ${PAYS}
  AND g.valid_from <= ${t} AND MIN(g.valid_until, COALESCE(g.revoked_at, g.valid_until)) > MAX(${s}, g.valid_from)
  AND NOT EXISTS (SELECT 1 FROM grant_classes c WHERE c.grant_id = g.id)) OR EXISTS (SELECT 1 ${SITE(a, f, d)})))`;

/** Whether the account is paid at t, or was in the `within` seconds before.  Throws when it can't be read, as paidNow. */
export async function paidLately(db: D1, account: string, t: number, sites: Sites, within = LINKS_GO_ON_S): Promise<boolean> {
  const r = await db.prepare(`SELECT ${PAID_LATELY("?1", "?2", "?3", "?4", "?5")} AS yes`).bind(account, t, t - within, freshAfter(t - within), domainsValue(sites)).first<{ yes: number }>();
  if (!r || (r.yes !== 0 && r.yes !== 1)) throw new Error("grants unreadable");
  return r.yes === 1;
}

/** The last moment the account was paid (seconds), where that is over at t: with the same rules as PAID_LATELY.  null: it is
 * paid now, or it never was, or it is blocked or being closed.  Throws when it can't be read. */
export async function paidEnded(db: D1, account: string, t: number, sites: Sites): Promise<number | null> {
  const r = await db.prepare(`SELECT ${OPEN("?1")} AS open,
    (SELECT MAX(MIN(g.valid_until, COALESCE(g.revoked_at, g.valid_until))) FROM grants g WHERE g.account_id = ?1 AND ${PAYS}
      AND g.valid_from <= ?2 AND MIN(g.valid_until, COALESCE(g.revoked_at, g.valid_until)) > g.valid_from
      AND NOT EXISTS (SELECT 1 FROM grant_classes c WHERE c.grant_id = g.id)) AS given,
    (SELECT MAX(i.email_at) ${SITE("?1", "0", "?3")}) AS seen`).bind(account, t, domainsValue(sites)).first<{ open: number; given: number | null; seen: number | null }>();
  if (!r || (r.open !== 0 && r.open !== 1) || ![r.given, r.seen].every((v) => v === null || Number.isSafeInteger(v))) throw new Error("grants unreadable");
  const last = Math.max(r.given ?? 0, r.seen === null ? 0 : r.seen + CLASS_EMAIL_FRESH_S);
  return r.open === 0 || last === 0 || last > t ? null : last;
}
