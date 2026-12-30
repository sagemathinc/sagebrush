// The build job's last step (build-release.sh): the one transform (stripDomains on the DEV Worker's config,
// both hashes recorded), and, when the artifact holds the keys Worker (keys-dev/), its own (stripKeysDomains on its
// config, both hashes recorded), then MANIFEST.json over every file, with the keys Worker's state, and that of each Worker
// that only the site can reach.
//   node web/cloud/deploy/make-artifact.mjs <out-dir> <cloud> <core> <engine> <run-id> <keys: built | absent | build failed> [<name>=<built | failed>,...]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeManifest, checkInner, DEVCFG, KEYSCFG, KEYS_STATES } from "./artifact.mjs";
import { stripDomains, KEYS_DOMAIN } from "./worker-config.mjs";

const [out, cloud, core, engine, runId, keys, inner = ""] = process.argv.slice(2);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const strip = (file, name, domain) => {
  const path = join(out, file);
  const before = readFileSync(path);
  const after = Buffer.from(stripDomains(before.toString("utf8"), domain));
  writeFileSync(path, after);
  return { name, file, before: sha(before), after: sha(after) };
};
try {
  if (!runId || !KEYS_STATES.includes(keys)) throw new Error(`usage: node web/cloud/deploy/make-artifact.mjs <out-dir> <cloud> <core> <engine> <run-id> <keys: ${KEYS_STATES.join(" | ")}>`);
  // (keys-dev/ exactly when its build passed: never a partial one, never one the state doesn't claim)
  const there = existsSync(join(out, "keys-dev"));
  if (there !== (keys === "built")) throw new Error(`the keys Worker is ${keys}, but ${out}/keys-dev ${there ? "exists" : "doesn't exist"}`);
  const transforms = [strip(DEVCFG, "stripDomains")];
  if (keys === "built") transforms.push(strip(KEYSCFG, "stripKeysDomains", KEYS_DOMAIN));
  const m = makeManifest(out, { cloud, core, engine, runId, transforms, keys, inner: Object.fromEntries(inner.split(",").filter(Boolean).map((x) => x.split("="))) });
  checkInner(out, m);
  writeFileSync(join(out, "MANIFEST.json"), JSON.stringify(m, null, 1) + "\n");
  console.log(`MANIFEST: ${Object.keys(m.files).length} files; ${transforms.map((t) => `${t.name} ${t.before.slice(0, 12)} -> ${t.after.slice(0, 12)}`).join("; ")}; keys Worker: ${keys}${inner && `; ${inner}`}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
