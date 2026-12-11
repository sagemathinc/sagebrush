// The per-project entry Worker's targets, read from its one source of truth, web/cocalc-entry-worker/wrangler.jsonc:
// for each target (dev: env.dev; prod: the top level) the Worker's name, its one route's pattern and that route's
// zone_id.  The routes name their zone by zone_id, never zone_name: the deploy tokens have no Zone: Read, so neither
// wrangler nor the preflight may look a zone up by name.  A zone id that isn't 32 lowercase hex (the placeholders the
// file holds until the real ids are filled in) is refused, loudly, here, in the workflow's build job and in its test;
// so is a target without its own SB_BAY_URL (an https origin, no path, not the other target's) or its own SB_RATE
// Rate Limiting binding (a namespace not the other target's), and any SB_PROXY_SECRET key in the file (a Worker
// secret only).
//   node web/cloud/deploy/entry-config.mjs <dev|prod>   prints "<worker> <zone_id> <zone name>"; exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs --check      both targets; exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs routes <dev|prod> <file> [--deployed]   a zone's Workers routes answer
//                                                        checked (routeProblems, below); exit 1 on a problem
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ENTRY_CONFIG = "web/cocalc-entry-worker/wrangler.jsonc";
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

/** { worker, zoneId, zone, pattern } of one target, or throws naming the problem. */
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
  // (the page sessions' bay, worker.mjs: SB_BAY_URL in the target's own vars, exactly an https origin, and not the other
  // target's; the proxy secret never in this file, under any name's key, at any level: it is a Worker secret only)
  const bay = (s) => s?.vars?.SB_BAY_URL;
  const bayUrl = bay(sect);
  if (typeof bayUrl !== "string" || !/^https:\/\/[a-z0-9.-]+$/.test(bayUrl)) throw new Error(`${ENTRY_CONFIG}: the ${target} vars' SB_BAY_URL is ${JSON.stringify(bayUrl ?? null)}, not an https origin with no path (the bay's public base URL, B v4.4 §6.3)`);
  if (bay(cfg) === bay(cfg.env?.dev)) throw new Error(`${ENTRY_CONFIG}: dev and prod have the same SB_BAY_URL (${bayUrl}): each environment has its own bay`);
  // (and SB_RATE, the routes' Rate Limiting binding: without it worker.mjs answers 503. Exactly one, in the target's own
  // ratelimits, a numeric namespace not the other target's, a positive limit per 10 or 60 s)
  const rate = (s) => (s?.ratelimits ?? []).filter((b) => b?.name === "SB_RATE");
  const [rl] = rate(sect);
  if (rate(sect).length !== 1 || !/^[0-9]+$/.test(rl.namespace_id ?? "") || !(Number.isInteger(rl.simple?.limit) && rl.simple.limit > 0) || ![10, 60].includes(rl.simple?.period)) throw new Error(`${ENTRY_CONFIG}: the ${target} section has no ratelimits binding SB_RATE with a numeric namespace_id and a simple limit (worker.mjs answers 503 without it)`);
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
 * the target's hosts and isn't the target Worker's.  With deployed: also the target's own route must be there, its
 * Worker's. */
export function routeProblems(body, target, { deployed = false } = {}) {
  const { worker, zone } = TARGETS[target];
  const pattern = `*.${zone}/*`;
  const routes = body?.result;
  if (!Array.isArray(routes)) return [`the zone ${zone} answered no list of routes (${JSON.stringify(body?.result ?? null).slice(0, 80)})`];
  const p = [];
  for (const r of routes) {
    if (servesProjectHosts(r?.pattern, zone) && (r.script ?? "") !== worker) p.push(`the route ${r.pattern} is held by ${r.script ? `another Worker (${r.script})` : "no Worker (Workers disabled there)"}, not ${worker}, and would serve this Worker's hosts on ${zone}`);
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
