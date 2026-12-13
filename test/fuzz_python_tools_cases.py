# The Python differential fuzzer's tools (fuzz/python/compare.py, classify.py, pin.py, shrink.py): what the gate counts
# as a regression, what the nightly counts as a difference, and what a re-pin keeps. Run by test/fuzz-python-tools.test.ts;
# prints "ok" and exits 0, or fails an assertion.
import json, os, subprocess, sys, tempfile
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fuzz", "python")
sys.path.insert(0, HERE)
from compare import reads, agrees  # noqa: E402
from classify import classify  # noqa: E402
from pin import pin  # noqa: E402
from shrink import differs  # noqa: E402

F = {"p": "aa"}


def row(s, ref, master, head=None, rf=F, mf=F, hf=F, rcs=(0, 0, 0)):
    r = {"s": s, "ref": [rf, ref, rcs[0]], "master": [mf, master, rcs[1]]}
    if head is not None:
        r["head"] = [hf, head, rcs[2]]
    return r


def gate(*rows):
    t = classify(rows, head="head")
    return t["files_regress"], t["reads_regress"], t["rc_regress"]


HELD_REF = ["HELD", "''", "FREE", "'Y'"]
HELD_MASTER = ["-", "'S'", "-", "'Y'"]
# a head cut short (a crash or a timeout) loses a FREE read: a regression, a HELD divergence before it or not
assert gate(row(1, HELD_REF, HELD_MASTER, ["-", "'S'"])) == ([], [1], [])
assert gate(row(1, HELD_REF, HELD_MASTER, ["TIMEOUT"])) == ([], [1], [])
assert gate(row(1, ["FREE", "''", "FREE", "'Y'"], ["-", "''", "-", "'Y'"], ["-", "''"])) == ([], [1], [])
# a HELD read never counts; a FREE read counts only where master reads what CPython does
assert gate(row(2, ["HELD", "'a'"], ["-", "'a'"], ["-", "'b'"])) == ([], [], [])
assert gate(row(2, ["FREE", "'a'"], ["-", "'x'"], ["-", "'y'"])) == ([], [], [])
assert gate(row(2, ["FREE", "'a'"], ["-", "'a'"], ["-", "'y'"])) == ([], [2], [])
assert gate(row(2, ["FREE", "'a'"], ["-", "'a'"], ["-", "'a'"])) == ([], [], [])
# a handle's own output (no mark) counts as a read
assert gate(row(3, ["1", "2"], ["1", "2"], ["1", "3"])) == ([], [3], [])
# extra output from the head where master has none
assert gate(row(3, ["1"], ["1"], ["1", "Traceback"])) == ([], [3], [])
# files: only where master leaves what CPython does; a file missing or extra in the head counts
assert gate(row(4, [], [], [], rf={"p": "a"}, mf={"p": "b"}, hf={"p": "c"})) == ([], [], [])
assert gate(row(4, [], [], [], rf={"p": "a"}, mf={"p": "a"}, hf={"p": "c"})) == ([4], [], [])
assert gate(row(4, [], [], [], rf={"p": "a"}, mf={"p": "a"}, hf={})) == ([4], [], [])
assert gate(row(4, [], [], [], rf={}, mf={}, hf={"q": "x"})) == ([4], [], [])
# the exit status, where master's is CPython's
assert gate(row(5, [], [], [], rcs=(1, 1, 0))) == ([], [], [5])
assert gate(row(5, [], [], [], rcs=(1, 0, 2))) == ([], [], [])
# an accepted seed is not a regression; fixes are counted
t = classify([row(6, ["FREE", "'a'"], ["-", "'b'"], ["-", "'a'"], mf={"p": "b"})], head="head")
assert (t["reads_fixed"], t["files_fixed"]) == (1, 1)
assert classify([row(7, ["FREE", "'a'"], ["-", "'a'"], ["-", "'b'"])], head="head", accept={7})["reads_regress"] == []
# nightly: a HELD-only divergence is not a difference; a lost FREE read is
t = classify([row(8, HELD_REF, HELD_MASTER), row(9, HELD_REF, ["-", "'S'"])])
assert (t["ref_equal"], t["differ"]) == (1, [9])

# the gate's exit status: 1 on a read regression alone
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "r.jsonl")
    with open(p, "w") as fh:
        fh.write(json.dumps(row(10, ["FREE", "'a'"], ["-", "'a'"], ["-", "'b'"])) + "\n")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "classify.py"), p, "--head", "head"], capture_output=True, text=True)
    assert r.returncode == 1, r
    with open(p, "w") as fh:
        fh.write(json.dumps(row(10, ["FREE", "'a'"], ["-", "'a'"], ["-", "'a'"])) + "\n")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "classify.py"), p, "--head", "head"], capture_output=True, text=True)
    assert r.returncode == 0, r

# shrink.py's classes, compared the same way: a HELD-only divergence is none
res = lambda *xs: [(f, reads(o)) for f, o in xs]
assert differs(res((F, HELD_REF), (F, HELD_MASTER))) is None
assert differs(res((F, HELD_REF), (F, ["-", "'S'"]))) == "reads"
assert differs(res((F, ["FREE", "'a'"]), (F, ["-", "'a'"]), (F, ["-", "'b'"]))) == "reads"
assert differs(res((F, HELD_REF), (F, HELD_MASTER), (F, ["TIMEOUT"]))) == "reads"
assert differs(res(({"p": "a"}, []), ({"p": "a"}, []), ({"p": "b"}, []))) == "files"

# pin: the first N agreeing seeds; a re-pin keeps every pinned seed and fails on one that no longer agrees or was not run
rows = [row(s, ["FREE", "'a'"], ["-", "'a'" if s != 12 else "'b'"]) for s in (11, 12, 13, 14)]
out, bad = pin(rows, n=2)
assert ([json.loads(l)["s"] for l in out], bad) == ([11, 13], [])
assert json.loads(out[0]) == {"s": 11, "files": F, "reads": [["FREE", "'a'"]], "rc": 0}
keep = [{"s": 12, "files": F, "reads": [["FREE", "'a'"]]}, {"s": 99, "files": F, "reads": []}]
out, bad = pin(rows, n=4, keep=keep)
assert bad == [12, 99], bad
out, bad = pin(rows, n=3, keep=[{"s": 13, "files": F, "reads": [["FREE", "'a'"]]}])
assert ([json.loads(l)["s"] for l in out], bad) == ([13, 11, 14], [])
assert agrees(F, HELD_REF, F, HELD_MASTER) and not agrees(F, HELD_REF, F, ["-", "'S'"])
print("ok")
