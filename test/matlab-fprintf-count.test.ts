import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("fprintf to the screen returns the number of characters displayed, not bytes, as its page says (#21025)", () => {
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "-c",
    "n = fprintf(1,'%s','caf\u00e9'); m = fprintf('%s\\n','abc'); fprintf('%d %d\\n', n, m)"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "caf\u00e9abc\n4 4\n");
});
