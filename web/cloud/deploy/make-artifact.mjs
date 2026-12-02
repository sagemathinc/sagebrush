// The build job's last step (build-release.sh): the one transform (stripDomains on the DEV Worker's config,
// both hashes recorded), then MANIFEST.json over every file.
//   node web/cloud/deploy/make-artifact.mjs <out-dir> <cloud> <core> <engine> <run-id>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeManifest } from "./artifact.mjs";
import { stripDomains } from "./worker-config.mjs";

const [out, cloud, core, engine, runId] = process.argv.slice(2);
const sha = (b) => createHash("sha256").update(b).digest("hex");
try {
  if (!runId) throw new Error("usage: node web/cloud/deploy/make-artifact.mjs <out-dir> <cloud> <core> <engine> <run-id>");
  const file = "dev/output/v0/workers/default/worker.config.json";
  const path = join(out, file);
  const before = readFileSync(path);
  const after = Buffer.from(stripDomains(before.toString("utf8")));
  writeFileSync(path, after);
  const m = makeManifest(out, { cloud, core, engine, runId, transforms: [{ name: "stripDomains", file, before: sha(before), after: sha(after) }] });
  writeFileSync(join(out, "MANIFEST.json"), JSON.stringify(m, null, 1) + "\n");
  console.log(`MANIFEST: ${Object.keys(m.files).length} files; stripDomains ${sha(before).slice(0, 12)} -> ${sha(after).slice(0, 12)}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
