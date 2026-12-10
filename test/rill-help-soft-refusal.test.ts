import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// help(), ?, example(), demo(), help.start() and help.search() are soft refusals (lib/_rill/helpstub.py): R prints its
// documentation and runs its examples, GPL text Sagebrush doesn't include, so these can never match R. Each writes one
// note to stderr, in the form the R corpus runner counts as a refusal ("... not implemented in Sagebrush ..."), returns
// invisible NULL, and the session goes on. The topic is never evaluated, as R reads it as a name. (No corpus case: its
// recording would be R's help text.)

const CLI = __dirname + "/../src/cli.js";
const RUN = "import json, _rill\nprogs = json.loads(PROGS)\nprint(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
const run = (progs: string[]) => {
  const src = "PROGS = " + JSON.stringify(JSON.stringify(progs)) + "\n" + RUN;
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};
const REFUSAL = /not implemented in Sagebrush/;

test("each help form notes on stderr and the session continues", { timeout: 300000 }, () => {
  const forms = ["help(mean)", "?mean", '?"mean"', "example(mean)", "demo(graphics)", "help.start()", 'help(package = "stats")',
    "help(nosuchthing)", "??regression", 'help.search("linear models")'];
  const res = run(forms.map((f) => f + '\ncat("after\\n")\n'));
  forms.forEach((f, i) => {
    const [out, err, status] = res[i];
    assert.equal(status, 0, f);
    assert.equal(out, "after\n", f);
    assert.match(err, REFUSAL, f);
    assert.equal(err.split("\n").filter(Boolean).length, 1, f + ": one note");
  });
});

test("the topic is never evaluated, and the value is invisible NULL", { timeout: 300000 }, () => {
  const res = run([
    'help(stop("boom")); cat("after\\n")\n',
    'example(cat("evaluated\\n")); cat("after\\n")\n',
    "x <- help(mean); print(is.null(x))\n",
    "help(mean)\n",
    "f <- function() { help(mean); 3 }; print(f())\n",
  ]);
  assert.deepEqual(res.map((r) => [r[0], r[2]]), [["after\n", 0], ["after\n", 0], ["[1] TRUE\n", 0], ["", 0], ["[1] 3\n", 0]]);
  for (const r of res) assert.match(r[1], REFUSAL);
});
