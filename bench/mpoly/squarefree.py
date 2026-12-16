"""Time multivariate squarefree operations in-process, in milliseconds.

Run with sagebrush --sage, or with Sage's -python. Sage 10.10 supplies
the decomposition timing through its Singular squarefree operation.
"""

import sys
import time

sys.tracebacklimit = 0
try:
    from sage_all import GF, QQ, PolynomialRing
    singular_function = None
except ImportError:
    from sage.all import GF, QQ, PolynomialRing
    from sage.libs.singular.function import singular_function


def make(ring, repeated):
    x, *rest = ring.gens()
    y = rest[0]
    a = x**3 + x*y + y**2 + 1
    b = x**2 + x + y**3 + 2
    for i, z in enumerate(rest[1:], 1):
        a += z**2 + x*z
        b += z**3 + (i + 1)*y*z
    return a**2 * b if repeated else a*b


def timeit(operation, ring, repeated):
    samples = []
    for _ in range(16):
        f = make(ring, repeated)
        start = time.perf_counter()
        operation(f)
        samples.append((time.perf_counter() - start) * 1000)
    return min(samples[1:])


def main():
    sqrfree = singular_function("sqrfree") if singular_function else None
    # Warm the runtime on fresh inputs before collecting per-case samples.
    for base in (QQ, GF(7)):
        ring = PolynomialRing(base, ("x", "y"))
        for i in range(120):
            try:
                make(ring, bool(i % 2)).is_squarefree()
                f = make(ring, bool(i % 2))
                if sqrfree:
                    sqrfree(f)
                elif hasattr(f, "squarefree_decomposition"):
                    f.squarefree_decomposition()
            except Exception as e:
                print("warmup", type(e).__name__, str(e), flush=True)
                break
    for label, base in [("QQ", QQ), ("GF(7)", GF(7))]:
        for n in range(2, 5):
            ring = PolynomialRing(base, ("x", "y", "z", "w")[:n])
            for repeated in (False, True):
                methods = [("is_squarefree", lambda f: f.is_squarefree())]
                if sqrfree:
                    methods.append(("decomposition", sqrfree))
                elif hasattr(ring.gen(0), "squarefree_decomposition"):
                    methods.append(("decomposition", lambda f: f.squarefree_decomposition()))
                else:
                    methods.append(("decomposition", None))
                for name, operation in methods:
                    try:
                        elapsed = "N/A" if operation is None else "%.4f" % timeit(operation, ring, repeated)
                        print(label, n, "repeated" if repeated else "squarefree", name, elapsed, flush=True)
                    except Exception as e:
                        print(label, n, "repeated" if repeated else "squarefree", name,
                              type(e).__name__, str(e), flush=True)


if __name__ == "__main__":
    main()
