// The build id: a hash of the compiler and runtime (src/**/*.ts), the
// Python library (lib/**/*.py) and the packages' registry (which pins each
// package's files: packages/registry.json, scripts/packages.mjs).  scripts/build-cli.mjs stamps it into the
// bundle (build/cli/lib.gen.js); web/build.ts checks that bundle is the
// current sources' before building the page (a stale bundle would pair the
// current worker with older precompiled library code).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
// (a path relative to a folder, with "/" on every system: the embedded library's keys, the build id's input)
const rel = (from, to) => relative(from, to).split(sep).join("/");

/** The library's files, by path relative to lib/ (no __pycache__). */
export function libFiles(root) {
  const lib = {};
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) {
        if (f !== "__pycache__") walk(p);
      } else if (f.endsWith(".py")) lib[rel(join(root, "lib"), p)] = readFileSync(p, "utf8");
    }
  };
  walk(join(root, "lib"));
  if (lib["_matlab_fn/__init__.py"] !== undefined) lib["_matlab_fn/_table.py"] = matlabTable(lib);
  return lib;
}

/** The MATLAB functions a file of lib/_matlab_fn/ defines: the names of its bi and bs lines (names_in there). */
export function matlabNames(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const m = /^@b[is]\(((?:\s*"[^"]*"\s*,?)*)/.exec(line);
    if (m) for (const [, n] of m[1].matchAll(/"([^"]*)"/g)) out.push(n);
  }
  return out;
}

/** _matlab_fn/_table.py, which only a build has (a source tree reads the files, lib/_matlab_fn/__init__.py): never
 * committed, so that two changes with new functions have no file in common. */
function matlabTable(lib) {
  const lines = [];
  for (const k of Object.keys(lib).sort()) {
    const area = /^_matlab_fn\/([^_/][^/]*)\.py$/.exec(k)?.[1];
    if (area !== undefined) lines.push(`    ${JSON.stringify(area)}: (${matlabNames(lib[k]).map((n) => JSON.stringify(n) + ",").join(" ")}),\n`);
  }
  return `"""The functions of each file of _matlab_fn (made by scripts/build-id.mjs)."""\nTABLE = {\n${lines.join("")}}\n`;
}

export function buildId(root, lib = libFiles(root)) {
  const hash = createHash("sha256");
  const walkSrc = (dir) => {
    for (const f of readdirSync(dir).sort()) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walkSrc(p);
      else if (f.endsWith(".ts")) hash.update(rel(root, p) + "\0" + readFileSync(p, "utf8") + "\0");
    }
  };
  walkSrc(join(root, "src"));
  for (const k of Object.keys(lib).sort()) hash.update(k + "\0" + lib[k] + "\0");
  const registry = join(root, "packages", "registry.json");
  if (existsSync(registry)) hash.update("packages/registry.json\0" + readFileSync(registry, "utf8") + "\0");
  return hash.digest("hex").slice(0, 16);
}
