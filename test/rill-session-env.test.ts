import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill's environment is a session-local synthetic one (lib/_rill/sysenv.py, the X3-R ruling): a fixed
// allow-list, nothing read from the host process, whose environment can hold secrets. Sys.setenv() and
// Sys.unsetenv() change only the session's map, and a new session starts from the allow-list again. Sagebrush's own
// version is Sys.getenv("SAGEBRUSH_VERSION"). The host's environment here is set by the test itself (two variables
// that must not be seen), never read from the machine running it.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[], env: Record<string, string>) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};
const HOST = { RILL_HOST_SECRET: "do-not-leak-7c1e", HOME: "/host/home/should/not/show" };

test("no host variable is visible: by name, in the full listing, or through a default", { timeout: 300000 }, () => {
  const res = run([
    'print(Sys.getenv("RILL_HOST_SECRET")); print(Sys.getenv("RILL_HOST_SECRET", unset = NA))\n',
    "n <- names(Sys.getenv()); print(paste(n, collapse = \",\")); print(Sys.getenv(n[n != \"SAGEBRUSH_VERSION\"], names = FALSE))\n",
    'print(Sys.getenv("HOME")); print(R.home())\n',
  ], HOST);
  assert.deepEqual(res[0], ['[1] ""\n[1] NA\n', "", 0]);
  assert.equal(res[1][2], 0);
  assert.equal(res[1][0].split("\n")[0], '[1] "HOME,LANG,R_HOME,SAGEBRUSH_VERSION,USER"');
  assert.match(res[1][0], /"\/home\/r"\s+"C\.UTF-8"\s+"\/usr\/lib\/R"\s+"r"/);
  assert.deepEqual(res[2], ['[1] "/home/r"\n[1] "/usr/lib/R"\n', "", 0]);
  for (const [out, err] of res) {
    assert.doesNotMatch(out + err, /do-not-leak|should\/not\/show|RILL_HOST_SECRET"\s*=/);
  }
});

test("Sys.setenv and Sys.unsetenv change only the session's map; a new session starts again from the allow-list", { timeout: 300000 }, () => {
  const res = run([
    'Sys.setenv(HOME = "/elsewhere", NEWVAR = "v"); print(Sys.getenv(c("HOME", "NEWVAR"))); Sys.unsetenv("LANG"); print(Sys.getenv("LANG"))\n',
    'print(Sys.getenv(c("HOME", "NEWVAR", "LANG")))\n',
    'print(Sys.getenv("SAGEBRUSH_VERSION"))\n',
  ], HOST);
  assert.deepEqual(res[0], ['        HOME       NEWVAR \n"/elsewhere"          "v" \n[1] ""\n', "", 0]);
  assert.deepEqual(res[1], ['     HOME    NEWVAR      LANG \n"/home/r"        "" "C.UTF-8" \n', "", 0]);
  assert.deepEqual(res[2], ['[1] "development"\n', "", 0]);
});

// (the host's state is set inside the child for each case, absent and present, never taken from the machine)
test("Sys.setenv and Sys.unsetenv never write the host process's environment", { timeout: 300000 }, () => {
  const src = "import json, os, _rill\nout = []\nfor before in (None, 'controlled-existing'):\n" +
    "    os.environ['RILL_HOST_KEEP'] = 'kept'\n" +
    "    if before is None: os.environ.pop('RILL_SET_IN_R', None)\n" +
    "    else: os.environ['RILL_SET_IN_R'] = before\n" +
    "    r = _rill.run_cases([('0', 'Sys.setenv(RILL_SET_IN_R = \"v\"); Sys.unsetenv(\"RILL_HOST_KEEP\")\\n')])[0]\n" +
    "    out.append([r['status'], os.environ.get('RILL_SET_IN_R'), os.environ.get('RILL_HOST_KEEP')])\n" +
    "print(json.dumps(out))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, env: { ...process.env, ...HOST } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [[0, null, "kept"], [0, "controlled-existing", "kept"]]);
});

// (the module is first-use and must not take the name of _rill.session, the function run_cell calls: a notebook's
// next cell after Sys.getenv() still runs)
test("a notebook's cells go on after the environment functions load", { timeout: 300000 }, () => {
  const src = "import json, _rill\n_rill.reset()\n" +
    "a = _rill.run_cell('invisible(Sys.getenv(\"HOME\"))')\nb = _rill.run_cell('x <- 1 + 1')\nc = _rill.run_cell('print(x)')\n" +
    "print(json.dumps([a, b, c, callable(_rill.session)]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), ["[1] 2", "[0, 0, 0, true]"]);
});

// (design §8.5) a large Sys.getenv() query reserves its result and names first: with the input built beforehand
// under an adequate allowance, a 64 KiB one refuses the query (and Sys.unsetenv's) as R's allocation error, and an
// adequate one runs them; nothing is held afterwards
test("a large Sys.getenv() query is admitted against the memory allowance", { timeout: 300000 }, () => {
  const src = "import json, _rill\nfrom _rill import mem\nout = []\nfor allow in (64 << 10, 1 << 30):\n" +
    "    _rill.reset()\n    mem._allowance = lambda: ((1 << 30) - mem.open_bytes(), None)\n" +
    "    _rill.run_cell('keys <- rep(\"HOME\", 150000)')\n" +
    "    mem._allowance = lambda a=allow: (a - mem.open_bytes(), None)\n" +
    "    s1 = _rill.run_cell('n <- length(Sys.getenv(keys))')\n" +
    "    s2 = _rill.run_cell('m <- length(Sys.unsetenv(keys))')\n" +
    "    s3 = _rill.run_cell('print(n)')\n" +
    "    out.append([s1, s2, s3, mem.open_bytes()])\n" +
    "print(json.dumps(out))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  // (low: both refused, so n is never made; adequate: both run)
  assert.deepEqual(JSON.parse(lines.pop()!), [[1, 1, 1, 0], [0, 0, 0, 0]]);
  assert.match(r.stderr, /cannot allocate vector of size/);
  assert.deepEqual(lines, ["[1] 150000"]);
});

// (and Sys.getenv(character(0)), which builds every variable's "NAME=value": its strings are charged too, so two long
// values under a 64 KiB allowance refuse the query as R's allocation error, and run under an adequate one)
test("Sys.getenv(character(0)) charges its strings to the memory allowance", { timeout: 300000 }, () => {
  const src = "import json, _rill\nfrom _rill import mem\nout = []\nfor allow in (64 << 10, 1 << 30):\n" +
    "    _rill.reset()\n    mem._allowance = lambda: ((1 << 30) - mem.open_bytes(), None)\n" +
    "    _rill.run_cell('v <- paste(rep(\"x\", 600000), collapse = \"\"); Sys.setenv(RILL_Z = v, RILL_A = v)')\n" +
    "    mem._allowance = lambda a=allow: (a - mem.open_bytes(), None)\n" +
    "    s1 = _rill.run_cell('x <- Sys.getenv(character(0))')\n" +
    "    out.append([s1, mem.open_bytes()])\n" +
    "print(json.dumps(out))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop()!), [[1, 0], [0, 0]]);
  assert.match(r.stderr, /cannot allocate vector of size/);
});
