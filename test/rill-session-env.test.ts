import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill's environment is a session-local synthetic one (lib/_rill/session.py, the lead's X3-R ruling): a fixed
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

test("Sys.setenv and Sys.unsetenv never write the host process's environment", { timeout: 300000 }, () => {
  const src = "import json, os, _rill\nos.environ['RILL_HOST_KEEP'] = 'kept'\n" +
    "r = _rill.run_cases([('0', 'Sys.setenv(RILL_SET_IN_R = \"v\"); Sys.unsetenv(\"RILL_HOST_KEEP\")\\n')])[0]\n" +
    "print(json.dumps([r['status'], os.environ.get('RILL_SET_IN_R'), os.environ.get('RILL_HOST_KEEP')]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, env: { ...process.env, ...HOST } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [0, null, "kept"]);
});
