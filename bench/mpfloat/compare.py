#!/usr/bin/env python3
"""Compare two corpus.py outputs line by line (design/mpfloat.md, P0).

    python bench/mpfloat/compare.py A.jsonl B.jsonl

Prints the number of results, how many differ, the differences grouped by
operation, precision and rounding mode, and the first few in full. Exit 1 if
any result differs, or either run is incomplete: no {"end": n} line matching its
count, as corpus.py writes last, or not exactly the cases of this checkout's
corpus.py (corpus.keys(), in order), so two runs cut short alike don't pass.
"""
import collections, importlib.util, json, os, sys


def corpus_keys():
    path = os.path.join(os.path.dirname(os.path.realpath(__file__)), "corpus.py")
    spec = importlib.util.spec_from_file_location("mpfloat_corpus", path)
    corpus = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(corpus)
    return corpus.keys()


def load(path, expected):
    with open(path) as f:
        rows = [json.loads(line) for line in f]
    if not rows or rows[-1].get("end") != len(rows) - 1 or len(rows) == 1:
        sys.exit("%s: incomplete run (no results, or no matching end line)" % path)
    rows = rows[:-1]
    got = [(r["prec"], r["rnd"], r["case"], r["op"]) for r in rows]
    if got != expected:
        i = next((i for i, (x, y) in enumerate(zip(got, expected)) if x != y), min(len(got), len(expected)))
        sys.exit("%s: not the whole corpus (%d results of %d; first difference at result %d: %s, expected %s)"
                 % (path, len(got), len(expected), i, got[i] if i < len(got) else "none",
                    expected[i] if i < len(expected) else "none"))
    return rows


def main():
    expected = corpus_keys()
    a, b = load(sys.argv[1], expected), load(sys.argv[2], expected)
    bad = [(x, y) for x, y in zip(a, b) if x["result"] != y["result"]]
    print("%d results, %d differ" % (len(a), len(bad)))
    for (op, p, rnd), n in sorted(collections.Counter((x["op"], x["prec"], x["rnd"]) for x, _ in bad).items()):
        print("  %-5s %5d bits %s: %d" % (op, p, rnd, n))
    for x, y in bad[:20]:
        print("  %s %d %s %s: %s / %s" % (x["op"], x["prec"], x["rnd"], x["case"], x["result"], y["result"]))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
