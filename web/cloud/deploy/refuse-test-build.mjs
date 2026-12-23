// A test build is never deployed.  web/build.ts records in version.json whether the build has the browser tests' seams
// in it (testHooks: true only with SAGEBRUSH_TEST_HOOKS=1, the test build CI's browser jobs make in a folder of its
// own); a site with them would expose those seams to anyone who opens it.  Every deploy reads the version.json of what
// it is about to ship and refuses unless testHooks is absent (a build from before the field) or exactly false:
// build-release.sh (web/dist and the hosted site's copy of it, after the build), check-artifact.mjs (the DEV and PROD
// Build Outputs' assets, before anything in the artifact is used) and cocalc-entry.sh (web/dist-cocalc, before
// wrangler deploy).  A site without a version.json is refused too: every build writes one, so its absence means the
// folder isn't a build's.
//   node web/cloud/deploy/refuse-test-build.mjs <site-dir>...     each dir's version.json; exit 1, saying why, on the first refused
//   refuseTestBuild(siteDir) -> the parsed version.json     (throws when refused)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function refuseTestBuild(siteDir) {
  const f = join(siteDir, "version.json");
  if (!existsSync(f)) throw new Error(`${f} isn't there: not a build's site, never deployed`);
  let v;
  try { v = JSON.parse(readFileSync(f, "utf8")); } catch (e) { throw new Error(`${f} isn't JSON (${e.message}): never deployed`); }
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error(`${f} isn't an object: never deployed`);
  if ("testHooks" in v && v.testHooks !== false) throw new Error(`${f} says testHooks ${JSON.stringify(v.testHooks)}: a test build (SAGEBRUSH_TEST_HOOKS=1), with the browser tests' seams in it, is never deployed; build without SAGEBRUSH_TEST_HOOKS`);
  return v;
}

// (import.meta.main, not a comparison of paths: through a symlink the paths differ and nothing would be checked)
if (import.meta.main) {
  const dirs = process.argv.slice(2);
  try {
    if (!dirs.length) throw new Error("usage: node web/cloud/deploy/refuse-test-build.mjs <site-dir>...");
    for (const d of dirs) refuseTestBuild(d);
    console.log(`not a test build: ${dirs.join(", ")}`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
