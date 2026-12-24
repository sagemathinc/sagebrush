import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Optional packages are outside every core input (plan-modular-packages-r4
// §7.2): adding or changing files under optional/ leaves the build id (which
// names the compiler, the library and the bundled packages' registry) and the
// bundled registry unchanged, so no core artifact can change with them.
const repo = join(__dirname, "..", "..");
// (the scripts are ES modules: imported for real, as tsc would make import() a require; test/marimo-format.test.ts)
const esm = (rel: string): Promise<any> => new Function("u", "return import(u)")(pathToFileURL(join(repo, rel)).href);

test("files under optional/ don't change the build id", async () => {
  const { buildId } = await esm("scripts/build-id.mjs");
  // (a copy of the inputs: src, lib and the registry, plus an optional/ tree)
  const dir = mkdtempSync(join(tmpdir(), "sb-buildid-"));
  try {
    for (const d of ["src", "lib"]) cpSync(join(repo, d), join(dir, d), { recursive: true });
    mkdirSync(join(dir, "packages"));
    cpSync(join(repo, "packages", "registry.json"), join(dir, "packages", "registry.json"));
    const before = buildId(dir);
    mkdirSync(join(dir, "optional", "demo", "py", "demo"), { recursive: true });
    writeFileSync(join(dir, "optional", "demo", "py", "demo", "__init__.py"), "X = 1\n");
    writeFileSync(join(dir, "optional", "demo", "sagebrush.json"), "{}\n");
    assert.equal(buildId(dir), before);
    // (while a change to the library does change it: the test can see a difference)
    writeFileSync(join(dir, "lib", "zz_probe.py"), "\n");
    assert.notEqual(buildId(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no optional package is in the bundled registry", async () => {
  const reg = readFileSync(join(repo, "packages", "registry.json"), "utf8");
  const { readOptional } = await esm("scripts/optional-packages.mjs");
  const pkgs = readOptional(repo);
  assert.ok(pkgs.length >= 1, "optional/hello exists");
  for (const p of pkgs) {
    assert.ok(!reg.includes(p.id), `${p.id} is not in packages/registry.json`);
    for (const m of p.manifest.python?.modules ?? []) assert.ok(!reg.includes(`"${m}"`), `${m} is not a bundled module`);
  }
});

test("the contract lint flags reflection, private access and monkeypatching, and passes protocols and package-private state (§5.4)", async () => {
  const { lintPackage, loadApi } = await esm("scripts/optional-packages.mjs");
  const api = loadApi(repo);
  const pkg = (files: Record<string, string>, extra: any = {}) => ({ dir: "fixture", id: "@sagebrush/fixture@0.1.0", manifest: { python: { root: "py", modules: ["fixture"] }, private_prefix: "_fx_", ...extra }, files, declarations: extra.declarations ?? [] });
  const flagged: [string, string][] = [
    // the correctness review's three probes, verbatim
    ["computed private import", "import importlib\nname = ''.join(['_', 'sb', '_check'])\nm = importlib.import_module(name)\nprint(m is not None)\n"],
    ["computed internal builtin", "import builtins\nlookup = getattr\nname = ''.join(['__', 'pyjs_package', '_registry__'])\nf = lookup(builtins, name)\nprint(callable(f))\n"],
    ["computed core write", "import math\nput = setattr\nput(math, 'modular_probe', 7)\nprint(math.modular_probe)\ndelattr(math, 'modular_probe')\n"],
    ["__import__", "m = __import__('x')\n"],
    ["eval", "eval('1')\n"],
    ["exec", "exec('x = 1')\n"],
    ["compile", "compile('1', 'f', 'eval')\n"],
    ["vars", "import numpy as np\nd = vars(np)\n"],
    ["__dict__", "import numpy as np\nd = np.__dict__\n"],
    ["sys.modules", "import sys\nm = sys.modules['_x']\n"],
    ["a getattr helper", "def g(o, n):\n    return getattr(o, n)\n"],
    ["monkeypatch a module", "import math\nmath.pi = 3\n"],
    ["monkeypatch a type", "import numpy as np\nnp.ndarray.x = 1\n"],
    ["delete a core name", "import matplotlib.pyplot\ndel matplotlib.pyplot.figure\n"],
    ["a private import", "import _sb_check\n"],
    ["a private from-import", "from numpy import _private\n"],
    ["private attribute on another object", "class F:\n    def __init__(self):\n        self._data = 1\n    def f(self, arr):\n        return arr._data\n"],
    // (importlib's dynamic-import surface stays banned beside its read-only submodules, #6628)
    ["import_module through importlib.resources' binding", "import importlib.resources\nm = importlib.import_module('x')\n"],
    ["importlib itself through importlib.resources' binding", "import importlib.resources\nm = importlib\n"],
    ["importlib.util through importlib.resources' binding", "import importlib.resources\nn = importlib.util.resolve_name('a', 'b')\n"],
    ["import_module beside resources", "from importlib import resources, import_module\n"],
    ["importlib.util", "import importlib.util\n"],
    // (import importlib.resources binds importlib, in every scope: the module's binding returned from another function)
    ["importlib bound by a resources import", "import importlib.resources\ndef parent():\n    return importlib\ndef reads_json():\n    import importlib.resources as importlib\n    return importlib.files('json').is_dir()\n"],
    // (files() imports the module its anchor names)
    ["a computed files() anchor", "from importlib.resources import files\ndef f(name):\n    return files(name)\n"],
    ["files() of a private module", "from importlib.resources import files\nx = files('_sb_check')\n"],
    ["files() of a banned module", "from importlib.resources import files\nx = files('importlib.util')\n"],
    ["files() with unpacked arguments", "from importlib.resources import files\nx = files(*['json'])\n"],
    ["files passed on", "from importlib.resources import files\ng = files\n"],
    ["importlib.resources passed on", "import importlib.resources as r\ndef f(m):\n    return m.files('x')\nf(r)\n"],
    // (importlib.metadata's names that reach code: an entry point's load imports a module and takes a name of it
    // (the branch's security review))
    ["EntryPoint.load", "from importlib.metadata import EntryPoint\nEntryPoint(name='n', value='os:system', group='g').load()\n"],
    ["EntryPoint through the module", "import importlib.metadata as md\nmd.EntryPoint(name='n', value='os:system', group='g').load()\n"],
    ["EntryPoints", "from importlib.metadata import EntryPoints\n"],
    ["entry_points", "from importlib import metadata\nfor e in metadata.entry_points(group='g'):\n    e.load()\n"],
    ["a distribution's entry points", "from importlib.metadata import distribution\nd = distribution('numpy').entry_points\n"],
    ["import_module through metadata", "from importlib.metadata import import_module\nm = import_module('os')\n"],
    ["importlib.metadata passed on", "import importlib.metadata as md\ndef f(m):\n    return m.entry_points()\nf(md)\n"],
  ];
  for (const [what, src] of flagged) {
    const r = lintPackage(pkg({ "py/fixture.py": src }), api);
    assert.ok(r.findings.length > 0, `${what} is flagged`);
  }
  const passing = [
    "class F:\n    def __init__(self):\n        self._data = []\n        self._fx_cache = None\n    def other(self, o):\n        return o._fx_cache\n    def __array__(self, dtype=None):\n        return None\n    def _repr_html_(self):\n        return '<b>F</b>'\n    def __add__(self, x):\n        return self\n",
    "import numpy as np\nimport matplotlib.pyplot as plt\n_helper = 1\ndef f(xs):\n    return np.sum(np.asarray(xs))\n",
    // (read-only resources and metadata need no reflection waiver, #6628)
    "from importlib.resources import files\n\ndef check():\n    return (files('json') / 'decoder.py').is_file()\n",
    "import importlib.resources as r\nok = r.files('json').is_dir()\n",
    "from importlib import resources, metadata\nok = resources.files('json').is_dir()\nv = metadata.version('numpy')\n",
    "import importlib.metadata as md\nv = md.version('numpy')\n",
    "from importlib.metadata import version, PackageNotFoundError\ntry:\n    v = version('numpy')\nexcept PackageNotFoundError:\n    v = None\n",
    "import json\nfrom importlib.resources import files, as_file\na = files(json)\nb = files(__name__)\nc = files()\nd = files(anchor='fixture')\nwith as_file(a / 'x') as p:\n    pass\n",
    "def identity(importlib):\n    return importlib\ndef g():\n    from importlib.resources import files\n    return files('json')\n",
  ];
  for (const src of passing) {
    const r = lintPackage(pkg({ "py/fixture.py": src }), api);
    assert.deepEqual(r.findings, [], src);
  }
  // a reviewed declaration allows that one line only
  const decl = [{ file: "py/fixture.py", line: 1, construct: "name", target: "hasattr", reason: "duck typing an ndarray-like" }];
  assert.deepEqual(lintPackage(pkg({ "py/fixture.py": "ok = hasattr(1, 'shape')\n" }, { declarations: decl }), api).findings, []);
  assert.equal(lintPackage(pkg({ "py/fixture.py": "\nok = hasattr(1, 'shape')\n" }, { declarations: decl }), api).findings.length, 1);
  // a private prefix the core already uses is refused
  const used = api.prefixes[0];
  assert.ok(lintPackage(pkg({ "py/fixture.py": "" }, { private_prefix: used }), api).findings.some((f: any) => f.construct === "private_prefix"));
  // an imported core module is a use at its level, as a name imported from it is
  for (const src of ["import importlib.resources as resources\n", "from importlib import resources as resources\n"]) assert.equal(lintPackage(pkg({ "py/fixture.py": src }), api).level, api.modules["importlib.resources"].since, src);
  // (and a literal anchor's module is a use at its level; no method of the result called, which has a level of its own)
  assert.equal(lintPackage(pkg({ "py/fixture.py": "from importlib.resources import files\nprint(files('typing'))\n" }), api).level, Math.max(api.modules["typing"].since, api.modules["importlib.resources"].since));
  // a waived import importlib in one function waives nothing in another that imports importlib.resources
  const waived = [{ file: "py/fixture.py", line: 2, construct: "import", target: "importlib", reason: "test" }];
  const two = "def a():\n    import importlib\n    return importlib.import_module('json')\ndef b():\n    import importlib.resources\n    return importlib.import_module('json')\n";
  assert.deepEqual(lintPackage(pkg({ "py/fixture.py": two }, { declarations: waived }), api).findings.map((f: any) => f.line), [5]);
});

test("the contract lint flags a call that no recorded signature accepts (#6259)", async () => {
  const { lintPackage, loadApi } = await esm("scripts/optional-packages.mjs");
  const api = loadApi(repo);
  const pkg = (src: string, declarations: any[] = []) => ({ dir: "fixture", id: "@sagebrush/fixture@0.1.0", manifest: { python: { root: "py", modules: ["fixture"] }, private_prefix: "_fx_" }, files: { "py/fixture.py": src }, declarations });
  const messages = (src: string, declarations: any[] = []) => lintPackage(pkg(src, declarations), api).findings.map((f: any) => f.message);
  const lint = (call: string) => lintPackage(pkg(`from sage_plot3d import jupyter_bundle\njupyter_bundle(${call})\n`), api);
  // an unknown keyword (no **kwargs) fails at run time: TypeError
  const kee = lint("'{}', '<svg/>', 'figure', False, kee='size=small'");
  assert.deepEqual(kee.findings.map((f: any) => [f.construct, f.line, f.target, f.message]), [["call", 2, "sage_plot3d.jupyter_bundle", "sage_plot3d.jupyter_bundle has no parameter kee"]]);
  // too many positional arguments (no *args)
  assert.deepEqual(lint("'{}', '<svg/>', 'figure', False, 'k', 6").findings.map((f: any) => f.message), ["sage_plot3d.jupyter_bundle takes at most 5 positional arguments, not 6"]);
  // the right name, positionally or by keyword, and ** unpacking, pass
  const key = lint("'{}', '<svg/>', 'figure', False, key='size=small'");
  assert.deepEqual(key.findings, []);
  assert.ok(key.level >= 118);
  assert.deepEqual(lint("'{}', '<svg/>', 'figure', False, 'k'").findings, []);
  assert.deepEqual(lint("'{}', '<svg/>', **{'kee': 1}").findings, []);
  // a keyword naming a parameter a positional argument filled: TypeError, multiple values
  assert.deepEqual(lint("'{}', '<svg/>', 'figure', False, 'a', key='b'").findings.map((f: any) => f.message), ["sage_plot3d.jupyter_bundle gets two values for key: a positional argument and the keyword"]);
  // a function with **kwargs takes any keyword: dataclasses.replace(obj, /, **changes)
  const dc = "from dataclasses import dataclass, replace\n@dataclass\nclass Item:\n    obj: int\n";
  assert.deepEqual(messages(dc + "print(replace(Item(1), obj=2))\n"), []);
  // (obj is positional-only: a keyword obj goes to **changes)
  assert.deepEqual(messages(dc + "print(replace(Item(1), 2))\n"), ["dataclasses.replace takes at most 1 positional argument, not 2"]);
  // a leading self or cls may be the caller's (the surface doesn't say when Python supplies it): valid calls pass
  assert.deepEqual(messages("from dataclasses import dataclass\nclass Item:\n    value: int\nprint(dataclass(Item)(7))\n"), []);
  assert.deepEqual(messages("from enum import Enum, global_str\nclass Marker(Enum):\n    ITEM = 1\nprint(global_str(Marker.ITEM))\n"), []);
  assert.deepEqual(messages("from abc import ABCMeta\nclass Parent(metaclass=ABCMeta):\n    pass\nclass Child:\n    pass\nprint(ABCMeta.register(Parent, Child))\n"), []);
  assert.deepEqual(messages("from fractions import Fraction\nFraction.from_float(0.5)\nFraction.limit_denominator(Fraction(1, 3), 10)\nfrom random import random\nrandom()\n"), []);
  // a name rebound in the file (a parameter, an assignment) may be a local callable there: its calls aren't checked
  const shadow = "from statistics import mean\ndef invoke(mean):\n    return mean(value=4)\nprint(invoke(lambda value: value))\n";
  assert.deepEqual(messages(shadow), []);
  assert.deepEqual(messages("from statistics import mean\nmean = lambda value: value\nprint(mean(value=4))\n"), []);
  assert.deepEqual(messages("from statistics import mean\nprint(mean(value=4))\n"), ["statistics.mean has no parameter value"]);
  // a reviewed declaration of construct "call" waives exactly its line and target
  const decl = (line: number, target = "statistics.mean") => [{ file: "py/fixture.py", line, construct: "call", target, reason: "reviewed" }];
  assert.deepEqual(messages("from statistics import mean\nprint(mean(value=4))\n", decl(2)), []);
  assert.equal(messages("from statistics import mean\nprint(mean(value=4))\n", decl(1)).length, 1);
  assert.equal(messages("from statistics import mean\nprint(mean(value=4))\n", decl(2, "statistics.median")).length, 1);
});

test("a package uses the packages it requires, at their exact ids, never their private names; a reference finding waives only by its declared line", async () => {
  const { lintPackage, loadApi } = await esm("scripts/optional-packages.mjs");
  const api = loadApi(repo);
  const dep = { dir: "dep", id: "@sagebrush/dep@0.1.0", kind: "python", manifest: { python: { root: "py", modules: ["dep", "dep._dp_impl", "dep.sub"] }, private_prefix: "_dp_", requires: [] }, files: {}, declarations: [] };
  const pkg = (src: string, requires: string[] = ["@sagebrush/dep@0.1.0"], declarations: any[] = []) => ({ dir: "fixture", id: "@sagebrush/fixture@0.1.0", manifest: { python: { root: "py", modules: ["fixture"] }, private_prefix: "_fx_", requires }, files: { "py/fixture.py": src }, declarations });
  const lint = (src: string, requires?: string[], declarations?: any[]) => lintPackage(pkg(src, requires, declarations), api, [dep]).findings;
  // (its public modules and names: allowed, and not checked against the Core API)
  assert.deepEqual(lint("import dep\nimport dep.sub as s\nfrom dep.sub import f\nx = dep.Thing(1).method(s.g, f)\n"), []);
  // (files() of a module of a package it doesn't require imports that package, as import would: #6628's review)
  for (const src of ["from importlib.resources import files\nprint(files('dep').is_dir())\n", "from importlib.resources import files\nprint(files(anchor='dep.sub').is_dir())\n"]) {
    assert.ok(lint(src, []).some((f: any) => f.construct === "import" && f.hard === true), src);
    assert.deepEqual(lint(src), [], src);
  }
  assert.ok(lint("from importlib.resources import files\nx = files('dep._dp_impl')\n").some((f: any) => f.hard === true));
  // (the lint's aliases are per file: a module-named anchor shadowed by a parameter, or files shadowed by another
  // import in another function, is still checked: #6628's second review)
  const shadowed = "import json as anchor\nfrom importlib.resources import files\ndef resource_dir(anchor=anchor):\n    return files(anchor).is_dir()\nprint(resource_dir('dep'))\n";
  assert.ok(lint(shadowed, []).some((f: any) => f.construct === "import" && f.line === 4), "a shadowed anchor");
  const twoFiles = "def g():\n    from importlib.resources import files\n    return files('dep').is_dir()\ndef f():\n    from os import listdir as files\n    return files('/')\n";
  assert.ok(lint(twoFiles, []).some((f: any) => f.construct === "import" && f.hard === true && f.line === 3), "files shadowed by another import");
  assert.deepEqual(lint("import json\nfrom importlib.resources import files\ndef g():\n    import json\n    return files(json).is_dir()\n", []), [], "the same import twice");
  // (not required, or required at another version: not allowed)
  assert.ok(lint("import dep\n", []).some((f: any) => f.construct === "import" && f.target === "dep"));
  assert.ok(lint("import dep\n", ["@sagebrush/dep@0.2.0"]).some((f: any) => f.construct === "import"));
  // (and a declaration never makes another package's module its own to import, public or private)
  for (const [src, target] of [["import dep\n", "dep"], ["import dep._dp_impl\n", "dep._dp_impl"], ["from dep._dp_impl import x\n", "dep._dp_impl"], ["from dep.sub import f\n", "dep.sub"]]) {
    const found = lint(src, [], [{ file: "py/fixture.py", line: 1, construct: "import", target, reason: "probe" }]);
    assert.ok(found.some((f: any) => f.construct === "import" && f.hard === true), `${JSON.stringify(src)}: a hard import finding when dep isn't required, declared or not`);
  }
  // (a package in optional_requires, at its exact id: its public names as a required package's, its private ones hard)
  const optPkg = (src: string, optional: string[]) => { const p = pkg(src, []); return { ...p, manifest: { ...p.manifest, optional_requires: optional } }; };
  assert.deepEqual(lintPackage(optPkg("def f():\n    import dep\n    return dep.Thing(1)\n", ["@sagebrush/dep@0.1.0"]), api, [dep]).findings, []);
  assert.ok(lintPackage(optPkg("import dep._dp_impl\n", ["@sagebrush/dep@0.1.0"]), api, [dep]).findings.some((f: any) => f.hard === true));
  assert.ok(lintPackage(optPkg("import dep\nx = dep._hidden\n", ["@sagebrush/dep@0.1.0"]), api, [dep]).findings.some((f: any) => f.hard === true));
  assert.ok(lintPackage(optPkg("import dep\n", ["@sagebrush/dep@0.2.0"]), api, [dep]).findings.some((f: any) => f.construct === "import" && f.hard === true));
  // (its private names, a change to it: findings no declaration waives)
  const declareAll = (line: number, construct: string, target: string) => [{ file: "py/fixture.py", line, construct, target, reason: "probe" }];
  for (const [src, construct, target] of [
    ["import dep._dp_impl\n", "import", "dep._dp_impl"],
    ["from dep._dp_impl import x\n", "import", "dep._dp_impl"],
    ["from dep import _hidden\n", "import", "dep._hidden"],
    ["import dep\ny = dep._hidden\n", "attribute", "_hidden"],
    ["from dep import sub\ny = sub._dp_state\n", "attribute", "_dp_state"],
    ["import dep\ndep.Thing = None\n", "monkeypatch", "Thing"],
    ["from dep import *\n", "import", "dep.*"],
    // (through a name bound from the package: SEC's H1, then each way of binding one)
    ["import dep\nx = dep\ny = x._secret\n", "attribute", "_secret"],
    ["import dep\nx = dep\nx.Thing = None\n", "monkeypatch", "Thing"],
    ["import dep\nT = dep.Thing\nT.attr = None\n", "monkeypatch", "attr"],
    ["import dep\na, b = dep.Thing, 1\na.attr = None\n", "monkeypatch", "attr"],
    ["import dep\nfor c in [dep.Thing]:\n    c.attr = None\n", "monkeypatch", "attr"],
    ["import dep\nif (c := dep.Thing):\n    c.attr = None\n", "monkeypatch", "attr"],
    ["from dep import Thing\nT = Thing if True else None\nT.attr = None\n", "monkeypatch", "attr"],
    // (a comprehension's elements, and an item of what it builds)
    ["import dep\nxs = [dep.Thing for _ in [0]]\nxs[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nys = {k: dep.Thing for k in [0]}\nys[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nfor t in (dep.Thing for _ in [0]):\n    t.attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nfor t in {dep.Thing for _ in [0]}:\n    t.attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nzs = [c for c in [dep.Thing]]\nzs[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nxs = [dep.Thing for _ in [0]]\ny = xs[0]._secret\n", "attribute", "_secret"],
    ["import dep\nxs = {dep.Thing: 0}\nfor x in xs:\n    x.attr = 1\n", "monkeypatch", "attr"],
    // (each literal container: set, tuple, list, starred elements, ** unpacking, a starred target)
    ["import dep\nxs = {dep.Thing}\nfor x in xs:\n    x.attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nxs = (dep.Thing, 1)\nxs[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nxs = [dep.Thing]\nxs[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nys = [*[dep.Thing]]\nys[0].attr = 1\n", "monkeypatch", "attr"],
    ["import dep\nzs = {**{dep.Thing: 0}}\nfor z in zs:\n    z.attr = 1\n", "monkeypatch", "attr"],
    ["import dep\na, *rest = 1, dep.Thing\nrest[0].attr = 1\n", "monkeypatch", "attr"],
    // (a module object other than as an attribute's base, and any private name not self's in a requiring package)
    ["import dep\nf(dep)\n", "escape", "dep"],
    ["from dep import sub\nreturn_it = [sub]\n", "escape", "dep.sub"],
    // (a submodule reached through its package: passed, stored, bound, returned)
    ["import dep\nf(dep.sub)\n", "escape", "dep.sub"],
    ["import dep\nx = [dep.sub]\n", "escape", "dep.sub"],
    ["import dep\nx = dep.sub\n", "escape", "dep.sub"],
    ["import dep\ndef g():\n    return dep.sub\n", "escape", "dep.sub"],
    ["import dep.sub as s\nh = {1: s}\n", "escape", "dep.sub"],
    ["import dep\nclass K: pass\ny = K()._other\n", "attribute", "_other"],
  ] as [string, string, string][]) {
    const line = src.split("\n").length - 1;
    const found = lint(src, undefined, declareAll(line, construct, target));
    assert.ok(found.some((f: any) => f.construct === construct && f.hard === true), `${JSON.stringify(src)}: a hard ${construct} finding, declared or not`);
  }
  // (a call's result is a new value, not the package's: using it is no finding)
  assert.deepEqual(lint("import dep\nx = dep.Thing(1)\nx.attr = 2\ny = dep.sub.f().g\nz = dep.sub.Thing\n"), []);
  // (instances built in a comprehension are new values too)
  assert.deepEqual(lint("import dep\nxs = [dep.Thing() for _ in [0]]\nxs[0].attr = 1\nys = {k: dep.Thing(k) for k in [0]}\nys[0].attr = 2\nzs = {dep.Thing(): 0}\nfor z in zs:\n    z.attr = 3\nws = [dep.Thing(), (dep.Thing(),), {dep.Thing()}]\nws[0].attr = 4\n"), []);
  // (a reference outside the Core API: a finding; a reviewed declaration of that line and target waives it, no other)
  const ref = "import numpy as np\nr = np.random.rand.__self__\n";
  assert.ok(lint(ref, []).some((f: any) => f.construct === "reference" && f.target === "numpy.random.rand.__self__"));
  assert.deepEqual(lint(ref, [], declareAll(2, "reference", "numpy.random.rand.__self__")), []);
  assert.ok(lint(ref, [], declareAll(1, "reference", "numpy.random.rand.__self__")).some((f: any) => f.construct === "reference"));
  assert.ok(lint(ref, [], declareAll(2, "reference", "numpy.random.randint")).some((f: any) => f.construct === "reference"));
  // (a reference waiver without a target, or with another construct, waives nothing)
  assert.ok(lint(ref, [], [{ file: "py/fixture.py", line: 2, construct: "reference", reason: "probe" }]).some((f: any) => f.construct === "reference"));
  assert.ok(lint(ref, [], declareAll(2, "name", "numpy.random.rand.__self__")).some((f: any) => f.construct === "reference"));
  assert.ok(lint(ref, [], [{ file: "py/other.py", line: 2, construct: "reference", target: "numpy.random.rand.__self__", reason: "probe" }]).some((f: any) => f.construct === "reference"));
});

test("requirements come from the call forms used (§6.2–6.3): a new keyword raises the level, the old call doesn't", async () => {
  const { useLevel } = await esm("scripts/optional-packages.mjs");
  // level 1 had f(x); level 2 added extra=False (keyword-only) and a positional y=0
  const api = {
    api: 1, level: 2, prefixes: [],
    modules: {
      m: {
        since: 1,
        names: {
          f: { kind: "function", since: 1, params: [{ name: "x", kind: "pos", default: false, since: 1 }, { name: "y", kind: "pos", default: true, since: 2 }, { name: "extra", kind: "kwonly", default: true, since: 2 }] },
          C: { kind: "class", since: 1, members: { meth: { kind: "function", since: 1, params: [{ name: "self", kind: "pos", default: false, since: 1 }, { name: "extra", kind: "kwonly", default: true, since: 2 }] } } },
        },
      },
    },
  };
  assert.equal(useLevel(api, { target: "m.f", bound: { npos: 1, kw: [], unpack: false } }), 1);
  assert.equal(useLevel(api, { target: "m.f", bound: { npos: 1, kw: ["extra"], unpack: false } }), 2);
  assert.equal(useLevel(api, { target: "m.f", bound: { npos: 2, kw: [], unpack: false } }), 2, "a positional past the old arity");
  assert.equal(useLevel(api, { target: "m.f", bound: { npos: 1, kw: [], unpack: true } }), 2, "unpacking takes the maximum");
  assert.equal(useLevel(api, { target: "*.meth", bound: { npos: 0, kw: [], unpack: false } }), 2, "an untyped method call takes the maximum");
  assert.equal(useLevel(api, { target: "m.C.meth", bound: { npos: 1, kw: [], unpack: false } }), 1);
  assert.equal(useLevel(api, { target: "m.nothere", bound: null }), null);
  assert.equal(useLevel(api, { target: "m.f", bound: "any" }), 2, "an escaping reference takes the maximum");

  // level 3 gave g's x and h's k a default (default_since): a call leaving
  // them out needs level 3, one passing them doesn't
  const withDefaults = {
    api: 1, level: 3, prefixes: [],
    modules: {
      m: {
        since: 1,
        names: {
          g: { kind: "function", since: 1, params: [{ name: "x", kind: "pos", default: true, since: 1, default_since: 3 }] },
          h: { kind: "function", since: 1, params: [{ name: "a", kind: "pos", default: false, since: 1 }, { name: "k", kind: "kwonly", default: true, since: 1, default_since: 3 }] },
        },
      },
    },
  };
  assert.equal(useLevel(withDefaults, { target: "m.g", bound: { npos: 0, kw: [], unpack: false } }), 3, "g() relies on the new default");
  assert.equal(useLevel(withDefaults, { target: "m.g", bound: { npos: 1, kw: [], unpack: false } }), 1);
  assert.equal(useLevel(withDefaults, { target: "m.g", bound: { npos: 0, kw: ["x"], unpack: false } }), 1);
  assert.equal(useLevel(withDefaults, { target: "m.h", bound: { npos: 1, kw: [], unpack: false } }), 3, "h(1) relies on k's new default");
  assert.equal(useLevel(withDefaults, { target: "m.h", bound: { npos: 1, kw: ["k"], unpack: false } }), 1);
  assert.equal(useLevel(withDefaults, { target: "m.h", bound: { npos: 1, kw: [], unpack: true } }), 3, "unpacking takes the maximum");
  assert.equal(useLevel(withDefaults, { target: "m.g", bound: "any" }), 3, "an escaping reference takes the maximum");
  assert.equal(useLevel(withDefaults, { target: "m.g", bound: null }), 1, "a bare reference");

  // through lintPackage: an alias, a reference passed or stored, and a
  // declared dynamic target with and without its call form (the correctness review's CORR-PR68-2)
  const { lintPackage } = await esm("scripts/optional-packages.mjs");
  const pkg = (src: string, declarations: any[] = []) => ({ dir: "fixture", id: "@sagebrush/fixture@0.1.0", manifest: { python: { root: "py", modules: ["fixture"] }, private_prefix: "_fx_" }, files: { "py/fixture.py": src }, declarations });
  const level = (src: string, declarations: any[] = []) => {
    const r = lintPackage(pkg(src, declarations), api);
    assert.deepEqual(r.findings, [], src);
    return r.level;
  };
  assert.equal(level("from m import f\nf(1)\n"), 1);
  assert.equal(level("from m import f\ng = f\ng(1, extra=True)\n"), 2, "an alias");
  assert.equal(level("import m\ng = m.f\n"), 2, "an attribute alias");
  assert.equal(level("from m import f\nxs = list(map(f, [1]))\n"), 2, "passed as an argument");
  assert.equal(level("from m import f\nfs = [f]\n"), 2, "stored in a container");
  assert.equal(level("from m import f\nf(1)\nf = 2\n"), 1, "a name stored to doesn't escape");
  // an escaping MODULE takes the highest level reachable from it (the correctness review's
  // CORR-PR68-2 on c6580f48): aliased, passed or stored
  assert.equal(level("import m\nn = m\nn.f(1, extra=True)\n"), 2, "a module alias");
  assert.equal(level("import m\ndef g(mod):\n    return mod.f(1)\ng(m)\n"), 2, "a module passed");
  assert.equal(level("import m\nmods = [m]\n"), 2, "a module stored");
  assert.equal(level("import m\nm.f(1)\n"), 1, "a module used directly stays exact");
  // an escaping class takes its members' levels too
  assert.equal(level("from m import C\nK = C\nK().meth()\n"), 2, "a class alias");
  // an untyped receiver's method counts module functions of that name too
  // (the receiver may be a module the lint didn't see), not only class members
  const both = {
    api: 1, level: 2, prefixes: [],
    modules: { m: { since: 1, names: {
      f: { kind: "function", since: 1, params: [{ name: "x", kind: "pos", default: false, since: 1 }, { name: "extra", kind: "kwonly", default: true, since: 2 }] },
      C: { kind: "class", since: 1, members: { f: { kind: "function", since: 1, params: [{ name: "self", kind: "pos", default: false, since: 1 }] } } },
    } } },
  };
  const r = lintPackage(pkg("def g(o):\n    return o.f(1)\n"), both);
  assert.deepEqual(r.findings, []);
  assert.equal(r.level, 2, "a same-named module function and class method: the untyped call takes the higher");
  const dyn = (extra: any) => [{ file: "py/fixture.py", line: 2, construct: "name", target: "getattr", access: "m.f", reason: "a reviewed fixture", ...extra }];
  const src = "import m\nr = getattr(m, 'f')(1)\n";
  assert.equal(level(src, dyn({ call: [] })), 1, "a declared dynamic target in its call form");
  assert.equal(level(src, dyn({ call: ["extra"] })), 2, "a declared call form passing a newer keyword");
  assert.equal(level(src, dyn({})), 2, "a declared dynamic target without a call form takes the maximum");
  // (the declaration covers only its own line: the same module escaping on another line still charges it)
  assert.equal(level("import m\nr = getattr(m, 'f')(1)\nn = m\n", dyn({ call: [] })), 2, "a module escaping elsewhere still takes its maximum");
  // the declaration covers only its own call's arguments, not every reference on its line
  // (the correctness review's CORR-PR68-2 on 18a26195: an independent escape on the same line)
  assert.equal(level("import m\ng = m.f; r = getattr(m, 'f')(1)\ng(1, extra=True)\n", dyn({ call: [] })), 2, "an escape before the declared call, on its line");
  assert.equal(level("import m\nr = getattr(m, 'f')(1); g = m.f\ng(1, extra=True)\n", dyn({ call: [] })), 2, "an escape after the declared call, on its line");
  assert.equal(level("import m\nr = getattr(m, 'f')(1); n = m\n", dyn({ call: [] })), 2, "the same module escaping on the declared line");
  assert.ok(lintPackage(pkg(src, dyn({})), api).uses.some((u: any) => u.target === "m.f" && u.declared), "the declared target is in uses");
});

test("pin rewrites a package's pins from its files, names each change, and leaves the rest of the manifest alone", async () => {
  const { repin, readOptional } = await esm("scripts/optional-packages.mjs");
  const root = mkdtempSync(join(tmpdir(), "sb-repin-"));
  try {
    const odir = join(root, "optional"), at = join(odir, "hello"), manifest = join(at, "sagebrush.json");
    const fresh = (dir = "hello") => {
      rmSync(join(odir, dir), { recursive: true, force: true });
      cpSync(join(repo, "optional", dir), join(odir, dir), { recursive: true });
    };
    fresh();
    mkdirSync(join(root, "lib"));
    const before = readFileSync(manifest, "utf8"), m = JSON.parse(before), [first] = Object.keys(m.files), py = m.python.root;
    const edit = () => writeFileSync(join(at, first), readFileSync(join(at, first), "utf8") + "# edited\n");
    const same = [{ dir: "hello", changes: [], unlisted: [] }];
    assert.deepEqual(repin(["hello"], root), same);
    assert.equal(readFileSync(manifest, "utf8"), before, "nothing changed: nothing written");
    // an edit: check refuses it until its pin is rewritten, and only that pin moves
    edit();
    assert.throws(() => readOptional(root, ["hello"]), /its SHA-256 is/);
    assert.deepEqual(repin(["hello", "hello"], root), [{ dir: "hello", changes: [`changed ${first}`], unlisted: [] }], "a package named twice is done once");
    const after = JSON.parse(readFileSync(manifest, "utf8"));
    assert.notEqual(after.files[first], m.files[first]);
    assert.deepEqual({ ...after, files: { ...after.files, [first]: m.files[first] } }, m);
    readOptional(root, ["hello"]);
    // a file added, whose module the list doesn't have, and then removed
    writeFileSync(join(at, py, "zz_new.py"), "X = 1\n");
    assert.deepEqual(repin(["hello"], root), [{ dir: "hello", changes: [`added ${py}/zz_new.py`], unlisted: [`${py}/zz_new.py`] }]);
    rmSync(join(at, py, "zz_new.py"));
    assert.deepEqual(repin(["hello"], root), [{ dir: "hello", changes: [`removed ${py}/zz_new.py`], unlisted: [] }]);
    // a listed module names its own file only: not one whose name holds the dot, nor the file its package hides
    fresh();
    writeFileSync(manifest, JSON.stringify({ ...m, python: { ...m.python, modules: [...m.python.modules, "hello.mod"] } }, null, 2) + "\n");
    for (const f of ["hello/mod.py", "hello.mod.py", "hello.py"]) writeFileSync(join(at, py, f), "X = 1\n");
    const odd = [`${py}/hello.mod.py`, `${py}/hello.py`];
    assert.deepEqual(repin(["hello"], root)[0].unlisted, odd);
    assert.deepEqual(repin(["hello"], root), [{ dir: "hello", changes: [], unlisted: odd }], "said again, with nothing to change");

    // each refusal writes nothing, to the package itself or to one named before it (whose edit waits for its pin)
    const refuses = (names: string[], re: RegExp, how: () => void) => {
      fresh();
      fresh("pil");
      const first2 = Object.keys(JSON.parse(readFileSync(join(odir, "pil", "sagebrush.json"), "utf8")).files)[0];
      writeFileSync(join(odir, "pil", first2), "# edited\n");
      edit();
      how();
      const read = () => ["hello", "pil"].map((d) => readFileSync(join(odir, d, "sagebrush.json"), "utf8"));
      const was = read();
      for (const order of [["pil", ...names], [...names, "pil"]]) assert.throws(() => repin(order, root), re);
      assert.deepEqual(read(), was, `${re}: nothing written`);
      assert.throws(() => readOptional(root, ["pil"]), /its SHA-256 is/, "the other package's pin is still the old one");
    };
    refuses(["hello"], /not JSON .*take one side of its conflicts first/, () => writeFileSync(manifest, "<<<<<<< ours\n" + before));
    refuses(["hello"], /sagebrush\.json must be an object/, () => writeFileSync(manifest, "null\n"));
    refuses(["hello"], /x\.bin: shipped files are \.py files/, () => writeFileSync(join(at, py, "x.bin"), "x"));
    refuses(["hello"], /new copy\.py: shipped files are \.py files/, () => writeFileSync(join(at, py, "hello", "new copy.py"), "X = 1\n"));
    refuses(["hello"], /no file for module hello/, () => renameSync(join(at, py), join(at, "src")));
    refuses(["alias"], /not a link to one/, () => symlinkSync("hello", join(odir, "alias")));
    rmSync(join(odir, "alias"));
    refuses(["other"], new RegExp("name must be @sagebrush/other"), () => cpSync(at, join(odir, "other"), { recursive: true }));
    refuses(["../optional/hello"], /no such package/, () => {});
    refuses(["bash"], /never rewritten from the files/, () => cpSync(join(repo, "optional", "bash", "sagebrush.json"), join(odir, "bash", "sagebrush.json")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
