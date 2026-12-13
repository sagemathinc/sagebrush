"""Pin seeds for the CI test: the first N seeds of a run.py result whose files and FREE reads (and handle reads) on
Sagebrush ("--impl" name, default master) equal the reference's. Writes one JSON line per seed: {"s", "files",
"reads": [[mark, value], ...]} from the reference. test/fuzz-python.test.ts checks them.

    python3 pin.py out.jsonl --n 200 > pinned/files.out"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from classify import reads  # noqa: E402


def same(cr, sr):
    return len(cr) == len(sr) and all(m == "HELD" or c == s for (m, c), (_, s) in zip(cr, sr))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results")
    ap.add_argument("--ref", default="ref")
    ap.add_argument("--impl", default="master")
    ap.add_argument("--n", type=int, default=200)
    a = ap.parse_args()
    n = 0
    for line in open(a.results):
        r = json.loads(line)
        (cf, co), (sf, so) = r[a.ref], r[a.impl]
        cr, sr = reads(co), reads(so)
        if cf == sf and same(cr, sr) and "TIMEOUT" not in co:
            print(json.dumps({"s": r["s"], "files": cf, "reads": cr}))
            n += 1
            if n == a.n:
                break
    return 0 if n == a.n else 1


if __name__ == "__main__":
    sys.exit(main())
