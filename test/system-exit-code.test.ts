// A SystemExit's code is read as CPython reads it (Python/pythonrun.c, #12672): a class before SystemExit in the
// exception's MRO that defines `code` or __getattribute__ is asked; otherwise SystemExit's own member, never missing
// (deleted or never set, it is None).  The command line (src/cli.ts), the Terminal's copy (src/exit-status.ts) and the
// Console (src/notebook-session.ts, which the kernel shares) each read it so.  ROWS' statuses and stderr are
// CPython 3.14.10's; DEVIATIONS are where Sagebrush still differs, both before and after #16428 (#16508).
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
  // (#16428's review: each of these once failed with status 1)
  ["a deleted code is None", "e = SystemExit(7)\ndel e.code\nraise e", 0, ""],
  ["a code never set (__new__ alone) is None", "raise SystemExit.__new__(SystemExit, 7)", 0, ""],
  ["a code never set (an __init__ that does nothing) is None", sub("    def __init__(self, *a): pass"), 0, ""],
  ["a property delegating to super().code", sub("    @property\n    def code(self): return super().code"), 7, ""],
  ["a property delegating to SystemExit.code.__get__", sub("    @property\n    def code(self): return SystemExit.code.__get__(self)"), 7, ""],
  ["a staticmethod __getattribute__", sub("    @staticmethod\n    def __getattribute__(name): return 7"), 7, ""],
  ["a classmethod __getattribute__", sub("    @classmethod\n    def __getattribute__(cls, name): return 7"), 7, ""],
  ["a __getattr__ isn't asked for a deleted code", "class E(SystemExit):\n    def __getattr__(self, n): return 8\ne = E(7)\ndel e.code\nraise e", 0, ""],
  ["an int subclass whose __str__ raises", "class I(int):\n    def __str__(self): raise ValueError('no')\n" + sub("    @property\n    def code(self): return I(2)"), 2, ""],
  // (code a field of the exception, #16458)
  ["super().code + 1", sub("    @property\n    def code(self): return super().code + 1"), 8, ""],
  ["a class-level code = 0", sub("    code = 0"), 0, ""],
  // (the lookup raises: the exception itself, as text)
  ["a code property that raises", sub("    @property\n    def code(self): raise ValueError('boom')"), 1, "7\n"],
  ["a code slot never set", sub("    __slots__ = ('code',)"), 1, "7\n"],
  ["__init__() called again keeps the code", "e = SystemExit(7)\ne.__init__()\nraise e", 7, ""],
  ["__dict__['code'] set", "e = SystemExit(7)\ne.__dict__['code'] = 89\nraise e", 7, ""],
];
// [what, program, Sagebrush's status, stderr, CPython 3.14.10's status, stderr] (#16508)
const DEVIATIONS: [string, string, number, string, number, string][] = [
  ["a staticmethod __getattribute__ returning 32", sub("    @staticmethod\n    def __getattribute__(name): return 32"), 7, "", 32, ""],
];
const ALL: [string, string, number, string][] = [...ROWS, ...DEVIATIONS.map(([w, p, s, e]) => [`${w} (deviation, #16508)`, p, s, e] as [string, string, number, string])];

test("the command line: a SystemExit's code is looked up as CPython does (#12672, #16428)", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  for (const [what, src, status, err] of ALL) {
    const r = spawnSync(process.execPath, [cli, "-c", src], { encoding: "utf8", timeout: 60_000 });
    assert.deepEqual([r.status, r.stderr], [status, err], what);
  }
});

test("the Terminal (src/exit-status.ts's guarded): a SystemExit's code is looked up as the command line does", () => {
  const { R } = require("../src/compile");
  const { guarded } = require("../src/exit-status");
  const written: string[] = [];
  const write = R.stderr.write;
  R.stderr.write = (t: string) => void written.push(String(t));
  try {
    for (const [what, src, status, err] of ALL) {
      written.length = 0;
      const m = R.newModule("__main__");
      m.__builtins__ = R.builtins;
      assert.deepEqual([guarded(() => R.loader.exec(src, m, "exec", "<t>")), written.join("")], [status, err], what);
    }
  } finally {
    R.stderr.write = write;
  }
});

test("the Console: a SystemExit's code is looked up as the command line does", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  for (let i = 0; i < ALL.length; i++) await s.handle({ id: i + 1, code: ALL[i][1], repl: true });
  const err = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stderr").map((m) => m.text).join("");
  const failed = (id: number) => !!msgs.find((m) => m.id === id && m.done)?.error;
  // (an entry ends well on a status of 0 or None; any other fails it, a status that isn't an integer written)
  assert.deepEqual(ALL.map((_, i) => [failed(i + 1), err(i + 1)]), ALL.map(([, , status, e]) => [status !== 0, e]));
});

test("the kernel's status text never raises: an int subclass whose __str__ raises is its integer (#16428)", () => {
  const { R } = require("../src/compile");
  const { statusText } = require("../src/notebook-session");
  const m = R.newModule("__main__");
  m.__builtins__ = R.builtins;
  R.loader.exec("class I(int):\n    def __str__(self): raise ValueError('no')\nv = I(2)\nclass C:\n    def __str__(self): raise ValueError('no')\nw = C()", m, "exec", "<t>");
  assert.equal(statusText(R.getattr(m, "v")), "2");
  assert.equal(statusText(R.getattr(m, "w")), "(an exit status that could not be written as text)");
  assert.equal(statusText(R.getattr(R.builtins, "None")), "None");
});

test("the kernel worker: a status whose __str__ raises is reported, and the next cell still runs (#16428)", async () => {
  const { Worker } = require("node:worker_threads");
  const w = new Worker(join(__dirname, "..", "src", "cli.js"), { workerData: { sagebrushKernel: "python" }, stdout: true, stderr: true });
  w.stdout.resume();
  w.stderr.resume();
  const msgs: any[] = [];
  let exited: number | null = null;
  const waiting: (() => void)[] = [];
  w.on("message", (m: any) => { msgs.push(m); waiting.forEach((f) => f()); });
  w.on("exit", (c: number) => { exited = c; waiting.forEach((f) => f()); });
  // (a reply, or a loud failure: the worker exiting, or nothing in 60 s)
  const reply = (pred: (m: any) => boolean) => new Promise<any>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no reply in 60 s; last messages ${JSON.stringify(msgs.slice(-3))}`)), 60_000);
    const check = () => {
      const m = msgs.find(pred);
      if (m) { clearTimeout(t); resolve(m); } else if (exited !== null) { clearTimeout(t); reject(new Error(`the worker exited (${exited})`)); }
    };
    waiting.push(check);
    check();
  });
  try {
    await reply((m) => m.ready);
    w.postMessage({ id: 1, code: "class I(int):\n    def __str__(self): raise ValueError('no')\n" + sub("    @property\n    def code(self): return I(2)") });
    const first = await reply((m) => m.id === 1 && m.done);
    assert.deepEqual([first.error?.ename, first.error?.evalue], ["SystemExit", "2"]);
    w.postMessage({ id: 2, code: "x = 2" });
    const second = await reply((m) => m.id === 2 && m.done);
    assert.equal(second.error ?? null, null);
  } finally {
    await w.terminate();
  }
});

test("a copied or unpickled SystemExit has its code, and ends the program with it", () => {
  const src = `
import copy, pickle
WAYS = (copy.copy, copy.deepcopy, *(lambda e, p=p: pickle.loads(pickle.dumps(e, p)) for p in range(2, 6)))
class S(SystemExit): pass
class Two(SystemExit):
    def __init__(self, a, b): super().__init__(a); self.b = b
class Zero(SystemExit): code = 0
class Slot(SystemExit): __slots__ = ("x",)
def field(e): return SystemExit.code.__get__(e)
changed = SystemExit(1); changed.note = [1]
named = S(4); vars(named)["other"] = 5
slot = Slot(6); slot.x = 1; slot.y = 2
for e in (SystemExit(7), SystemExit("bad"), SystemExit(), SystemExit(None), SystemExit(1, 2), S(3), Two(7, 8), Zero(3), changed, named, slot):
    for f in WAYS:
        g = f(e)
        assert type(g) is type(e) and (g.code, field(g), g.args, vars(g), getattr(g, "x", 0)) == (e.code, field(e), e.args, vars(e), getattr(e, "x", 0)), (g, g.code, field(g), vars(g))
    print(type(e).__name__, e.code, field(e), e.args)
assert copy.copy(changed).note is changed.note and copy.deepcopy(changed).note is not changed.note
# (a changed code isn't part of what is copied: args give it; an entry "code" of the dict is set as the attribute)
changed.code = 9; vars(named)["code"] = 5
for f in WAYS:
    g, h = f(changed), f(named)
    assert (g.code, g.args, vars(g)) == (1, (1,), {"note": [1]}) and (named.code, h.code, field(h), h.args, vars(h)) == (4, 5, 5, (4,), {"other": 5}), (g.code, vars(g), h.code, vars(h))
try: SystemExit().__setstate__(3)
except TypeError as x: print(x)
raise copy.copy(SystemExit(7))
`;
  const r = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", src], { encoding: "utf8" });
  assert.equal(r.stderr, "");
  assert.equal(
    r.stdout,
    "SystemExit 7 7 (7,)\nSystemExit bad bad ('bad',)\nSystemExit None None ()\nSystemExit None None (None,)\nSystemExit (1, 2) (1, 2) (1, 2)\nS 3 3 (3,)\nTwo 7 7 (7,)\nZero 0 3 (3,)\nSystemExit 1 1 (1,)\nS 4 4 (4,)\nSlot 6 6 (6,)\nstate is not a dictionary\n",
  );
  assert.equal(r.status, 7);
});
