# Single operations on whole arrays, where compiling can gain little: is a marked function ever slower?
# Each on rows of 3, 100 and 10,000 elements, as the only thing a function does and in a loop.
# node dist/src/cli.js bench/njit/array_ops.py [--check]
# The table is array_ops.md. With --check: short timings, one plain line each (test/njit-coverage.test.ts), --float32 too.
import os, sys, tempfile, time
import numpy as np
import _njit

OPS = {
    "add": "c = a + b", "mixed": "c = (a * 2.0 + b) / 3.0", "square": "c = a ** 2", "compare": "s += (a > b).sum()",
    "maximum": "c = np.maximum(a, b)", "where": "c = np.where(m, a, b)", "exp": "c = np.exp(a)", "sum": "s += a.sum()", "deviation": "s += a.std()", "norm": "s += np.linalg.norm(a)",
    "dot": "s += a @ b", "axis": "c = A.sum(axis=0)", "mask": "c = a[m]", "add in place": "a += b", "scale in place": "a *= 1.0",
    "fill": "a[1:] = 0.5", "copy to": "a[:] = b", "shift": "a[1:] = a[:-1]", "mask store": "a[m] = 0.5", "row": "A[i] = b",
    "row in place": "A[i, :] /= 1.5", "row sum": "s += A[i, :].sum()", "column": "A[:, 0] = 1.0", "tall column": "T[:, i % 3] = 1.0", "copy column": "T[:, 0] = T[:, 1]", "step": "a[::2] = 0.5", "edges": "T[0] = T[-1] = 1.0; T[:, 0] = 1.0", "copy 2-D": "T[:] = U", "fill 2-D": "T[:] = 0.5", "sum of squares": "s += ((a - b) ** 2).sum()",
}
ROWS = 20
HEAD = "def {0}{1}(a, b, m, A, T, U):\n    s = 0.0\n    c = a\n    i = 3\n"
# (a function is compiled from its source text: the functions are written to a module)
SOURCE = "import numpy as np\n" + "".join(
    HEAD.format("once", k) + "    " + body + "\n    return s, c\n" +
    HEAD.format("loop", k) + "    for i in range(%d):\n        %s\n    return s, c\n" % (ROWS, body)
    for k, body in enumerate(OPS.values()))
with tempfile.TemporaryDirectory() as folder:
    with open(os.path.join(folder, "array_ops_made.py"), "w") as out:
        out.write(SOURCE)
    sys.path.insert(0, folder)
    import array_ops_made as made
    sys.path.remove(folder)


def arguments(n):
    rng = np.random.RandomState(1)
    kind = np.float32 if '--float32' in sys.argv else np.float64
    return rng.rand(n).astype(kind), rng.rand(n).astype(kind), rng.rand(n) > 0.5, rng.rand(ROWS, n).astype(kind), rng.rand(n, 4).astype(kind), rng.rand(n, 4).astype(kind)


def best(f, g, n, repeat, rounds):
    tf = tg = 1e9
    x, y = arguments(n), arguments(n)
    for _ in range(rounds):
        t0 = time.perf_counter()
        for _ in range(repeat):
            f(*x)
        t1 = time.perf_counter()
        for _ in range(repeat):
            g(*y)
        tf, tg = min(tf, t1 - t0), min(tg, time.perf_counter() - t1)
    return tf / repeat * 1e6, tg / repeat * 1e6


def main(check):
    if not check:
        print("| operation | " + " | ".join("%s, %d" % (how, n) for how in ("once", "loop") for n in (3, 100, 10000)) + " |")
        print("| --- |" + " ---: |" * 6)
    for k, name in enumerate(OPS):
        cells = []
        for how in ("once", "loop"):
            f = getattr(made, how + str(k))
            for n, repeat in (3, 500), (100, 200), (10000, 2):
                g = _njit.dispatcher(f)
                x, y = arguments(n), arguments(n)
                same = all(u.tobytes() == v.tobytes() for u, v in zip((*map(np.asarray, f(*x)), *x), (*map(np.asarray, g(*y)), *y)))
                for _ in range(200 if n < 1000 else 3):
                    g(*y)
                if how == "loop":
                    repeat = max(2, repeat // 10)
                tf, tg = best(f, g, n, repeat, 5 if check else 25)
                # (the call itself costs a fraction of a microsecond more; on a busy machine, slower only if it always is)
                for rounds in (10, 30, 100) if check else ():
                    if tg <= 1.3 * tf + 0.5:
                        break
                    tf, tg = best(f, g, n, repeat, rounds)
                if check:
                    print(name.replace(" ", "-"), how, n, "same" if same else "DIFFERENT", "slower" if tg > 1.3 * tf + 0.5 else "fine", "%.2f %.2f" % (tf, tg), flush=True)
                cells.append("%.1f" % (tf / tg) + ("" if same else " DIFFERENT"))
        if not check:
            print("| `%s` | %s |" % (OPS[name], " | ".join(cells)), flush=True)


main("--check" in sys.argv)
