import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The per-user cache of compiled library modules (src/compile.ts compileCached). It is on in a bundled build, which has
// a build id: here the unbundled CLI is given one by a preloaded file.
test("a damaged or cut file of the compiled-module cache is made again, never run", () => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    const id = join(dir, "id.cjs"), home = join(dir, "cache");
    mkdirSync(home);
    writeFileSync(id, `globalThis.__SAGEBRUSH_BUILD_ID__ = "test";\n`);
    const program = "import json, decimal, fractions; print(json.dumps([1, 2]), decimal.Decimal(1) / 3, fractions.Fraction(1, 3))";
    const run = () => {
      const r = spawnSync(process.execPath, ["-r", id, join(__dirname, "../src/cli.js"), "-c", program], { encoding: "utf8", env: { ...process.env, XDG_CACHE_HOME: home, SAGEBRUSH_NO_COMPILE_CACHE: "" } });
      assert.equal(r.signal, null, "ended by a signal");
      assert.equal(r.stderr, "");
      return r.stdout;
    };
    const want = "[1, 2] 0.3333333333333333333333333333 1/3\n";
    assert.equal(run(), want);
    const cache = join(home, "sagebrush", "pyjs-test");
    const files = readdirSync(cache).filter((f) => f.endsWith(".v8")).map((f) => join(cache, f));
    assert.ok(files.length > 5, `${files.length} cached files`);
    const good = files.map((f) => readFileSync(f));
    const damage: [string, (b: Buffer) => Buffer][] = [
      ["bits flipped through the bytecode", (b) => { const c = Buffer.from(b); for (let i = 200; i < c.length; i += 997) c[i] ^= 4; return c; }],
      ["cut in half", (b) => b.subarray(0, b.length >> 1)],
      ["only a sum", (b) => b.subarray(0, 32)],
      ["empty", () => Buffer.alloc(0)],
      ["without the sum", (b) => b.subarray(32)],
    ];
    for (const [what, f] of damage) {
      files.forEach((path, i) => writeFileSync(path, f(good[i])));
      assert.equal(run(), want, what);
      // (and made again, so that the next start is a fast one)
      files.forEach((path, i) => assert.ok(!readFileSync(path).equals(f(good[i])), `${what}: ${path}`));
    }
    // (whole files are read and kept as they are)
    const again = files.map((f) => readFileSync(f));
    assert.equal(run(), want);
    files.forEach((path, i) => assert.ok(readFileSync(path).equals(again[i]), path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The CLI's build, whose library is embedded: its cached modules are named by the build id and their file, and their
// source is read only when needed (src/compile.ts compileCached, sourceOnUse). Here the unbundled CLI is given a library
// and its id by a preloaded file; `lib` is this tree's, some files of it replaced or added.
const ROOT = join(__dirname, "..", "..");
function embeddedRunner(dir: string) {
  const pre = join(dir, "embed.mjs"), home = join(dir, "cache");
  mkdirSync(home);
  writeFileSync(
    pre,
    `import { readFileSync, writeFileSync } from "node:fs";
import { buildId, libFiles } from ${JSON.stringify(pathToFileURL(join(ROOT, "scripts", "build-id.mjs")).href)};
const root = ${JSON.stringify(ROOT + "/")}, lib = { ...libFiles(root), ...JSON.parse(readFileSync(process.env.SB_LIB, "utf8")) };
globalThis.__SAGEBRUSH_BUILD_ID__ = buildId(root, lib);
const read = [];
globalThis.__PYJS_LIB__ = new Proxy(lib, { get: (o, k) => (typeof k === "string" && Object.hasOwn(o, k) && read.push(k), o[k]) });
process.on("exit", () => writeFileSync(process.env.SB_READ, JSON.stringify({ id: globalThis.__SAGEBRUSH_BUILD_ID__, read })));
`,
  );
  return {
    cache: (id: string) => join(home, "sagebrush", "pyjs-" + id),
    run(changed: Record<string, string>, program: string): { stdout: string; stderr: string; id: string; read: string[] } {
      const lib = join(dir, "lib.json"), seen = join(dir, "read.json");
      writeFileSync(lib, JSON.stringify(changed));
      const r = spawnSync(process.execPath, ["--import", pathToFileURL(pre).href, join(__dirname, "../src/cli.js"), "-c", program], { encoding: "utf8", env: { ...process.env, XDG_CACHE_HOME: home, SAGEBRUSH_NO_COMPILE_CACHE: "", SAGEBRUSH_NO_WORKER: "1", SB_LIB: lib, SB_READ: seen } });
      assert.equal(r.signal, null, "ended by a signal");
      return { stdout: r.stdout, stderr: r.stderr, ...JSON.parse(readFileSync(seen, "utf8")) };
    },
  };
}

test("the embedded library: a changed module is another build, whose new code runs beside a warm cache", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    const { run } = embeddedRunner(dir);
    const program = "import json, _probe; print(json.dumps([1]), _probe.f())";
    const one = { "_probe.py": "def f():\n    return 'one'\n" }, two = { "_probe.py": "def f():\n    return 'two'\n" };
    const first = run(one, program), warm = run(one, program);
    assert.equal(first.stdout, "[1] one\n", first.stderr);
    assert.ok(first.read.includes("_probe.py") && first.read.includes("json/__init__.py"), "the first start reads the sources");
    assert.equal(warm.stdout, "[1] one\n", warm.stderr);
    assert.deepEqual(warm.read, [], "a later one reads none");
    const changed = run(two, program);
    assert.notEqual(changed.id, first.id, "a library with one other line has another id");
    assert.equal(changed.stdout, "[1] two\n", changed.stderr);
    assert.equal(run(two, program).stdout, "[1] two\n");
    assert.equal(run(one, program).stdout, "[1] one\n", "and back");
    // (the id is made of the files as they are on disk, committed or not: the compiler's and the library's)
    const { buildId } = await import(join(ROOT, "scripts", "build-id.mjs"));
    const tree = join(dir, "tree");
    mkdirSync(join(tree, "src", "runtime"), { recursive: true });
    mkdirSync(join(tree, "lib"));
    const ids = new Set<string>();
    for (const [f, text] of [["src/a.ts", "1"], ["src/a.ts", "2"], ["src/runtime/b.ts", "1"], ["src/runtime/b.ts", "2"], ["lib/c.py", "1"], ["lib/c.py", "2"], ["lib/d.py", "2"]]) {
      writeFileSync(join(tree, f), text);
      ids.add(buildId(tree));
    }
    assert.equal(ids.size, 7, "each edit is another id");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the embedded library: a damaged or cut cache entry is made again from the source, and a traceback reads it", () => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    const { run, cache } = embeddedRunner(dir);
    const lib = { "_probe.py": "def f(x):\n    y = x + 1\n    return y.missing\n" };
    const program = "import _probe, fractions; print(fractions.Fraction(1, 3)); _probe.f(1)";
    const first = run(lib, program);
    assert.equal(first.stdout, "1/3\n");
    assert.match(first.stderr, /File ".*_probe\.py", line 3, in f\n    return y\.missing\n[^]*AttributeError: 'int' object has no attribute 'missing'/);
    const warm = run(lib, program);
    assert.deepEqual([warm.stdout, warm.stderr], [first.stdout, first.stderr]);
    assert.deepEqual(warm.read, ["_probe.py"], "only the module the traceback shows is read");
    const files = readdirSync(cache(first.id)).map((f) => join(cache(first.id), f));
    assert.ok(files.filter((f) => f.endsWith(".json")).length > 5, `${files.length} cached files`);
    const good = files.map((f) => readFileSync(f));
    const damage: [string, (b: Buffer) => Buffer][] = [
      ["bits flipped", (b) => { const c = Buffer.from(b); for (let i = 40; i < c.length; i += 997) c[i] ^= 4; return c; }],
      ["cut in half", (b) => b.subarray(0, b.length >> 1)],
      ["empty", () => Buffer.alloc(0)],
      ["another entry's file", () => Buffer.from("{}")],
    ];
    for (const [what, f] of damage) {
      files.forEach((path, i) => writeFileSync(path, f(good[i])));
      const r = run(lib, program);
      assert.deepEqual([r.stdout, r.stderr], [first.stdout, first.stderr], what);
      assert.ok(r.read.includes("fractions.py"), `${what}: made again from the source`);
      assert.deepEqual(run(lib, program).read, ["_probe.py"], `${what}: and kept again`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The library's modules share the compiled function of equal attribute and call sites (src/runtime/object.ts siteGet,
// `library`); each site keeps a cache of its own, and an error at one is told at its own line.
test("the embedded library: sites of one name keep their own caches, and an error in one names its own line", () => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    const { run } = embeddedRunner(dir);
    const source = `class A:
    x = 1
    def m(self, a): return ('A', a)
class B:
    def __init__(self): self.x = 2
    def m(self, a): return ('B', a, self.x)
class C:
    __slots__ = ()
class D:
    def m(self, a): raise KeyError(a)
def get1(o): return o.x
def get2(o): return o.x
def call1(o):
    return o.m(5)
def call2(o):

    return o.m(5)
def set1(o):
    o.x = 7; return o.x
def set2(o):


    o.x = 8; return o.x
def two(o): return (o.x,
                    o.nope)
`;
    const program = `
import re, sys, traceback, inspect
import {M} as p
a, b, c, d = p.A(), p.B(), p.C(), p.D()
for r in range(3):
    print([p.get1(a), p.get2(b), p.get1(b), p.get2(a), p.call1(a), p.call2(b), p.call1(b), p.call2(a), p.set1(a), p.set2(b)])
    del a.x
    b.x = 2
for f, o in [(p.get1, c), (p.get2, c), (p.call1, c), (p.call2, c), (p.call1, d), (p.call2, d), (p.set1, c), (p.set2, c), (p.two, a), (p.get2, None), (p.call2, 3)]:
    for r in range(2):
        try: f(o)
        except Exception as e:
            print(type(e).__name__, e, [(n, int(l), t) for l, n, t in re.findall(r'line (\\d+), in (\\w+)\\n +(.*)', traceback.format_exc())][-2:])
print(inspect.signature(p.call1), p.get1.__name__, p.get1.__code__.co_name, p.B.m.__qualname__)
`;
    const files = { "_probe_sites.py": source };
    const library = run(files, program.replace("{M}", "_probe_sites"));
    assert.equal(library.stderr, "");
    const lines = library.stdout.trim().split("\n");
    assert.equal(lines.length, 3 + 22 + 1, library.stdout);
    for (const l of lines.slice(0, 3)) assert.equal(l, "[1, 2, 2, 1, ('A', 5), ('B', 5, 2), ('B', 5, 2), ('A', 5), 7, 8]");
    for (const [i, at] of [[0, "('get1', 11, "], [1, "('get2', 12, "], [2, "('call1', 14, "], [3, "('call2', 17, "], [4, "('call1', 14, "], [5, "('call2', 17, "], [6, "('set1', 19, "], [7, "('set2', 23, "], [8, "('two', 24, "], [9, "('get2', 12, "], [10, "('call2', 17, "]] as [number, string][])
      for (const l of lines.slice(3 + 2 * i, 5 + 2 * i)) assert.ok(l.includes(at), `${at}: ${l}`);
    assert.match(lines[3 + 8], /^KeyError 5 .*\('m', 10, /, "and the called method's line below it");
    // (the same module as a person's file, whose sites are compiled one by one, and a later start: the same in every line)
    assert.equal(run(files, program.replace("{M}", "_probe_sites")).stdout, library.stdout);
    writeFileSync(join(dir, "own_sites.py"), source);
    const own = run(files, `import sys; sys.path.insert(0, ${JSON.stringify(dir)})\n` + program.replace("{M}", "own_sites"));
    assert.equal(own.stdout, library.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a person's module whose path only begins like the library's is not one of the library's", () => {
  // (the unbundled CLI by links in a folder of its own: its library is <dir>/lib, and the module <dir>/library_probe.py)
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    for (const d of ["dist", "lib", "node_modules"]) symlinkSync(join(ROOT, d), join(dir, d), "junction");
    const pre = join(dir, "count.cjs"), source = "def f(o): return o.review_field, o.review_field\n";
    // (counts the functions compiled for reads of the module's attribute; "id": with a build id the cache is on)
    writeFileSync(
      pre,
      `if (process.env.PROBE_ID) globalThis.__SAGEBRUSH_BUILD_ID__ = "test";
let n = 0;
globalThis.Function = new Proxy(Function, { construct(F, args, T) { if (/get_review_field/.test(args.at(-1))) n++; return Reflect.construct(F, args, T === globalThis.Function ? F : T); } });
process.on("exit", () => console.log("compiled", n));
`,
    );
    for (const name of ["library_probe", "own_probe"]) writeFileSync(join(dir, name + ".py"), source);
    for (const id of ["", "1"])
      for (const name of ["library_probe", "own_probe"]) {
        const program = `import sys; sys.path.insert(0, ${JSON.stringify(dir)})\nimport ${name} as m\nclass A: review_field = 3\nprint(m.f(A()), m.__file__.endswith("${name}.py"))`;
        const r = spawnSync(process.execPath, ["--preserve-symlinks", "--preserve-symlinks-main", "-r", pre, join(dir, "dist", "src", "cli.js"), "-c", program], { encoding: "utf8", env: { ...process.env, PROBE_ID: id, XDG_CACHE_HOME: join(dir, "cache"), SAGEBRUSH_NO_COMPILE_CACHE: "" } });
        assert.equal(r.stderr, "");
        assert.equal(r.stdout, "(3, 3) True\ncompiled 2\n", `${name}, build id "${id}"`);
      }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
