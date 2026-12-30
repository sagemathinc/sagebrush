// Every example in the docstrings of Sagebrush's Sage library runs and
// prints what it says (lib/_pyjs_doctest.py), and the share of the public
// API with examples never goes down: test/doctest-coverage.json holds the
// counts reached so far (raise them when you add examples).
//
// The examples are also checked against real Sage, separately (Sage is an
// oracle): python3 scripts/doctest-oracle.py lib/<module>.py
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const floor: Record<string, number> = JSON.parse(readFileSync(__dirname + "/../../test/doctest-coverage.json", "utf8"));
const modules = Object.keys(floor);

// (their private functions' examples run too: seven of them have no others)
const withPrivate = new Set(["_graphics", "_sage_expr_more", "_sage_nf_embed",
  "_sage_additive_groups", "_sage_cc", "_sage_characters", "_sage_common_ring", "_sage_constants", "_sage_expr_const",
  "_sage_families", "_sage_ffmat_nf", "_sage_frac_more", "_sage_graph_orientation", "_sage_graph_plot", "_sage_groups", "_sage_matrix_poly", "_sage_member", "_sage_modsym_split",
  "_sage_order", "_sage_parts", "_sage_series_coerce"]);

for (const m of modules) {
  test(`doctests of ${m}`, () => {
    let out: string;
    try {
      out = cli("-m", "_pyjs_doctest", m, ...(m === "_sage_nt_more" ? ["--verbose"] : []), ...(withPrivate.has(m) ? ["--private"] : []));
    } catch (e: any) {
      out = String(e.stdout ?? "") + String(e.stderr ?? "");
    }
    assert.match(out, new RegExp(`^${m}: \\d+ examples, 0 failed$`, "m"), out.slice(-4000));
    // (a module with examples runs some of them: 0 examples say nothing)
    if (/^\s+sage: /m.test(readFileSync(`${__dirname}/../../lib/${m.replace(/\./g, "/")}.py`, "utf8"))) assert.doesNotMatch(out, new RegExp(`^${m}: 0 examples`, "m"));
    if (m === "_sage_nt_more") {
      for (const guard of [
        "power_mod(x + 2, 64, m)",
        "power_mod(x, 512, 2*x)",
        "power_mod(b, 24, q^12 - 1)",
      ]) {
        assert.ok(out.split("\n").some(line =>
          line.startsWith("power_mod: ") && line.includes(guard) && line.endsWith(" ok")),
        `missing power_mod guard doctest for ${guard}`);
      }
    }
  });
}

// (a module that isn't in test/doctest-coverage.json has its examples run by nothing: 16 weren't, and one example in
// _sage_groups was wrong from the day it landed)
test("every module of the Sage library with examples is in test/doctest-coverage.json", () => {
  const lib = __dirname + "/../../lib/";
  const missing = readdirSync(lib)
    .filter(f => /^(_sage_\w+|sage_all)\.py$/.test(f) && !(f.slice(0, -3) in floor) && /^\s+sage: /m.test(readFileSync(lib + f, "utf8")))
    .map(f => f.slice(0, -3));
  assert.deepEqual(missing, [], "add them with the counts that --coverage prints");
});

test("doctest coverage does not go down", () => {
  const out = cli("-m", "_pyjs_doctest", "--coverage", ...modules);
  for (const m of modules) {
    const r = new RegExp(`^${m}: (\\d+) of (\\d+) have examples`, "m").exec(out);
    assert.ok(r, `no coverage line for ${m}:\n${out}`);
    assert.ok(Number(r[1]) >= floor[m], `${m}: ${r[1]} of ${r[2]} functions have examples, fewer than the ${floor[m]} recorded in test/doctest-coverage.json`);
  }
});

// --optional= as Sage 10.10's: all runs every optional example, a list runs one whose features it names; an
// option the runner doesn't know is an error (exit 2), never ignored (the counts are sage -t's on the same file)
test("doctest --optional and unknown options", () => {
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs") as typeof import("node:fs");
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-doctest-optional-"));
  try {
    writeFileSync(join(dir, "doctest_optional_case.py"), [
      "def check():",
      '    r"""',
      "    sage: print('actual-long')  # not long time",
      "    expected-long",
      "    sage: print('actual-opt')  # not optional - audit_feature",
      "    expected-opt",
      "    sage: print('skipped-opt')  # optional - audit_feature",
      "    expected",
      "    sage: print('lt')  # long time",
      "    expected",
      '    """',
      "",
    ].join("\n"));
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-m", "_pyjs_doctest", ...args, "doctest_optional_case"], { cwd: dir, encoding: "utf8" });
    const summary = (...args: string[]) => run(...args).stdout.trim().split("\n").at(-1);
    assert.equal(summary(), "doctest_optional_case: 2 examples, 2 failed");
    assert.equal(summary("--optional=all"), "doctest_optional_case: 3 examples, 3 failed");
    assert.equal(summary("--optional=sage,audit_feature"), "doctest_optional_case: 3 examples, 3 failed");
    assert.equal(summary("--optional=sage"), "doctest_optional_case: 2 examples, 2 failed");
    // (mixed and repeated clauses: the examples Sage 10.10 selects, one failing example per tag)
    for (const [tag, args, selected] of [
      ["optional - foo; optional - bar", ["--optional=sage,foo"], 0],
      ["optional - foo; optional - bar", ["--optional=sage,foo,bar"], 1],
      ["not optional - foo; optional - bar", ["--optional=sage,bar"], 1],
      ["not optional - foo; optional - bar", ["--optional=sage,foo"], 0],
      ["optional - foo, long time", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo, long time", ["--optional=sage,foo"], 0],
      ["optional - foo, bar", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo bar", ["--optional=sage,foo"], 0],
      ["hello optional - foo", [], 1],
      ["optional - foo (needs a large dataset)", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo bar!", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo-bar", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo: why", ["--optional=sage,foo"], 1],
      // (explanations: separators inside them don't split clauses; any number of them, anywhere, with or without
      // blanks around them, is skipped; an unclosed one ends the list; "!name" never blocks; "[needs a b]" adds a, b)
      ["optional - foo (run once, then use cache) bar", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo (run once; then use cache) bar", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo (run once, then use cache) bar", ["--long", "--optional=sage,foo,bar"], 1],
      ["optional - foo(slow)bar", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo(slow)bar", ["--long", "--optional=sage,foo,bar"], 1],
      ["optional - foo(bar)(baz) baz", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo(bar)(baz) baz", ["--long", "--optional=sage,foo,baz"], 1],
      ["optional - (why) foo bar", ["--long", "--optional=sage,foo,bar"], 1],
      ["optional - (why) foo bar", ["--long", "--optional=sage,foo"], 0],
      ["optional - foo (unclosed bar", ["--optional=sage,foo"], 1],
      ["optional - foo (a, b), long time", ["--optional=sage,foo"], 0],
      ["optional - foo (a, b), long time", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo !bar", ["--long", "--optional=sage,foo"], 1],
      ["optional - foo !bar", ["--long", "--optional=sage,foo,bar"], 1],
      ["optional - !bar", ["--optional=bar"], 1],
      ["optional - foo [needs external program]", ["--optional=sage,foo"], 0],
      ["optional - foo [needs external program]", ["--optional=sage,foo,external,program"], 1],
      ["needs foo", ["--optional=sage"], 0],
      ["needs foo", ["--optional=sage,foo"], 1],
      // (an --optional= list without "sage" runs only tagged examples: optional ones it names, and long ones)
      ["", ["--optional=foo"], 0],
      ["", ["--optional=sage"], 1],
      ["optional - foo", ["--optional=foo"], 1],
      ["long time", ["--long", "--optional=foo"], 1],
      ["random", ["--optional=foo"], 0],
      ["known bug", ["--optional=bug"], 1],
      // (a tag also starts after "(" outside a feature list; inside one, an explanation swallows separators)
      ["reason (for testing; optional - foo)", [], 0],
      ["reason (for testing; optional - foo)", ["--optional=sage,foo"], 1],
      ["hello (optional - foo)", [], 0],
      ["optional - foo (x; optional - bar) baz", ["--optional=sage,foo,baz"], 1],
      // (every "[needs ...]" bracket adds its words, explanations skipped)
      ["optional - foo [needs bar (see docs)]", ["--optional=sage,foo,bar"], 1],
      ["optional - foo [needs bar] [needs baz]", ["--optional=sage,foo,bar"], 0],
      ["optional - foo [needs bar] [needs baz]", ["--optional=sage,foo,bar,baz"], 1],
      // (no --optional: as the list "sage"; a feature Sage 10.10 finds present never blocks, nor does "!name";
      // an optional tag with no feature is none)
      ["needs sage.symbolic", [], 1],
      ["needs sage.symbolic", ["--optional=foo"], 1],
      ["needs sage.rings.integer", ["--optional=sage"], 0],
      ["needs sage.libs.pari", ["--optional=sage"], 1],
      ["needs sage.matrix", [], 0],
      ["needs", [], 1],
      ["needs foo", [], 0],
      ["optional - !bar", [], 1],
      ["optional - foo !bar", [], 0],
      ["optional - (why)", [], 1],
      ["optional - (why)", ["--optional=foo"], 0],
      ["optional - foo", [], 0],
      ["known bug", [], 0],
      // ("long time" and "known bug" take their own explanation: a tag inside it is none)
      ["long time (needs foo)", ["--long", "--optional=sage"], 1],
      ["long time (optional - foo)", ["--long", "--optional=sage"], 1],
      ["long time (needs foo)", ["--optional=sage"], 0],
      ["known bug (needs foo)", ["--optional=bug"], 1],
      ["known bug (optional - foo)", ["--optional=bug"], 1],
      ["known bug (needs foo)", ["--optional=sage"], 0],
    ] as const) {
      writeFileSync(join(dir, "doctest_tag_case.py"), `def check():\n    r"""\n    sage: print('actual')${tag ? "  # " + tag : ""}\n    expected\n    """\n`);
      const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-m", "_pyjs_doctest", ...args, "doctest_tag_case"], { cwd: dir, encoding: "utf8" });
      assert.equal(r.stdout.trim().split("\n").at(-1), `doctest_tag_case: ${selected} examples, ${selected} failed`, `${tag} ${args.join(" ")}`);
    }
    // ("--" ends the options; an empty or malformed name in --optional= is an error, as in Sage 10.10)
    assert.equal(summary("--"), "doctest_optional_case: 2 examples, 2 failed");
    for (const bad of ["--optional=", "--optional=foo,", "--optional=foo bar", "--optional=sage, foo"]) {
      const r = run(bad);
      assert.equal(r.status, 1, bad);
      assert.match(r.stderr, /^ValueError: invalid optional tag '/, bad);
      assert.equal(r.stdout, "", bad);
    }
    const bogus = run("--optionall=all");
    assert.equal(bogus.status, 2);
    assert.match(bogus.stderr, /unknown option --optionall=all/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
