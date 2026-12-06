// The hosted site's generated files, after core's site build: web/build.ts writes them into the MIT site (web/site/,
// web/site-dir.mts), the one site it knows; the hosted site (web/cloud/site/) serves the same ones, so they are copied
// here: web/site/public/ (git ignores it in both) and web/site/src/build-id.ts.  In the cloud repository its web/site
// was overlaid on core's, so the build wrote them in place.  Fails, naming the file, when the build hasn't run.
//   bun web/build.ts && node web/cloud/prepare-site.mjs
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(web, "site"), to = join(web, "cloud", "site");
try {
  for (const p of ["public", join("src", "build-id.ts")]) if (!existsSync(join(from, p))) throw new Error(`web/site/${p} isn't there: run bun web/build.ts first`);
  rmSync(join(to, "public"), { recursive: true, force: true });
  cpSync(join(from, "public"), join(to, "public"), { recursive: true });
  cpSync(join(from, "src", "build-id.ts"), join(to, "src", "build-id.ts"));
  console.log("the hosted site's generated files: web/cloud/site/public and src/build-id.ts, from core's site build");
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
