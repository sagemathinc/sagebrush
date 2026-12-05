// Magma rows: a program run through the command line as a session (the loader's own row file).
import { test, assert, WALL, CLI } from "./_shared";

test("a Magma program on stdin prints its values and goes on after an error (test/magma/ row file)", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: 'print 2 + 3;\nx := 1 div 0;\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^5\n/);
  assert.match(r.stdout, /Division by zero/);
  assert.match(r.stdout, /AFTER\n$/);
});
