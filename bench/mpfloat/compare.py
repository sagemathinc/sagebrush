#!/usr/bin/env python3
"""Compare two corpus.py outputs line by line (design/mpfloat.md, P0).

    python bench/mpfloat/compare.py A.jsonl B.jsonl

Prints the number of results, how many differ, the differences grouped by
operation, precision and rounding mode, and the first few in full. Exit 1 if
any result differs, either run is incomplete (no {"end": n} line matching its
count, as corpus.py writes last) or the two runs don't cover the same cases.
"""
import collections, json, sys


def load(path):
    rows = [json.loads(line) for line in open(path)]
    if not rows or rows[-1].get("end") != len(rows) - 1 or len(rows) == 1:
        sys.exit("%s: incomplete run (no results, or no matching end line)" % path)
    return rows[:-1]


def main():
    a, b = load(sys.argv[1]), load(sys.argv[2])
    key = lambda r: (r["prec"], r["rnd"], r["case"], r["op"])
    if [key(r) for r in a] != [key(r) for r in b]:
        print("the two runs cover different cases")
        return 1
    bad = [(x, y) for x, y in zip(a, b) if x["result"] != y["result"]]
    print("%d results, %d differ" % (len(a), len(bad)))
    for (op, p, rnd), n in sorted(collections.Counter((x["op"], x["prec"], x["rnd"]) for x, _ in bad).items()):
        print("  %-5s %5d bits %s: %d" % (op, p, rnd, n))
    for x, y in bad[:20]:
        print("  %s %d %s %s: %s / %s" % (x["op"], x["prec"], x["rnd"], x["case"], x["result"], y["result"]))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
