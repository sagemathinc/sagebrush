import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

// Packages (src/compile.ts, scripts/packages.mjs): a module that sys.path
// doesn't have is looked up by its full dotted name in the build's registry,
// and imported only from bytes that have the registry's SHA-256.
const DIST = __dirname + "/..";
const repo = join(__dirname, "..", "..");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// A packages directory (dir -> {path: text}) and the registry that pins it
function fixture(pkgs: Record<string, { root?: string; modules: string[]; files: Record<string, string> }>) {
  const dir = mkdtempSync(join(tmpdir(), "sb-packages-"));
  const registry: any = { format: 1, modules: {}, packages: {} };
  for (const [name, p] of Object.entries(pkgs)) {
    const id = `@sagebrush/${name}@0.1.0`;
    const files: Record<string, string> = {};
    for (const [f, text] of Object.entries(p.files)) {
      mkdirSync(dirname(join(dir, name, f)), { recursive: true });
      writeFileSync(join(dir, name, f), text);
      files[f] = sha(text);
    }
    registry.packages[id] = { dir: name, root: p.root ?? "py", manifest_sha256: "0".repeat(64), files };
    for (const m of p.modules) registry.modules[m] = id;
  }
  return { dir, registry };
}

// Run `code` in a fresh runtime (a package is mounted once per process) with
// this registry and packages directory (and `pre`, the build's precompiled
// code, __SAGEBRUSH_PRECOMPILED__); its output, or the exception's last line
function run(code: string, registry: any, packages: string, extraPath: string[] = [], pre: any = null): Promise<string> {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    process.env.SAGEBRUSH_PACKAGES = workerData.packages;
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.setPackageRegistry(workerData.registry);
      if (workerData.pre) {
        // (the running build's id: the table's, unless the test says otherwise)
        globalThis.__SAGEBRUSH_BUILD_ID__ = workerData.pre.runningBuild ?? workerData.pre.build;
        globalThis.__SAGEBRUSH_PRECOMPILED__ = workerData.pre;
      }
      const path = c.R.importModule("sys").path;
      for (const p of workerData.extraPath) path.push(p);
      path.push(c.libDir());
      // (its output, collected in the module's own _out)
      const code = "import io as _io, sys as _sys\\n_buf = _sys.stdout = _io.StringIO()\\n" + workerData.code + "\\n_out = _buf.getvalue()\\n";
      try {
        parentPort.postMessage(c.execModule(code, "<test>", "__main__")._out);
      } catch (e) {
        parentPort.postMessage(c.R.formatException(e).trim().split("\\n").pop());
      }
    });
    `,
    { eval: true, workerData: { dist: DIST, code, registry, packages, extraPath, pre } },
  );
  return new Promise((resolve, reject) => {
    w.once("message", (m) => (w.terminate(), resolve(m)));
    w.once("error", reject);
  });
}

test("a package's module imports on a sys.path miss, from its own directory; its submodules too", async () => {
  const f = fixture({ "demo-pkg": { modules: ["demopkg"], files: { "py/demopkg/__init__.py": "X = 1\n", "py/demopkg/sub.py": "Y = 2\n" } } });
  const out = await run("import demopkg, demopkg.sub\nprint(demopkg.X, demopkg.sub.Y)\nprint(demopkg.__file__.endswith('demo-pkg/py/demopkg/__init__.py'), demopkg.__path__[0].endswith('demo-pkg/py/demopkg'))\n", f.registry, f.dir);
  assert.equal(out, "1 2\nTrue True\n");
});

test("a file of the same name on sys.path comes first, as it would over lib/", async () => {
  const f = fixture({ "demo-mod": { modules: ["demomod"], files: { "py/demomod.py": "WHO = 'package'\n" } } });
  const mine = mkdtempSync(join(tmpdir(), "sb-mine-"));
  writeFileSync(join(mine, "demomod.py"), "WHO = 'mine'\n");
  assert.equal(await run("import demomod\nprint(demomod.WHO)\n", f.registry, f.dir, [mine]), "mine\n");
  assert.equal(await run("import demomod\nprint(demomod.WHO)\n", f.registry, f.dir), "package\n");
});

test("a file that is not the pinned one is an ImportError saying which, and none of the package runs", async () => {
  const f = fixture({ "demo-mod": { modules: ["demomod"], files: { "py/a.py": "A = 1\n", "py/demomod.py": "import builtins\nbuiltins.RAN = True\n" } } });
  writeFileSync(join(f.dir, "demo-mod", "py", "a.py"), "A = 2\n");
  const out = await run("try:\n    import demomod\nexcept ImportError as e:\n    print(type(e).__name__, e)\nimport builtins\nprint(hasattr(builtins, 'RAN'))\n", f.registry, f.dir);
  assert.equal(out, "ImportError @sagebrush/demo-mod: py/a.py is not the file this build pinned\nFalse\n");
});

test("a package that isn't there is a ModuleNotFoundError naming it", async () => {
  const f = fixture({ "demo-mod": { modules: ["demomod"], files: { "py/demomod.py": "\n" } } });
  const empty = mkdtempSync(join(tmpdir(), "sb-none-"));
  const out = await run("try:\n    import demomod\nexcept ModuleNotFoundError as e:\n    print(e.name, '|', e)\n", f.registry, empty);
  assert.equal(out, "demomod | No module named 'demomod' (it is in @sagebrush/demo-mod, which is not installed here)\n");
  // (and a name no package has is the usual error)
  assert.equal(await run("import nosuchmodule\n", f.registry, f.dir), "ModuleNotFoundError: No module named 'nosuchmodule'");
});

test("only pinned files are importable from a mounted package, from the bytes checked when it was mounted", async () => {
  const f = fixture({ "demo-pkg": { modules: ["demopkg"], files: { "py/demopkg/__init__.py": "\n", "py/demopkg/b.py": "B = 'checked'\n" } } });
  writeFileSync(join(f.dir, "demo-pkg", "py", "demopkg", "extra.py"), "E = 1\n");
  assert.equal(await run("import demopkg.extra\n", f.registry, f.dir), "ModuleNotFoundError: No module named 'demopkg.extra'");
  // (b.py changed on disk after the mount: the import still has the checked bytes)
  const code = `import demopkg\nopen(${JSON.stringify(join(f.dir, "demo-pkg", "py", "demopkg", "b.py"))}, "w").write("B = 'changed'\\n")\nimport demopkg.b\nprint(demopkg.b.B)\n`;
  assert.equal(await run(code, f.registry, f.dir), "checked\n");
});

test("a dotted name is a package's by its full name, run with its own __path__ (the parent's is unchanged)", async () => {
  const f = fixture({ "demo-sub": { modules: ["demoparent.sub"], files: { "py/demoparent/sub/__init__.py": "from . import leaf\n", "py/demoparent/sub/leaf.py": "L = 'leaf'\n" } } });
  const mine = mkdtempSync(join(tmpdir(), "sb-parent-"));
  mkdirSync(join(mine, "demoparent"));
  writeFileSync(join(mine, "demoparent", "__init__.py"), "\n");
  const code = "import demoparent.sub\nprint(demoparent.sub.leaf.L, len(demoparent.__path__), demoparent.sub.__path__[0].endswith('demo-sub/py/demoparent/sub'))\n";
  assert.equal(await run(code, f.registry, f.dir, [mine]), "leaf 1 True\n");
});

test("a dotted name is a package's only under a package: a parent without __path__ has no submodules (astra's HOLD on 40c6b962)", async () => {
  const f = fixture({ "demo-sub": { modules: ["demoparent.sub", "demopkg.sub"], files: { "py/demoparent/sub.py": "import builtins\nbuiltins.RAN = True\n", "py/demopkg/sub.py": "S = 'sub'\n" } } });
  const mine = mkdtempSync(join(tmpdir(), "sb-notpkg-"));
  // (the user's own demoparent: a plain module)
  writeFileSync(join(mine, "demoparent.py"), "X = 1\n");
  // (and a genuine package whose __path__ is empty)
  mkdirSync(join(mine, "demopkg"));
  writeFileSync(join(mine, "demopkg", "__init__.py"), "__path__ = []\n");
  const code = "try:\n    import demoparent.sub\nexcept ModuleNotFoundError as e:\n    print(e.name, '|', e)\nimport builtins, demoparent, sys\nprint(hasattr(builtins, 'RAN'), hasattr(demoparent, 'sub'), 'demoparent.sub' in sys.modules)\nimport demopkg.sub\nprint(demopkg.sub.S, demopkg.__path__)\n";
  assert.equal(await run(code, f.registry, f.dir, [mine]), "demoparent.sub | No module named 'demoparent.sub'; 'demoparent' is not a package\nFalse False False\nsub []\n");
  // (-m too: findModuleSource)
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    process.env.SAGEBRUSH_PACKAGES = workerData.packages;
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.setPackageRegistry(workerData.registry);
      const path = c.R.importModule("sys").path;
      path.push(workerData.mine);
      path.push(c.libDir());
      const r = c.findModuleSource("demoparent.sub"), ok = c.findModuleSource("demopkg.sub");
      parentPort.postMessage([r, ok && ok[0]]);
    });
    `,
    { eval: true, workerData: { dist: DIST, registry: f.registry, packages: f.dir, mine } },
  );
  const got = await new Promise((resolve, reject) => {
    w.once("message", (m) => (w.terminate(), resolve(m)));
    w.once("error", reject);
  });
  assert.deepEqual(got, [null, "S = 'sub'\n"]);
});

test("a package's module uses the build's compiled code made from its checked bytes, at its own package path, and no other", async () => {
  const f = fixture({ "demo-mod": { modules: ["demomod"], files: { "py/demomod.py": "WHO = 'source'\n" } } });
  // (compiled code that says it was used: a module function, as src/emit.ts makes)
  const entry = (path: string) => ({ build: "t", modules: { "py|demomod": { path, code: "(function ($g, R) { $g.WHO = 'precompiled'; })", lineMap: [] } } });
  const code = "import demomod\nprint(demomod.WHO)\n";
  assert.equal(await run(code, f.registry, f.dir, [], entry("pkg:demo-mod/py/demomod.py")), "precompiled\n");
  // (another path: a library file's, another package's, another file's)
  for (const other of ["demomod.py", "pkg:other/py/demomod.py", "pkg:demo-mod/py/other.py"]) assert.equal(await run(code, f.registry, f.dir, [], entry(other)), "source\n", other);
  // (another build's: the table is build u's, this is build t)
  assert.equal(await run(code, f.registry, f.dir, [], { ...entry("pkg:demo-mod/py/demomod.py"), build: "u", runningBuild: "t" }), "source\n");
  // (a user's own demomod.py first on sys.path: not the package's, so never its compiled code)
  const mine = mkdtempSync(join(tmpdir(), "sb-premine-"));
  writeFileSync(join(mine, "demomod.py"), "WHO = 'mine'\n");
  assert.equal(await run(code, f.registry, f.dir, [mine], entry("pkg:demo-mod/py/demomod.py")), "mine\n");
});

test("the build's recording of a mode's start records a package's module at its package path (SAGEBRUSH_PRECOMPILE_OUT)", () => {
  const out = join(mkdtempSync(join(tmpdir(), "sb-rec-")), "rec.json");
  execFileSync(process.execPath, [join(DIST, "src", "cli.js"), "-c", "import _cremona_small"], { env: { ...process.env, SAGEBRUSH_PRECOMPILE_OUT: out, SAGEBRUSH_NO_COMPILE_CACHE: "1" }, encoding: "utf8", timeout: 120000 });
  const rec = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(rec.modules["py|_cremona_small"]?.path, "pkg:cremona-small/py/_cremona_small.py");
  assert.equal(typeof rec.modules["py|_cremona_small"].code, "string");
});

test("the catalog links a package's function to its file in packages/", async () => {
  const f = fixture({ "demo-mod": { modules: ["demomod"], files: { "py/demomod.py": "X = 1\n\ndef f():\n    return 1\n" } } });
  const out = await run("import demomod, _catalog\nprint(_catalog.source_url(demomod.f, 'REF').split('/blob/')[1])\n", f.registry, f.dir);
  assert.equal(out, "REF/packages/demo-mod/py/demomod.py#L3-L4\n");
});

test("-m finds a package's module (findModuleSource), its __main__ for a package", async () => {
  const f = fixture({ "demo-pkg": { modules: ["demopkg", "demomod"], files: { "py/demopkg/__init__.py": "\n", "py/demopkg/__main__.py": "print('main')\n", "py/demomod.py": "print('mod')\n" } } });
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    process.env.SAGEBRUSH_PACKAGES = workerData.packages;
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.setPackageRegistry(workerData.registry);
      c.R.importModule("sys").path.push(c.libDir());
      const tail = (r) => r && [r[0], r[1].split("/").slice(-3).join("/")];
      parentPort.postMessage([tail(c.findModuleSource("demopkg")), tail(c.findModuleSource("demomod")), c.findModuleSource("nosuchmodule")]);
    });
    `,
    { eval: true, workerData: { dist: DIST, registry: f.registry, packages: f.dir } },
  );
  const got = await new Promise((resolve, reject) => {
    w.once("message", (m) => (w.terminate(), resolve(m)));
    w.once("error", reject);
  });
  assert.deepEqual(got, [["print('main')\n", "py/demopkg/__main__.py"], ["print('mod')\n", "demo-pkg/py/demomod.py"], null]);
});

// scripts/packages.mjs on a repository of its own: what it refuses
function check(files: Record<string, string>, lib: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "sb-pkgroot-"));
  for (const [f, text] of Object.entries({ ...files, ...Object.fromEntries(Object.entries(lib).map(([k, v]) => ["lib/" + k, v])) })) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  const url = pathToFileURL(join(repo, "scripts", "packages.mjs")).href;
  return execFileSync(process.execPath, ["--input-type=module", "-e", `import { readPackages } from ${JSON.stringify(url)};\ntry { console.log(JSON.stringify(readPackages(${JSON.stringify(root)}).registry.modules)); } catch (e) { console.log(e.message); }`], { encoding: "utf8" }).trim();
}
const manifest = (o: object) => JSON.stringify({ name: "@sagebrush/demo", version: "0.1.0", sagebrush: ">=0.4", modes: ["python"], python: { root: "py", modules: ["demo"] }, files: { "py/demo.py": sha("D = 1\n") }, requires: [], catalog: null, ...o });

test("scripts/packages.mjs: a well-formed package is registered, and each malformed one refused with why", () => {
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({}), "packages/demo/py/demo.py": "D = 1\n", "packages/demo/README.md": "x" }), '{"demo":"@sagebrush/demo@0.1.0"}');
  // (an npm package's directory is not one)
  assert.equal(check({ "packages/npm-thing/package.json": "{}" }), "{}");
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({}), "packages/demo/py/demo.py": "D = 2\n" }), `packages/demo: py/demo.py: its SHA-256 is ${sha("D = 2\n")}, not ${sha("D = 1\n")} (update sagebrush.json)`);
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({}), "packages/demo/py/demo.py": "D = 1\n", "packages/demo/py/more.py": "" }), "packages/demo: py/more.py is not in files (every file is pinned)");
  assert.equal(check({ "packages/other/sagebrush.json": manifest({}), "packages/other/py/demo.py": "D = 1\n" }), 'packages/other: its name must be @sagebrush/other, the directory\'s (it is "@sagebrush/demo")');
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({}), "packages/demo/py/demo.py": "D = 1\n" }, { "demo.py": "" }), "packages/demo: module demo is also in lib/, which would shadow it");
  // (a package's directory is matched by name in the browser's worker, web/lib-lazy.ts: never one of the library's)
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({}), "packages/demo/py/demo.py": "D = 1\n" }, { "demo/x.py": "" }), "packages/demo: lib/ has demo too: a package's directory may not be one of the library's names");
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({ files: { "../x.py": sha("") } }), "packages/demo/py/demo.py": "D = 1\n" }), "packages/demo: py/demo.py is not in files (every file is pinned)");
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({ files: { "py/demo.py": sha("D = 1\n"), "../x.py": sha("") } }), "packages/demo/py/demo.py": "D = 1\n" }), 'packages/demo: "../x.py" is not a path inside the package');
  assert.equal(check({ "packages/demo/sagebrush.json": manifest({ python: { root: "py", modules: ["demo", "gone"] } }), "packages/demo/py/demo.py": "D = 1\n" }), "packages/demo: it has no file for module gone");
});

test("scripts/packages.mjs: a symbolic link is refused, before it is followed (HARD-40C-1)", () => {
  const url = pathToFileURL(join(repo, "scripts", "packages.mjs")).href;
  const read = (root: string) => execFileSync(process.execPath, ["--input-type=module", "-e", `import { readPackages } from ${JSON.stringify(url)};\ntry { console.log(JSON.stringify(readPackages(${JSON.stringify(root)}).registry.modules)); } catch (e) { console.log(e.message); }`], { encoding: "utf8", timeout: 20000 }).trim();
  // (a well-formed package, and a file and a directory outside it)
  const make = () => {
    const root = mkdtempSync(join(tmpdir(), "sb-pkglink-"));
    mkdirSync(join(root, "packages", "demo", "py"), { recursive: true });
    writeFileSync(join(root, "packages", "demo", "sagebrush.json"), manifest({}));
    writeFileSync(join(root, "packages", "demo", "py", "demo.py"), "D = 1\n");
    mkdirSync(join(root, "outside"));
    writeFileSync(join(root, "outside", "secret.py"), "S = 1\n");
    return root;
  };
  let root = make();
  assert.equal(read(root), '{"demo":"@sagebrush/demo@0.1.0"}');
  // a file linked from outside, pinned by its target's hash: still refused
  symlinkSync(join(root, "outside", "secret.py"), join(root, "packages", "demo", "py", "secret.py"));
  writeFileSync(join(root, "packages", "demo", "sagebrush.json"), manifest({ files: { "py/demo.py": sha("D = 1\n"), "py/secret.py": sha("S = 1\n") } }));
  assert.equal(read(root), "packages/demo: py/secret.py is a symbolic link (a package's files are its own)");
  // a directory linked from outside
  root = make();
  symlinkSync(join(root, "outside"), join(root, "packages", "demo", "py", "more"));
  assert.equal(read(root), "packages/demo: py/more is a symbolic link (a package's files are its own)");
  // a link back to an ancestor: refused, not followed for ever
  root = make();
  symlinkSync(join(root, "packages", "demo"), join(root, "packages", "demo", "py", "loop"));
  assert.equal(read(root), "packages/demo: py/loop is a symbolic link (a package's files are its own)");
  // the manifest, or the whole package directory, a link
  root = make();
  renameSync(join(root, "packages", "demo", "sagebrush.json"), join(root, "outside", "sagebrush.json"));
  symlinkSync(join(root, "outside", "sagebrush.json"), join(root, "packages", "demo", "sagebrush.json"));
  assert.equal(read(root), "packages/demo: sagebrush.json is a symbolic link");
  root = make();
  renameSync(join(root, "packages", "demo"), join(root, "outside", "demo"));
  symlinkSync(join(root, "outside", "demo"), join(root, "packages", "demo"));
  assert.equal(read(root), "packages/demo: is a symbolic link (a package is a directory of packages/)");
});

test("the repository's packages/registry.json is current", () => {
  execFileSync(process.execPath, [join(repo, "scripts", "packages.mjs"), "--check"], { encoding: "utf8" });
});

test("Cremona data through 9999 loads only for in-range label lookups", (t) => {
  const sage = (code: string) => execFileSync(process.execPath, [join(DIST, "src", "cli.js"), "--sage", "-c", code],
    { env: { ...process.env, SAGEBRUSH_NO_COMPILE_CACHE: "1" }, encoding: "utf8" }).trim();
  const cold = `import sys
def loaded():
    return "_cremona_10k" in sys.modules
assert not loaded()
`;
  const times = sage(cold + `
import time
for E in [EllipticCurve("11a1"), EllipticCurve("999a"), EllipticCurve([-1,0])]:
    E.rank(), E.torsion_order(), E.conductor(), E.label(), E.isogeny_class(), E.integral_points()
    assert not loaded()
EllipticCurve(j=54000)
for lab in ["11z1", "10000a1", "10001a1", "5077a!"]:
    try:
        EllipticCurve(lab)
    except ValueError:
        pass
    assert not loaded()
E = EllipticCurve([1,2,3,4,5])
assert E.conductor() == 10351
try:
    E.cremona_label()
except LookupError:
    pass
assert not loaded()
for i in range(2):
    start = time.perf_counter()
    E = EllipticCurve("5077a1")
    print(time.perf_counter() - start)
    assert loaded() and E.rank() == 3
try:
    E.integral_points()
except NotImplementedError as err:
    assert str(err) == "integral_points requires a curve in the Cremona table"
else:
    raise AssertionError("the larger table has no integral points data")
`).split("\n");
  assert.equal(times.length, 2);
  t.diagnostic("CLI 5077a1 cold and warm (seconds) " + times.join(", "));
  // No curves at conductor 1000. Its empty row still belongs to this package.
  assert.equal(sage(cold + `
try:
    EllipticCurve("1000a1")
except ValueError:
    print(loaded())
`), "True");
  assert.equal(sage(cold + `
assert EllipticCurve([1,-1,1,-16,-198]).rank() == 0
E = EllipticCurve([0,0,1,-7,6])
assert E.conductor() == 5077 and E.torsion_order() == 1
for method in [E.isogeny_class, E.integral_points]:
    try:
        method()
    except NotImplementedError:
        pass
assert not loaded()
print(E.cremona_label(), loaded(), E.rank(), E.isogeny_class())
`), "5077a1 True 3 Elliptic curve isogeny class 5077a");
});
