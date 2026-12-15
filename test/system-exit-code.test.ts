// A SystemExit's code is read as CPython reads it (Python/pythonrun.c): as an attribute, so a subclass's `code`
// property or __getattribute__ is asked; if the lookup raises, the exception itself is the status (its text written,
// status 1) (#12672).  The command line (src/cli.ts), the Terminal's copy (src/exit-status.ts) and a notebook cell
// (src/notebook-session.ts, which the kernel shares) each read it so.  Each row's status and stderr are CPython
// 3.14.10's.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const sub = (body: string) => `class E(SystemExit):\n${body}\nraise E(7)`;
// [what, program, exit status, stderr]
const ROWS: [string, string, number, string][] = [
  ["a plain SystemExit(7)", "raise SystemExit(7)", 7, ""],
  ["a code property", sub("    @property\n    def code(self): return 99"), 99, ""],
  ["__getattribute__ answering code", sub("    def __getattribute__(self, n):\n        return 42 if n == 'code' else object.__getattribute__(self, n)"), 42, ""],
  ["a code property that is None", sub("    @property\n    def code(self): return None"), 0, ""],
  ["a code property that is text", sub("    @property\n    def code(self): return 'bye'"), 1, "bye\n"],
  ["a code property that raises: the exception itself", sub("    @property\n    def code(self): raise ValueError('boom')"), 1, "7\n"],
];

test("the command line: a SystemExit subclass's code is looked up, as CPython does (#12672)", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  for (const [what, src, status, err] of ROWS) {
    const r = spawnSync(process.execPath, [cli, "-c", src], { encoding: "utf8", timeout: 60_000 });
    assert.deepEqual([r.status, r.stderr], [status, err], what);
  }
});

test("the Terminal (src/exit-status.ts's guarded): a SystemExit subclass's code is looked up (#12672)", () => {
  const { R } = require("../src/compile");
  const { guarded } = require("../src/exit-status");
  const written: string[] = [];
  const write = R.stderr.write;
  R.stderr.write = (t: string) => void written.push(String(t));
  try {
    for (const [what, src, status, err] of ROWS) {
      written.length = 0;
      const m = R.newModule("__main__");
      m.__builtins__ = R.builtins;
      assert.deepEqual([guarded(() => R.loader.exec(src, m, "exec", "<t>")), written.join("")], [status, err], what);
    }
  } finally {
    R.stderr.write = write;
  }
});

test("a notebook cell: a SystemExit subclass's code is looked up (#12672)", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  for (let i = 0; i < ROWS.length; i++) await s.handle({ id: i + 1, code: ROWS[i][1] });
  const err = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stderr").map((m) => m.text).join("");
  const failed = (id: number) => !!msgs.find((m) => m.id === id && m.done)?.error;
  // (a cell ends well on a status of 0 or None; any other fails it, a status that isn't an integer written)
  assert.deepEqual(ROWS.map((_, i) => [failed(i + 1), err(i + 1)]), ROWS.map(([, , status, e]) => [status !== 0, e]));
});
