import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Whether build/cli/pyjs.cjs is this tree's bundle: its build id (stamped into build/cli/lib.gen.js by
// scripts/build-cli.mjs) equals the current sources' (scripts/build-id.mjs), as web/build.ts checks before it builds
// the page. A test that runs the bundle runs it only then: a bundle left by another tree's build (a reused CI checkout,
// an image's bake) is never what it tests, and the test is skipped with that reason, as when there is no bundle.
// Returns null when the bundle is current, else the reason to skip.
export function bundleNotCurrent(root: string): string | null {
  const bundle = join(root, "build", "cli", "pyjs.cjs");
  if (!existsSync(bundle)) return "no build/cli/pyjs.cjs (node scripts/build-cli.mjs)";
  let stamped: string | undefined;
  try {
    stamped = /__SAGEBRUSH_BUILD_ID__ = "([0-9a-f]+)"/.exec(readFileSync(join(root, "build", "cli", "lib.gen.js"), "utf8"))?.[1];
  } catch {
    return "build/cli/pyjs.cjs has no build/cli/lib.gen.js beside it: its build id is unknown";
  }
  if (!stamped) return "build/cli/lib.gen.js stamps no build id";
  const url = pathToFileURL(join(root, "scripts", "build-id.mjs")).href;
  const current = execFileSync(process.execPath, ["--input-type=module", "-e",
    `import { buildId } from ${JSON.stringify(url)}; process.stdout.write(buildId(${JSON.stringify(root)}));`], { encoding: "utf8" }).trim();
  return stamped === current ? null : `build/cli/pyjs.cjs is another tree's build (its build id ${stamped.slice(0, 12)}, this tree's ${current.slice(0, 12)})`;
}
