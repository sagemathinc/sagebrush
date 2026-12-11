// The per-project entry Worker's targets, read from its one source of truth, web/cocalc-entry-worker/wrangler.jsonc:
// for each target (dev: env.dev; prod: the top level) the Worker's name, its one route's pattern and that route's
// zone_id.  The routes name their zone by zone_id, never zone_name: the deploy tokens have no Zone: Read, so neither
// wrangler nor the preflight may look a zone up by name.  A zone id that isn't 32 lowercase hex (the placeholders the
// file holds until the real ids are filled in) is refused, loudly, here, in the workflow's build job and in its test;
// so is a prod SB_BAY_URL other than the reviewed PROD_BAY_URL, a dev one in the file at all (dev's comes from the
// repository variable SB_DEV_BAY_URL, checked by devBayProblem), a target without its own SB_RATE Rate Limiting binding
// (a namespace not the other target's), and any SB_PROXY_SECRET key in the file (a Worker secret only).
//   node web/cloud/deploy/entry-config.mjs <dev|prod>   prints "<worker> <zone_id> <zone name>"; exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs --check      both targets; exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs routes <dev|prod> <file> [--deployed]   a zone's Workers routes answer
//                                                        checked (routeProblems, below); exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs dev-bay      the repository variable SB_DEV_BAY_URL (from the environment)
//                                                        checked (devBayProblem); exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs csp <dev|prod> <_headers>   the built policies checked for the target
//                                                        (connectProblems; prod: exact); exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs gate <dev|prod>   the PROD gate (prodGateProblem); exit 1 if held
import { createHash } from "node:crypto";
// (the one rule for a bay's base URL, the Worker's own: worker.mjs imports nothing, so this pulls in no more)
import { bayUrlOk } from "../../cocalc-entry-worker/worker.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ENTRY_CONFIG = "web/cocalc-entry-worker/wrangler.jsonc";
/** Prod's bay (B v4.7 §6.3): the reviewed constant, and the only value wrangler.jsonc's top level may hold. */
export const PROD_BAY_URL = "https://cocalc.ai";
export const TARGETS = {
  dev: { worker: "sagebrush-cocalc-entry-dev", zone: "sagebrushusercontent.dev" },
  prod: { worker: "sagebrush-cocalc-entry", zone: "sagebrushusercontent.com" },
};

// JSONC: // and /* */ comments and trailing commas dropped, outside strings only (a route pattern holds "/*", and a
// string may hold ",}")
export function parseJsonc(text) {
  // (each pass copies a string whole, escapes included, and acts only outside one)
  const pass = (src, act) => {
    let out = "";
    for (let i = 0; i < src.length; i++) {
      if (src[i] === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
        out += src.slice(i, j + 1);
        i = j;
      } else {
        const [add, skip] = act(src, i);
        out += add;
        i += skip;
      }
    }
    return out;
  };
  const noComments = pass(text, (src, i) => {
    if (src[i] === "/" && src[i + 1] === "/") { const nl = src.indexOf("\n", i); return ["\n", (nl < 0 ? src.length : nl) - i]; }
    if (src[i] === "/" && src[i + 1] === "*") { const end = src.indexOf("*/", i + 2); if (end < 0) throw new Error("an unclosed /* comment"); return ["", end + 1 - i]; }
    return [src[i], 0];
  });
  return JSON.parse(pass(noComments, (src, i) => [src[i] === "," && /^\s*[}\]]/.test(src.slice(i + 1)) ? "" : src[i], 0]));
}

// Dev's bay is one host (B v4.7 §6.3), pinned here by the sha256 of its exact URL, so the repository never spells it:
// whoever can edit the Actions variables still can't point the dev Worker (its proxy secret, users' cookies) anywhere
// else. Reviewed constant: change it only with §6.3.
export const DEV_BAY_URL_SHA256 = "c26b1147e2c7db1aa044b634c7c73dc1b08bfbc1244972d786e53322bb0a8069";
/** Why the repository variable SB_DEV_BAY_URL can't be dev's bay (null if it can): it must be set, exactly
 * https://<lower-case ASCII host> (no trailing dot, userinfo, port, path, query, upper case, IDN or whitespace), and
 * the URL whose sha256 is pinned. */
export function devBayProblem(value, pinned = DEV_BAY_URL_SHA256) {
  const owner = "set the repository variable SB_DEV_BAY_URL (Settings, Secrets and variables, Actions, Variables) to the dev bay's public base URL, B v4.7 §6.3's, exactly (the owner's step); nothing was deployed";
  if (!value) return `SB_DEV_BAY_URL is empty: ${owner}`;
  if (!bayUrlOk(value)) return `SB_DEV_BAY_URL is not exactly https://<lower-case host> (no trailing dot, userinfo, port, path, query, upper case, IDN or whitespace): ${owner}`;
  if (value === PROD_BAY_URL) return `SB_DEV_BAY_URL is prod's bay (${PROD_BAY_URL}): dev has its own; ${owner}`;
  if (createHash("sha256").update(value).digest("hex") !== pinned) return `SB_DEV_BAY_URL is not the dev bay B v4.7 §6.3 names (its sha256 isn't entry-config.mjs's DEV_BAY_URL_SHA256): ${owner}`;
  return null;
}

// The PROD gate. B v4.7 delta D1r (sha256 0d658ebbc5f51ff8af14b1b756eb742711076be692d5a744d7e8703718a4bd7e) is
// cleared as a design, but which hosts pattern PROD's connect-src names is William's to choose: *.cocalc.ai (D1r
// §1 D1.2 (1), with its residual) or the .hosts label follow-up (D1.2 (3)). Until he does, no PROD preflight or deploy
// runs; flipping this is its own reviewed one-line change.
export const PROD_PATTERN_CHOSEN = false;
/** Why the target can't be deployed under the PROD gate (null if it can). */
export function prodGateProblem(target, chosen = PROD_PATTERN_CHOSEN) {
  return target === "prod" && chosen !== true ? "PROD is held until William chooses the hosts pattern for the app page's connect-src (*.cocalc.ai, B v4.7 delta D1r §1 D1.2 (1), or the .hosts label follow-up, D1.2 (3)): entry-config.mjs's PROD_PATTERN_CHOSEN is false; it is flipped in its own reviewed one-line change. Nothing was deployed." : null;
}

// The app page's connect-src (B v4.7 delta D1r §1 D1.2). PROD's is exactly these three sources, a reviewed constant,
// never read from a variable or the environment: prod hosts are https://host-<host_id>-cocalc-prod.cocalc.ai (wss the
// same), and CSP allows a host wildcard only as a leading "*.". Assumptions (a change to either needs a new delta):
// (a) prod's dns is cocalc.ai; (b) no prod project host has a public_url or connect_url override outside *.cocalc.ai.
// The build bakes the variant into _headers (web/cocalc-entry.mts: PROD unless its selector is exactly "dev"); DEV's
// stays wide as an interim.
export const PROD_CONNECT_PATTERNS = Object.freeze(["'self'", "https://*.cocalc.ai", "wss://*.cocalc.ai"]);
const APP = ["/", "/index.html"];
// (the Pages _headers format: each rule's path and its header lines)
function headerRules(text) {
  const rules = [];
  for (const line of String(text).split("\n")) {
    if (line.startsWith("#") || !line.trim()) continue;
    if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: [] });
    else if (rules.length) rules.at(-1).headers.push(line.trim());
  }
  return rules;
}
// (a policy's connect sources, as a browser takes them: connect-src's, else default-src's; null if neither is given)
const connectOf = (policy) => {
  const dirs = policy.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]);
  const of = (n) => dirs.filter((d) => d[0].toLowerCase() === n);
  return { connect: of("connect-src"), fallback: of("default-src")[0]?.slice(1) ?? null };
};
/** The problems with a PROD build's policies (its _headers text; with `dir`, the built directory, every HTML file must
 * be under a rule that gives a policy): the app page's (/ and /index.html) connect-src exactly PROD_CONNECT_PATTERNS,
 * the two the same; every other rule's connect sources within that set ('none' allowed: stricter). Dev: none. */
export function connectProblems(headers, target, patterns = PROD_CONNECT_PATTERNS, htmlPaths = []) {
  if (target !== "prod") return [];
  const want = new Set(patterns), p = [];
  const rules = headerRules(headers);
  const policyOf = (r) => r.headers.filter((h) => /^content-security-policy:/i.test(h)).map((h) => h.replace(/^[^:]*:\s*/, ""));
  const sets = {};
  for (const path of APP) {
    const rs = rules.filter((r) => r.path === path), pols = rs.flatMap(policyOf);
    if (rs.length !== 1 || pols.length !== 1) { p.push(`${path}: ${rs.length} rules, ${pols.length} policies (not exactly one)`); continue; }
    const { connect } = connectOf(pols[0]);
    if (connect.length !== 1) { p.push(`${path}: ${connect.length ? "two connect-src directives" : "no connect-src"}`); continue; }
    const srcs = connect[0].slice(1);
    sets[path] = [...srcs].sort().join(" ");
    const extra = srcs.filter((x) => !want.has(x)), missing = [...want].filter((x) => !srcs.includes(x));
    if (extra.length || missing.length || new Set(srcs).size !== srcs.length) p.push(`${path}: connect-src ${srcs.join(" ")}${extra.length ? ` (added: ${extra.join(" ")})` : ""}${missing.length ? ` (omitted: ${missing.join(" ")})` : ""}`);
  }
  if (sets["/"] !== undefined && sets["/index.html"] !== undefined && sets["/"] !== sets["/index.html"]) p.push("the / and /index.html rules disagree");
  for (const r of rules) {
    if (APP.includes(r.path)) continue;
    for (const pol of policyOf(r)) {
      const { connect, fallback } = connectOf(pol);
      const srcs = connect.length ? connect.flatMap((d) => d.slice(1)) : fallback;
      if (srcs === null) p.push(`${r.path}: a policy with neither connect-src nor default-src`);
      else for (const x of srcs) if (x !== "'none'" && !want.has(x)) p.push(`${r.path}: a connect source ${x} outside the PROD set`);
    }
  }
  // (every page of the build under a rule with a policy: a rule's path exactly, or its prefix before a trailing *)
  for (const f of htmlPaths) {
    const urls = f === "index.html" ? ["/", "/index.html"] : f.endsWith("/index.html") ? [`/${f.slice(0, -10)}`, `/${f}`] : [`/${f}`];
    for (const u of urls) if (!rules.some((r) => (r.path === u || (r.path.endsWith("*") && u.startsWith(r.path.slice(0, -1)))) && policyOf(r).length)) p.push(`${u}: a page under no rule with a policy`);
  }
  if (!p.length) return [];
  return [`the PROD build's CSP isn't exactly connect-src ${patterns.join(" ")} on the app page (and within it everywhere else): ${[...new Set(p)].join("; ")} (B v4.7 delta D1r §1 D1.2 (4); a DEV-built asset never goes to PROD)`];
}

/** { worker, zoneId, zone, pattern, bayUrl (prod's; dev's is the repository variable) } of one target, or throws. */
export function entryTarget(text, target) {
  const want = TARGETS[target];
  if (!want) throw new Error(`no target ${target} (dev or prod)`);
  const cfg = parseJsonc(text);
  const sect = target === "dev" ? cfg.env?.dev : cfg;
  if (!sect) throw new Error(`${ENTRY_CONFIG} has no env.dev`);
  if (sect.name !== want.worker) throw new Error(`${ENTRY_CONFIG}: the ${target} Worker is ${JSON.stringify(sect.name)}, not ${want.worker}`);
  const routes = sect.routes ?? [];
  const pattern = `*.${want.zone}/*`;
  if (routes.length !== 1 || routes[0].pattern !== pattern) throw new Error(`${ENTRY_CONFIG}: the ${target} routes aren't exactly ${pattern}`);
  if ("zone_name" in routes[0]) throw new Error(`${ENTRY_CONFIG}: the ${target} route names its zone by zone_name: the tokens can't look a zone up by name (no Zone: Read); give its zone_id`);
  const zoneId = routes[0].zone_id;
  if (typeof zoneId !== "string" || !/^[0-9a-f]{32}$/.test(zoneId)) throw new Error(`${ENTRY_CONFIG}: the ${target} route's zone_id is ${JSON.stringify(zoneId)}, a PLACEHOLDER or not a zone id: put the real id of the zone ${want.zone} there (32 lowercase hex, the zone's Overview page in the Cloudflare dashboard)`);
  // (both off at the top level, and no environment turning either on: wrangler inherits them into an environment that
  // doesn't set them, and takes an environment's own value over the top level's)
  if (cfg.workers_dev !== false || cfg.preview_urls !== false) throw new Error(`${ENTRY_CONFIG}: workers_dev and preview_urls aren't both false`);
  for (const [name, env] of Object.entries(cfg.env ?? {})) {
    for (const k of ["workers_dev", "preview_urls"]) if (k in (env ?? {}) && env[k] !== false) throw new Error(`${ENTRY_CONFIG}: env.${name}'s ${k} is ${JSON.stringify(env[k])}: only false (or left out)`);
  }
  // (the page sessions' bay, worker.mjs: prod's SB_BAY_URL exactly PROD_BAY_URL; dev's never in this file, so wrangler
  // takes it only from --var, the repository variable SB_DEV_BAY_URL (devBayProblem); the proxy secret never in this
  // file, under any name's key, at any level: it is a Worker secret only)
  if (cfg.vars?.SB_BAY_URL !== PROD_BAY_URL) throw new Error(`${ENTRY_CONFIG}: the prod vars' SB_BAY_URL is ${JSON.stringify(cfg.vars?.SB_BAY_URL ?? null)}, not the reviewed ${PROD_BAY_URL} (B v4.7 §6.3)`);
  // (the app page's policy is the build's (D1r: never a runtime variable): no CSP-ish var in this file at all)
  if (/"SB_CONNECT_SRC"\s*:|"[A-Z_]*CSP[A-Z_]*"\s*:/.test(JSON.stringify(cfg))) throw new Error(`${ENTRY_CONFIG}: names a policy variable: the app page's policy is the build's _headers, chosen at build time, never at run time (B v4.7 delta D1r §1 D1.2 (5))`);
  if (cfg.env?.dev?.vars && "SB_BAY_URL" in cfg.env.dev.vars) throw new Error(`${ENTRY_CONFIG}: env.dev names an SB_BAY_URL: dev's comes only from the repository variable SB_DEV_BAY_URL (cloud-entry.yml passes it to wrangler), never from this file`);
  const bayUrl = target === "prod" ? PROD_BAY_URL : null;
  // (and SB_RATE, the routes' Rate Limiting binding: without it worker.mjs answers 503. Exactly one, in the target's own
  // ratelimits, a numeric namespace not the other target's, a positive limit per 10 or 60 s)
  const rate = (s) => (s?.ratelimits ?? []).filter((b) => b?.name === "SB_RATE");
  const [rl] = rate(sect);
  if (rate(sect).length !== 1 || !/^[0-9]+$/.test(rl.namespace_id ?? "") || !(Number.isInteger(rl.simple?.limit) && rl.simple.limit > 0) || ![10, 60].includes(rl.simple?.period)) throw new Error(`${ENTRY_CONFIG}: the ${target} section has no ratelimits binding SB_RATE with a numeric namespace_id and a simple limit (worker.mjs answers 503 without it)`);
  if (sect.vars?.SB_RATE_PERIOD !== String(rl.simple.period)) throw new Error(`${ENTRY_CONFIG}: the ${target} vars' SB_RATE_PERIOD is ${JSON.stringify(sect.vars?.SB_RATE_PERIOD ?? null)}, not "${rl.simple.period}", SB_RATE's period (worker.mjs's retry_after_ms)`);
  if (rate(cfg)[0]?.namespace_id === rate(cfg.env?.dev)[0]?.namespace_id) throw new Error(`${ENTRY_CONFIG}: dev and prod share the SB_RATE namespace ${rl.namespace_id}: each environment counts on its own`);
  if (/"SB_PROXY_SECRET"\s*:/.test(JSON.stringify(cfg))) throw new Error(`${ENTRY_CONFIG}: SB_PROXY_SECRET is a Worker secret (wrangler secret put SB_PROXY_SECRET), never a key in this file`);
  return { worker: want.worker, zoneId, zone: want.zone, pattern, bayUrl };
}

// A route pattern's host part, lower case ([scheme://]host[/path]: Cloudflare compares hostnames without regard to case)
const routeHost = (pattern) => String(pattern).replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase();
/** Whether a route pattern's host could match a project host of the zone, p-<26 base32>.<zone> (worker.mjs's
 * HOST_RE): an exact project host, or a leading-* wildcard whose rest ends one (".<zone>", "<zone>", "*ontent.dev"...). */
export function servesProjectHosts(pattern, zone) {
  const host = routeHost(pattern), dz = "." + zone;
  if (!host.startsWith("*")) return new RegExp(`^p-[a-z2-7]{26}\\.${zone.replace(/\./g, "\\.")}$`).test(host);
  const rest = host.slice(1);
  if (dz.endsWith(rest)) return true;
  if (!rest.endsWith(dz)) return false;
  const t = rest.slice(0, -dz.length);
  return /^[a-z2-7]{0,26}$/.test(t) || /^p?-[a-z2-7]{26}$/.test(t);
}
/** The problems with a zone's Workers routes list (the API's answer body) for a target: any route (a pattern in any
 * case, any wider wildcard, a single project's host; a route with no Worker disables Workers there) that would serve
 * the target's hosts and isn't the target Worker's, and any route of the target Worker's but exactly its pattern.  With deployed: also the target's own route must be there, its
 * Worker's. */
export function routeProblems(body, target, { deployed = false } = {}) {
  const { worker, zone } = TARGETS[target];
  const pattern = `*.${zone}/*`;
  const routes = body?.result;
  if (!Array.isArray(routes)) return [`the zone ${zone} answered no list of routes (${JSON.stringify(body?.result ?? null).slice(0, 80)})`];
  const p = [];
  for (const r of routes) {
    // (fail closed: an entry that isn't a route with a pattern can't be shown not to serve these hosts)
    if (!r || typeof r !== "object" || typeof r.pattern !== "string") { p.push(`the zone ${zone}'s routes list holds an entry that isn't a route with a pattern (${JSON.stringify(r).slice(0, 80)})`); continue; }
    if (servesProjectHosts(r?.pattern, zone) && (r.script ?? "") !== worker) p.push(`the route ${r.pattern} is held by ${r.script ? `another Worker (${r.script})` : "no Worker (Workers disabled there)"}, not ${worker}, and would serve this Worker's hosts on ${zone}`);
    // (and this Worker on no route of the zone but exactly its own pattern)
    if (r?.script === worker && r.pattern !== pattern) p.push(`the route ${r.pattern} is attached to ${worker}, which may serve only ${pattern}: remove it in the Cloudflare dashboard (Workers & Pages, ${worker}, Settings, Domains & Routes)`);
  }
  if (deployed && !routes.some((r) => routeHost(r?.pattern) === routeHost(pattern) && String(r.pattern).replace(/^[^/]*/, "") === "/*" && r.script === worker)) p.push(`the route ${pattern} isn't ${worker}'s`);
  return p;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const arg = process.argv[2];
  try {
    if (arg === "routes") {
      // node entry-config.mjs routes <dev|prod> <routes answer.json> [--deployed]: the problems, one a line; exit 1 if any
      const [, , , target, file, flag] = process.argv;
      if (!TARGETS[target]) throw new Error(`no target ${target} (dev or prod)`);
      let body = null;
      try { body = JSON.parse(readFileSync(file, "utf8")); } catch {}
      const p = routeProblems(body, target, { deployed: flag === "--deployed" });
      if (p.length) { console.log(p.join("; ")); process.exit(1); }
      process.exit(0);
    }
    if (arg === "dev-bay") {
      const why = devBayProblem(process.env.SB_DEV_BAY_URL ?? "");
      if (why) throw new Error(why);
      console.log("ok: SB_DEV_BAY_URL is the pinned dev bay");
      process.exit(0);
    }
    if (arg === "gate") {
      const why = prodGateProblem(process.argv[3]);
      if (why) throw new Error(why);
      console.log(`ok: no gate on ${process.argv[3]}`);
      process.exit(0);
    }
    if (arg === "csp") {
      const [, , , target, file] = process.argv;
      if (!TARGETS[target]) throw new Error(`no target ${target} (dev or prod)`);
      let text = "";
      try { text = readFileSync(file, "utf8"); } catch {}
      const dir = dirname(file);
      const html = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? html(join(d, e.name)) : e.name.endsWith(".html") ? [relative(dir, join(d, e.name)).split(sep).join("/")] : [])) : []);
      const p = text ? connectProblems(text, target, PROD_CONNECT_PATTERNS, html(dir)) : target === "prod" ? [`no built _headers at ${file}: the PROD build isn't here`] : [];
      if (p.length) throw new Error(p.join("; "));
      console.log(`ok: the app page's connect-src (${target})`);
      process.exit(0);
    }
    const text = readFileSync(root + ENTRY_CONFIG, "utf8");
    if (arg === "--check") {
      for (const t of Object.keys(TARGETS)) entryTarget(text, t);
      console.log(`ok: ${ENTRY_CONFIG} (both targets, real zone ids)`);
    } else {
      const { worker, zoneId, zone } = entryTarget(text, arg);
      console.log(`${worker} ${zoneId} ${zone}`);
    }
  } catch (e) {
    console.log(`::error::${e.message}`);
    process.exit(1);
  }
}
