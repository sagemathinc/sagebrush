import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// os.mkdir's mode, less the process's umask, as CPython 3.14.10 on Linux: every expected line is its output of the
// same program.  (The mode was ignored: a directory asked to be private, 0o700, was made with the default mode.  The
// browser's worker: web/test-shutil-worker.mjs.)
const CLI = join(__dirname, "..", "src", "cli.js");
const SRC = `
import os, pathlib, shutil, tempfile
d = tempfile.mkdtemp()
try:
    os.chdir(d)
    os.mkdir("default")
    os.mkdir("private", 0o700)
    os.mkdir("wide", 0o777)
    os.mkdir("sticky", 0o1777)
    pathlib.Path("path").mkdir(0o700)
    pathlib.Path("pathdefault").mkdir()
    print(*[oct(os.stat(n).st_mode & 0o7777) for n in ["default", "private", "wide", "sticky", "path", "pathdefault"]])
    for bad in ["700", 7.0, None]:
        try:
            os.mkdir("bad", bad)
            print("made")
        except TypeError:
            print("TypeError", os.path.exists("bad"))
finally:
    os.chdir("/")
    shutil.rmtree(d)
`;
const BAD = "TypeError False\n".repeat(3);
const WANT: [string, string][] = [
  ["022", "0o755 0o700 0o755 0o1755 0o700 0o755\n"],
  ["077", "0o700 0o700 0o700 0o1700 0o700 0o700\n"],
  ["000", "0o777 0o700 0o777 0o1777 0o700 0o777\n"],
];

test("os.mkdir honours its mode and the umask, as CPython's", { skip: process.platform !== "linux" }, () => {
  for (const [umask, modes] of WANT) {
    const r = spawnSync("sh", ["-c", 'umask "$1"; exec "$2" "$3" -c "$4"', "sh", umask, process.execPath, CLI, SRC], { encoding: "utf8", timeout: 60_000 });
    assert.deepEqual([r.status, r.stderr, r.stdout], [0, "", modes + BAD], `umask ${umask}`);
  }
});
