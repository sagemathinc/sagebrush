#!/usr/bin/env python3
"""The coercion migration's replay gate (design/coercion.md section 9): a
per-observation diff of two runs of the B22 corpus against Sage 10.10.

    python3 scripts/coercion_replay_gate.py BASE NEW [--allow ALLOW.json] [--changes OUT.jsonl]

BASE and NEW are joined corpora (corpus.jsonl): B22's evidence file itself
(Sagebrush at its pin), or the corpus.jsonl that B22's replay.py writes for a
build (`replay.py --command-json '["node", ".../pyjs.cjs", "--sage"]' --output
DIR` writes DIR/corpus.jsonl).  Run it for the previous step's build and for
the pull request's build, every ordered pair being in the corpus.

Each row carries the disagreement categories of our answer with Sage's
(B22's compare.py).  A row of NEW
  - is fixed when it disagreed in BASE and agrees now;
  - is better when its categories are a strict subset of BASE's;
  - moved away when it has a category BASE didn't (agreeing before included):
    the gate fails, unless ALLOW names the row with its reason
    ({"row id": "why this is right"});
  - changed within when its categories are the same but our raw answer differs.

Every changed row is written to --changes (each with both answers), for the
pull request's list, and the counts are printed per parent: the rows of each
parent that agree with Sage before and after.  Exit status 1 when a row moved
away unexplained, or a row of BASE is missing from NEW.
"""
import argparse
import collections
import json
import sys


def load(path):
    rows = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                r = json.loads(line)
                rows[r["id"]] = r
    return rows


def classify(b, n):
    """(kind, new categories) for a row of BASE b and NEW n."""
    bd, nd = set(b.get("disagreements") or []), set(n.get("disagreements") or [])
    if nd - bd:
        return "moved_away", sorted(nd - bd)
    if bd and not nd:
        return "fixed", []
    if nd < bd:
        return "better", []
    if b.get("ours") != n.get("ours"):
        return "changed_within", []
    return None, []


def gate(base, new, allow):
    """(counts, changes, failures) of the per-row diff."""
    counts = collections.Counter()
    per_parent = collections.defaultdict(lambda: [0, 0, 0])  # rows, agree before, agree after
    changes, failures = [], []
    for rid, b in base.items():
        n = new.get(rid)
        if n is None:
            failures.append({"id": rid, "kind": "missing"})
            continue
        for p in set(b.get("pair") or []):
            per_parent[p][0] += 1
            per_parent[p][1] += not b.get("disagreements")
            per_parent[p][2] += not n.get("disagreements")
        kind, added = classify(b, n)
        if kind is None:
            continue
        counts[kind] += 1
        row = {"id": rid, "kind": kind, "sage": b.get("sage"), "before": b.get("ours"), "after": n.get("ours"),
               "before_disagreements": b.get("disagreements"), "after_disagreements": n.get("disagreements")}
        if kind == "moved_away":
            row["added"] = added
            if rid in allow:
                row["allowed"] = allow[rid]
                counts["moved_away_allowed"] += 1
            else:
                failures.append(row)
        changes.append(row)
    return counts, per_parent, changes, failures


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("base")
    p.add_argument("new")
    p.add_argument("--allow", help="JSON object: row id -> the reason its move is right")
    p.add_argument("--changes", help="write every changed row here (JSON lines)")
    a = p.parse_args(argv)
    allow = {}
    if a.allow:
        with open(a.allow, encoding="utf-8") as f:
            allow = json.load(f)
        if not all(isinstance(v, str) and v.strip() for v in allow.values()):
            print("gate: every allowed row needs its reason", file=sys.stderr)
            return 2
    counts, per_parent, changes, failures = gate(load(a.base), load(a.new), allow)
    if a.changes:
        with open(a.changes, "w", encoding="utf-8") as f:
            for r in changes:
                f.write(json.dumps(r, sort_keys=True) + "\n")
    print("rows changed: %d (fixed %d, better %d, changed within %d, moved away %d of which allowed %d)" % (
        len(changes), counts["fixed"], counts["better"], counts["changed_within"], counts["moved_away"],
        counts["moved_away_allowed"]))
    print("parent | rows | agree before | agree after")
    for name in sorted(per_parent):
        r, x, y = per_parent[name]
        if x != y:
            print("%s | %d | %d | %d" % (name, r, x, y))
    for f in failures[:50]:
        print("FAIL %s %s %s" % (f["kind"], f["id"], f.get("added", "")))
    if failures:
        print("gate: %d rows moved away from Sage (or are missing), unexplained" % len(failures))
        return 1
    print("gate: no row moved away from Sage 10.10")
    return 0


if __name__ == "__main__":
    sys.exit(main())
