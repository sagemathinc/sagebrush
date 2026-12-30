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
//   stripDomains(workerConfigText[, domain]) -> text             (the build job, DEV output only; the keys Worker's
//                                                                 with KEYS_DOMAIN)
//   checkKeysOutput(outputDir, expected) -> { name, bindings }   (the keys Worker's DEV output, keys-dev/output,
//                                                                 against keys-dev-output.expected.json; below)
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// (worker.config.json's fields cf build writes for the DEV site, without domains)
export const ALLOWED = ["assets", "compatibilityDate", "env", "exports", "manifest", "name", "triggers"];
export const PROD = { names: ["sagebrush-site", "sagebrush-share", "sagebrush-files"], d1Ids: ["45ab1876-8005-4aeb-a6bb-dce86856eb2f"], origins: ["https://sagebrush.space", "https://files.cocalcusercontent.com"] };

// The build job's one change to cf build's DEV output: `domains` removed, and nothing else (it must be exactly
// ["dev.sagebrush.space"] before).  Returns the new text.  The keys Worker's DEV output gets the same change, with its
// own domain (KEYS_DOMAIN), as a second, separately named transform (make-artifact.mjs).
export function stripDomains(text, domain = "dev.sagebrush.space") {
  const w = JSON.parse(text);
  if (!isDeepStrictEqual(w.domains, [domain])) throw new Error(`cf build's DEV domains are ${JSON.stringify(w.domains)}, not ${JSON.stringify([domain])}`);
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
export function strings(v, out = []) {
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

// ---- the keys Worker (web/cloud/keys, the signer origin), DEV only: sagebrush-keys-dev, built by build-keys.sh into
// the artifact's keys-dev/output.  Its own reviewed control data (keys-dev-output.expected.json), compared exactly,
// like the site's, in exactly one of two reviewed forms: `worker`, one text binding (its own origin); or
// `workerWithSite`, the same plus exactly one service binding SITE to sagebrush-site-dev's SignerGate entrypoint (the
// signer's way into the site).  No other service, entrypoint or binding; no domains or routes, no secret, and no static
// assets at all (the site's would make its pages same-origin with the signer).  workersDev and previewUrls are in both
// forms, each false: with --prebuilt a missing field is cf's default, which turns the workers.dev name and preview URLs
// on, so neither is ever stripped.  Checked by keys-dev.mjs in the keys job only: a keys Worker that isn't the
// reviewed one is a keys failure, never the site's.
export const KEYS_WORKER = "sagebrush-keys-dev";
export const KEYS_DOMAIN = "keys-dev.sagebrush.space";
export const KEYS_ALLOWED = ["compatibilityDate", "env", "manifest", "name", "previewUrls", "workersDev"];

export function checkKeysOutput(outputDir, expected) {
  const want = (dir, names) => {
    const got = entries(dir);
    if (!isDeepStrictEqual(got, names)) throw new Error(`the keys Build Output's ${dir.slice(outputDir.length + 1) || "root"} holds ${JSON.stringify(got)}, not exactly ${JSON.stringify(names)}`);
  };
  want(outputDir, ["v0"]);
  want(join(outputDir, "v0"), ["config.json", "workers"]);
  want(join(outputDir, "v0", "workers"), ["default"]);
  // (no assets/: the signer origin serves no static file)
  want(join(outputDir, "v0", "workers", "default"), ["bundle", "worker.config.json"]);
  if (!lstatSync(join(outputDir, "v0", "workers", "default", "bundle")).isDirectory()) throw new Error("the keys bundle isn't a directory");
  const top = JSON.parse(readFileSync(join(outputDir, "v0", "config.json"), "utf8"));
  const w = JSON.parse(readFileSync(join(outputDir, "v0", "workers", "default", "worker.config.json"), "utf8"));
  if (w.name !== KEYS_WORKER) throw new Error(`the keys Worker is ${JSON.stringify(w.name)}, not ${KEYS_WORKER}`);
  const extra = Object.keys(w).filter((k) => !KEYS_ALLOWED.includes(k));
  if (extra.length) throw new Error(`the keys Worker has ${extra.join(", ")}: it takes only ${KEYS_ALLOWED.join(", ")} (no domains, routes or assets)`);
  for (const s of strings({ top, w })) {
    if ([...PROD.names, "sagebrush-keys"].includes(s)) throw new Error(`the keys Build Output names the PROD resource ${s}`);
    if (s === "https://keys.sagebrush.space" || s.startsWith("https://keys.sagebrush.space/")) throw new Error("the keys Build Output names the PROD keys origin");
  }
  if (!isDeepStrictEqual(top, expected.config)) throw new Error(`the keys config.json isn't the reviewed one: ${JSON.stringify(top).slice(0, 300)}`);
  // (exactly one of the two reviewed forms, whole: never a merge of them, never a field normalized)
  const forms = [expected.worker, expected.workerWithSite];
  if (!forms.every((f) => f && typeof f === "object")) throw new Error("keys-dev-output.expected.json doesn't hold both reviewed forms (worker, workerWithSite)");
  if (!forms.some((f) => isDeepStrictEqual(w, f))) throw new Error(`the keys Worker's control data is neither reviewed form in keys-dev-output.expected.json: ${JSON.stringify(w).slice(0, 300)}`);
  return { name: w.name, bindings: Object.keys(w.env ?? {}).length };
}
