// The per-project entry Worker's targets, read from its one source of truth, web/cocalc-entry-worker/wrangler.jsonc:
// for each target (dev: env.dev; prod: the top level) the Worker's name, its one route's pattern and that route's
// zone_id.  The routes name their zone by zone_id, never zone_name: the deploy tokens have no Zone: Read, so neither
// wrangler nor the preflight may look a zone up by name.  A zone id that isn't 32 lowercase hex (the placeholders the
// file holds until the real ids are filled in) is refused, loudly, here, in the workflow's build job and in its test.
//   node web/cloud/deploy/entry-config.mjs <dev|prod>   prints "<worker> <zone_id> <zone name>"; exit 1 on a problem
//   node web/cloud/deploy/entry-config.mjs --check      both targets; exit 1 on a problem
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ENTRY_CONFIG = "web/cocalc-entry-worker/wrangler.jsonc";
export const TARGETS = {
  dev: { worker: "sagebrush-cocalc-entry-dev", zone: "sagebrushusercontent.dev" },
  prod: { worker: "sagebrush-cocalc-entry", zone: "sagebrushusercontent.com" },
};

// JSONC: // and /* */ comments and trailing commas dropped, outside strings only (a route pattern holds "/*")
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("an unclosed /* comment");
      i = end + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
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
  if (cfg.workers_dev !== false || cfg.preview_urls !== false) throw new Error(`${ENTRY_CONFIG}: workers_dev and preview_urls aren't both false`);
  return { worker: want.worker, zoneId, zone: want.zone, pattern };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const arg = process.argv[2];
  try {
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
