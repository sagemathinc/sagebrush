import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The NumPy differential fuzzer's generator and observer (design/numpy-fuzz.md
// section 7), checked with Sagebrush only: no NumPy here. gen.py is stdlib
// Python (python3); observe.py runs under the Sagebrush CLI.
const FUZZ = join(__dirname, "../../numpy-fuzz");
const GEN = join(FUZZ, "gen.py");
const OBSERVE = join(FUZZ, "observe.py");
const CLI = join(__dirname, "../src/cli.js");
const ENV = { ...process.env, LC_ALL: "C.UTF-8", TZ: "UTC" };

function py(args: string[], extra: Record<string, string> = {}): string {
  return execFileSync("python3", args, { encoding: "utf8", env: { ...ENV, ...extra }, maxBuffer: 1 << 28 });
}

function sagebrush(args: string[], timeout = 600000): string {
  return execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: ENV, timeout, maxBuffer: 1 << 28 });
}

function observations(out: string): Map<string, any> {
  const obs = new Map<string, any>();
  for (const line of out.split("\n")) {
    if (!line.startsWith("NPFUZZ-OBS ")) continue;
    const rest = line.slice("NPFUZZ-OBS ".length);
    const space = rest.indexOf(" ");
    obs.set(rest.slice(0, space), JSON.parse(rest.slice(space + 1)));
  }
  return obs;
}

function withTmp<T>(f: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "npfuzz-"));
  try {
    return f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("numpy-fuzz: 50 fixed seeds give byte-identical programs", () => {
  withTmp((dir) => {
    const a = join(dir, "a"), b = join(dir, "b");
    // Different hash seeds: no draw may depend on set or dict order of strings.
    py([GEN, "--seed", "1", "--count", "50", "--out", a], { PYTHONHASHSEED: "0" });
    py([GEN, "--seed", "1", "--count", "50", "--out", b], { PYTHONHASHSEED: "1234" });
    const names = readdirSync(a).sort();
    assert.equal(names.length, 150);
    assert.deepEqual(readdirSync(b).sort(), names);
    for (const n of names) assert.equal(readFileSync(join(b, n), "utf8"), readFileSync(join(a, n), "utf8"), n);
  });
});

test("numpy-fuzz: every registry op is drawn over 2,000 seeds and the census passes", () => {
  const registry: { name: string }[] = JSON.parse(py([GEN, "--registry"]));
  const counts = JSON.parse(py([GEN, "--draw-counts", "--seed", "0", "--count", "2000"]));
  const never = registry.map((e) => e.name).filter((n) => !(counts.ops[n] > 0));
  assert.deepEqual(never, [], "never drawn over 2,000 seeds");
  // out= counts as covered only once drawn both aliased and not (design section 3.2).
  assert.ok(counts.keywords["out.aliased"] > 0 && counts.keywords["out.not_aliased"] > 0);
  assert.ok(counts.keywords["where.with_out"] > 0 && counts.keywords["where.without_out"] > 0);
  const census = py([GEN, "--census", "--sagebrush", `${process.execPath} ${CLI}`]);
  assert.match(census, /^census ok: /);
  // The census fails when a v0 operation leaves the registry.
  const mutant = py(["-c", [
    "import sys",
    `sys.path.insert(0, ${JSON.stringify(FUZZ)})`,
    "import gen",
    "ok, lines = gen.census(registry=[e for e in gen.REGISTRY if e['name'] != 'fmin'])",
    "print(ok, lines)",
  ].join("\n")]);
  assert.match(mutant, /^False .*numpy\.fmin: .*never draws/);
});

test("numpy-fuzz: 50 programs run under Sagebrush without an internal error", () => {
  withTmp((dir) => {
    py([GEN, "--seed", "1", "--count", "50", "--out", dir]);
    const ids = Array.from({ length: 50 }, (_, i) => `1-${i}`);
    const list = join(dir, "list.txt");
    writeFileSync(list, ids.map((id) => join(dir, id + ".py")).join("\n") + "\n");
    const out = sagebrush([OBSERVE, "--batch", list]);
    const obs = observations(out);
    for (const id of ["canary-start", ...ids, "canary-end"]) {
      assert.ok(out.includes(`NPFUZZ-BEGIN ${id}\n`) && out.includes(`NPFUZZ-END ${id}\n`), `${id}: no END`);
      const o = obs.get(id);
      assert.ok(o, `${id}: no observation`);
      assert.equal(o.fatal, undefined, `${id}: escaped its try blocks: ${JSON.stringify(o.fatal)}`);
      assert.deepEqual(o.observer_errors, [], `${id}: observer errors`);
      // Per-program timings, so the runner can hold each program to its limit inside a batch.
      assert.match(out, new RegExp(`\\nNPFUZZ-TIME ${id} \\d+\\.\\d+\\nNPFUZZ-END ${id}\\n`), `${id}: no TIME`);
    }
    const { id: _a, ...start } = obs.get("canary-start");
    const { id: _b, ...end } = obs.get("canary-end");
    assert.deepEqual(end, start, "state leaked between programs");
  });
});

test("numpy-fuzz: shrinking reaches a fixpoint on a planted toy predicate", () => {
  // A ten-line fixpoint driver over gen.shrink_candidates (shrink.py's job in the pipeline).
  const out = py(["-c", [
    "import json, sys",
    `sys.path.insert(0, ${JSON.stringify(FUZZ)})`,
    "import gen",
    "ast = next(a for a in (gen.generate(7, i) for i in range(100)) if len(a['stmts']) >= 10 and 'sqrt' in gen.ast_ops(a))",
    "pred = lambda a: 'sqrt' in gen.ast_ops(a)",
    "changed = True",
    "while changed:",
    "    changed = False",
    "    for step in range(1, 7):",
    "        for cand in gen.shrink_candidates(ast, step):",
    "            if pred(cand):",
    "                ast, changed = cand, True",
    "                break",
    "print(json.dumps({'n': len(ast['stmts']), 'ok': pred(ast), 'src': gen.render(ast),",
    "                  'same': gen.render(gen.load_ast(gen.dump_ast(ast))) == gen.render(ast)}))",
  ].join("\n")]);
  const r = JSON.parse(out);
  assert.ok(r.ok && r.same, "the predicate still holds and the AST round-trips");
  assert.equal(r.n, 1, `shrunk to one statement:\n${r.src}`);
  assert.match(r.src, /np\.sqrt\(/);
});

// The address map NumPy 2.5.1 prints for the section 6.1.2 prototype's arrays
// (owner index, element, part), recorded by running the same fixture under CPython.
const ADDRESSES = {
  a: [[0, 0, 0], [0, 1, 0], [0, 2, 0]], a0: [[0, 0, 0]], a1: [[0, 1, 0], [0, 2, 0]],
  ab: [[0, 0, 0], [0, 1, 0], [0, 2, 0]], ar: [[0, 0, 0], [0, 1, 0], [0, 2, 0]],
  c: [[1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1], [1, 2, 0], [1, 2, 1], [1, 3, 0], [1, 3, 1]],
  ci: [[1, 0, 1], [1, 1, 1], [1, 2, 1], [1, 3, 1]], cr: [[1, 0, 0], [1, 1, 0], [1, 2, 0], [1, 3, 0]],
  ct: [[1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1], [1, 2, 0], [1, 2, 1], [1, 3, 0], [1, 3, 1]],
  e: [], f: Array.from({ length: 12 }, (_, k) => [3, k, 0]), fs: [[3, 1, 0], [3, 3, 0], [3, 9, 0], [3, 11, 0]],
};

test("numpy-fuzz: the observer's own fixtures under Sagebrush", () => {
  withTmp((dir) => {
    const fixture = join(dir, "fixture.py");
    writeFileSync(fixture, [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(FUZZ)})`,
      "import numpy as np",
      "import observe",
      "a = np.array([1.0, 2.0, 3.0])",
      "c = np.array([[1+2j, 3+4j], [5+6j, 7+8j]])",
      "f = np.asfortranarray(np.arange(12.0).reshape(3, 4))",
      "named = {'a': a, 'ar': a[::-1], 'ab': np.broadcast_to(a, (2, 3)), 'cr': c.real, 'ci': c.imag, 'c': c,",
      "         'ct': c.T, 'fs': f[::2, 1::2], 'f': f, 'a0': a[:1], 'a1': a[1:], 'e': np.zeros((3, 0))}",
      "before = {k: (v.tolist(), v.flags.writeable) for k, v in named.items()}",
      "errors = []",
      "amap = observe.address_map(named, errors)",
      "restored = all((named[k].tolist(), named[k].flags.writeable) == before[k] for k in named)",
      "print('MAP ' + json.dumps({'map': amap, 'errors': errors, 'restored': restored}, sort_keys=True))",
      "O = observe.Obs('fixture')",
      "if O.go(0, ()):",
      "    try:",
      "        o = np.array([7, 9])",
      "        r = np.add([1, 2], 1, out=o, where=[True, False])",
      "    except Exception as e:",
      "        O.fail(e)",
      "    else:",
      "        O.ok(r, {'o': o}, 1)",
      "if O.go(1, ()):",
      "    try:",
      "        m = (np.argmax([1, 2]), np.argmax([2, 1]), np.argmax(np.array([[1, 5], [7, 2]])))",
      "    except Exception as e:",
      "        O.fail(e)",
      "    else:",
      "        O.ok(m, {}, 0)",
      "if O.go(2, ()):",
      "    try:",
      "        w = np.multiply(np.array([1.5, 2.5, 3.5]), 2, where=[True, False, True])",
      "        w = O.where(w, [True, False, True])",
      "    except Exception as e:",
      "        O.fail(e)",
      "    else:",
      "        O.ok(w, {}, 0)",
      "if O.go(3, ()):",
      "    try:",
      "        bad = np.add(np.zeros(2), np.zeros(3))",
      "    except Exception as e:",
      "        O.fail(e)",
      "    else:",
      "        O.ok(bad, {}, 0)",
      "if O.go(4, (3,)):",
      "    pass",
      "O.end(globals(), ('o', 'r', 'w'))",
      "O.emit()",
    ].join("\n") + "\n");
    const out = sagebrush([fixture]);
    const line = out.split("\n").find((l) => l.startsWith("MAP "));
    assert.ok(line, out);
    const m = JSON.parse(line!.slice(4));
    assert.deepEqual(m.map, ADDRESSES);
    assert.deepEqual(m.errors, []);
    assert.ok(m.restored, "the probe restored every array and its writeable flag");
    const o = observations(out).get("fixture");
    assert.deepEqual(o.observer_errors, []);
    const s0 = o.stmts["0"];
    assert.deepEqual(s0.result.bits, [2, 9], "the masked out= write leaves 9 in place");
    assert.deepEqual(s0.shares, { o: true });
    assert.deepEqual(o.final.vars.o.bits, [2, 9]);
    assert.equal(o.final.alias["o,r"], true);
    assert.equal(o.final.alias["o,w"], false);
    assert.deepEqual(o.stmts["1"].result.items.map((x: any) => [x.t, x.v]),
      [["numpy.int64", 1], ["numpy.int64", 0], ["numpy.int64", 2]]);
    // The element where= leaves unwritten gets the float sentinel -7.25.
    assert.deepEqual(o.stmts["2"].result.bits, ["0000000000000840", "0000000000001dc0", "0000000000001c40"]);
    assert.equal(o.stmts["3"].exc.type, "ValueError");
    assert.deepEqual(o.stmts["4"], { status: "skipped", skipped_by: 3 });
  });
});

test("numpy-fuzz: the observer keeps the sign of a NaN, scalar or array element, under Sagebrush", () => {
  withTmp((dir) => {
    const fixture = join(dir, "nan.py");
    writeFileSync(fixture, [
      "import json, math, sys",
      `sys.path.insert(0, ${JSON.stringify(FUZZ)})`,
      "import numpy as np",
      "import observe",
      "neg = math.copysign(math.nan, -1.0)",
      "vals = [neg, math.nan, np.float64(neg), np.float32(neg), np.float64(math.nan),",
      "        np.complex128(complex(neg, math.nan))]",
      "print('ENC ' + json.dumps([observe.enc(v) for v in vals]))",
      "arrs = [np.array([neg, math.nan, 1.0], dtype=d) for d in ('float32', 'float64')]",
      "arrs += [np.array([complex(neg, math.nan), complex(math.nan, neg)], dtype=d) for d in ('complex64', 'complex128')]",
      "print('ARR ' + json.dumps([observe.enc(a)['bits'] for a in arrs]))",
    ].join("\n") + "\n");
    const out = sagebrush([fixture]).split("\n");
    const line = out.find((l) => l.startsWith("ENC "));
    assert.ok(line);
    assert.deepEqual(JSON.parse(line!.slice(4)).map((e: any) => [e.t, e.v]), [
      ["float", "-nan"], ["float", "nan"], ["numpy.float64", "-nan"], ["numpy.float32", "-nan"],
      ["numpy.float64", "nan"], ["numpy.complex128", ["-nan", "nan"]],
    ]);
    // Array elements keep the sign too (each part of a complex element on its own).
    const arr = out.find((l) => l.startsWith("ARR "));
    assert.ok(arr);
    assert.deepEqual(JSON.parse(arr!.slice(4)), [
      ["-nan", "nan", "0000803f"], ["-nan", "nan", "000000000000f03f"],
      [["-nan", "nan"], ["nan", "-nan"]], [["-nan", "nan"], ["nan", "-nan"]],
    ]);
  });
});

// The fuzzer's own Python suites (comparator, pipeline, nightly driver): stdlib
// Python with stubs for the engine, the oracle and the VM tools, so no NumPy here.
test("numpy-fuzz: the Python unit suites pass", () => {
  for (const args of [
    ["-I", "-m", "unittest", "discover", "-s", join(FUZZ, "tests"), "-p", "test_*.py"],
    ["-I", join(FUZZ, "tests", "driver-stubs", "test_driver.py")],
  ]) {
    const r = spawnSync("python3", args, { encoding: "utf8", env: ENV, timeout: 300000 });
    assert.equal(r.status, 0, `python3 ${args.join(" ")}\n${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /\nRan [1-9]\d* tests? in /, "ran no tests");
  }
});

test("numpy-fuzz: the observer keeps where=True scalars, fills uint64 and snapshots augmented writes", () => {
  withTmp((dir) => {
    const fixture = join(dir, "fixes.py");
    writeFileSync(fixture, [
      "import sys",
      `sys.path.insert(0, ${JSON.stringify(FUZZ)})`,
      "import numpy as np",
      "import observe",
      "O = observe.Obs('fixes')",
      "def stmt(sid, f, mask=None):",
      "    if O.go(sid, ()):",
      "        try:",
      "            r = f()",
      "            if mask is not None:",
      "                r = O.where(r, mask)",
      "        except Exception as e:",
      "            O.fail(e)",
      "        else:",
      "            O.ok(r, {}, 0)",
      "stmt(0, lambda: np.maximum(np.float64(0.), -0., where=True), True)",
      "stmt(1, lambda: np.maximum(np.float64(0.), -0., where=False), False)",
      "stmt(2, lambda: np.add(np.array([3, 1], np.uint64), 2, where=[True, False]), [True, False])",
      "if O.go(3, ()):",
      "    try:",
      "        a = np.array([1.0, 2.0])",
      "        b = a[::-1]",
      "        a += 1",
      "    except Exception as e:",
      "        O.fail(e)",
      "    else:",
      "        O.done({'a': a}, 1, globals(), ('a', 'b', 'unbound'))",
      "O.end(globals(), ('a', 'b'))",
      "O.emit()",
    ].join("\n") + "\n");
    const o = observations(sagebrush([fixture])).get("fixes");
    assert.deepEqual(o.observer_errors, []);
    // where=True defines the scalar (it was recorded as undefined); where=False leaves it undefined.
    assert.equal(o.stmts["0"].result.t, "numpy.float64");
    assert.equal(o.stmts["0"].result.undefined, undefined);
    assert.equal(typeof o.stmts["0"].result.v, "string");
    // (Sagebrush boxes this one as a 0-d array, which gets the float sentinel -7.25.)
    const masked = o.stmts["1"].result;
    assert.ok(masked.undefined === true || masked.bits?.[0] === "0000000000001dc0", JSON.stringify(masked));
    // The unwritten uint64 lane gets a sentinel Sagebrush can store (2**64 - 7 made it refuse).
    assert.equal(o.stmts["2"].status, "ok", JSON.stringify(o.stmts["2"]));
    assert.deepEqual(o.stmts["2"].result.bits, [5, 7]);
    // The augmented assignment's writes, as they were right after it.
    assert.deepEqual(o.stmts["3"].writes.a.bits, ["0000000000000040", "0000000000000840"]);
    assert.deepEqual(o.stmts["3"].writes.b.bits, ["0000000000000840", "0000000000000040"]);
  });
});
