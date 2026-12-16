"""Classify a run.py result file.

    python3 classify.py results.jsonl --ref ref --base master --head head     # a PR's gate (exit 1 on a regression)
    python3 classify.py results.jsonl --ref ref --base master                 # nightly: where master differs

The comparison is compare.py's, shared with shrink.py and pin.py: reads the reference marked HELD (a writer of the file
still open there) never count, the accepted held-writer divergence; every other value is compared by position, so a
run cut short by a crash or timeout differs at each read it lost. A gate regression is a file left, a counted read, or
the exit status, where the reference and the base agree and the head differs; read differences of the held-writer
class whose end state is CPython's (compare.held_early) are listed as held_early, not counted. --accept FILE lists seeds already ruled
on, one per line."""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compare import reads, agrees, bad_reads, files_regressed, reads_regressed, reads_fixed, rc_regressed, record, held_early, contents, r_paths  # noqa: E402


def classify(rows, ref="ref", base="master", head=None, accept=(), paths_of=None):
    # (paths_of(seed): the program's R(p) paths in order, for held_early; None accepts no held_early difference)
    paths_of = paths_of or (lambda s: None)
    t = dict(programs=0, ref_equal=0, free_reads=0, held_reads=0, files_regress=[], reads_regress=[], rc_regress=[],
             files_fixed=0, reads_fixed=0, differ=[], held_early=[])
    for r in rows:
        s = r["s"]
        t["programs"] += 1
        cf, co, crc = record(r, ref)
        bf, bo, brc = record(r, base)
        rc, rb = reads(co), reads(bo)
        t["held_reads"] += sum(1 for m, _ in rc if m == "HELD")
        t["free_reads"] += sum(1 for m, _ in rc if m == "FREE")
        if head is None:
            if agrees(cf, co, bf, bo, crc, brc):
                t["ref_equal"] += 1
            elif held_early(rc, rb, bad_reads(rc, rb), cf, bf, crc, brc, paths_of(s), contents(r, ref)):
                t["held_early"].append(s)
            else:
                t["differ"].append(s)
            continue
        hf, ho, hrc = record(r, head)
        rh = reads(ho)
        if hf == cf and bf != cf:
            t["files_fixed"] += 1
        t["reads_fixed"] += len(reads_fixed(rc, rb, rh))
        if s in accept:
            continue
        if files_regressed(cf, bf, hf):
            t["files_regress"].append(s)
        bad = reads_regressed(rc, rb, rh)
        if bad and held_early(rc, rh, bad, cf, hf, crc, hrc, paths_of(s), contents(r, ref)):
            t["held_early"].append(s)
        elif bad:
            t["reads_regress"].append(s)
        if rc_regressed(crc, brc, hrc):
            t["rc_regress"].append(s)
    return t


def empty(rows, name):
    # (an interpreter that left no file and printed nothing for every program did not run: a wrong --impl command)
    return all(not record(r, name)[0] and not record(r, name)[1] for r in rows)


def never_agrees(rows, ref, name):
    # (an interpreter that agrees with the reference on no program of many: a wrong --impl command, or a broken build)
    return len(rows) >= 20 and not any(agrees(*record(r, ref)[:2], *record(r, name)[:2]) for r in rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("results")
    ap.add_argument("--ref", default="ref")
    ap.add_argument("--base", default="master")
    ap.add_argument("--head")
    ap.add_argument("--accept", help="seeds already ruled on: a seed first on each line, then its class and proof")
    ap.add_argument("--domain", default="files", help="the generator, for the programs' R(p) paths (held_early)")
    a = ap.parse_args()
    accept = set()
    if a.accept:
        accept = {int(l.split()[0]) for l in open(a.accept) if l.split() and l.split()[0].isdigit()}
    with open(a.results) as fh:
        rows = [json.loads(line) for line in fh]
    for name in [a.base] + ([a.head] if a.head else []):
        if empty(rows, name) or never_agrees(rows, a.ref, name):
            print("%s's records are empty or never agree with %s's: not a gate (check its --impl command)" % (name, a.ref), file=sys.stderr)
            return 2
    from run import program
    t = classify(rows, a.ref, a.base, a.head, accept, lambda s: r_paths(program(a.domain, s)))
    print(json.dumps({k: (v[:50] if isinstance(v, list) else v) for k, v in t.items()}))
    if a.head is not None:
        print("regressions:", len(t["files_regress"]), "files,", len(t["reads_regress"]), "reads,", len(t["rc_regress"]), "exit statuses")
        return 1 if t["files_regress"] or t["reads_regress"] or t["rc_regress"] else 0
    print("differences from the reference:", len(t["differ"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
