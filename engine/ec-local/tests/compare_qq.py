"""Compares the crate with lib/_sage_ec_local.py's Tate's algorithm over QQ.

    python3 compare_qq.py PROGRAM [CURVES] [PRIME ...]

PROGRAM is the built example tate_lines.  The curves are random, with a fixed seed for each prime; the primes run
at the same time.  Below 2000 the reference is plain Python; above, its cubics need the built engine."""
import os, random, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../lib"))


def one(program, count, p):
    from _sage_ec_local import _disc, tate
    rng = random.Random(p)
    curves = []
    while len(curves) < count:
        a = tuple(p ** rng.randrange(8) * rng.randint(-p - 9, p + 9) for _ in range(5))
        if _disc(a):
            curves.append(a)
    text = "".join("%d %d %d %d %d %d\n" % ((p,) + a) for a in curves)
    got = subprocess.run([program], input=text, capture_output=True, text=True, check=True).stdout.split("\n")[:-1]
    want = ["%s %d %d %d" % tate(a, p) for a in curves]
    bad = [(p, a, g, w) for a, g, w in zip(curves, got, want) if g != w]
    if len(got) != len(want):
        bad.append((p, len(got), len(want)))
    return p, len(want), sorted({w.split()[0] for w in want}, key=lambda s: (len(s), s)), bad


if __name__ == "__main__":
    if sys.argv[1] == "--one":
        p, n, types, bad = one(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
        print("p = %d: %d curves, %d types, %d differ" % (p, n, len(types), len(bad)), *bad[:5], sep="\n  ")
        sys.exit(bool(bad))
    program, count = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "20000"
    primes = sys.argv[3:] or ["2", "3", "5", "7", "11", "1009"]
    with ThreadPoolExecutor(len(primes)) as pool:
        codes = pool.map(lambda p: subprocess.run([sys.executable, __file__, "--one", program, count, p]).returncode, primes)
        sys.exit(any(list(codes)))
