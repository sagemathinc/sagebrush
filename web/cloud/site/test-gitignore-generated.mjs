// ci: web-sync.12 order=40 runner=bun
// This site's .gitignore ignores every generated root that core's web/build.ts writes whole under web/cloud/site/.  The
// list is core's SITE_GENERATED_ROOTS (web/site-dir.mts, at core.lock), imported as it is: there's no list of its
// own here, and nothing falls back to one.  Each root needs its own line, exactly "<root>/", and the only "!" lines
// allowed are literal names (no glob, no slash) other than a root, so none can un-ignore one.  The same rule is
// checked first on gitignores that break it, as controls.
//   bun web/cloud/site/test-gitignore-generated.mjs     (in the core overlay: scripts/with-core.sh)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_GENERATED_ROOTS } from "../../site-dir.mts";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

// (the rule, for one root: its line is there, and every "!" line is a literal name that isn't the root)
const covers = (lines, root) => lines.includes(`${root}/`) && lines.every((l) => !l.startsWith("!") || (/^![A-Za-z0-9._-]+$/.test(l) && l.slice(1) !== root));

ok(!covers(["node_modules/", "dist/"], "public"), "(control) a gitignore without the root's line doesn't cover it");
ok(!covers(["public"], "public"), "(control) a line without the trailing slash isn't the root's line");
ok(!covers(["public/", "!public"], "public"), "(control) a \"!\" line naming the root is refused");
ok(!covers(["public/", "!p*"], "public"), "(control) a \"!\" line with a glob is refused");
ok(!covers(["public/", "!public/x.js"], "public"), "(control) a \"!\" line with a slash is refused");
ok(covers(["public/", "!.env.example"], "public"), "(control) the root's line beside a literal \"!\" name covers it");

ok(Array.isArray(SITE_GENERATED_ROOTS) && SITE_GENERATED_ROOTS.length > 0, "core's SITE_GENERATED_ROOTS is a non-empty list");
const lines = readFileSync(join(here, ".gitignore"), "utf8").split("\n");
for (const r of SITE_GENERATED_ROOTS ?? []) {
  ok(typeof r === "string" && /^[A-Za-z0-9._-]+$/.test(r) && r !== "." && r !== "../..", `${JSON.stringify(r)} is one directory name`);
  ok(covers(lines, r), `web/cloud/site/.gitignore has the line ${JSON.stringify(`${r}/`)}, and no "!" line that could un-ignore it`);
}

if (failures) {
  console.log(`FAIL: ${failures} of ${count} checks`);
  process.exit(1);
}
console.log(`ok: web/cloud/site/.gitignore ignores core's generated roots (${SITE_GENERATED_ROOTS.join(", ")}), ${count} checks`);
