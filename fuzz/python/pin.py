"""Pin seeds for the CI test: seeds of a run.py result whose files, counted reads and exit status on Sagebrush ("--impl"
name, default master) agree with the reference's (compare.py: reads the reference marked HELD never count). Writes one
JSON line per seed: {"s", "files", "reads": [[mark, value], ...], "rc"} from the reference. test/fuzz-python.test.ts
checks them.

    python3 pin.py out.jsonl --n 200 > pinned/files.out                            # a first pin: the first 200 agreeing
    python3 pin.py out.jsonl --n 250 --keep pinned/files.out > new.out             # keep every pinned seed, add new ones

With --keep, every seed already pinned stays, as it was; one that no longer agrees, or is missing from the results,
fails the pin (exit 1, named on stderr), so a re-pin never drops a regressed seed. New seeds are added in order until
there are N."""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compare import reads, agrees, record  # noqa: E402  (agrees: as many values, as CI's replay needs)


def pin(rows, ref="ref", impl="master", n=200, keep=()):
    # (returns the pinned lines and the kept seeds that failed)
    # (keep: the pinned lines, each copied as it is)
    kept = {json.loads(k)["s"]: k for k in keep}
    seen, out, bad = set(), list(keep), []
    for r in rows:
        s = r["s"]
        cf, co, crc = record(r, ref)
        sf, so, src = record(r, impl)
        # (a kept seed's "held": the files Sagebrush leaves by the held-writer divergence, where they aren't the reference's)
        want = json.loads(kept[s]).get("held", cf) if s in kept else cf
        ok = agrees(want, co, sf, so, crc, src) and "TIMEOUT" not in co and crc != "TIMEOUT"
        if s in kept:
            seen.add(s)
            if not ok:
                bad.append(s)
        elif ok and len(out) < n:
            rec = {"s": s, "files": cf, "reads": reads(co)}
            if crc is not None:
                rec["rc"] = crc
            out.append(json.dumps(rec))
    bad += sorted(set(kept) - seen)
    return out, bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results")
    ap.add_argument("--ref", default="ref")
    ap.add_argument("--impl", default="master")
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--keep")
    a = ap.parse_args()
    keep = [l.rstrip("\n") for l in open(a.keep) if l.strip()] if a.keep else []
    with open(a.results) as fh:
        out, bad = pin((json.loads(l) for l in fh), a.ref, a.impl, a.n, keep)
    if bad:
        print("pinned seeds that no longer agree or were not run: %s" % bad, file=sys.stderr)
        return 1
    print("\n".join(out))
    return 0 if len(out) >= a.n else 1


if __name__ == "__main__":
    sys.exit(main())
