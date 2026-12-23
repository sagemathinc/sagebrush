// The deploy job's first look at the artifact, before anything in it is used: verifyArtifact (every file against
// MANIFEST, this run, this cloud and core commit, the site's stripDomains transform, and the keys Worker's when it holds
// keys-dev/) and checkDevOutput (the Build
// Output's layout closed and its control data exactly the reviewed dev-output.expected.json: no domains or routes,
// nothing of PROD), and that neither site's assets (DEV's and PROD's Build Outputs) are a test build's
// (refuse-test-build.mjs: version.json's testHooks).  It runs before any R2 write or Worker call.
//   node web/cloud/deploy/check-artifact.mjs <artifact-dir> <cloud> <core> <run-id>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyArtifact } from "./artifact.mjs";
import { checkDevOutput } from "./worker-config.mjs";
import { refuseTestBuild } from "./refuse-test-build.mjs";

const [dir, cloud, core, runId] = process.argv.slice(2);
try {
  if (!runId) throw new Error("usage: node web/cloud/deploy/check-artifact.mjs <artifact-dir> <cloud> <core> <run-id>");
  const m = verifyArtifact(dir, { cloud, core, runId });
  const expected = JSON.parse(readFileSync(new URL("./dev-output.expected.json", import.meta.url), "utf8"));
  const w = checkDevOutput(join(dir, "dev", "output"), expected);
  for (const mode of ["dev", "prod"]) refuseTestBuild(join(dir, mode, "output", "v0", "workers", "default", "assets"));
  // (the keys Worker, when the artifact holds it, is checked by its own job, keys-dev.mjs: never a reason to stop the site)
  console.log(`artifact OK: ${Object.keys(m.files).length} files, engine ${m.engine}, ${w.name} with ${w.bindings} bindings, control data as reviewed, no domains, not a test build; keys Worker: ${m.keys ?? "absent"}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
