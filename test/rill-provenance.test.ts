import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

// Rill's corpus of recorded R outputs (design/rill.md §7.1, §7.4, §7.6): every
// case file has an output recorded by rill-tests/run.py --regen from the
// oracle, PROVENANCE.json records the oracle's environment (from inside the
// runs) and the sha256 of every case file and output, and a held-out
// directory's SHA256SUMS freezes it. Outputs come only from the oracle: a
// hand-edited output no longer matches its recorded hash. (The same checks as
// run.py --verify; the corpus replay itself is A1's.)
const root = join(__dirname, "..", "..");
const RECORD_KEYS = ["R.version.string", "platform", "locale", "timezone", "options", "namespaces"];
const OPTION_KEYS = ["width", "digits", "scipen", "OutDec"];
/** The pinned printing options (oracle.py's prelude) and the corpus's floor: the seed plus A1's held-out file. */
const PINNED_OPTIONS = { OutDec: ".", digits: 7, scipen: 0, width: 80 };
const MIN_CASES = 450;

const sha256 = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

function caseFiles(dir: string, intro = join(dir, "intro")): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...caseFiles(p, intro));
    else if (/^test_.*\.R$/.test(name) || (dir === intro && /^ch[0-9]+\.R$/.test(name))) out.push(p);
  }
  return out.sort();
}

function caseIds(p: string): string[] {
  return readFileSync(p, "utf8").split("\n").filter((l) => l.startsWith("#--")).map((l) => l.slice(3).trim());
}

/** The problems of the corpus under base (a repository root): [] when complete and consistent. */
export function checkCorpus(base: string): string[] {
  const dir = join(base, "rill-tests");
  const problems: string[] = [];
  const provPath = join(dir, "PROVENANCE.json");
  if (!existsSync(provPath)) return ["rill-tests/PROVENANCE.json is missing"];
  const prov = JSON.parse(readFileSync(provPath, "utf8"));
  const record = prov?.oracle?.record ?? {};
  for (const k of RECORD_KEYS) if (!(k in record)) problems.push(`the oracle's environment record lacks ${k}`);
  for (const k of OPTION_KEYS) if (!(k in (record.options ?? {}))) problems.push(`the oracle's options lack ${k}`);
  if (record.timezone !== undefined && record.timezone !== "UTC") problems.push(`the oracle ran in time zone ${record.timezone}, not the pinned UTC`);
  if (record.locale !== undefined && !/LC_CTYPE=C\.UTF-8/.test(record.locale)) problems.push("the oracle's locale is not the pinned C.UTF-8");
  for (const [k, v] of Object.entries(PINNED_OPTIONS)) {
    if (record.options && k in record.options && record.options[k] !== v) problems.push(`the oracle's option ${k} is ${JSON.stringify(record.options[k])}, not the pinned ${JSON.stringify(v)}`);
  }
  const total = Object.values((prov.files ?? {}) as Record<string, { cases: number }>).reduce((n, e) => n + (e.cases ?? 0), 0);
  if (total < MIN_CASES) problems.push(`the corpus has ${total} cases, fewer than its floor of ${MIN_CASES}`);
  const files = caseFiles(dir).map((p) => relative(base, p).split("\\").join("/"));
  const listed = Object.keys(prov.files ?? {});
  for (const f of [...new Set([...files, ...listed])].sort()) {
    const e = prov.files?.[f];
    const p = join(base, f), out = p.slice(0, -2) + ".out.json";
    if (!e) { problems.push(`${f}: not in PROVENANCE.json`); continue; }
    if (!files.includes(f)) { problems.push(`${f}: in PROVENANCE.json but missing`); continue; }
    if (!existsSync(out)) { problems.push(`${f}: no recorded output`); continue; }
    if (sha256(p) !== e.r_sha256) problems.push(`${f}: changed since it was recorded`);
    if (sha256(out) !== e.out_sha256) problems.push(`${f}: its output differs from the recorded hash`);
    const got = JSON.parse(readFileSync(out, "utf8")).cases.map((c: { id: string }) => c.id);
    if (JSON.stringify(got) !== JSON.stringify(caseIds(p))) problems.push(`${f}: case ids differ from its output's`);
    if (got.length !== e.cases) problems.push(`${f}: case count differs from PROVENANCE.json`);
  }
  const held = join(dir, "heldout");
  if (existsSync(held)) {
    for (const phase of readdirSync(held)) {
      const sums = join(held, phase, "SHA256SUMS");
      if (!existsSync(sums)) { problems.push(`heldout/${phase}: not frozen (no SHA256SUMS)`); continue; }
      const named = new Set<string>();
      for (const line of readFileSync(sums, "utf8").split("\n").filter((l) => l.trim())) {
        const [h, name] = line.split(/\s+/);
        named.add(name);
        const q = join(held, phase, name);
        if (!existsSync(q) || sha256(q) !== h) problems.push(`heldout/${phase}/${name}: does not match its frozen SHA256SUMS`);
      }
      for (const name of readdirSync(join(held, phase))) {
        if (/^test_.*\.(R|out\.json)$/.test(name) && !named.has(name)) problems.push(`heldout/${phase}/${name}: not in its SHA256SUMS`);
      }
    }
  }
  return problems;
}

test("the corpus of recorded R outputs is complete and its outputs come from the oracle", () => {
  assert.deepEqual(checkCorpus(root), []);
});

test("the corpus includes A1's held-out file, recorded by an identified R version", () => {
  const prov = JSON.parse(readFileSync(join(root, "rill-tests", "PROVENANCE.json"), "utf8"));
  assert.match(prov.oracle.record["R.version.string"], /^R version \d+\.\d+\.\d+/);
  assert.ok(Object.keys(prov.files).includes("rill-tests/heldout/a1/test_1.R"));
});

// (controls: each check fails when its rule is broken, on a copy of the corpus.  Every copy is removed when the
// file's tests end, so a run leaves nothing in the temporary directory; they were left behind before, ~1.6 MB each)
const copies: string[] = [];
function copyCorpus(from = root): string {
  const base = mkdtempSync(join(tmpdir(), "rill-prov-"));
  copies.push(base);
  // (through a link the controls would write outside the copy: rill-tests itself may be one and is followed, one
  // inside it is refused, as cpSync's `dereference` leaves it a link)
  const filter = (p: string) => { assert.ok(!lstatSync(p).isSymbolicLink(), `${p} is a link`); return true; };
  cpSync(realpathSync(join(from, "rill-tests")), join(base, "rill-tests"), { recursive: true, filter });
  return base;
}
function removeCopies() {
  for (const d of copies) rmSync(d, { recursive: true, force: true });
}
// (also when a name filter skips the last test below)
after(removeCopies);
const edit = (p: string, f: (s: string) => string) => writeFileSync(p, f(readFileSync(p, "utf8")));
const has = (problems: string[], re: RegExp) => assert.ok(problems.some((x) => re.test(x)), problems.join("\n") || "no problems");

test("the controls' copy of the corpus is a real one where rill-tests is a link, and a link inside it is refused", () => {
  const base = mkdtempSync(join(tmpdir(), "rill-prov-"));
  copies.push(base);
  mkdirSync(join(base, "real", "arith"), { recursive: true });
  writeFileSync(join(base, "real", "arith", "test_1.R"), "1\n");
  mkdirSync(join(base, "tree"));
  symlinkSync(join(base, "real"), join(base, "tree", "rill-tests"));
  const b = copyCorpus(join(base, "tree"));
  edit(join(b, "rill-tests", "arith", "test_1.R"), (s) => s + "2\n");
  assert.equal(readFileSync(join(base, "real", "arith", "test_1.R"), "utf8"), "1\n");
  for (const [to, link] of [["arith", "vec"], ["arith/test_1.R", "arith/test_2.R"]]) {
    symlinkSync(join(base, "real", to), join(base, "real", link));
    assert.throws(() => copyCorpus(join(base, "tree")), /is a link/);
    rmSync(join(base, "real", link));
  }
});

test("control: a hand-edited output is caught", () => {
  const b = copyCorpus();
  edit(join(b, "rill-tests", "arith", "test_1.out.json"), (s) => s.replace('"[1] 3\\n"', '"[1] 4\\n"'));
  has(checkCorpus(b), /arith\/test_1\.R: its output differs/);
});

test("control: a case file changed after recording is caught", () => {
  const b = copyCorpus();
  edit(join(b, "rill-tests", "vec", "test_1.R"), (s) => s + "1 + 1\n");
  has(checkCorpus(b), /vec\/test_1\.R: changed since it was recorded/);
});

test("control: an incomplete environment record is caught, key by key", () => {
  for (const k of RECORD_KEYS) {
    const b = copyCorpus();
    edit(join(b, "rill-tests", "PROVENANCE.json"), (s) => { const j = JSON.parse(s); delete j.oracle.record[k]; return JSON.stringify(j); });
    has(checkCorpus(b), new RegExp(`lacks ${k.replace(".", "\\.")}`));
  }
  for (const k of OPTION_KEYS) {
    const b = copyCorpus();
    edit(join(b, "rill-tests", "PROVENANCE.json"), (s) => { const j = JSON.parse(s); delete j.oracle.record.options[k]; return JSON.stringify(j); });
    has(checkCorpus(b), new RegExp(`options lack ${k}`));
  }
});

test("control: an unpinned time zone or locale is caught", () => {
  const b = copyCorpus();
  edit(join(b, "rill-tests", "PROVENANCE.json"), (s) => { const j = JSON.parse(s); j.oracle.record.timezone = "America/Los_Angeles"; j.oracle.record.locale = "LC_CTYPE=en_US.UTF-8"; return JSON.stringify(j); });
  const p = checkCorpus(b);
  has(p, /not the pinned UTC/);
  has(p, /not the pinned C\.UTF-8/);
});

test("control: a case file without a recorded output, or unlisted, is caught", () => {
  const b = copyCorpus();
  writeFileSync(join(b, "rill-tests", "na", "test_2.R"), "#-- new\n1\n");
  has(checkCorpus(b), /na\/test_2\.R: not in PROVENANCE\.json/);
});

test("control: an edited or unlisted held-out file is caught", () => {
  const b = copyCorpus();
  edit(join(b, "rill-tests", "heldout", "a1", "test_1.R"), (s) => s.replace("#-- clo-1", "#-- clo-1x"));
  has(checkCorpus(b), /heldout\/a1\/test_1\.R: does not match its frozen SHA256SUMS/);
  const c = copyCorpus();
  writeFileSync(join(c, "rill-tests", "heldout", "a1", "test_2.R"), "#-- late\n1\n");
  has(checkCorpus(c), /heldout\/a1\/test_2\.R: not in its SHA256SUMS/);
});

// (the test review's #835 survivors: a control per rule, each asserting that rule's own message)
const provEdit = (b: string, f: (j: any) => void) =>
  edit(join(b, "rill-tests", "PROVENANCE.json"), (s) => { const j = JSON.parse(s); f(j); return JSON.stringify(j); });

test("control: case ids that differ from the output's are caught", () => {
  const b = copyCorpus();
  edit(join(b, "rill-tests", "logic", "test_1.out.json"), (s) => s.replace('"id": "logic-1"', '"id": "logic-x"'));
  has(checkCorpus(b), /logic\/test_1\.R: case ids differ from its output's/);
});

test("control: a case count that differs from PROVENANCE.json is caught", () => {
  const b = copyCorpus();
  provEdit(b, (j) => { j.files["rill-tests/glm/test_1.R"].cases += 1; });
  has(checkCorpus(b), /glm\/test_1\.R: case count differs from PROVENANCE\.json/);
});

test("control: a listed case file that is missing is caught", () => {
  const b = copyCorpus();
  for (const f of ["test_1.R", "test_1.out.json"]) rmSync(join(b, "rill-tests", "rng", f));
  has(checkCorpus(b), /rng\/test_1\.R: in PROVENANCE\.json but missing/);
});

test("control: a listed case file without its recorded output is caught", () => {
  const b = copyCorpus();
  rmSync(join(b, "rill-tests", "list", "test_1.out.json"));
  has(checkCorpus(b), /list\/test_1\.R: no recorded output/);
});

test("control: a held-out phase without SHA256SUMS is caught", () => {
  const b = copyCorpus();
  mkdirSync(join(b, "rill-tests", "heldout", "a2"));
  writeFileSync(join(b, "rill-tests", "heldout", "a2", "test_1.R"), "#-- h\n1\n");
  has(checkCorpus(b), /heldout\/a2: not frozen \(no SHA256SUMS\)/);
});

test("control: an option recorded with another value is caught, option by option", () => {
  const changed: Record<string, unknown> = { width: 100, digits: 3, scipen: 999, OutDec: "," };
  for (const [k, v] of Object.entries(changed)) {
    const b = copyCorpus();
    provEdit(b, (j) => { j.oracle.record.options[k] = v; });
    has(checkCorpus(b), new RegExp(`option ${k} is .*not the pinned`));
  }
});

test("control: a corpus below its floor is caught", () => {
  // (every visible area's files removed but arith's: below the floor however the corpus has grown since A0)
  const b = copyCorpus();
  const gone: string[] = [];
  for (const area of readdirSync(join(b, "rill-tests"))) {
    const dir = join(b, "rill-tests", area);
    if (area === "arith" || area === "heldout" || !statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir)) if (/^test_\d+\.(R|out\.json)$/.test(f)) {
      rmSync(join(dir, f));
      if (f.endsWith(".R")) gone.push(`rill-tests/${area}/${f}`);
    }
  }
  provEdit(b, (j) => { for (const f of gone) delete j.files[f]; });
  has(checkCorpus(b), /fewer than its floor of 450/);
});

// (last in the file: the controls' copies are all removed, and none is left behind)
test("the controls' corpus copies are removed when they finish", () => {
  assert.ok(copies.length > 0, "the controls made their copies");
  removeCopies();
  assert.deepEqual(copies.filter((d) => existsSync(d)), []);
});

// An error or warning header can show a line of one of R's own functions: --regen records the message alone, unless the
// call is the program's own; a printed function or condition is refused, by the case's name.  (The calls are made up.)
test("control: --regen takes a call that isn't the program's out of a header", () => {
  const src = `
import importlib.util, json, os, sys
base = sys.argv[1]
spec = importlib.util.spec_from_file_location("run", os.path.join(base, "rill-tests", "run.py"))
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)
f = "rill-tests/arith/test_990.R"
p = os.path.join(base, f)
open(p, "w").write("#-- a\\nfoo('x', 1 + 2i)  # inner(zz)\\n?foo\\n#-- b\\ng <- function(u) stop(u)\\ng(2)\\n")
prov = run.load_prov()
record = json.dumps(prov["oracle"]["record"])
for out, err, *more in json.loads(sys.argv[2]):
    second, status = more[:1], more[1] if len(more) > 1 else 1
    if os.path.exists(run.out_path(p)):
        os.remove(run.out_path(p))
    results = [{"file": f, "id": i, "stdout": o, "stderr": e, "status": status, "provenance": record}
               for i, o, e in (("a", out, err), ("b", "".join(second), "Error in g(2) : 2\\n"))]
    try:
        run.record_results(prov, [p], [0, 0], results, False)
        a, b = json.load(open(run.out_path(p)))["cases"]
        print(json.dumps([a["stderr"] or a["stdout"], b["stderr"]]))
    except SystemExit as e:
        print(json.dumps(["refused: %s" % e, os.path.exists(run.out_path(p))]))
`;
  const own = 'Error in foo("x", 1 + (0+2i)) : bad\nIn addition: Warning message:\nIn foo.character("x", 1 + (0+2i)) : bad\n';
  const cases: [string, string, string, number?][] = [
    // (a program that didn't end in an error: every header is try()'s; an apply's FUN with other arguments than R's own)
    ["", "Error in inner(zz) : bad\n", "Error : bad\n", 0],
    ["", "Error in FUN(inner(zz), u) : bad\n", "Error: bad\n"], ["", "Error in FUN(X[[i]], ...) : bad\n", "Error in FUN(X[[i]], ...) : bad\n"],
    ["", "Error in inner(zz) : bad\nCalls: foo -> inner\nExecution halted\n", "Error: bad\nExecution halted\n"],
    ["", "Error in if (zz) y : \n  bad\n", "Error: bad\n"],
    ["", "Error in foo(zz) : bad\n", "Error: bad\n"],
    ["", "Warning message:\nIn inner(zz) : bad\n", "Warning message:\nbad \n"],
    ["", 'Warning messages:\n1: In foo("x", 1 + (0+2i)) : fine\n2: In zz <- inner(1) :\n  bad\n  more\n', 'Warning messages:\n1: In foo("x", 1 + (0+2i)) : fine\n2: bad\n  more \n'],
    ["", "Error: bad\n", "Error: bad\n"], ["", own, own],
    // (a call of values alone, as do.call() makes one, is no line of a function)
    ["", "Error in c(1, 2) : bad\nIn addition: Warning message:\nIn c(1, 2) : bad\n", "Error in c(1, 2) : bad\nIn addition: Warning message:\nIn c(1, 2) : bad\n"],
    ["", "Error in `foo()`:\n! bad\n", "Error in `foo()`:\n! bad\n"],
    // (try()'s text for an error without a call; " : " in a string of the call; a message's own "Calls: " line)
    ["", 'Error in inner("p : q") : bad\nError in inner(zz) : \n  worse\nCalls: none\nmore\nCalls: foo -> inner\n', "Error : bad\nError: worse\nCalls: none\nmore\n"],
    ["", 'Error in inner("x : y", 1) : bad : worse\n', "Error: bad : worse\n"],
    // (a bare error at the end: the one before it is try()'s; a header after an unfinished line; a warning of two lines)
    ["", "Error in inner(zz) : bad\nError: worse\n", "Error : bad\nError: worse\n"],
    ["", "checking Error in inner(zz) : bad\nCalls: foo -> inner\nExecution halted\n", "checking Error: bad\nExecution halted\n"],
    ["", "Warning message:\nIn inner(zz) : one\ntwo\n", "Warning message:\none\ntwo \n"],
    // (the program's names in another call; R's assignment to a copy, where the program assigns nothing)
    ["", 'Error in foo("x", 1 + 3) : bad\n', "Error: bad\n"],
    ["", "Error in foo(inner) : bad\n", "Error: bad\n"], ["", "Error in x + 2i : bad\n", "Error: bad\n"],
    ["", "Error in `names<-`(`*tmp*`, value = zz) : bad\nCalls: foo\n", "Error: bad\n"],
    // (a warning at once; more than ten warnings, which R only counts; a report after an unfinished line and one after an error)
    ["", "Warning in inner(zz) : bad\nWarning in inner(zz) :\n  worse\n", "Warning: bad\nWarning: worse\n"],
    ["", "There were 12 warnings (use warnings() to see them)\n", "There were 12 warnings (use warnings() to see them)\n"],
    ["", "checking Warning message:\nIn inner(zz) : bad\n", "checking Warning message:\nbad \n"],
    ["", "Error in inner(zz) : bad\nIn addition: Warning messages:\n1: In inner(zz) : one\n2: In inner(zz) : two\n", "Error: bad\nIn addition: Warning messages:\n1: one \n2: two \n"],
    ["In data : missing\n", "", "In data : missing\n"],
    // (a help page: its topic and package)
    ["[1] 1\nsolve     package:base     R Documentation\n\n_\bA\n\n     text\n", "", "[1] 1\n[help page: solve, package base]\n"],
    ["Help files with alias or title matching \u2018solve\u2019 using fuzzy\nmatching:\n\nu::v   W\n", "", "[help search: solve]\n"],
  ];
  const refused: [string, string][] = [["_\bU_\bs_\ba_\bg_\be:\n", ""], ["Vignettes in package u:\n", ""], ["inner(FUN = u, ..., SIMPLIFY = FALSE)\n", ""], ["<bytecode: 0x1>\n", ""], ["<environment: namespace:base>\n", ""], ["<simpleError in x$y: bad>\n", ""], ["<simpleError in inner(zz): bad>\n", ""], ["Error in inner(zz) : bad\n", ""], ["", "u .Internal(inner(zz))\n"],
    // (warnings' headers that no masking reached: a report or an immediate header in printed output, or one after an unfinished line)
    ["Warning message:\nIn inner(zz) : bad\n", ""], ["Warning messages:\n1: In foo(\"x\", 1 + (0+2i)) : fine\n2: In inner(zz) :\n  bad\n", ""], ["", "checking Warning in inner(zz) : bad\n"]];
  // (a help page in a case whose last call doesn't ask for one: what the case prints after it would be lost)
  const page = "solve     package:base     R Documentation\n\n[1] 42\n";
  const b = copyCorpus();
  const r = spawnSync("python3", ["-I", "-c", src, b, JSON.stringify([...cases.map(([o, e, , status]) => [o, e, "", status ?? 1]), ...refused, ["", "", page]])], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n").filter((l) => l.startsWith("[")).map((l) => JSON.parse(l));
  const no = ["refused: nothing recorded: R's output may show source of its own functions; use conditionMessage(e) in: rill-tests/arith/test_990.R#a", false];
  assert.deepEqual(lines, [...cases.map((c) => [c[2], "Error in g(2) : 2\n"]), ...refused.map(() => no), [no[0].toString().replace(/#a$/, "#b"), false]]);
});

// Programs with headers of their own: comments, strings, rightward assignments, warnings printed at once, and help pages.
// (The inner calls are made up.  t(program, stderr, recorded stderr, failed, refused); the script prints what differs.)
test("control: --regen tells a program's own headers, messages and help searches from R's", () => {
  const src = `
import os, sys
sys.path.insert(0, os.path.join(sys.argv[1], "rill-tests"))
import run
H=run.plain_headers; bad=0
def t(code,a,b,f=True,src=False):
    global bad
    x=H(code,a,f); y=run.shows_r_source(code,"",x)
    if x!=b or y!=src: bad+=1; print('BAD',repr(code),repr(x),y)
t('foo("bad") # Error in date','Error in inner(zz) : m\\nCalls: foo -> inner\\nExecution halted\\n','Error: m\\nExecution halted\\n')
t('foo()','Warning in inner(zz) : m\\n','Warning: m\\n',False); t('foo()','Warning in inner("a : b") :\\n  m\\nWarning in foo() : n\\n','Warning: m\\nWarning in foo() : n\\n',False)
t('x <- 1; numeric(0) -> x[1]','Error in x[1] <- numeric(0) : m\\n','Error in x[1] <- numeric(0) : m\\n')
t('"z" -> x$a[1]','Warning message:\\nIn \`[<-.factor\`(\`*tmp*\`, 1, value = "z") : m\\n','Warning message:\\nIn \`[<-.factor\`(\`*tmp*\`, 1, value = "z") : m\\n',False)
t('3 ->> y[[1]]; z','Error in y[[1]] <<- 3 : m\\n','Error in y[[1]] <<- 3 : m\\n')
t('3 -> y','Error in q[1] <- 3 : m\\n','Error: m\\n')
for m in ('Backtrace:\\n  step','Warning messages:\\nnone','Error in inner(zz) : own','Warning in inner(zz) : own','Warning message:\\nIn inner(zz) : own'):
    t('message("%s")'%m.replace('\\n','\\\\n'),m+'\\n',m+'\\n',False)
t('d()','Error in \`d()\`:\\n! bad\\nBacktrace:\\n    x\\n 1. inner(zz)\\nExecution halted\\n','Error in \`d()\`:\\n! bad\\nExecution halted\\n')
t('message(paste0("Back", "trace:"), " step")','Backtrace:\\n  step\\n','Backtrace:\\n  step\\n',False,True)
t('t2(d, z = 1)','Warning message:\\nbad \\nBacktrace:\\n 1. inner(zz)\\n','Warning message:\\nbad \\nBacktrace:\\n 1. inner(zz)\\n',False,True)
t('d <- foo(g = 1:2); t2(d, z = 1:3)','Error in foo(list(g = 1:2), z = 1:3) : m\\n','Error: m\\n')
t('d <- foo(g = 1:2); do.call(foo, list(d, 3))','Error in foo(list(g = 1:2), 3) : m\\n','Error in foo(list(g = 1:2), 3) : m\\n')
t('foo(1, t = "\\\\u2003")','Error in foo(1, t = " ") : m\\n','Error in foo(1, t = " ") : m\\n')
t('message("Backtrace"); d()','Backtrace\\nError in \`d()\`:\\n! bad\\nBacktrace:\\n 1. inner(zz)\\n','Backtrace\\nError in \`d()\`:\\n! bad\\nBacktrace:\\n 1. inner(zz)\\n',src=True)
t('cat("Error in", "u : "); foo()','Error in inner(zz) : m\\n','Error in inner(zz) : m\\n',src=True)
t('message("Warning message:"); foo()','Warning message:\\nWarning message:\\nIn inner(zz) : m\\n','Warning message:\\nWarning message:\\nIn inner(zz) : m\\n',False,True)
t('message("a"); try(warning("one\\\\ntwo"))','a\\nWarning message:\\nIn inner(zz) : one\\ntwo\\n','a\\nWarning message:\\none\\ntwo \\n',False)
t('g(); message("after")','Warning message:\\nIn inner(zz) : one\\nafter\\n','Warning message:\\none \\nafter\\n',False)
P = run.plain_pages
for c,o,w,l in (('??"a b"','Help files with alias or title matching \\u2018a\\nb\\u2019 using fuzzy\\nx\\n','[help search: a b]\\n',True),
  ('??plot','Vignettes with name or title matching \\u2018plot\\u2019 u\\nq\\nDemos with name matching \\u2018plot\\u2019\\nz\\nHelp files with t matching \\u2018plot\\u2019\\n','[help search: plot]\\n',True),
  ('?solve; 42','solve   package:base   R Documentation\\n\\nx\\n[1] 42\\n','[help page: solve, package base]\\n',False),('x <- 1\\nhelp(solve)\\n# end\\n','solve   package:base   R Documentation\\n','[help page: solve, package base]\\n',True)):
    if P(o)!=w or run._help_last(c)!=l: bad+=1; print('BAD',c,repr(P(o)),run._help_last(c))
# (a page runs to the next or to the end: whatever prints beside help would be lost, so such a case is refused)
for c,l in (('{ print(help(foo)); print(42) }',False),('print(help(foo)); print(42); help(foo)',False),('help(foo, print(42))',False),('f <- function() { help(foo); 42 }; f()',False),
  ('x <- help(foo); print(42)',False),('print(help(foo))',True),('x <- 1; print(x); help("a", package = c("u", "v")); ?u::b',True),('??"a b"',True)):
    if run._help_last(c)!=l: bad+=1; print('BAD help',c)
if not run.shows_page('\\t\\tInformation on package \\u2018u\\u2019\\n'): bad+=1; print('BAD info')
# (calls R writes from the program's: a pipe's, a method's beside a call of the method, and values in another spelling)
t('x |> foo()','Warning message:\\nIn foo(x) : m\\n','Warning message:\\nIn foo(x) : m\\n',False)
t('print.u(1); print(y)','Warning message:\\nIn print.u(y) : m\\n','Warning message:\\nIn print.u(y) : m\\n',False)
t('foo("x"); label <- "do.call"','Warning message:\\nIn foo(1) : m\\n','Warning message:\\nm \\n',False)
t('do.call(foo, list(1)); foo(2)','Warning message:\\nIn foo(1) : m\\n','Warning message:\\nIn foo(1) : m\\n',False)
for w,h in (('"\\\\u0061}"','"a}"'),('"\\\\U00002003"','"\\u2003"'),('"\\\\x61"','"a"'),('"\\\\141"','"a"'),('"\\\\u{61}"','"a"'),('"\\\\u000a"','"\\\\n"'),('0x1p-1','0.5'),('0x1.8p1','3'),('0x10L','16L'),('1e400','Inf')):
    t('foo(%s)'%w,'Warning message:\\nIn foo(%s) : m\\n'%h,'Warning message:\\nIn foo(%s) : m\\n'%h,False)
# (what the last check finds: a header past a message's line that looks like a report's end, one after an unfinished
# word, one in printed output, a backtrace there, and last.warning's calls)
for c,o,e in (('message("Warning message:"); foo()','','Warning message:\\nWarning messages:\\n1: oops\\nError occurred \\n2: In inner(zz) : m\\n'),
  ('foo()','','checkingWarning in inner(zz) : m\\n'),('foo(1); w <- warnings; print(w())','Warning message:\\nIn foo(numeric(0), a = FALSE) : m\\n',''),
  ('cat("Back", "trace:")','Backtrace:\\n  step\\n',''),('foo(1); print(last.warning[[1]])','foo(numeric(0), a = FALSE)\\n','')):
    if not run.shows_r_source(c,o,e): bad+=1; print('BAD accepted',c)
# (what a program writes to stderr itself is looked at as its printed output is; R's own messages name functions too)
E = 'e <- tryCatch(foo(), error = identity); '
for c,e,no in ((E+'message(deparse(conditionCall(e)))','inner(zz)\\n',True),(E+'message(deparse(conditionCall(e)))','foo()\\n',False),
  (E+'write(format(conditionCall(e)), stderr())','if (zz) y\\n',True),(E+'stop(deparse(conditionCall(e)))','Error: zz$y\\nExecution halted\\n',True),
  ('message(deparse(sys.calls()))','inner(zz)\\n',True),('message("see inner(zz)")','see inner(zz)\\n',False),('foo()','Error: use inner(zz) first\\n',False)):
    if run.shows_r_source(c,'',e) != no: bad+=1; print('BAD stderr',c,repr(e))
print('bad',bad)
`;
  const r = spawnSync("python3", ["-I", "-B", "-c", src, root], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "bad 0\n");
});
