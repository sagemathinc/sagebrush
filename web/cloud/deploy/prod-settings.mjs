// PROD's settings at Cloudflare compared with the artifact's, for the one deploy that may go past cf's --strict
// (cloud-prod.yml, the cf deploy step; only when PAST_STRICT_ONCE names the very commit deployed).
// Why: once something was saved in Cloudflare's dashboard, `cf deploy` compares, and it refuses even when nothing of ours
// differs, since Cloudflare tells more about our own domain than our file does.  So we compare ourselves, by the same six reads, and only when all is
// equal is cf let past its refusal, in the runner's own copy, for this run.
//   node prod-settings.mjs look <artifact-dir>     the same as `before`, and stops on the same, but writes nothing: before PROD's
//     database migrations, so that a stop comes while nothing has changed; `before` reads everything again
//   node prod-settings.mjs before <artifact-dir>   the Workers read and equal, or it stops and nothing is deployed; says each
//     one's last change (Cloudflare's own word) and the version live now, the way back; a Worker whose last change came from
//     the dashboard gets its cf copy changed in one place
//   node prod-settings.mjs after <artifact-dir> [pay] [site] [files]    after the deploys (the ones that succeeded are named): each
//     must have another live version than `before` wrote down, so an old answer never counts, and be equal still, or it fails
//     loudly; one not named is only said to have its old version, or another
// Said are only fixed words, names that stand in our own files, kinds and version ids: never a value, nor a name we don't know.
// Anything it can't read, or doesn't know, stops it.  It writes nothing to Cloudflare.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** In the order they're deployed.  `inner`: only the site can reach it, by a service binding: no domain, no route, no workers.dev
 * name, no preview address (`addressless`).  A commit that hasn't its folder has none, and nothing here asks for it.  Its name and
 * folder stand here, in MAY, in its own cloudflare.config.ts and the site's, and in cloud-prod.yml's two loops, nowhere else. */
export const WORKERS = [
  { short: "pay", name: "sagebrush-pay", out: "pay-prod", dir: "web/cloud/pay", inner: true },
  { short: "site", name: "sagebrush-site", out: "prod", dir: "web/cloud/site" },
  { short: "files", name: "sagebrush-files", out: "files-prod", dir: "web/cloud/files" },
];
/** Secrets that a Worker may have or not, each with the Workers that know it.  None is declared in cloudflare.config.ts while it
 * may be unset, since a deploy refuses a declared secret without a value; cf's deploy keeps it.  There, it must be a secret. */
export const MAY = new Map([
  ["SITE_LICENCE_DOMAINS", ["sagebrush-site", "sagebrush-files"]],
  ...["STRIPE_SECRETS", "DAILY_HEARTBEAT"].map((name) => [name, ["sagebrush-site"]]),
  ...["STRIPE_KEY", "STRIPE_REFUND_KEY"].map((name) => [name, ["sagebrush-pay"]]),
]);
/** What an inner Worker's settings must say, or it would have an address: a field left out is cf's default, which is on. */
export function addressless(config, worker) {
  if (config?.name !== worker.name) throw new Stop(`${worker.name}: the artifact's settings are another Worker's`);
  if (config.workersDev !== false || config.previewUrls !== false) throw new Stop(`${worker.name}: its settings don't turn off both its workers.dev name and its preview addresses`);
  for (const k of ["domains", "routes"]) if (!empty(config[k])) throw new Stop(`${worker.name}: its settings have ${k}, and only the site may reach it`);
  if (config.assets !== undefined || Object.values(config.env ?? {}).some((b) => b?.type === "assets")) throw new Stop(`${worker.name}: its settings have static files, which would be served`);
}
/** The same of its whole Build Output (…/output): settings without an address, and beside them only its bundle, no static files. */
export function innerOutput(output, worker) {
  const at = join(output, "v0/workers/default");
  let names, config;
  try { names = readdirSync(at).sort(); config = JSON.parse(readFileSync(join(at, "worker.config.json"), "utf8")); } catch { throw new Stop(`${worker.name}: its Build Output can't be read`); }
  if (!same(names, ["bundle", "worker.config.json"]) || !same(readdirSync(join(output, "v0/workers")), ["default"])) throw new Stop(`${worker.name}: its Build Output holds more than its bundle and its settings`);
  addressless(config, worker);
}
/** Whether this commit has the Worker: always, but for an inner one with neither a folder in the checkout nor an output in the artifact. */
export const has = (worker, root, artifact) => !worker.inner || existsSync(join(root, worker.dir)) || existsSync(join(artifact, worker.out));
const may = (name, worker) => MAY.get(name)?.includes(worker.name) === true;
export const KINDS = new Set("ai analytics_engine assets browser d1 dispatch_namespace durable_object_namespace hyperdrive images inherit json kv_namespace mtls_certificate pipelines plain_text queue r2_bucket ratelimit secret_key secret_text secrets_store_secret send_email service vectorize version_metadata workflow".split(" "));
/** A stop in our own words; any other error is only said to have happened. */
export class Stop extends Error {}
const SHA = /^[0-9a-f]{40}$/, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const versionId = (id) => typeof id === "string" && UUID.test(id);
const kind = (t) => (KINDS.has(t) ? t : "a kind not known here");
// Cloudflare's words for where a Worker's last change came from.  It documents no full list, nor its word for this cf: another
// one is said to be unknown and earns no exception, so that Worker's deploy is cf's ordinary one, its refusal in force.
export const SOURCES = new Set(["dash", "api", "wrangler", "terraform"]);
const empty = (v) => v === undefined || v === null || v === false || (typeof v === "object" && !Object.keys(v).length);
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// ---- ours: the artifact's worker.config.json
const TOP = new Set(["name", "workersDev", "previewUrls", "compatibilityDate", "compatibilityFlags", "assets", "domains", "triggers", "env", "exports", "manifest"]);
const BINDING = {
  assets: () => ["assets", {}],
  text: (b) => ["plain_text", { text: b.value }],
  secret: () => ["secret_text", {}],
  r2: (b) => ["r2_bucket", { bucket_name: b.name }],
  d1: (b) => ["d1", { id: b.id }],
  "rate-limit": (b) => ["ratelimit", { namespace_id: String(b.namespace), limit: b.simple?.limit, period: b.simple?.period }],
  "durable-object": (b) => ["durable_object_namespace", { class_name: b.exportName, script_name: b.worker }],
  worker: (b) => ["service", { service: b.worker, entrypoint: b.exportName ?? "default" }],
};
export function ours(config, worker) {
  if (config?.name !== worker.name) throw new Stop(`${worker.name}: the artifact's settings are another Worker's`);
  for (const k of Object.keys(config)) if (!TOP.has(k)) throw new Stop(`${worker.name}: our settings have ${k}, which this check doesn't know`);
  for (const k of ["workersDev", "previewUrls"]) if (config[k] !== undefined && config[k] !== false) throw new Stop(`${worker.name}: our settings turn ${k} on`);
  if (worker.inner) addressless(config, worker);
  const bindings = new Map();
  for (const [name, b] of Object.entries(config.env ?? {})) {
    if (!Object.hasOwn(BINDING, b?.type)) throw new Stop(`${worker.name}: our ${name} is of a type this check doesn't know`);
    const [type, fields] = BINDING[b.type](b);
    if (Object.values(fields).some((v) => v === undefined)) throw new Stop(`${worker.name}: our ${name} isn't complete`);
    bindings.set(name, { type, fields });
  }
  const crons = (config.triggers ?? []).map((t) => { if (t?.type !== "scheduled" || typeof t.schedule !== "string") throw new Stop(`${worker.name}: a trigger this check doesn't know`); return t.schedule; });
  if ((!worker.inner && !config.domains?.length) || !config.compatibilityDate) throw new Stop(`${worker.name}: our settings name no domain or no compatibility date`);
  return { bindings, crons: crons.sort(), domains: [...(config.domains ?? [])].sort(), date: config.compatibilityDate, flags: [...(config.compatibilityFlags ?? [])].sort() };
}

// ---- theirs: Cloudflare's answers, the reads cf makes for its own comparison, and the deployments
const THEIRS = {
  assets: () => ({}), secret_text: () => ({}),
  plain_text: (b) => ({ text: b.text }),
  r2_bucket: (b) => ({ bucket_name: b.bucket_name, ...(empty(b.jurisdiction) ? {} : { jurisdiction: true }) }),
  d1: (b) => ({ id: b.id ?? b.database_id }),
  ratelimit: (b) => ({ namespace_id: String(b.namespace_id), limit: b.simple?.limit, period: b.simple?.period }),
  durable_object_namespace: (b, w) => ({ class_name: b.class_name, script_name: b.script_name ?? w.name }),
  service: (b) => ({ service: b.service, entrypoint: b.entrypoint ?? "default", ...(empty(b.environment) || b.environment === "production" ? {} : { environment: true }) }),
};
export const observed = (o) => {   // (observability with Cloudflare's defaults filled in, as cf does it)
  const on = o?.enabled === true, fill = (e, d) => { for (const [k, v] of Object.entries(d)) if (e[k] === undefined) e[k] = v; else if (v && typeof v === "object" && e[k] && typeof e[k] === "object") fill(e[k], v); return e; };
  return fill(structuredClone(o ?? {}), { enabled: on, head_sampling_rate: 1, redact_query_string: false, logs: { enabled: on, head_sampling_rate: 1, invocation_logs: true, persist: true }, traces: { enabled: false, persist: true, head_sampling_rate: 1 } });
};
export async function read(worker, { token, account, fetchImpl = fetch, base = "https://api.cloudflare.com/client/v4" }) {
  if (!token || !/^[0-9a-f]{32}$/.test(account ?? "")) throw new Stop("CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is missing");
  const get = async (what, path, right) => {
    let r, j = null;
    try { r = await fetchImpl(`${base}/accounts/${account}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(30_000) }); j = await r.json(); } catch {}
    if (r?.status !== 200 || j?.success !== true || !right(j.result)) throw new Stop(`${worker.name}: its ${what} can't be read (${r?.status ?? "no answer"})`);
    return j.result;
  };
  const S = `/workers/services/${worker.name}`, N = `/workers/scripts/${worker.name}`, obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const service = await get("service", S, (x) => /^[A-Za-z0-9_-]+$/.test(x?.default_environment?.environment ?? "") && obj(x.default_environment.script) && typeof x.default_environment.script.last_deployed_from === "string" && x.default_environment.script.last_deployed_from !== "");
  const E = `${S}/environments/${service.default_environment.environment}`;
  const [bindings, routes, domains, subdomain, meta, schedules, deployments] = await Promise.all([
    get("bindings", `${E}/bindings`, (x) => Array.isArray(x) && x.every((b) => typeof b?.name === "string" && typeof b.type === "string")),
    get("routes", `${E}/routes?show_zonename=true`, Array.isArray),
    // (a page of 5, as cf asks: a full one may not be all, so it stops)
    get("domains", `/workers/domains/records?page=0&per_page=5&service=${worker.name}&environment=${service.default_environment.environment}`, (x) => Array.isArray(x) && x.length < 5 && x.every((d) => typeof d?.hostname === "string" && typeof d.enabled === "boolean" && typeof d.previews_enabled === "boolean")),
    get("workers.dev setting", `${E}/subdomain`, (x) => typeof x?.enabled === "boolean" && typeof x.previews_enabled === "boolean"),
    // (Cloudflare leaves out what was never set: no flags, observability off, and no logpush, limits, tail consumers or placement)
    get("settings", E, (x) => obj(x?.script) && typeof x.script.compatibility_date === "string" && (x.script.compatibility_flags == null || (Array.isArray(x.script.compatibility_flags) && x.script.compatibility_flags.every((f) => typeof f === "string"))) && (x.script.observability == null || obj(x.script.observability))),
    get("schedules", `${N}/schedules`, (x) => Array.isArray(x?.schedules) && x.schedules.every((s) => typeof s?.cron === "string")),
    get("deployments", `${N}/deployments`, (x) => Array.isArray(x?.deployments) && x.deployments.length > 0),
  ]);
  const from = service.default_environment.script.last_deployed_from;
  return { from: SOURCES.has(from) ? from : "a source not known here", bindings, routes, domains, subdomain, script: meta.script, crons: schedules.schedules.map((s) => s.cron).sort(), live: one(deployments.deployments[0]?.versions) };
}

/** The version id that is live alone, at 100 %; else null. */
const one = (v) => (Array.isArray(v) && v.length === 1 && v[0]?.percentage === 100 && versionId(v[0].version_id) ? v[0].version_id : null);

/** What differs, each a line of names, kinds and fixed words; [] when all is equal. */
export function compare(want, got, worker) {
  const out = [], seen = new Set(), strange = new Map();
  for (const b of got.bindings) {
    const w = want.bindings.get(b.name) ?? (may(b.name, worker) ? { type: "secret_text", fields: {} } : undefined);
    if (!w) { strange.set(kind(b.type), (strange.get(kind(b.type)) ?? 0) + 1); continue; }
    if (seen.has(b.name)) { out.push(`${b.name}: there twice`); continue; }
    seen.add(b.name);
    if (b.type !== w.type) out.push(`${b.name}: ${kind(b.type)} there, ${w.type} in ours`);
    else if (!same(THEIRS[b.type](b, worker), w.fields)) out.push(`${b.name} (${w.type}): differs`);
  }
  for (const [name, w] of want.bindings) if (!seen.has(name)) out.push(`${name} (${w.type}): not there`);
  for (const [k, n] of strange) out.push(`${n} of kind ${k} there that ours doesn't name`);
  const s = got.script;
  if (got.routes.length) out.push(`routes: ${got.routes.length} there, none in ours`);
  if (!same(got.domains.map((d) => d.hostname).sort(), want.domains)) out.push("domains: differ");
  if (got.domains.some((d) => d.enabled !== true || d.previews_enabled !== false)) out.push("domains: one is off, or serves previews");
  if (got.subdomain.enabled !== false) out.push("workers.dev address: on, off in ours");
  if (got.subdomain.previews_enabled !== false) out.push("preview addresses: on, off in ours");
  if (!same(got.crons, want.crons)) out.push("schedules: differ");
  if (s.compatibility_date !== want.date) out.push("compatibility date: differs");
  if (!same([...(s.compatibility_flags ?? [])].sort(), want.flags)) out.push("compatibility flags: differ");
  if (!same(observed(s.observability), observed(undefined))) out.push("observability: differs");
  for (const [k, what] of [["logpush", "logpush"], ["limits", "limits"], ["tail_consumers", "tail consumers"], ["placement_mode", "placement"]]) if (!empty(s[k])) out.push(`${what}: set there, not in ours`);
  return out;
}

// ---- cf past its refusal, in the runner's own copy: the `strict` of `deploy` in one file whose sums before and after are known
export const CF = { file: "node_modules/cf/dist/deploy-input-BAhS5LYx.mjs", before: "05873419bb102c8babf4a21557accfdd933794387ed82460304b348e17bc1f87", after: "bd66c3e9d7b75ba6ef1430881a78e595203749f1117723156ef772b54ed23252", from: "dispatchNamespace:r[`dispatch-namespace`],strict:!0,legacyAssetPaths", to: "dispatchNamespace:r[`dispatch-namespace`],strict:!1,legacyAssetPaths" };
const sum = (b) => createHash("sha256").update(b).digest("hex");
/** cf's file, changed in the one place; nothing is written. */
function changed(dir, cf) {
  const f = join(dir, cf.file), was = readFileSync(f, "utf8");
  if (sum(was) !== cf.before) throw new Stop("cf's file isn't the one that was read");
  if (was.split(cf.from).length !== 2) throw new Stop("the place in cf's file isn't there exactly once");
  const now = was.replace(cf.from, () => cf.to);
  if (sum(now) !== cf.after) throw new Stop("cf's file, changed, isn't the one that was read");
  return [f, now];
}
export function pastStrict(dir, cf = CF) {
  const [f, now] = changed(dir, cf);
  writeFileSync(f, now);
  if (sum(readFileSync(f)) !== cf.after) throw new Stop("cf's file wasn't written");
}

const LIVE = "prod-settings-live.json";   // (in RUNNER_TEMP: the version ids `before` found live)
export async function run(phase, artifact, { deployed = WORKERS.map((w) => w.short), env = process.env, root = ".", say = console.log, wait = (ms) => new Promise((r) => setTimeout(r, ms)), cf = CF, ...how } = {}) {
  const once = env.PAST_STRICT_ONCE, before = phase !== "after";
  if (!["look", "before", "after"].includes(phase) || !artifact || deployed.some((d) => !WORKERS.some((w) => w.short === d))) throw new Stop("usage: prod-settings.mjs look|before <artifact-dir> | after <artifact-dir> [pay] [site] [files]");
  if (!SHA.test(once ?? "") || once !== env.COMMIT) throw new Stop("PAST_STRICT_ONCE isn't the commit deployed: cf's refusal stands");
  if (!env.RUNNER_TEMP) throw new Stop("RUNNER_TEMP is missing");
  const note = join(env.RUNNER_TEMP, LIVE), json = (f, what) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { throw new Stop(`${what} can't be read`); } };
  const ofIt = WORKERS.filter((w) => has(w, root, artifact)), all = ofIt.map((w) => ({ w, want: ours(json(join(artifact, w.out, "output/v0/workers/default/worker.config.json"), `${w.name}: the artifact's settings`), w) }));
  const was = before ? {} : json(note, "the versions live before the deploy");
  if (!before && ofIt.some((w) => !versionId(was?.[w.name]))) throw new Stop("the versions live before the deploy aren't all known");
  const look = () => Promise.all(all.map(async ({ w, want }) => {
    const got = await read(w, { token: env.CLOUDFLARE_API_TOKEN, account: env.CLOUDFLARE_ACCOUNT_ID, ...how }), here = before || deployed.includes(w.short), wrong = here ? compare(want, got, w) : [];
    if (!got.live) wrong.push("the version live now isn't one alone at 100 %");
    else if (!before && here && got.live === was[w.name]) wrong.push("still the version from before the deploy");
    return { w, want, got, here, wrong };
  }));
  let seen;
  // (after a deploy Cloudflare may still answer with the old version or settings for a moment: read again, for up to a minute)
  for (let k = 0; ; k++) {
    let bad = null;
    try { seen = await look(); } catch (e) { bad = e; }
    if (before || k >= 6 || (!bad && !seen.some((x) => x.wrong.length))) { if (bad) throw bad; break; }
    await wait(10_000);
  }
  for (const { w, want, got, here, wrong } of seen) {
    if (here) say(`${w.name}: last change from ${got.from}`);
    if (got.live) say(`${w.name}: live ${before ? "before this deploy, the way back" : "now"}: ${got.live}`);
    if (!here && got.live) say(got.live === was[w.name] ? `${w.name}: its deploy didn't succeed; the version from before is live` : `::warning::${w.name}: its deploy didn't succeed, but another version than before is live`);
    for (const l of wrong) say(`${w.name}: ${l}`);
    if (here && !wrong.length) say(`${w.name}: ${want.bindings.size} bindings, domains, schedules and the other settings equal ours; every secret ours declares is there: ${[...want.bindings.values()].filter((b) => b.type === "secret_text").length}`);
    if (here) for (const [name] of MAY) if (may(name, w) && !want.bindings.has(name)) say(`${w.name}: ${name}, which may be there or not: ${got.bindings.some((b) => b.name === name) ? "there" : "not there"}`);
  }
  if (seen.some((x) => x.wrong.length)) throw new Stop(before ? "PROD's settings aren't ours: nothing was deployed" : "PROD's settings aren't ours AFTER the deploy, or it isn't live: a person decides what now");
  if (!before) {
    for (const { w, got, here } of seen) if (here && ["dash", "api"].includes(got.from)) say(`::warning::${w.name}: its last change still counts as ${got.from}: the next deploy will be refused`);
    return;
  }
  if (seen.some((x) => x.got.from === "api")) throw new Stop("a last change through the API: not what this exception is for; nothing was deployed");
  if (phase === "look") {
    for (const { w, got } of seen) if (got.from === "dash") changed(join(root, w.dir), cf);
    return;
  }
  writeFileSync(note, JSON.stringify(Object.fromEntries(seen.map((x) => [x.w.name, x.got.live]))));
  for (const { w, got } of seen) if (got.from === "dash") { pastStrict(join(root, w.dir), cf); say(`${w.name}: cf goes past its refusal, in this run only`); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [phase, artifact, ...deployed] = process.argv.slice(2);
  try { await run(phase, artifact, { deployed }); } catch (e) { console.log(`::error::${e instanceof Stop ? e.message : "prod-settings.mjs: an error it doesn't know"}`); process.exit(1); }
}
