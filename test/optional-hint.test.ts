import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { optionalPackageHint } from "../src/compile";

// An import of an optional package's module that no loader found (#3719): after the traceback, the CLI names the
// package and how to load it (--pkgset, SAGEBRUSH_PKGSET); a user's own module of the name still wins.  The
// notebook's words are test/magics.test.ts's.
const DIST = __dirname + "/..";
const ROOT = join(__dirname, "..", "..");
const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");
const canon = (v: any): string =>
  Array.isArray(v) ? "[" + v.map(canon).join(",") + "]" : v !== null && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}" : JSON.stringify(v);
const cli = (args: string[], env: Record<string, string> = {}, cwd?: string) =>
  spawnSync(process.execPath, [join(DIST, "src", "cli.js"), ...args], { encoding: "utf8", cwd, env: { ...process.env, SAGEBRUSH_NO_COMPILE_CACHE: "1", SAGEBRUSH_PKGSET: "", ...env } });
const HOW = "run with a package set that includes it (--pkgset ID|FILE, or SAGEBRUSH_PKGSET)";

// a one-package set on disk, its package `name` providing module `name` (as test/pkgcache.test.ts makes it)
function setOnDisk(name: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-hint-set-"));
  mkdirSync(join(dir, "pkg"));
  mkdirSync(join(dir, "pkgset"));
  const files = { [`py/${name}.py`]: "MSG = 'from the set'\n" };
  const id = `@sagebrush/${name}@0.1.0`;
  const chunk = Buffer.from(canon({ format: "sagebrush-pkg-chunk", v: 1, kind: "src", package: id, files }));
  const h = sha(chunk);
  writeFileSync(join(dir, "pkg", h + ".json"), chunk);
  const ix = { format: "sagebrush-pkgset", v: 1, core_api: 1, packages: { [id]: { dir: name, root: "py", files: { [`py/${name}.py`]: sha(files[`py/${name}.py`]) }, modules: [name], requires: [], core_req: { api: 1, level: 1 }, src: { sha256: h, size: chunk.length }, pre: {}, cost: {} } } };
  const index = Buffer.from(canon(ix));
  const S = sha(index);
  writeFileSync(join(dir, "pkgset", S + ".json"), index);
  return { dir, S, file: join(dir, "pkgset", S + ".json") };
}

test("optional-package hint: every optional package's top-level modules have one, naming the package", () => {
  for (const d of readdirSync(join(ROOT, "optional"))) {
    let m: any;
    try {
      m = JSON.parse(readFileSync(join(ROOT, "optional", d, "sagebrush.json"), "utf8"));
    } catch {
      continue;
    }
    // (the coordinator/hello is the example package: `import hello` gets no hint)
    if (m.name === "@sagebrush/hello") continue;
    for (const mod of m.python?.modules ?? []) {
      if (mod.includes(".")) continue;
      const hint = optionalPackageHint(mod, "HOW");
      assert.equal(hint, `'${mod}' is in Sagebrush's optional package ${m.name}, and no package set is loaded: HOW.\n`, d);
    }
  }
  // a module no optional package has, a submodule, and a name that isn't a str: none
  for (const n of ["hello", "nosuch", "sklearn.linear_model", "pandas.core", "", null, undefined, 3]) assert.equal(optionalPackageHint(n, "HOW"), null, String(n));
});

test("CLI: importing sklearn or pandas with no package set names the package and --pkgset, after the traceback", () => {
  for (const [code, mod, pkg] of [
    ["import sklearn", "sklearn", "@sagebrush/sklearn"],
    ["import pandas as pd", "pandas", "@sagebrush/pandas"],
    ["from sklearn.linear_model import LinearRegression", "sklearn", "@sagebrush/sklearn"],
    ["from PIL import Image", "PIL", "@sagebrush/pil"],
  ]) {
    const r = cli(["-c", code]);
    assert.equal(r.status, 1, code);
    assert.match(r.stderr, /^Traceback \(most recent call last\):\n/, code);
    assert.ok(r.stderr.endsWith(`ModuleNotFoundError: No module named '${mod}'\n'${mod}' is in Sagebrush's optional package ${pkg}, and no package set is loaded: ${HOW}.\n`), code + ": " + r.stderr);
  }
  // the exception itself is CPython's: caught, there is no hint
  const caught = cli(["-c", "try:\n    import sklearn\nexcept ImportError as e:\n    print(e, e.name)"]);
  assert.deepEqual([caught.status, caught.stdout, caught.stderr], [0, "No module named 'sklearn' sklearn\n", ""]);
  // a module no optional package has: no hint
  const other = cli(["-c", "import nosuch_module_3719"]);
  assert.ok(other.stderr.endsWith("ModuleNotFoundError: No module named 'nosuch_module_3719'\n"), other.stderr);
});

test("CLI: a user's own sklearn.py still wins, and its missing submodule has no hint", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-hint-own-"));
  try {
    writeFileSync(join(dir, "sklearn.py"), "print('mine')\n");
    writeFileSync(join(dir, "main.py"), "import sklearn\n");
    const r = cli([join(dir, "main.py")], {}, dir);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "mine\n", ""]);
    writeFileSync(join(dir, "main.py"), "import sklearn.linear_model\n");
    const sub = cli([join(dir, "main.py")], {}, dir);
    assert.equal(sub.status, 1);
    assert.match(sub.stderr, /ModuleNotFoundError: No module named 'sklearn\.linear_model'; 'sklearn' is not a package\n$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI: with a package set that lacks the module, the hint says so; one that has it imports it", () => {
  const greet = setOnDisk("greet");
  const sk = setOnDisk("sklearn");
  try {
    for (const [args, env] of [[["--pkgset", greet.file], {}], [[], { SAGEBRUSH_PKGSET: greet.file }]] as [string[], Record<string, string>][]) {
      const r = cli([...args, "-c", "import sklearn"], env);
      assert.equal(r.status, 1);
      assert.ok(r.stderr.endsWith(`ModuleNotFoundError: No module named 'sklearn'\n'sklearn' is in Sagebrush's optional package @sagebrush/sklearn, and the package set in use (${greet.S.slice(0, 12)}) does not include it: ${HOW}.\n`), r.stderr);
    }
    const ok = cli(["--pkgset", sk.file, "-c", "import sklearn; print(sklearn.MSG)"]);
    assert.deepEqual([ok.status, ok.stdout, ok.stderr], [0, "from the set\n", ""]);
  } finally {
    rmSync(greet.dir, { recursive: true, force: true });
    rmSync(sk.dir, { recursive: true, force: true });
  }
});
