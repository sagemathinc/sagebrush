// What the DEV deploy will hand to `cf deploy --prebuilt`, checked from the artifact's Build Output before any R2
// write or Worker call (plan-auto-dev-deploy r2 §2; r3: no domains; r4: a reviewer's AD-I3-1, the complete control data).
// --prebuilt doesn't bundle, but the Build Output still carries deployment instructions (bindings and their targets,
// Durable Object export lifecycles, triggers, the root build context), so ALL of them must be the reviewed ones:
//   - the layout is closed: config.json, workers/default/{worker.config.json, bundle/, assets/}, nothing else (no
//     other Worker, no containers/ or any other output resource);
//   - config.json and worker.config.json are each deep-equal to the reviewed copies in dev-output.expected.json:
//     every binding with every field (a Durable Object's worker and exportName, a rate limit's namespace and
//     limits), every export with its state and storage, the triggers, the root build context; nothing normalized;
//   - and, as defense in depth, no PROD name, D1 id or origin anywhere in either, no field outside ALLOWED, and
//     secrets as placeholders only.
// Only bundle/ (the code) and assets/ (the site's files) vary from release to release: they are data, hashed in
// MANIFEST, never control.  A cloudflare.config.ts change that changes the control data needs a reviewed change to
// dev-output.expected.json (gates.mjs stops on a cloudflare.config.ts change anyway).
//   checkDevOutput(outputDir, expected) -> { name, bindings }   (outputDir: <artifact>/dev/output; expected: the
//                                                                 parsed dev-output.expected.json)
//   stripDomains(workerConfigText) -> text                       (the build job, DEV output only)
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// (worker.config.json's fields cf build writes for the DEV site, without domains)
export const ALLOWED = ["assets", "compatibilityDate", "env", "exports", "manifest", "name", "triggers"];
export const PROD = { names: ["sagebrush-site", "sagebrush-share", "sagebrush-files"], d1Ids: ["45ab1876-8005-4aeb-a6bb-dce86856eb2f"], origins: ["https://sagebrush.space", "https://files.cocalcusercontent.com"] };

// The build job's one change to cf build's DEV output: `domains` removed, and nothing else (it must be exactly
// ["dev.sagebrush.space"] before).  Returns the new text.
export function stripDomains(text) {
  const w = JSON.parse(text);
  if (!isDeepStrictEqual(w.domains, ["dev.sagebrush.space"])) throw new Error(`cf build's DEV domains are ${JSON.stringify(w.domains)}, not ["dev.sagebrush.space"]`);
  delete w.domains;
  return JSON.stringify(w);
}

const entries = (dir) => readdirSync(dir).sort();
function layout(root) {
  const want = (dir, names) => {
    const got = entries(dir);
    if (!isDeepStrictEqual(got, names)) throw new Error(`the Build Output's ${dir.slice(root.length + 1) || "root"} holds ${JSON.stringify(got)}, not exactly ${JSON.stringify(names)}`);
  };
  want(root, ["v0"]);
  want(join(root, "v0"), ["config.json", "workers"]);
  want(join(root, "v0", "workers"), ["default"]);
  want(join(root, "v0", "workers", "default"), ["assets", "bundle", "worker.config.json"]);
  for (const d of ["assets", "bundle"]) if (!lstatSync(join(root, "v0", "workers", "default", d)).isDirectory()) throw new Error(`${d} isn't a directory`);
}

// every string anywhere in a JSON value
function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

export function checkDevOutput(outputDir, expected) {
  layout(outputDir);
  const top = JSON.parse(readFileSync(join(outputDir, "v0", "config.json"), "utf8"));
  const w = JSON.parse(readFileSync(join(outputDir, "v0", "workers", "default", "worker.config.json"), "utf8"));
  if (w.name !== "sagebrush-site-dev") throw new Error(`the Worker is ${JSON.stringify(w.name)}, not sagebrush-site-dev`);
  // (a closed list, so a route, a custom domain or any field cf may add later refuses rather than slips through;
  // with domains, every cf deploy calls the Custom Domains API, which a Worker-scoped token can't, and in CI it sets
  // override_existing_origin and override_existing_dns_record unasked)
  const extra = Object.keys(w).filter((k) => !ALLOWED.includes(k));
  if (extra.length) throw new Error(`the Build Output's Worker has ${extra.join(", ")}: the automatic deploy never manages domains or routes, and takes only ${ALLOWED.join(", ")}`);
  for (const [k, b] of Object.entries(w.env ?? {})) if (b?.type === "secret" && Object.keys(b).length !== 1) throw new Error(`secret binding ${k} carries more than its type`);
  for (const s of strings({ top, w })) {
    if (PROD.names.includes(s)) throw new Error(`the Build Output names the PROD resource ${s}`);
    if (PROD.d1Ids.includes(s)) throw new Error("the Build Output names the PROD D1 database");
    for (const o of PROD.origins) if (s === o || s.startsWith(o + "/")) throw new Error(`the Build Output names the PROD origin ${o}`);
  }
  if (!isDeepStrictEqual(top, expected.config)) throw new Error(`config.json isn't the reviewed one: ${JSON.stringify(top).slice(0, 300)}`);
  if (!isDeepStrictEqual(w, expected.worker)) {
    const keys = [...new Set([...Object.keys(w), ...Object.keys(expected.worker)])].sort();
    const diff = [];
    for (const k of keys) {
      if (isDeepStrictEqual(w[k], expected.worker[k])) continue;
      if (w[k] && expected.worker[k] && typeof w[k] === "object" && !Array.isArray(w[k])) {
        for (const j of [...new Set([...Object.keys(w[k]), ...Object.keys(expected.worker[k])])].sort()) if (!isDeepStrictEqual(w[k][j], expected.worker[k][j])) diff.push(`${k}.${j}`);
      } else diff.push(k);
    }
    throw new Error(`the Worker's control data differs from dev-output.expected.json: ${diff.join(", ")}`);
  }
  return { name: w.name, bindings: Object.keys(w.env).length };
}
