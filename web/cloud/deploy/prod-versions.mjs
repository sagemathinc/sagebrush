// Which version of a PROD Worker this run made, written down right after its cf deploy, whether that succeeded or not
// (cloud-prod.yml's deploy step).  For the run's record (prod.mjs payload and failure) and its summary, so that somebody who
// has to put a Worker back by hand on Cloudflare's own page knows which version that is.
//   node web/cloud/deploy/prod-versions.mjs <site|files|pay> <log>   (log: that cf deploy's, already scanned (scan-log.mjs); env
//     PROD_MESSAGE, the run's own message; RUNNER_TEMP; CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; [GITHUB_STEP_SUMMARY])
// The id is the one that cf itself reported (dev-state.mjs reportedVersion), and it counts once Cloudflare says that it's live
// alone.  The run's message is a cross-check: a deployment that carries it has to be that version's; that none does says
// nothing, since cf's upload of a Worker with Durable Objects can leave it out.  Everything else is "unknown", never a guess,
// and never that nothing went live.  The number is that Worker's own: two Workers' numbers say nothing about each other.
// Only GETs, for at most 30 s in all; it changes nothing and never fails the deploy.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { reportedVersion } from "./dev-state.mjs";

/** Their names at Cloudflare (pay: the payments Worker, at a commit that has one) */
export const NAMES = { site: "sagebrush-site", files: "sagebrush-files", pay: "sagebrush-pay" };
export const WHOLE_MS = 30_000, POLL_MS = 3_000;
const FILE = "prod-versions.json";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const number = (n) => Number.isSafeInteger(n) && n > 0;
const right = (v) => v === "unknown" || (!!v && typeof v === "object" && Object.keys(v).sort().join() === "id,number" && UUID.test(v.id ?? "") && (number(v.number) || v.number === "unknown"));
/** the version a deployment serves alone, or null */
const alone = (d) => (Array.isArray(d?.versions) && d.versions.length === 1 && d.versions[0]?.percentage === 100 && UUID.test(d.versions[0].version_id ?? "") ? d.versions[0].version_id : null);

/** {id, number} of the version that this run's cf deploy made and that is live now (number "unknown" when only that is missing);
 * else "unknown". */
export async function madeBy(worker, message, log, { token, account, fetchImpl = fetch, wholeMs = WHOLE_MS, pollMs = POLL_MS, now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const id = reportedVersion(log);
  if (!id || !Object.hasOwn(NAMES, worker) || !/^cloud-prod run \d+ attempt \d+$/.test(message ?? "") || !token || !/^[0-9a-f]{32}$/.test(account ?? "")) return "unknown";
  const end = now() + wholeMs, left = () => end - now();
  const get = async (path) => {
    if (left() < 1) return null;
    try {
      const r = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${NAMES[worker]}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(Math.ceil(Math.min(10_000, left()))) });
      const j = await r.json();
      return r.status === 200 && j?.success === true ? j.result : null;
    } catch { return null; }
  };
  // (asked again: the list can be the one from before the deploy for a moment)
  const again = async (read) => { for (;;) { const v = await read(); if (v !== null || left() <= pollMs) return v; await wait(pollMs); } };
  const live = await again(async () => {
    const ds = (await get("/deployments"))?.deployments;
    if (!Array.isArray(ds) || !ds.length) return null;
    const named = ds.filter((d) => d?.annotations?.["workers/message"] === message);
    if (named.length > 1 || (named.length && alone(named[0]) !== id)) return false;
    return alone(ds.reduce((a, b) => (Date.parse(b?.created_on) > Date.parse(a?.created_on) ? b : a))) === id ? true : null;
  });
  if (!live) return "unknown";
  return { id, number: (await again(async () => { const v = await get(`/versions/${id}`); return v?.id === id && number(v.number) ? v.number : null; })) ?? "unknown" };
}

/** What this run wrote down, by Worker, in the order they went out.  A Worker that isn't there: nothing was written down about it,
 * which doesn't say that it wasn't deployed.  A file that isn't ours or can't be read: null. */
export function versionsOf(dir) {
  let o;
  try { o = JSON.parse(readFileSync(join(dir, FILE), "utf8")); } catch (e) { return e?.code === "ENOENT" ? {} : null; }
  return o && typeof o === "object" && !Array.isArray(o) && Object.entries(o).every(([k, v]) => Object.values(NAMES).includes(k) && right(v)) ? o : null;
}
export const words = (v) => (v === "unknown" ? "which version is live isn't known" : `version ${v.number === "unknown" ? "(number not known)" : v.number}, ${v.id}`);

export async function note(worker, log, env, how = {}) {
  const was = versionsOf(env.RUNNER_TEMP) ?? {}, v = await madeBy(worker, env.PROD_MESSAGE, log, { token: env.CLOUDFLARE_API_TOKEN, account: env.CLOUDFLARE_ACCOUNT_ID, ...how });
  writeFileSync(join(env.RUNNER_TEMP, FILE), JSON.stringify({ ...was, [NAMES[worker]]: v }));
  const line = `${NAMES[worker]}: ${words(v)}`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${Object.keys(was).length ? "" : `\n**The versions at Cloudflare after this run's deploys (${env.PROD_MESSAGE}).** If the site doesn't answer at all: open the page for that day, and write to the operator.\n\n`}- ${line}\n`);
  return line;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [worker, log] = process.argv.slice(2);
  if (!Object.hasOwn(NAMES, worker ?? "") || !log || !process.env.RUNNER_TEMP) { console.error("usage: prod-versions.mjs <site|files|pay> <log>, with RUNNER_TEMP"); process.exit(1); }
  try { console.log(await note(worker, readFileSync(log, "utf8"), process.env)); } catch { console.log(`${NAMES[worker]}: its version couldn't be written down`); }
}
