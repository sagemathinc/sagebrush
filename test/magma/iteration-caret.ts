// Magma 2.18-5, stdin. Compare the whole session, including blank lines and the func< > frame.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("iteration errors point at the failing binder in comprehensions and for statements", () => {
  const file = join(__dirname, "../../..", "magma-tests", "test_stdin_iteration_caret");
  assert.equal(session(readFileSync(file + ".m", "utf8")), readFileSync(file + ".out", "utf8"));
});

test("membership in an integer in a comprehension condition points at the in operator", () => {
  assert.equal(session("[ g : g in [1,2] | g in 3 ];\n"), `
>> [ g : g in [1,2] | g in 3 ];
                        ^
Runtime error in 'in': Bad argument types
Argument types given: RngIntElt, RngIntElt

`);
});
