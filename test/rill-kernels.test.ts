import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill's kernels (lib/_rill/kernels.py: sort, order, median and quantile of 256 or more numbers on the runtime's
// stable argsort; exp and log of a packed vector on its unary route) give exactly what the Python paths give, and
// reserve their own scratch while they run.  The route is chosen from the input alone (a NaN to order takes the Python
// path); free memory decides only whether a call runs: a refused reservation or the kernel's own working-memory limit
// is Rill's allocation error, never another path or a Python traceback.

const CLI = __dirname + "/../src/cli.js";
const py = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
// (each R program in a fresh session; its stdout, stderr and status as one JSON list)
const RUN = "import json, _rill\ndef R(src):\n    r = list(_rill.run_cases([('c', src)]))[0]\n    return [r['stdout'], r['stderr'], r['status']]\n";

const PROGRAMS = [
  // (mad's absolute deviations hold NaN: Inf - Inf)
  "x <- rep(0, 256); x[128] <- Inf; m <- mad(x, center = Inf); print(m); print(is.na(m))",
  "x <- rep(0, 256); x[128] <- Inf; print(mad(x, center = Inf, na.rm = TRUE))",
  "x <- rep(c(3, -0, 0, 1, NA, -Inf, Inf, 2), 40); print(sort(x)[1:12]); print(order(x, decreasing = TRUE)[1:12])",
  "x <- rep(c(3, -0, 0, 1, NA, NaN, 2), 50); print(order(x, na.last = FALSE)[1:12]); print(sort(x, na.last = TRUE)[340:350])",
  "x <- rep(c(5L, 1L, NA, 3L), 100); print(order(x)[1:10]); print(median(x, na.rm = TRUE)); print(quantile(x, na.rm = TRUE, type = 2))",
  "x <- (1:300 %% 7) - 3; print(1/median(x)); print(quantile(x, c(0.1, 0.5, 0.9), type = 6)); print(IQR(x)); print(summary(x))",
  "x <- rep(c(TRUE, FALSE, NA), 100); print(order(x)[1:10]); print(sort(x, decreasing = TRUE)[1:5])",
];

test("each kernel route gives what the Python path gives", { timeout: 300000 }, () => {
  const out = py(RUN + `import _rill.kernels as k\nprogs = json.loads(${JSON.stringify(JSON.stringify(PROGRAMS))})\n` +
    "on = [R(p) for p in progs]\nk.ON = False\noff = [R(p) for p in progs]\nprint(json.dumps([on, off]))\n");
  const [on, off] = JSON.parse(out);
  for (let i = 0; i < PROGRAMS.length; i++) assert.deepEqual(on[i], off[i], PROGRAMS[i]);
  // (mad(center = Inf) is R 4.5.3's NA on both paths: Inf - Inf is a NaN deviation, and the median of deviations with
  // a NaN is NA; never the kernel's NaN-last order's Inf)
  assert.match(on[0][0], /^\[1\] NA\n\[1\] TRUE\n$/);
});

// (the memory figure patched down to 1,200,000 bytes, as a tight allowance)
const TIGHT = "import _capacity\n_capacity.effective_guard_bytes = lambda rec: 1200000\n";

test("a call that never runs a kernel reserves nothing for one", { timeout: 300000 }, () => {
  const out = py(RUN + TIGHT + "print(json.dumps([R('median(rep(NA_real_, 8192))'), R('quantile(rep(NA_real_, 8192), na.rm = TRUE)'), " +
    "R('x <- c(rep(NA_real_, 8000), 1:255); median(x, na.rm = TRUE)')]))\n");
  const [m, q, few] = JSON.parse(out);
  assert.deepEqual(m, ["[1] NA\n", "", 0]);
  assert.deepEqual(q, ["  0%  25%  50%  75% 100% \n  NA   NA   NA   NA   NA \n", "", 0]);
  assert.deepEqual(few, ["[1] 128\n", "", 0]);
});

// (a stand-in for _numpy whose argsort and unary functions check that the kernel's scratch is reserved, and can fail
// as the kernel's own memory check does)
const PROXY = "import _numpy, _rill.kernels as k\nfrom _rill import mem\n" +
  // (the reservations open, innermost last: the kernel's call must run inside its own, its scratch
  // (kernels.scratch_bytes), not merely inside its caller's, whose size an operand's copy alone can reach)
  "STACK = []\nenter, leave = mem.Reservation.__enter__, mem.Reservation.__exit__\n" +
  "def _enter(self):\n    r = enter(self)\n    STACK.append(self.nbytes)\n    return r\n" +
  "def _leave(self, *exc):\n    STACK.pop()\n    return leave(self, *exc)\n" +
  "mem.Reservation.__enter__, mem.Reservation.__exit__ = _enter, _leave\n" +
  "class P:\n" +
  "    fail = False\n    calls = 0\n" +
  "    def __getattr__(self, name):\n" +
  "        f = getattr(_numpy, name)\n" +
  "        if name not in ('argsort', 'u_exp', 'u_log'):\n            return f\n" +
  "        def g(a, *rest):\n" +
  "            P.calls += 1\n" +
  "            if P.fail:\n                raise MemoryError('argsort needs more working memory than the limit')\n" +
  "            assert STACK and STACK[-1] == k.scratch_bytes(a.size), ('unreserved', name, STACK[-1:], a.size)\n" +
  "            return f(a, *rest)\n" +
  "        return g\n" +
  "k._numpy = P()\n";

test("every caller's kernel call is reserved, IQR, mad and summary too", { timeout: 300000 }, () => {
  const progs = ["IQR(16384:1)", "mad(as.numeric(16384:1))", "summary(as.numeric(16384:1))", "median(as.numeric(16384:1))",
    "quantile(16384:1)", "sort(16384:1)[1:3]", "order(16384:1)[1:3]", "summary(data.frame(a = as.numeric(4096:1)))"];
  const out = py(RUN + PROXY + `res = [R(p) for p in json.loads(${JSON.stringify(JSON.stringify(progs))})]\nprint(json.dumps([res, P.calls]))\n`);
  const [res, calls] = JSON.parse(out);
  for (let i = 0; i < progs.length; i++) {
    assert.equal(res[i][2], 0, `${progs[i]}: ${res[i][1]}`);
    assert.doesNotMatch(res[i][1], /unreserved|Traceback/, progs[i]);
  }
  assert.ok(calls >= progs.length - 1, `the kernels ran (${calls})`);
});

test("a kernel's own memory limit is Rill's allocation error, not a traceback nor another path", { timeout: 300000 }, () => {
  const out = py(RUN + PROXY + "P.fail = True\n" +
    "print(json.dumps([R('head(sort(40000:1), 1L)'), R('order(c(3, 1, 2, rep(5, 300)))[1:3]'), R('median(as.numeric(40000:1))'), P.calls > 0]))\n");
  const [s, o, m, ran] = JSON.parse(out);
  for (const [r, n] of [[s, 40000], [o, 303], [m, 40000]] as const) {
    assert.equal(r[0], "");
    assert.equal(r[2], 1);
    assert.match(r[1], new RegExp(`^Error: cannot allocate vector of size [0-9.]+ Kb\\nargsort needs more working memory than the limit\\n$`));
    assert.ok(r[1].includes(`${(n * 8 / 1024).toFixed(1)} Kb`), r[1]);
  }
  assert.equal(ran, true);
});

test("a refused kernel reservation is Rill's allocation error, not another path", { timeout: 300000 }, () => {
  // (the kernel's scratch made larger than any allowance, so its own reservation, and only it, is refused; the same
  // call with kernels off runs)
  const out = py(RUN + "import _rill.kernels as k\nk.scratch_bytes = lambda n: 1 << 50\n" +
    "a = R('o <- order(as.numeric(65536:1)); o[1]')\nk.ON = False\nb = R('o <- order(as.numeric(65536:1)); o[1]')\n" +
    "print(json.dumps([a, b]))\n");
  const [a, b] = JSON.parse(out);
  assert.equal(a[0], "");
  assert.equal(a[2], 1);
  assert.match(a[1], /^Error: cannot allocate vector of size 512\.0 Kb\nNot enough memory for this computation\.\nA vector of 65536 numbers needs about /);
  assert.deepEqual(b, ["[1] 65536\n", "", 0]);
});
