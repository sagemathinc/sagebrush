// The deploy job's first look at the artifact, before anything in it is used: verifyArtifact (every file against
// MANIFEST, this run, this cloud and core commit, the site's stripDomains transform, and the keys Worker's when it holds
// keys-dev/) and checkDevOutput (the Build
// Output's layout closed and its control data exactly the reviewed dev-output.expected.json: no domains or routes,
// nothing of PROD), that a Worker which only the site can reach has no address and no static files (prod-settings.mjs innerOutput), and that neither site's assets (DEV's and PROD's Build Outputs) are a test build's
// (refuse-test-build.mjs: version.json's testHooks).  It runs before any R2 write or Worker call.
// Run in a clone that has the commit deployed (<cloud>); another one may be checked out (cloud-prod.yml's evidence job
// runs master's).
//   node web/cloud/deploy/check-artifact.mjs <artifact-dir> <cloud> <core> <run-id> [dev]
// (dev: a deploy to DEV, which goes on without such a Worker when its build failed; PROD refuses the release)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyArtifact } from "./artifact.mjs";
import { checkDevOutput } from "./worker-config.mjs";
import { refuseTestBuild } from "./refuse-test-build.mjs";
import { innerOutput, WORKERS } from "./prod-settings.mjs";

const [dir, cloud, core, runId, to] = process.argv.slice(2);
/** Whether the commit deployed has the folder `path`, whatever is checked out. A commit that can't be read is an error. */
function inCommit(path) {
  if (!/^[0-9a-f]{40}$/.test(cloud)) throw new Error("the commit deployed isn't named by its full number");
  try {
    return execFileSync("git", ["ls-tree", "-d", "--full-tree", `${cloud}^{commit}`, "--", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) !== "";
  } catch (e) { throw new Error(`the commit ${cloud} can't be read here: ${String(e.stderr || e.message).trim()}`); }
}
try {
  if (!runId || ![undefined, "dev"].includes(to)) throw new Error("usage: node web/cloud/deploy/check-artifact.mjs <artifact-dir> <cloud> <core> <run-id> [dev]");
  const m = verifyArtifact(dir, { cloud, core, runId });
  const expected = JSON.parse(readFileSync(new URL("./dev-output.expected.json", import.meta.url), "utf8"));
  const w = checkDevOutput(join(dir, "dev", "output"), expected);
  for (const mode of ["dev", "prod"]) refuseTestBuild(join(dir, mode, "output", "v0", "workers", "default", "assets"));
  // (a Worker that only the site can reach: there exactly when the commit deployed has its folder, and without an address
  // of its own)
  for (const x of WORKERS) if (x.inner) {
    const has = inCommit(x.dir);
    if (has && m.inner?.[x.short] === "failed") {
      if (to === "dev") continue;
      throw new Error(`the build of ${x.dir} failed: this release isn't for PROD`);
    }
    if (has !== existsSync(join(dir, x.out))) throw new Error(has ? `the commit has ${x.dir}, and the artifact no ${x.out}/` : `the artifact has ${x.out}/, and the commit no ${x.dir}`);
  }
  const inner = WORKERS.filter((x) => x.inner && existsSync(join(dir, x.out)));
  for (const x of inner) innerOutput(join(dir, x.out, "output"), x);
  // (the keys Worker, when the artifact holds it, is checked by its own job, keys-dev.mjs: never a reason to stop the site)
  console.log(`artifact OK: ${Object.keys(m.files).length} files, engine ${m.engine}, ${w.name} with ${w.bindings} bindings, control data as reviewed, no domains, not a test build; keys Worker: ${m.keys ?? "absent"}${inner.map((x) => `; ${x.name}: no address`).join("")}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
