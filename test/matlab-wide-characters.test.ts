import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// A character outside the 16-bit range is one character, not MATLAB's two UTF-16 codes: a deliberate difference
// (design/matlab.md, Values; #20764).
test("an emoji counts once, and strfind, regexp and indexing agree on positions", () => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-wide-"));
  try {
    writeFileSync(join(dir, "main.m"), ["t = 'a\u{1F600}b'; s = \"a\u{1F600}b\";", "fprintf('%d ', length(t), size(t), numel(t), strlength(s)); fprintf('\\n')",
      "fprintf('%d ', double(t)); fprintf('\\n')", "fprintf('%d ', strfind(t, 'b'), regexp(t, 'b'), strfind(s, 'b'), find(t == 'b')); fprintf('\\n')",
      "disp(t(2)), disp(t(end)), disp(isequal(fliplr(fliplr(t)), t))"].join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.split("\n").map((x) => x.trim()).filter((x) => x), ["3 1 3 3 3", "97 128512 98", "3 3 3 3", "\u{1F600}", "b", "1"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
