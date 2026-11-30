"""The Smith-form benchmark corpus: seeded integer matrices by family and size.

    python3 bench/smith/gen.py OUTDIR        # writes OUTDIR/<case>.json and OUTDIR/SHA256SUMS.gen

Each case is {"id", "family", "rows", "cols", "seed", "m"} with m a list of rows of Python ints.
The corpus is regenerated from the seeds, not committed: bench/smith/SHA256SUMS (committed) pins it,
and check_corpus() (run by run.py) refuses a mismatch.  The "sage" family (Sage's random_matrix(ZZ, n)) is written by
gen_sage.sage with Sage 10.10, into the same directory.

Families:
  uniform   entries uniform in [-100, 100]
  small     entries uniform in [-2, 2] (many equal pivots, long divisor chains)
  singular  rank n - 3: a product of n x r and r x n uniform [-9, 9] factors
  rect_wide n x (n + 5), uniform [-100, 100]
  rect_tall (n + 5) x n, uniform [-100, 100]
  chain     P * diag(d) * Q with d_i | d_{i+1} chosen large and P, Q random unimodular
            (products of elementary matrices): the divisors are known in advance
  edge      zero, identity, a single nonzero entry, a diagonal with coprime entries
"""

import hashlib
import json
import os
import random
import sys

SIZES = [10, 25, 50, 100, 200]


def _uniform(rng, r, c, lo, hi):
    return [[rng.randint(lo, hi) for _ in range(c)] for _ in range(r)]


def _mul(a, b):
    bt = list(zip(*b))
    return [[sum(x * y for x, y in zip(row, col)) for col in bt] for row in a]


def _unimodular(rng, n, steps):
    """A random unimodular matrix: the identity after `steps` row additions with small multipliers
    and row swaps (determinant +-1 by construction)."""
    m = [[int(i == j) for j in range(n)] for i in range(n)]
    for _ in range(steps):
        i, j = rng.sample(range(n), 2) if n > 1 else (0, 0)
        if i == j:
            continue
        if rng.random() < 0.1:
            m[i], m[j] = m[j], m[i]
        else:
            k = rng.choice([-2, -1, 1, 2])
            m[i] = [x + k * y for x, y in zip(m[i], m[j])]
    return m


def cases():
    out = []
    for n in SIZES:
        seed = 1000 + n
        rng = random.Random(seed)
        out.append(("uniform", n, n, seed, _uniform(rng, n, n, -100, 100)))
        rng = random.Random(2000 + n)
        out.append(("small", n, n, 2000 + n, _uniform(rng, n, n, -2, 2)))
        if n <= 100:
            rng = random.Random(3000 + n)
            r = n - 3
            out.append(
                (
                    "singular",
                    n,
                    n,
                    3000 + n,
                    _mul(_uniform(rng, n, r, -9, 9), _uniform(rng, r, n, -9, 9)),
                )
            )
            rng = random.Random(4000 + n)
            out.append(
                ("rect_wide", n, n + 5, 4000 + n, _uniform(rng, n, n + 5, -100, 100))
            )
            rng = random.Random(5000 + n)
            out.append(
                ("rect_tall", n + 5, n, 5000 + n, _uniform(rng, n + 5, n, -100, 100))
            )
            rng = random.Random(6000 + n)
            d, x = [], 1
            for i in range(n):
                x *= rng.choice([1, 1, 2, 3, 6, 10])
                d.append(x)
            D = [[d[i] if i == j else 0 for j in range(n)] for i in range(n)]
            P, Q = _unimodular(rng, n, 4 * n), _unimodular(rng, n, 4 * n)
            out.append(("chain", n, n, 6000 + n, _mul(_mul(P, D), Q)))
    out.append(("edge_zero", 4, 3, 0, [[0] * 3 for _ in range(4)]))
    out.append(
        ("edge_identity", 5, 5, 0, [[int(i == j) for j in range(5)] for i in range(5)])
    )
    out.append(("edge_single", 3, 4, 0, [[0, 0, 0, 0], [0, 0, 6, 0], [0, 0, 0, 0]]))
    out.append(
        (
            "edge_coprime_diag",
            4,
            4,
            0,
            [[[2, 3, 5, 7][i] if i == j else 0 for j in range(4)] for i in range(4)],
        )
    )
    out.append(("edge_neg", 1, 1, 0, [[-12]]))
    out.append(("edge_empty", 0, 3, 0, []))
    return out


def case_id(family, r, c):
    return "%s_%dx%d" % (family, r, c)


def write(outdir):
    os.makedirs(outdir, exist_ok=True)
    sums = []
    for family, r, c, seed, m in cases():
        cid = case_id(family, r, c)
        data = json.dumps(
            {"id": cid, "family": family, "rows": r, "cols": c, "seed": seed, "m": m},
            separators=(",", ":"),
        )
        path = os.path.join(outdir, cid + ".json")
        with open(path, "w") as f:
            f.write(data)
        sums.append("%s  %s.json" % (hashlib.sha256(data.encode()).hexdigest(), cid))
    with open(os.path.join(outdir, "SHA256SUMS.gen"), "w") as f:
        f.write("\n".join(sums) + "\n")
    return sums


def check_corpus(
    corpusdir,
    sums=os.path.join(os.path.dirname(os.path.abspath(__file__)), "SHA256SUMS"),
):
    """Raise unless every case pinned in SHA256SUMS is in corpusdir with its pinned hash."""
    with open(sums) as f:
        for line in f:
            digest, name = line.split()
            with open(os.path.join(corpusdir, name), "rb") as g:
                if hashlib.sha256(g.read()).hexdigest() != digest:
                    raise ValueError("corpus case %s does not match SHA256SUMS" % name)


if __name__ == "__main__":
    for line in write(sys.argv[1]):
        print(line)
