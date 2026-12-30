// What of a share may be shown to whoever has its link: the one condition, asked by the share page's manifest and its
// preview (server.ts) and by the files host (web/cloud/files/src/shared.ts).  SQL over a collection `c` and one of its
// versions `v` (migration 0030).  Whether the owner is blocked or being deleted is asked beside it.
import type { D1 } from "./server.ts";
import { domainsValue, freshAfter, LINKS_GO_ON_S, NO_SITES, PAID_LATELY, type Sites, type SiteSettings, siteSetting } from "./paid.ts";

/** The settings that say which site licences private links count: SITE_LICENCE_DOMAINS and PLAN_BYTES (paid.ts siteSetting).
 * The site and the files host each have their own: with other ones, a link's page opens and its files don't. */
export interface LinkEnv extends SiteSettings { AUTH_PROVIDER?: string }
/** The site licences that private links count, for making one and for opening one.  A self-hosted site has none: nobody has
 * verified its addresses.  (What is wrong with the setting is on the health page, not in a log line for each reader.) */
export const linkSites = (env: LinkEnv): Sites => (env.AUTH_PROVIDER === "local" ? NO_SITES : siteSetting(env).sites);

/** Whether new public shares wait to be looked at: one switch for the site and the files host, in the database both read,
 * so that the two never answer differently.  No row: off. */
export const APPROVAL_ON = "EXISTS (SELECT 1 FROM meta m WHERE m.k = 'share_approval' AND m.v = 'on')";
/** The collection wasn't taken down */
export const NOT_TAKEN = "c.taken_at IS NULL";
/** The version is one to show.  A private link never waits: nobody could look at it. */
export const VERSION_SHOWN = `(c.kind = 'private' OR v.state = 'shown' OR (v.state = 'waiting' AND NOT ${APPROVAL_ON}))`;
/** A private link opens for others while its owner's account is paid and for LINKS_GO_ON_S after (paid.ts); it never becomes
 * public.  The names are those of shownBinds' four values.  (The owner is named by a table of its own, `own`: paid.ts uses
 * the names c, g, i and x inside.  A deploy finds these words in a release that knows the rule: web/cloud/deploy/prod.mjs.) */
export const LINK_OPEN = (t: string, s: string, f: string, d: string) => `(c.kind <> 'private' OR EXISTS (SELECT 1 FROM collections own WHERE own.id = c.id AND ${PAID_LATELY("own.owner", t, s, f, d)}))`;
/** All of them: what a reader may have */
export const MAY_SHOW = (t: string, s: string, f: string, d: string) => `(${NOT_TAKEN} AND ${VERSION_SHOWN} AND ${LINK_OPEN(t, s, f, d)})`;
/** The four values that LINK_OPEN and MAY_SHOW ask with, at t (seconds) */
export const shownBinds = (env: LinkEnv, t = Math.floor(Date.now() / 1000)): [number, number, number, string] => [t, t - LINKS_GO_ON_S, freshAfter(t - LINKS_GO_ON_S), domainsValue(linkSites(env))];
/** The state a new version is written with (SQL; `kind`, a bound 'public' or 'private'), read inside its own transaction */
export const FIRST_STATE = (kind: string) => `CASE WHEN ${kind} = 'public' AND ${APPROVAL_ON} THEN 'waiting' ELSE 'shown' END`;
/** Whether anything is held back from readers (SQL): what a release that doesn't know the states would show again, so that a
 * deploy of one is refused (web/cloud/deploy/prod.mjs, which finds APPROVAL_ON's words in a release that does) */
export const HELD = `(${APPROVAL_ON} OR EXISTS (SELECT 1 FROM versions WHERE state = 'refused') OR EXISTS (SELECT 1 FROM collections WHERE taken_at IS NOT NULL))`;

/** The version of `cid` that a link without a version shows a reader: the latest, or the newest before it that may be shown;
 * null when there is none.  (`latest` stays the author's own newest.) */
export async function latestShown(db: D1, env: LinkEnv, cid: string): Promise<{ hash: string; title: string | null; manifest_key: string } | null> {
  return db.prepare(`SELECT v.hash, v.title, v.manifest_key FROM versions v JOIN collections c ON c.id = v.collection WHERE c.id = ?1 AND ${MAY_SHOW("?2", "?3", "?4", "?5")} ORDER BY v.hash = c.latest DESC, v.created DESC, v.rowid DESC LIMIT 1`).bind(cid, ...shownBinds(env)).first<{ hash: string; title: string | null; manifest_key: string }>();
}
/** The version that `at`, the start of its hash, names, and whether it may be shown; null when it names none, or two */
export async function versionAt(db: D1, env: LinkEnv, cid: string, at: string): Promise<{ hash: string; title: string | null; manifest_key: string; shown: number } | null> {
  const r = await db.prepare(`SELECT v.hash, v.title, v.manifest_key, ${MAY_SHOW("?3", "?4", "?5", "?6")} AS shown FROM versions v JOIN collections c ON c.id = v.collection WHERE c.id = ?1 AND substr(v.hash, 1, length(?2)) = ?2 LIMIT 2`).bind(cid, at, ...shownBinds(env)).all<{ hash: string; title: string | null; manifest_key: string; shown: number }>();
  return r.results.length === 1 ? r.results[0] : null;
}
