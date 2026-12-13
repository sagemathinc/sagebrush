"""Classify a run.py result file.

    python3 classify.py results.jsonl --ref ref --base master --head head     # a PR's gate (exit 1 on a regression)
    python3 classify.py results.jsonl --ref ref --base master                 # nightly: where master differs

Reads, from the reference's output: a line HELD or FREE (gen/files.cjs's R(p)) marks the read value after it, made while
a writer of that file was or was not still open in the reference. Sagebrush prints "-" there. A gate regression is a
FREE read, or a file left, where the reference and the base agree and the head differs; HELD reads are the accepted
held-writer divergence (design/python-deviations.md). --accept FILE lists seeds already ruled on, one per line."""
import argparse, json, sys


def reads(out):
    # (aligned values: the reference's HELD/FREE line and Sagebrush's "-" line both precede a read value)
    vals, i = [], 0
    while i < len(out):
        if out[i] in ("HELD", "FREE", "-") and i + 1 < len(out):
            vals.append((out[i], out[i + 1]))
            i += 2
        else:
            vals.append((None, out[i]))
            i += 1
    return vals


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results")
    ap.add_argument("--ref", default="ref")
    ap.add_argument("--base", default="master")
    ap.add_argument("--head")
    ap.add_argument("--accept")
    a = ap.parse_args()
    accept = set()
    if a.accept:
        accept = {int(x) for x in open(a.accept).read().split() if x.strip().isdigit()}
    t = dict(programs=0, ref_equal=0, free_reads=0, held_reads=0, files_regress=[], reads_regress=[], files_fixed=0, reads_fixed=0, differ=[])
    for line in open(a.results):
        r = json.loads(line)
        s = r["s"]
        t["programs"] += 1
        cf, co = r[a.ref]
        bf, bo = r[a.base]
        if a.head is None:
            if (bf, [v for _, v in reads(bo)]) == (cf, [v for _, v in reads(co)]):
                t["ref_equal"] += 1
            else:
                t["differ"].append(s)
            continue
        hf, ho = r[a.head]
        if s not in accept and any(bf.get(f) == cf.get(f) and hf.get(f) != cf.get(f) for f in set(cf) | set(bf) | set(hf)):
            t["files_regress"].append(s)
        if hf == cf and bf != cf:
            t["files_fixed"] += 1
        rc, rb, rh = reads(co), reads(bo), reads(ho)
        if not (len(rc) == len(rb) == len(rh)):
            if rb != rh and [v for _, v in rb] == [v for _, v in rc] and s not in accept:
                t["reads_regress"].append(s)
            continue
        for (mark, c), (_, b), (_, h) in zip(rc, rb, rh):
            if mark == "HELD":
                t["held_reads"] += 1
                continue
            if mark == "FREE":
                t["free_reads"] += 1
            if h == c and b != c:
                t["reads_fixed"] += 1
            if b == c and h != c and s not in accept:
                t["reads_regress"].append(s)
    print(json.dumps({k: (v[:50] if isinstance(v, list) else v) for k, v in t.items()}))
    if a.head is not None:
        print("regressions:", len(set(t["files_regress"])), "files,", len(set(t["reads_regress"])), "reads")
        return 1 if t["files_regress"] or t["reads_regress"] else 0
    print("differences from the reference:", len(t["differ"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
