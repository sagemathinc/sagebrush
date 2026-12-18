#!/usr/bin/env python3
"""Make the integer-relation corpus, the same on every machine.

    python3 gen_relations.py [OUTDIR]       (default: inputs/ beside this file)

The cases have the shape of a public integer-relation benchmark (see
README.md); the numbers are our own, from Python's random.Random seeded with
SEED and the case id, and mpmath for the logarithms.

  P (planted): t = (c_1 log p_1 + ... + c_n log p_n) / den, with p_k the first
    n primes, |c_k| <= 10^h and den in [1, 10^h] (redrawn until
    gcd(den, c_1, ..., c_n) = 1, so the planted relation is primitive);
    v = (t, log p_1, ..., log p_n), and the relation is
    r = (den, -c_1, ..., -c_n): r.v = 0 exactly before rounding.
  S (sparse): as P, with only z nonzero c_k at seeded positions.
  N (no relation): v = (log p_1, ..., log p_{n+1}), which has none.
  E (small): as P, at the small lattice sizes of the exact-LLL comparison,
    with h = floor(D / (1.6 (n+1))) (see SMALL).

Every value is computed by mpmath with D + h + 40 significant digits (at
least D + 20 correct digits after the point) and rounded to D digits after
the point; "v" holds those decimal strings. The lattice is
[I_{n+1} | round(10^D v_i)]: n+1 rows, n+2 columns, and its last column is
exactly the digits of v without the point. JSON fields: "m" (the rows),
"delta" ("99/100"), "v", "digits" (D), "h", "planted" (r, or null), "kind",
"n", "primes" (the p_k, so a checker can recompute the values at a higher
precision) and "cols" (n+1, the length of v, as in the issue's tables).

inputs/problems.json lists the ids in increasing rough cost, cols^2 * D.
"""
import json
import math
import os
import random
import sys

import mpmath

if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(0)  # values of up to 5100 digits

SEED = 20261207

# (id, n, D, h, z): z nonzero coefficients (None: all n)
PLANTED = [
    ("P01", 10, 100, 6), ("P02", 20, 200, 6), ("P03", 30, 400, 6), ("P04", 45, 375, 3),
    ("P05", 40, 500, 6), ("P06", 60, 500, 6), ("P07", 60, 750, 6), ("P08", 60, 1500, 6),
    ("P09", 76, 1500, 6), ("P10", 100, 2500, 6), ("P11", 100, 2500, 9), ("P12", 150, 2500, 6),
    ("P13", 197, 2050, 7), ("P14", 200, 2500, 6), ("P15", 200, 2500, 9), ("P16", 200, 5000, 9),
    ("P17", 300, 5000, 6),
]
SPARSE = [("S01", 60, 500, 6, 6), ("S02", 200, 2500, 9, 20)]
NONE = [("N01", 20, 375, 12), ("N02", 45, 375, 6), ("N03", 69, 500, 3), ("N04", 23, 3750, 100),
        ("N05", 125, 375, 2), ("N06", 196, 2900, 10)]
# rows x columns of the lattice = (n+1) x (n+2). h = floor(D / (1.6 (n+1))), at least 1,
# so that D is above the issue's rule of thumb D >= 1.4 (n+1) log10 |r| and an
# LLL can find the relation (with h = 6, E1-E4 and E6, E8 would have none to find).
SMALL = [("E1", 5, 20), ("E2", 5, 30), ("E3", 10, 30), ("E4", 10, 60), ("E5", 10, 100),
         ("E6", 20, 100), ("E7", 20, 200), ("E8", 30, 100)]


def small_h(n, D):
    return max(1, int(D // (1.6 * (n + 1))))


def rng(name):
    # random.Random(str) hashes the string with SHA-512: stable across runs and versions.
    return random.Random("%d/%s" % (SEED, name))


def first_primes(n):
    out, k = [], 2
    while len(out) < n:
        if all(k % p for p in out if p * p <= k):
            out.append(k)
        k += 1
    return out


def fixed(x, D):
    """x rounded to D digits after the point: (decimal string, integer 10^D x rounded)."""
    z = int(mpmath.nint(x * mpmath.mpf(10) ** D))
    s = str(abs(z)).rjust(D + 1, "0")
    return ("-" if z < 0 else "") + s[:-D] + "." + s[-D:], z


def make(cid, kind, n, D, h, z=None):
    r = rng(cid)
    primes = first_primes(n + 1 if kind == "N" else n)
    mpmath.mp.dps = D + h + 40
    logs = [mpmath.log(p) for p in primes]
    planted = None
    if kind == "N":
        vals = logs
    else:
        bound = 10 ** h
        if z is None:
            c = [r.randint(-bound, bound) for _ in range(n)]
        else:
            c = [0] * n
            for k in r.sample(range(n), z):
                while c[k] == 0:
                    c[k] = r.randint(-bound, bound)
        while True:
            den = r.randint(1, bound)
            if math.gcd(den, *c) == 1:
                break
        t = mpmath.fsum(ck * lk for ck, lk in zip(c, logs) if ck) / den
        vals = [t] + logs
        planted = [str(den)] + [str(-ck) for ck in c]
    v, last = zip(*(fixed(x, D) for x in vals))
    m = len(vals)
    rows = [["1" if j == i else "0" for j in range(m)] + [str(last[i])] for i in range(m)]
    if planted is not None:
        assert abs(sum(int(a) * b for a, b in zip(planted, last))) <= sum(abs(int(a)) for a in planted)
    return {"id": "lll" + cid, "kind": kind, "n": n, "cols": m, "digits": D, "h": h,
            "primes": primes, "v": list(v), "planted": planted, "delta": "99/100", "m": rows}


def cases():
    out = [(c[0], "P", c[1], c[2], c[3], None) for c in PLANTED]
    out += [(c[0], "S", c[1], c[2], c[3], c[4]) for c in SPARSE]
    out += [(c[0], "N", c[1], c[2], c[3], None) for c in NONE]
    out += [(c[0], "E", c[1], c[2], small_h(c[1], c[2]), None) for c in SMALL]
    return out


def main():
    outdir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "inputs")
    os.makedirs(outdir, exist_ok=True)
    order = []
    for cid, kind, n, D, h, z in cases():
        doc = make(cid, kind, n, D, h, z)
        with open(os.path.join(outdir, doc["id"] + ".json"), "w") as fh:
            json.dump(doc, fh)
        order.append((doc["cols"] ** 2 * D, doc["id"]))
        print("%-8s %d values, %d digits" % (doc["id"], doc["cols"], D))
        sys.stdout.flush()
    with open(os.path.join(outdir, "problems.json"), "w") as fh:
        json.dump([i for _, i in sorted(order)], fh, indent=0)


if __name__ == "__main__":
    main()
