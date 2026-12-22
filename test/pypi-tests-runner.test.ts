import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// pypi-tests/run.py's gates (pypi-tests/README.md), on a made-up package
// "demo" run by stand-ins for CPython and Sagebrush: Python wrappers around
// the real harness that, on request, fail a test with a known error, exit
// nonzero or write to stderr after printing every record. A known
// difference passes only as exactly its recorded line, and a child's run
// counts only if it exits 0 with nothing on stderr (the correctness review's TEST-DB4-1, -2).
const repo = join(__dirname, "..", "..");
const top = mkdtempSync(join(tmpdir(), "sb-pypi-runner-"));
const tests = join(top, "tests"), packages = join(top, "packages"), up = join(tests, "demo", "upstream");
mkdirSync(up, { recursive: true });
mkdirSync(join(packages, "pypi-demo", "py"), { recursive: true });
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const upstream: Record<string, string> = {
  "__init__.py": "def imported_helper():\n    assert 3 * 7 == 21\n",
  "test_demo.py": [
    "import os",
    "from upstream import imported_helper as testcase",
    "async def test_async():",
    "    assert 2 + 3 == 5",
    "def test_ok():",
    "    print('fake.test: ok')",
    "    print('test_demo.test_ok: okay')",
    "    assert 1 + 1 == 2",
    "def test_known():",
    "    if os.environ.get('FAKE_SB'):",
    "        raise AttributeError(os.environ.get('FAKE_MESSAGE', \"module 'gc' has no attribute 'get_objects'\"))",
    "",
  ].join("\n"),
};
for (const [f, t] of Object.entries(upstream)) writeFileSync(join(up, f), t);
writeFileSync(join(tests, "demo", "SOURCE.json"), JSON.stringify({
  project: "demo", version: "1.0.0", archive: { url: "https://example.invalid/demo.tar.gz", sha256: "0".repeat(64), root: "demo-1.0.0/tests" },
  license: "MIT", files: Object.fromEntries(Object.entries(upstream).map(([f, t]) => [f, sha(t)])),
}));
// (a stand-in: runs the harness as given, then, as its environment asks,
// writes a fatal line to stderr and exits with that code)
const wrapper = (marker: string) => [
  "import contextlib, io, os, runpy, sys",
  marker,
  "sys.argv = sys.argv[1:]",
  "capture = io.StringIO()",
  "with contextlib.redirect_stdout(capture): runpy.run_path(sys.argv[0], run_name='__main__')",
  "lines = capture.getvalue().splitlines(True)",
  "if os.environ.get('FAKE_' + WHO + '_DROP_CHANNEL'): lines = [line for line in lines if not line.startswith(os.environ.get('PYPI_TEST_RECORD_PREFIX', 'NO_PREFIX'))]",
  "record_lines = [i for i, line in enumerate(lines) if line.startswith(os.environ.get('PYPI_TEST_RECORD_PREFIX', 'NO_PREFIX')) and line.lstrip().endswith(']\\n')]",
  "if os.environ.get('FAKE_' + WHO + '_DROP_RECORD') and record_lines: del lines[record_lines[0]]",
  "if os.environ.get('FAKE_' + WHO + '_DUP_RECORD') and record_lines: lines.insert(record_lines[0], lines[record_lines[0]])",
  "sys.stdout.write(''.join(lines))",
  "sys.stdout.flush()",
  "p = os.environ.get('FAKE_' + WHO + '_STDERR')",
  "if p: sys.stderr.write(p + '\\n')",
  "os._exit(int(os.environ.get('FAKE_' + WHO + '_EXIT', '0')))",
  "",
].join("\n");
writeFileSync(join(top, "cp.py"), wrapper("WHO = 'CP'"));
writeFileSync(join(top, "sb.py"), wrapper("WHO = 'SB'; os.environ['FAKE_SB'] = '1'"));
const known = (message: string) =>
  writeFileSync(join(packages, "pypi-demo", "known.json"), JSON.stringify({ tests: [{ test: "test_demo.test_known", error: "AttributeError", message, reason: "a stand-in for a test no Sagebrush could pass" }] }));
function runner(args: string[], env: Record<string, string> = {}): { status: number | null; out: string } {
  const r = spawnSync("python3", [join(repo, "pypi-tests", "run.py"), ...args], {
    encoding: "utf8",
    env: { ...process.env, PYPI_TESTS_DIR: tests, PYPI_TESTS_PACKAGES: packages, PYPI_TESTS_CPYTHON: JSON.stringify(["python3", join(top, "cp.py")]), PYPI_TESTS_SAGEBRUSH: JSON.stringify(["python3", join(top, "sb.py")]), ...env },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}
const expected = join(tests, "demo", "expected.out");
const excluded = join(tests, "demo", "excluded.json");
const cleanExpected = "test_demo.test_async: skipped\ntest_demo.test_known: ok\nfake.test: ok\ntest_demo.test_ok: okay\ntest_demo.test_ok: ok\ntest_demo.testcase: ok\n";
const excludedExpected = "test_demo.test_async: skipped\ntest_demo.test_known: ok\ntest_demo.test_ok: excluded\ntest_demo.testcase: ok\n";

test("pypi-tests/run.py: --refresh writes CPython's records, and only from a clean exit", () => {
  writeFileSync(expected, "KEEP ORIGINAL\n");
  const absent = runner(["--refresh", "demo"], { FAKE_CP_DROP_CHANNEL: "1" });
  assert.equal(absent.status, 1, absent.out);
  assert.match(absent.out, /missing harness inventories/);
  assert.equal(readFileSync(expected, "utf8"), "KEEP ORIGINAL\n");
  const missing = runner(["--refresh", "demo"], { FAKE_CP_DROP_RECORD: "1" });
  assert.equal(missing.status, 1, missing.out);
  assert.match(missing.out, /missing harness records/);
  assert.equal(readFileSync(expected, "utf8"), "KEEP ORIGINAL\n");
  const duplicate = runner(["--refresh", "demo"], { FAKE_CP_DUP_RECORD: "1" });
  assert.equal(duplicate.status, 1, duplicate.out);
  assert.match(duplicate.out, /duplicate harness record/);
  assert.equal(readFileSync(expected, "utf8"), "KEEP ORIGINAL\n");
  const bad = runner(["--refresh", "demo"], { FAKE_CP_EXIT: "23", FAKE_CP_STDERR: "Fatal Python error: simulated" });
  assert.equal(bad.status, 1, bad.out);
  assert.match(bad.out, /CPython exited with 23: Fatal Python error: simulated/);
  const ok = runner(["--refresh", "demo"]);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(readFileSync(expected, "utf8"), cleanExpected);
  const noisy = runner(["--refresh", "demo"], { FAKE_CP_STDERR: "Fatal: simulated" });
  assert.equal(noisy.status, 1, noisy.out);
  assert.match(noisy.out, /CPython wrote to stderr: Fatal: simulated/);
  assert.equal(readFileSync(expected, "utf8"), cleanExpected);
});

test("pypi-tests/run.py: named exclusions apply to both interpreters and stale names fail closed", () => {
  const reason = "this synthetic test stands in for an explicitly unsupported optional surface";
  known("module 'gc' has no attribute 'get_objects'");
  writeFileSync(excluded, JSON.stringify({ tests: [{ test: "test_demo.test_ok", reason }] }));
  const refresh = runner(["--refresh", "demo"]);
  assert.equal(refresh.status, 0, refresh.out);
  assert.equal(readFileSync(expected, "utf8"), excludedExpected);
  const ok = runner(["demo"]);
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, /demo 1\.0\.0: 4 tests \(2 passed, 1 skipped, 1 excluded\), CPython and Sagebrush identical/);

  writeFileSync(excluded, JSON.stringify({ tests: [{ test: "test_demo.test_gone", reason }] }));
  const stale = runner(["demo"]);
  assert.equal(stale.status, 1, stale.out);
  assert.match(stale.out, /excluded\.json names tests that were not run: test_demo\.test_gone/);
  unlinkSync(excluded);
});

test("pypi-tests/run.py: a known difference passes only as exactly its recorded failure, type and message (TEST-DB4-1)", () => {
  writeFileSync(expected, cleanExpected);
  known("module 'gc' has no attribute 'get_objects'");
  const ok = runner(["demo"]);
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, /demo 1\.0\.0: 4 tests \(3 passed, 1 skipped, 0 excluded\), CPython and Sagebrush identical; test_demo\.test_known fails here as known \(AttributeError\)/);
  // (the same type, another message: not the recorded failure)
  const other = runner(["demo"], { FAKE_MESSAGE: "SortedDict missing invented_bug" });
  assert.equal(other.status, 1, other.out);
  assert.match(other.out, /known\.json lists test_demo\.test_known as failing with AttributeError: module 'gc' has no attribute 'get_objects', but here: test_demo\.test_known: FAIL AttributeError: SortedDict missing invented_bug/);
  known("SortedDict missing invented_bug");
  const record = runner(["demo"]);
  assert.equal(record.status, 1, record.out);
  assert.match(record.out, /but here: test_demo\.test_known: FAIL AttributeError: module 'gc' has no attribute 'get_objects'/);
  known("module 'gc' has no attribute 'get_objects'");
});

test("pypi-tests/run.py: a child that exits nonzero, or writes to stderr, after every expected record fails the run (TEST-DB4-2)", () => {
  writeFileSync(expected, cleanExpected);
  known("module 'gc' has no attribute 'get_objects'");
  for (const [env, why] of [
    [{ FAKE_SB_EXIT: "23", FAKE_SB_STDERR: "FATAL ERROR: simulated" }, /Sagebrush exited with 23: FATAL ERROR: simulated/],
    [{ FAKE_SB_EXIT: "23" }, /Sagebrush exited with 23/],
    [{ FAKE_SB_STDERR: "FATAL ERROR: simulated" }, /Sagebrush wrote to stderr: FATAL ERROR: simulated/],
    [{ FAKE_CP_EXIT: "23" }, /CPython exited with 23/],
    [{ FAKE_CP_STDERR: "Fatal Python error: simulated" }, /CPython wrote to stderr: Fatal Python error: simulated/],
  ] as const) {
    const r = runner(["demo"], env as Record<string, string>);
    assert.equal(r.status, 1, JSON.stringify(env) + r.out);
    assert.match(r.out, why);
  }
  assert.equal(runner(["demo"]).status, 0);
});

// (--fetch on archives made here: the pinned files as regular members, then
// one past the member ceiling, then a pinned file as a symbolic link)
function archive(name: string, kind: "good" | "many" | "link"): { url: string; sha256: string } {
  const path = join(top, name);
  const py = `
import hashlib, io, json, sys, tarfile
files, kind = json.loads(sys.argv[2]), sys.argv[3]
with tarfile.open(sys.argv[1], "w:gz") as t:
    for f, text in files.items():
        i = tarfile.TarInfo("demo-1.0.0/tests/" + f)
        if kind == "link" and f == "test_demo.py":
            i.type, i.linkname = tarfile.SYMTYPE, "../../../../etc/passwd"
            t.addfile(i)
        else:
            b = text.encode(); i.size = len(b); t.addfile(i, io.BytesIO(b))
    for k in range(20001 if kind == "many" else 0):
        t.addfile(tarfile.TarInfo("demo-1.0.0/pad/%d" % k), io.BytesIO(b""))
print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())
`;
  const sha256 = execFileSync("python3", ["-c", py, path, JSON.stringify(upstream), kind], { encoding: "utf8" }).trim();
  return { url: pathToFileURL(path).href, sha256 };
}
function pinArchive(a: { url: string; sha256: string }) {
  const p = join(tests, "demo", "SOURCE.json"), src = JSON.parse(readFileSync(p, "utf8"));
  src.archive = { ...src.archive, ...a };
  writeFileSync(p, JSON.stringify(src));
}

test("pypi-tests/run.py --fetch: the pinned files from the pinned archive, a member count past its ceiling refused in one pass, links not followed (HARD-PYPI-2)", () => {
  writeFileSync(expected, cleanExpected);
  known("module 'gc' has no attribute 'get_objects'");
  pinArchive(archive("good.tar.gz", "good"));
  const ok = runner(["--fetch", "demo"]);
  assert.equal(ok.status, 0, ok.out);
  pinArchive(archive("many.tar.gz", "many"));
  const many = runner(["--fetch", "demo"]);
  assert.equal(many.status, 1, many.out);
  assert.match(many.out, /many\.tar\.gz: more than 20000 members/);
  pinArchive(archive("link.tar.gz", "link"));
  const link = runner(["--fetch", "demo"]);
  assert.equal(link.status, 1, link.out);
  assert.match(link.out, /demo-1\.0\.0\/tests\/test_demo\.py: not one regular file of at most 16777216 bytes in the archive/);
  pinArchive({ url: "https://example.invalid/demo.tar.gz", sha256: "0".repeat(64) });
});

// A package whose suite another per-PR runner gates (SOURCE.json's "gate", README.md "Two exceptions", mpmath's
// is bench/mpmath): the default run checks its pinned files and skips its suite, and a tampered pinned file, a
// wrong pinned sha or a malformed gate still fails the run (the test review's G3 and G1 on #927); named, its suite runs.
function setGate(gate: unknown) {
  const p = join(tests, "demo", "SOURCE.json"), src = JSON.parse(readFileSync(p, "utf8"));
  if (gate === undefined) delete src.gate;
  else src.gate = gate;
  writeFileSync(p, JSON.stringify(src));
}
test("pypi-tests/run.py: a gated package's pinned files are still checked, and a malformed gate fails (#927)", () => {
  writeFileSync(expected, cleanExpected);
  known("module 'gc' has no attribute 'get_objects'");
  const gate = { runner: "bench/demo/compare.py", reason: "a stand-in for a suite another per-PR runner already runs" };
  setGate(gate);
  try {
    // (intact: passes without running the suite; a Sagebrush that would fail the suite isn't run)
    const ok = runner([], { FAKE_SB_EXIT: "23" });
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /demo 1\.0\.0: pinned files checked; its suite runs per PR in bench\/demo\/compare\.py/);
    // (G3: one byte of a pinned file changed)
    const f = join(up, "test_demo.py"), keep = readFileSync(f, "utf8");
    writeFileSync(f, keep.replace("2 + 3 == 5", "2 + 3 == 6"));
    const tampered = runner([]);
    writeFileSync(f, keep);
    assert.equal(tampered.status, 1, tampered.out);
    assert.match(tampered.out, /demo 1\.0\.0: FAIL/);
    assert.match(tampered.out, /upstream\/test_demo\.py is not the pinned file/);
    // (G3: the pin itself wrong)
    const p = join(tests, "demo", "SOURCE.json"), src = JSON.parse(readFileSync(p, "utf8")), pinned = src.files["test_demo.py"];
    src.files["test_demo.py"] = "0".repeat(64);
    writeFileSync(p, JSON.stringify(src));
    const wrongPin = runner([]);
    src.files["test_demo.py"] = pinned;
    writeFileSync(p, JSON.stringify(src));
    assert.equal(wrongPin.status, 1, wrongPin.out);
    assert.match(wrongPin.out, /demo 1\.0\.0: FAIL/);
    // (G1: every malformed shape fails, with its message)
    for (const bad of [{ runner: "", reason: gate.reason }, { runner: gate.runner }, { ...gate, extra: "x" }, "bench/demo/compare.py", { runner: 1, reason: gate.reason }]) {
      setGate(bad);
      const r = runner([]);
      assert.equal(r.status, 1, JSON.stringify(bad) + r.out);
      assert.match(r.out, /SOURCE\.json "gate" must be \{"runner": \.\.\., "reason": \.\.\.\}/, JSON.stringify(bad));
    }
    // (named, the suite runs: a failing Sagebrush fails it)
    setGate(gate);
    assert.equal(runner(["demo"]).status, 0);
    assert.equal(runner(["demo"], { FAKE_SB_EXIT: "23" }).status, 1);
  } finally {
    setGate(undefined);
  }
  assert.equal(runner(["demo"]).status, 0);
});

// A known difference whose message is empty: the harness's record has no trailing space ("FAIL AttributeError",
// not "FAIL AttributeError: "), and run.py compares it the same way, so it passes as known (the test review's H1 on #927).
test("pypi-tests/run.py: a known difference with an empty message passes as exactly its record (#927)", () => {
  writeFileSync(expected, cleanExpected);
  known("");
  try {
    const ok = runner(["demo"], { FAKE_MESSAGE: "" });
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /test_demo\.test_known fails here as known \(AttributeError\)/);
    const other = runner(["demo"], { FAKE_MESSAGE: "not empty" });
    assert.equal(other.status, 1, other.out);
    assert.match(other.out, /but here: test_demo\.test_known: FAIL AttributeError: not empty/);
  } finally {
    known("module 'gc' has no attribute 'get_objects'");
  }
});
