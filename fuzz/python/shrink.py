"""Shrink a differing program to a minimal one, and give its signature for de-duplication.

    python3 shrink.py --domain files --seed 54481 --impl ref="python3 -I" --impl master="node master.cjs" [--impl head=...]

With two interpreters the difference kept is "master differs from the reference"; with three it is the gate's "the
reference and master agree and the head differs". Statement-level delta debugging keeps the prelude (everything up to
the first statement after R's definition) and drops top-level statements while the same class of difference holds
(files, read values, exit status), compared as classify.py does (compare.py: reads the reference marked HELD never
count, nor held_early differences), repeating the deletion passes to a fixed point. The signature is the domain, the class and a hash of the shrunk program with its literal
strings and numbers abstracted, so the same bug found from two seeds gets one issue."""
import argparse, hashlib, json, os, re, shlex, shutil, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run import program, run_one, absolute  # noqa: E402
from compare import reads, bad_reads, files_regressed, reads_regressed, rc_regressed, held_early, r_paths  # noqa: E402


def split(prog):
    lines = prog.split("\n")
    cut = max(i for i, l in enumerate(lines) if l.strip() == "print('missing')") + 1
    head, stmts, cur = "\n".join(lines[:cut]), [], []
    for line in lines[cut:]:
        if line and not line[0].isspace() and not line.startswith(("except", "else", "elif", "finally")) and cur:
            stmts.append("\n".join(cur))
            cur = []
        if line:
            cur.append(line)
    if cur:
        stmts.append("\n".join(cur))
    return head, stmts


def outcome(impls, prog, work):
    # ([(files, reads, exit status, contents)] for each interpreter)
    return [(f, reads(o), rc, {n: c.encode("latin-1") for n, c in small.items()})
            for f, o, rc, small in (run_one(cmd, prog, work) for _, cmd in impls)]


def differs(res, paths=None):
    # (the class of difference: "files", "reads", "status" or a "+" of them; None when there is none. Compared as
    # classify.py does: HELD reads never count, nor held_early differences (paths: the program's R(p) paths))
    c, b = res[0], res[1]
    if len(res) == 2:
        bad = bad_reads(c[1], b[1])
        bad_f = b[0] != c[0]
        bad_r = bool(bad) and not held_early(c[1], b[1], bad, c[0], b[0], c[2], b[2], paths, c[3])
        bad_s = c[2] != b[2]
    else:
        h = res[2]
        bad_f = bool(files_regressed(c[0], b[0], h[0]))
        bad = reads_regressed(c[1], b[1], h[1])
        bad_r = bool(bad) and not held_early(c[1], h[1], bad, c[0], h[0], c[2], h[2], paths, c[3])
        bad_s = rc_regressed(c[2], b[2], h[2])
    return "+".join(n for n, x in (("files", bad_f), ("reads", bad_r), ("status", bad_s)) if x) or None


def signature(domain, cls, stmts):
    norm = re.sub(r"'[^']*'", "'S'", "\n".join(stmts))
    norm = re.sub(r"\b\d+\b", "N", norm)
    return "%s/%s/%s" % (domain, cls, hashlib.sha1(norm.encode()).hexdigest()[:12])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--domain", default="files")
    ap.add_argument("--seed", type=int, required=True)
    ap.add_argument("--impl", action="append", required=True)
    a = ap.parse_args()
    impls = [(n, absolute(shlex.split(c))) for n, _, c in (x.partition("=") for x in a.impl)]
    work = tempfile.mkdtemp(prefix="pyfuzz-shrink-")
    try:
        return shrink(a, impls, work)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def shrink(a, impls, work):
    head, stmts = split(program(a.domain, a.seed))
    cls = lambda ss: differs(outcome(impls, head + "\n" + "\n".join(ss) + "\n", work), r_paths("\n".join(ss)))
    want = cls(stmts)
    if want is None:
        print(json.dumps({"seed": a.seed, "differs": False}))
        return 1
    # (deletion passes until one removes nothing: a fixed point)
    changed = True
    while changed:
        changed, i = False, 0
        while i < len(stmts):
            t = stmts[:i] + stmts[i + 1:]
            if cls(t) == want:
                stmts, changed = t, True
            else:
                i += 1
    print(json.dumps({"seed": a.seed, "class": want, "signature": signature(a.domain, want, stmts), "program": stmts}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
