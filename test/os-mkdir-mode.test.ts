import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// os.mkdir gives the new folder its mode's lowest bits less the umask, any other bits of the number ignored: the same
// program in the engine and in python3.

const CLI = join(__dirname, "..", "src", "cli.js");

test("os.mkdir honours its mode and the umask, as CPython's", { timeout: 60000 }, () => {
  const src = `
import os
for i, m in enumerate([0o777, 0o700, 0o1777, 0o555, -1, 0o100755, 1 << 20 | 0o750]):
    os.mkdir(str(i), m)
    print(oct(os.stat(str(i)).st_mode & 0o7777))
os.mkdir("plain")
print(oct(os.stat("plain").st_mode & 0o7777))
try:
    os.mkdir("large", 1 << 33)
except OverflowError as e:
    print(e)
`;
  const run = (umask: string, command: string, args: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "mkdir-mode-"));
    try {
      const r = spawnSync("sh", ["-c", `umask ${umask} && exec "$@"`, "sh", command, ...args, "-c", src], { cwd: dir, encoding: "utf8", timeout: 50000 });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const ours = run("027", process.execPath, [CLI]);
  assert.equal(ours, run("027", "python3", ["-I"]));
  assert.match(ours, /^0o750\n0o700\n0o1750\n0o550\n0o1750\n0o750\n0o750\n0o750\n/);
  // (a umask that takes nothing of the default mode: all of 0o777)
  const open = run("000", process.execPath, [CLI]);
  assert.equal(open, run("000", "python3", ["-I"]));
  assert.equal(open.split("\n")[7], "0o777");
});
