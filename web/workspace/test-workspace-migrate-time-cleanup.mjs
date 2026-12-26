// ci: web-runner order=461 runner=bun
// test-workspace-migrate-time.mjs when its page bundle doesn't build (#4088): it exits 1 with bun's own error and
// leaves no sb-ws-time-site-* directory behind.  A copy of the suite runs in a scratch tree whose workspace/index.ts
// can't be bundled (an unresolved import, as with patchflow absent, where Bun.build throws; and a syntax error),
// with TMPDIR a private empty directory, which must be empty again afterwards.  The scratch tree's path has a space
// in it (the suite once passed such a path to Bun.build %20-encoded, so it failed to open the directory).  No Chrome:
// it exits before one starts.
//   bun web/workspace/test-workspace-migrate-time-cleanup.mjs
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const cases = [
  ["an unresolved import", `import "sb-no-such-package-4088";\nexport const x = 1;\n`, /Could not resolve: "sb-no-such-package-4088"/],
  ["a syntax error", `export const x = ;\n`, /Unexpected ;/],
];
const fails = [];
const root = mkdtempSync(join(tmpdir(), "sb-ws-time cleanup-"));
try {
  for (const [name, entry, expect] of cases) {
    const tree = mkdtempSync(join(root, "tree-")), tmp = mkdtempSync(join(root, "tmp-"));
    mkdirSync(join(tree, "workspace"));
    copyFileSync(join(here, "test-workspace-migrate-time.mjs"), join(tree, "workspace", "test.mjs"));
    writeFileSync(join(tree, "workspace", "index.ts"), entry);
    copyFileSync(join(here, "../test-deadline.mjs"), join(tree, "test-deadline.mjs"));
    writeFileSync(join(tree, "test-port.mjs"), `export const devtoolsPort = async () => { throw new Error("not reached"); };\n`);
    const r = spawnSync(process.execPath, [join(tree, "workspace", "test.mjs")], { env: { ...process.env, TMPDIR: tmp, CHROME: "/nonexistent-chrome-4088" }, encoding: "utf8", timeout: 60_000 });
    const out = (r.stdout ?? "") + (r.stderr ?? ""), left = readdirSync(tmp);
    const bad = [];
    if (r.status !== 1) bad.push(`exit ${r.status} (signal ${r.signal}), not 1`);
    if (!expect.test(out)) bad.push(`no ${expect} in its output: ${JSON.stringify(out.slice(-400))}`);
    if (left.length) bad.push(`left behind in TMPDIR: ${left.join(", ")}`);
    console.log((bad.length ? "FAIL " : "ok   ") + `${name}: ${bad.length ? bad.join("; ") : "exit 1, the error printed, TMPDIR empty"}`);
    fails.push(...bad.map((b) => `${name}: ${b}`));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
if (fails.length) {
  console.error("FAIL: " + fails.join("; "));
  process.exit(1);
}
console.log("ok: a page bundle that doesn't build leaves no temporary directory");
