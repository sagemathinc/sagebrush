// The site's deploys, from /deploys.json (written at deploy time; format sagebrush-deploys-1): its checks, and the
// stamp's "deployed 4:08 AM".  Small on purpose: the pages' version stamp (web/version.ts) imports it; the page that
// lists the deploys is web/changes.ts, rendered by the site's Worker.
//
//   parseDeploys(x)        -> the deploys, each entry checked (one that isn't right is left out), or null
//   deployFor(deploys, v)  -> the deploy of the build the stamp names (same core and release n), or null
//   deployedText(at, now)  -> "deployed 4:08 AM" (today, in the reader's time zone), else "deployed Dec 7, 4:08 AM"
//   lastDeploy(fetch)      -> this site's newest deploy, from /deploys.json, or null (no file, or none in it)

/** A change's note for readers (scripts/change-notes): its headline, a summary of 1-3 sentences, its tags, and
 * whether it is for users or an internal change. */
export interface ChangeNote {
  headline: string;
  summary: string;
  tags: string[];
  audience: "user" | "internal";
}

/** A pull request a deploy brought: its note, or null while the note is still being written (shown as "Description
 * coming": a pull request's own title is written for the people building Sagebrush, and is never shown). */
export interface DeployPr {
  number: number;
  url: string;
  merged_at: string;
  note: ChangeNote | null;
}

export interface Deploy {
  at: string;
  env: "dev" | "prod";
  core: string;
  previous_core: string | null;
  n: number;
  run: string | null;
  prs: DeployPr[];
}

const SHA = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const REPO_PULL = "https://github.com/sagemathinc/sagebrush/pull/";
const MAX = 100;

// (a real instant: a date like 2026-02-30 parses, as March 2, but isn't the time it says)
const isIso = (s: unknown): s is string => typeof s === "string" && ISO.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 19) === s.slice(0, 19);
const isN = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 1;

/** The notes' fixed tags, as their writer (scripts/change-notes/notes.mjs TAGS) has them. */
export const TAGS = ["python", "numpy", "scipy", "pandas", "plotting", "sage", "magma", "matlab", "r", "latex", "notebooks",
  "editor", "boards", "files", "terminal", "cli", "agents", "gpu", "accounts", "sharing", "performance", "fix", "new", "docs", "internal"];

// (the writer's caps, counted as it counts them (JavaScript string length): a note past them isn't one it writes; and
// the writer's fallback headlines, the only notes it writes with an empty summary)
const HEADLINE_CHARS = 100, SUMMARY_CHARS = 450;
const FALLBACKS = ["Internal change", "Internal update", "Maintenance", "Update"];

/** A note, or null when there is none yet or it isn't one the writer would write (then the pull request is shown as
 * its note to come, never cut or mended): a headline; a summary (empty only for the writer's fallback); 1-4 different tags
 * from the fixed list; "internal" among them exactly when the audience is internal. */
function parseNote(o: Record<string, unknown>): ChangeNote | null {
  const { headline, summary, tags, audience } = o;
  if (typeof headline !== "string" || !headline.trim() || headline.length > HEADLINE_CHARS) return null;
  if (typeof summary !== "string" || summary.length > SUMMARY_CHARS) return null;
  if (audience !== "user" && audience !== "internal") return null;
  if (!Array.isArray(tags) || !tags.length || tags.length > 4 || !tags.every((t) => typeof t === "string" && TAGS.includes(t)) || new Set(tags).size !== tags.length) return null;
  if ((audience === "internal") !== tags.includes("internal")) return null;
  if (!summary.trim() && !(audience === "internal" && FALLBACKS.includes(headline))) return null;
  return { headline: headline.trim(), summary: summary.trim(), tags: tags as string[], audience };
}

function parsePr(x: unknown): DeployPr | null {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!isN(o.number) || !isIso(o.merged_at)) return null;
  // (a link only to this repository's pull request of that number, whatever the file says; a title, if the file has
  //  one, is never read)
  return { number: o.number, url: REPO_PULL + o.number, merged_at: o.merged_at, note: parseNote(o) };
}

function parseDeploy(x: unknown): Deploy | null {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!isIso(o.at) || (o.env !== "dev" && o.env !== "prod") || typeof o.core !== "string" || !SHA.test(o.core) || !isN(o.n)) return null;
  if (!(o.previous_core === null || (typeof o.previous_core === "string" && SHA.test(o.previous_core)))) return null;
  if (!Array.isArray(o.prs)) return null;
  const prs: DeployPr[] = [];
  for (const p of o.prs) {
    const q = parsePr(p);
    if (q) prs.push(q);
  }
  // (the workflow run, only as a link to this repository's actions)
  const run = typeof o.run === "string" && /^https:\/\/github\.com\/sagemathinc\/sagebrush\/actions\/runs\/\d{1,20}(\/attempts\/\d{1,6})?$/.test(o.run) ? o.run : null;
  return { at: o.at, env: o.env, core: o.core, previous_core: o.previous_core as string | null, n: o.n, run, prs };
}

/** The file's deploys, newest first, the newest 100 of those that are right (one that isn't is left out, and doesn't
 * count); null if the file isn't sagebrush-deploys-1. Keys it doesn't know are ignored. */
export function parseDeploys(x: unknown): Deploy[] | null {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (o.format !== "sagebrush-deploys-1" || !Array.isArray(o.deploys)) return null;
  const out: Deploy[] = [];
  // (every entry checked, then the newest 100 kept: a file in any order, however long, keeps its newest; the file is
  //  the site's own, and its writer keeps at most 100)
  for (const d of o.deploys) {
    const e = parseDeploy(d);
    if (e) out.push(e);
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MAX);
}

/** The deploy of the build the stamp names: the newest with its core and release n. */
export function deployFor(deploys: Deploy[], v: { core: string; n: number }): Deploy | null {
  return deploys.find((d) => d.core === v.core && d.n === v.n) ?? null;
}

/** When it was deployed, in the reader's time: its time alone if that's today, else with its date too. */
export function deployedText(at: string, now: Date = new Date(), timeZone?: string): string {
  const d = new Date(at);
  const day = (x: Date) => x.toLocaleDateString("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const time = d.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  if (day(d) === day(now)) return `deployed ${time}`;
  const year = (x: Date) => x.toLocaleDateString("en-US", { timeZone, year: "numeric" });
  const date = d.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric", ...(year(d) !== year(now) ? { year: "numeric" } : {}) });
  return `deployed ${date}, ${time}`;
}


/** Whether this page is on the site itself (sagebrush.space or a host under it), which answers /deploys.json: anywhere
 * else (a checkout's server, the CLI's, a test's, a file) it isn't asked for, so no request fails. */
export function onSite(host: string = typeof location === "undefined" ? "" : location.hostname): boolean {
  return /(^|\.)sagebrush\.space$/.test(host);
}

/** This site's newest deploy, from its /deploys.json (each host's file lists its own deploys); null without the file,
 * a good one, or a deploy in it, or off the site (onSite).  Never throws. */
export async function lastDeploy(fetchImpl: typeof fetch = fetch, host?: string): Promise<Deploy | null> {
  if (!onSite(host)) return null;
  try {
    const res = await fetchImpl("/deploys.json?brief=1", { cache: "no-store", headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return parseDeploys(await res.json())?.[0] ?? null;
  } catch {
    return null;
  }
}
