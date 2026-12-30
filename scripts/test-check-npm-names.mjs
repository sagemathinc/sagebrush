#!/usr/bin/env node
// ci: inline (ci.yml)
// scripts/check-npm-names.mjs on made-up trees: what it refuses, and what it leaves alone.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findings } from "./check-npm-names.mjs";

// (written apart, so that this file passes the check itself)
const S = "@sage" + "brush", OURS = "@sagemathinc/sagebrush-native-linux-x64-gnu";
let n = 0;
const refused = (file, text, line = 1) => { assert.deepEqual(findings(file, text).map((f) => f[0]), [line], `${file}: ${text}`); n++; };
const fine = (file, text) => { assert.deepEqual(findings(file, text), [], `${file}: ${text}`); n++; };

for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides", "resolutions"])
  refused("packages/x/package.json", JSON.stringify({ name: "x", [field]: { [`${S}/pandas`]: "0.1.0" } }));
refused("package.json", JSON.stringify({ dependencies: { pandas: `npm:${S}/pandas@0.1.0` } }));
refused("package.json", `{\n "bundledDependencies": [\n  "${S}/bash"\n ]\n}`, 3);
refused("app/pnpm-lock.yaml", `packages:\n  '${S}/bash@0.1.0':\n    resolution: {}`, 2);
refused("package-lock.json", `{"packages":{"node_modules/${S}/bash":{}}}`);
refused("bun.lock", `"${S}/bash": ["${S}/bash@0.1.0"]`);
refused("yarn.lock", `"${S}/bash@^0.1.0":`);
refused("pnpm-workspace.yaml", `onlyBuiltDependencies: ["${S}/bash"]`);
for (const cmd of ["npm install", "npm i -g", "npm --silent install --save-dev", "npx", "npx -y", "npm exec --", "pnpm add", "pnpm dlx", "yarn add", "bun add", "bunx", "bun x", "deno add", "npm view", "npm.cmd install"]) {
  refused("docs/a.md", `Run \`${cmd} ${S}/pandas\` first.`);
  refused("a.sh", `${cmd} left-pad ${S}/pandas@0.1.0`);
}
refused("a.sh", `echo x\nnpm install \\\n  left-pad \\\n  ${S}/pandas\n`, 2);
refused("a.mjs", `spawnSync("npm", ["install", "--no-save", "${S}/pandas"]);`);
refused("a.mjs", `spawnSync("npx", ["-y", '${S}/pandas']);`);
refused("a.ts", `import x from "npm:${S}/pandas";`);
for (const at of ["https://registry.npmjs.org/", "https://cdn.jsdelivr.net/npm/", "https://unpkg.com/", "https://esm.sh/", "https://www.npmjs.com/package/"]) refused("a.html", `<a href="${at}${S}/pandas">`);
refused("a.ts", `fetch("https://registry.npmjs.org/${S}%2fpandas")`);
refused("a.ts", `fetch("https://registry.npmjs.org/%40${S.slice(1)}%2Fpandas")`);

fine("optional/pandas/sagebrush.json", `{ "name": "${S}/pandas" }`);
fine("src/compile.ts", `["pandas", "${S}/pandas"],`);
fine("optional/pandas/README.md", `# ${S}/pandas\n\nLoad it with \`--pkgset\`; \`npm install sagebrush\` brings the program.`);
fine("a.sh", `bun scripts/optional-packages.mjs build ${S}/pandas`);
fine("a.sh", `npm install sagebrush ${OURS}`);
fine("packages/sagebrush/package.json", JSON.stringify({ name: "sagebrush", optionalDependencies: { [OURS]: "0.11.0" } }));

// the whole of it: tracked files only, its exit status, and this repository
const t = mkdtempSync(join(tmpdir(), "sb-npm-names-"));
const run = (root) => spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "check-npm-names.mjs"), ...(root ? [root] : [])], { encoding: "utf8" });
execFileSync("git", ["-C", t, "init", "-q"]);
mkdirSync(join(t, "docs"));
writeFileSync(join(t, "docs", "a.md"), `text\nnpm install ${S}/pandas\n`);
assert.equal(run(t).status, 0, "not tracked"); n++;
execFileSync("git", ["-C", t, "add", "docs/a.md"]);
const r = run(t);
assert.equal(r.status, 1); assert.match(r.stderr, /^docs\/a\.md:2: npm install /); n += 2;
rmSync(t, { recursive: true });
const own = run();
assert.equal(own.status, 0, own.stderr); n++;
console.log(`npm names: ${n} checks pass`);
