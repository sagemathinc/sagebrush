# The Python differential fuzzer's tools (fuzz/python/compare.py, classify.py, pin.py, shrink.py): what the gate counts
# as a regression, what the nightly counts as a difference, and what a re-pin keeps. Run by test/fuzz-python-tools.test.ts;
# prints "ok" and exits 0, or fails an assertion.
import json, os, subprocess, sys, tempfile
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fuzz", "python")
sys.path.insert(0, HERE)
from compare import reads, agrees, bad_reads  # noqa: E402
from classify import classify  # noqa: E402
from pin import pin  # noqa: E402
from shrink import differs  # noqa: E402

F = {"p": "aa"}


def row(s, ref, master, head=None, rf=F, mf=F, hf=F, rcs=(0, 0, 0), cont=None):
    # (cont: the reference's final file contents, {name: text}, as run.py records them)
    r = {"s": s, "ref": [rf, ref, rcs[0], cont or {}], "master": [mf, master, rcs[1]]}
    if head is not None:
        r["head"] = [hf, head, rcs[2]]
    return r


def gate(*rows, paths=None):
    t = classify(rows, head="head", paths_of=(lambda s: paths) if paths is not None else None)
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
res = lambda *xs: [(f, reads(o), 0, {}) for f, o in xs]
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
keep = [json.dumps({"s": 12, "files": F, "reads": [["FREE", "'a'"]]}), json.dumps({"s": 99, "files": F, "reads": []})]
out, bad = pin(rows, n=4, keep=keep)
assert bad == [12, 99], bad
kept13 = '{"s": 13,  "files": {"p": "aa"}, "reads": [["FREE", "\'a\'"]]}'
out, bad = pin(rows, n=3, keep=[kept13])
assert ([json.loads(l)["s"] for l in out], bad) == ([13, 11, 14], [])
assert out[0] == kept13  # (copied as it is)
assert agrees(F, HELD_REF, F, HELD_MASTER) and not agrees(F, HELD_REF, F, ["-", "'S'"])
# agreement: the files, the counted reads and the exit status each count
assert not agrees(F, [], {"p": "bb"}, [])
assert not agrees(F, [], F, [], 0, 1)
assert agrees(F, [], F, [], 0, None)
# a missing value differs from an empty one; extra output differs
assert bad_reads(reads(["FREE", ""]), reads([])) == [0]
assert bad_reads(reads([""]), reads([])) == [0]
assert bad_reads(reads([]), reads(["x"])) == [0]
assert bad_reads(reads(["a"]), reads(["a", "b", "c"])) == [1, 2]
assert gate(row(11, ["FREE", ""], ["-", ""], [])) == ([], [11], [])

# run.py: a command word naming a file here is made absolute (each program runs in its own directory)
from run import absolute  # noqa: E402
with tempfile.TemporaryDirectory() as d:
    here = os.getcwd()
    os.chdir(d)
    try:
        open("master.cjs", "w").close()
        assert absolute(["node", "master.cjs", "-x"]) == ["node", os.path.abspath("master.cjs"), "-x"]
        assert os.path.isabs(absolute(["node", "master.cjs"])[1])
    finally:
        os.chdir(here)

# classify refuses a run whose base or head printed nothing and left nothing, or never agrees with the reference
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "r.jsonl")
    cls = lambda: subprocess.run([sys.executable, "-I", os.path.join(HERE, "classify.py"), p, "--head", "head"], capture_output=True, text=True).returncode
    with open(p, "w") as fh:
        for s in range(30):
            fh.write(json.dumps(row(s, ["FREE", "'a'"], ["-", "'a'"], [], hf={})) + "\n")
    assert cls() == 2
    with open(p, "w") as fh:
        for s in range(30):
            fh.write(json.dumps(row(s, ["FREE", "'a'"], ["-", "'b'"], ["-", "'a'"])) + "\n")
    assert cls() == 2
    with open(p, "w") as fh:
        for s in range(30):
            fh.write(json.dumps(row(s, ["FREE", "'a'"], ["-", "'a'"], ["-", "'a'"])) + "\n")
    assert cls() == 0
# the held-writer class (held_early, ruled on December 13): the same bytes shown EARLIER only. A read R(p) marked FREE,
# after a read of the same p marked HELD, whose value CPython shows for p later or is a prefix of p's final contents;
# with CPython's end state (files, exit status, as many values)
HR = ["HELD", "''", "FREE", "''", "FREE", "'BB'"]          # R(p) x3: held, then still '' (buffered), then the data
HM = ["-", "''", "-", "''", "-", "'BB'"]
HH = ["-", "'BB'", "-", "'BB'", "-", "'BB'"]               # Sagebrush shows 'BB' at once
PP = ["p", "p", "p"]
assert gate(row(12, HR, HM, HH), paths=PP) == ([], [], [])
assert classify([row(12, HR, HM, HH)], head="head", paths_of=lambda s: PP)["held_early"] == [12]
# without the paths nothing is accepted
assert gate(row(12, HR, HM, HH)) == ([], [12], [])
# a wrong value is never accepted (seed 64: 'WRONG' after a HELD read)
assert gate(row(64, HR, HM, ["-", "'WRONG'", "-", "'WRONG'", "-", "'BB'"]), paths=PP) == ([], [64], [])
# a handle's own read (unmarked) is not a marked read
assert gate(row(65, ["HELD", "''", "''", "FREE", "'BB'"], ["-", "''", "''", "-", "'BB'"], ["-", "''", "'BB'", "-", "'BB'"]), paths=["p", "p"]) == ([], [65], [])
# the HELD read must be of the same path
assert gate(row(66, HR, HM, HH), paths=["q", "p", "p"]) == ([], [66], [])
# a value CPython never shows for p later is not accepted, even a prefix of the final contents
HR2, HM2 = ["HELD", "''", "FREE", "''"], ["-", "''", "-", "''"]
assert gate(row(67, HR2, HM2, ["-", "'B'", "-", "'B'"], cont={"p": "BB"}), paths=["p", "p"]) == ([], [67], [])
# seed 262: a regression from 'W' to '' after a HELD read counts ('' is a prefix of everything, and CPython's later 'W'
# is not '')
HR3, HM3 = ["HELD", "''", "FREE", "'W'", "FREE", "''"], ["-", "''", "-", "'W'", "-", "''"]
assert gate(row(262, HR3, HM3, ["-", "''", "-", "''", "-", "''"], cont={"p": "W"}), paths=["p", "p", "p"]) == ([], [262], [])
# only a value CPython shows LATER: repeating an earlier one (stale data) counts
assert gate(row(264, ["FREE", "'A'", "HELD", "''", "FREE", "'B'"], ["-", "'A'", "-", "''", "-", "'B'"], ["-", "'A'", "-", "''", "-", "'A'"]), paths=["p", "p", "p"]) == ([], [264], [])
# an empty value is never accepted, even one CPython shows later
HR4, HM4 = ["HELD", "''", "FREE", "'W'", "FREE", "''"], ["-", "''", "-", "'W'", "-", "''"]
assert gate(row(263, HR4, HM4, ["-", "''", "-", "''", "-", "''"]), paths=["p", "p", "p"]) == ([], [263], [])
# appends seed 5: a tell() result after a HELD read is never excused, nor a seek() or truncate() result
HT, MT = ["HELD", "''", "5", "FREE", "'BB'"], ["-", "''", "5", "-", "'BB'"]
assert gate(row(5, HT, MT, ["-", "'BB'", "4", "-", "'BB'"]), paths=["p", "p"]) == ([], [5], [])
assert classify([row(5, HT, MT, ["-", "'BB'", "4", "-", "'BB'"])], head="head", paths_of=lambda s: ["p", "p"])["held_early"] == []
# the end state: other files, another exit status, fewer values: counted
assert gate(row(13, HR, HM, HH, hf={"p": "zz"}), paths=PP) == ([13], [13], [])
assert gate(row(14, HR, HM, HH, rcs=(0, 0, 1)), paths=PP) == ([], [14], [14])
assert gate(row(18, HR, HM, HH[:4]), paths=PP) == ([], [18], [])
# nightly: the same rule
t = classify([row(16, HR, HH), row(17, HR, HH, mf={"p": "zz"}), row(19, HR, ["-", "'X'", "-", "'X'", "-", "'BB'"])], paths_of=lambda s: PP)
assert (t["held_early"], t["differ"]) == ([16], [17, 19])
# shrink's classes: the same rule, given the program's R(p) paths
r3 = lambda *xs: [(f, reads(o), 0, {}) for f, o in xs]
assert differs(r3((F, HR), (F, HM), (F, HH)), PP) is None
assert differs(r3((F, HR), (F, HM), (F, HH))) == "reads"
assert differs(r3((F, HR), (F, HM), (F, ["-", "'WRONG'", "-", "'WRONG'", "-", "'BB'"])), PP) == "reads"
assert differs(r3((F, HR), ({"p": "zz"}, HH)), PP) == "files+reads"
assert differs([(F, [], 0, {}), (F, [], 1, {})]) == "status"

# MISSING: a value R() really prints ('' for an empty file, missing for none) differs from no value at all
assert bad_reads(reads(["FREE", "''"]), reads([])) == [0]
assert bad_reads(reads(["FREE", "missing"]), reads([])) == [0]
assert gate(row(20, ["FREE", "missing"], ["-", "missing"], [])) == ([], [20], [])
assert gate(row(21, ["FREE", "''"], ["-", "''"], [])) == ([], [21], [])
# pin and CI: as many values, so a run missing a trailing HELD read is not pinned
assert not agrees(F, ["HELD", "''", "HELD", "missing"], F, ["-", "missing"])
assert pin([row(22, ["HELD", "''", "HELD", "missing"], ["-", "missing"])], n=1) == ([], [])

# the refusal is for a run whose records are ALL empty: one empty program among real ones is a regression, not a refusal
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "r.jsonl")
    with open(p, "w") as fh:
        for s in range(30):
            fh.write(json.dumps(row(s, ["FREE", "'a'"], ["-", "'a'"], ["-", "'a'"] if s else [], hf=F if s else {})) + "\n")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "classify.py"), p, "--head", "head"], capture_output=True, text=True)
    assert r.returncode == 1, r

# a short run (fewer than 20 programs, so never_agrees does not apply) whose head records are all empty is refused too
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "r.jsonl")
    with open(p, "w") as fh:
        for s in range(5):
            fh.write(json.dumps(row(s, ["FREE", "'a'"], ["-", "'a'"], [], hf={})) + "\n")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "classify.py"), p, "--head", "head"], capture_output=True, text=True)
    assert r.returncode == 2, r

# run.py's main() makes a relative --impl path absolute: a script in the current directory records its output
with tempfile.TemporaryDirectory() as d:
    with open(os.path.join(d, "fake.py"), "w") as fh:
        fh.write("import sys\nprint('ran')\nopen('made', 'w').write('x')\n")
    r = subprocess.run([sys.executable, "-I", os.path.join(HERE, "run.py"), "--domain", "files", "--seeds", "1",
                        "--impl", "ref=%s -I fake.py" % sys.executable], cwd=d, capture_output=True, text=True)
    rec = json.loads(r.stdout)["ref"]
    assert rec[1] == ["ran"] and "made" in rec[0] and rec[3]["made"] == "x", (r.stdout, r.stderr)
# vm.sh deletes only the VM this run allocated. Stand-in VM tools keep each VM's purpose label in a file named after
# the VM. Each run's VM has a name of its own (NAME-TOKEN): two runs with one NAME never share a VM. Own VM: deleted.
# A VM not carrying this run's label: left running and named, the run fails. A failed deletion, or a failed lookup at
# cleanup: the VM is kept, named, and the run fails
STUB_SBVM = """import json, os, sys
d = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(d, "calls"), "a").write(" ".join(sys.argv[1:]) + "\\n")
st = os.path.join(d, "vm-" + sys.argv[2])
if sys.argv[1] == "show":
    if os.environ.get("STUB_SHOWFAIL"):
        sys.exit(2)
    if not os.path.exists(st):
        sys.exit(3)
    print(json.dumps({"labels": {"owner": "sagebrush", "purpose": open(st).read()}}))
elif sys.argv[1] == "delete":
    if os.environ.get("STUB_DELFAIL"):
        sys.exit(1)
    os.remove(st)
"""
STUB_CHEAPEST = """import os, sys
d = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(d, "calls"), "a").write("cheapest " + " ".join(sys.argv[1:]) + "\\n")
purpose = sys.argv[sys.argv.index("--purpose") + 1]
open(os.path.join(d, "vm-" + sys.argv[1]), "w").write(os.environ.get("STUB_REPLACED", purpose))
print("OK n2 zone 0.08 127.0.0.1")
"""


def vm_run(env=(), d=None):
    own = d is None
    d = d or tempfile.mkdtemp()
    try:
        open(os.path.join(d, "sbvm.py"), "w").write(STUB_SBVM)
        open(os.path.join(d, "cheapest.py"), "w").write(STUB_CHEAPEST)
        e = dict(os.environ, SBGCP=d, FUZZ_SSH="false", FUZZ_SCP="false", FUZZ_READY_TRIES="0", **dict(env))
        r = subprocess.run(["bash", os.path.join(HERE, "vm.sh"), "stubvm", "files", "1-2", os.path.join(d, "out.jsonl"), sys.executable],
                           env=e, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
        calls = [c.split() for c in open(os.path.join(d, "calls")).read().split("\n") if c] if os.path.exists(os.path.join(d, "calls")) else []
        live = sorted(f[3:] for f in os.listdir(d) if f.startswith("vm-"))
        return r.returncode, r.stdout, calls, live
    finally:
        if own:
            import shutil
            shutil.rmtree(d)


rc, out, calls, live = vm_run()
made = [c[1] for c in calls if c[0] == "cheapest"]
assert len(made) == 1 and made[0].startswith("stubvm-") and ["delete", made[0]] in calls and live == [], (rc, out, calls, live)
rc, out, calls, live = vm_run({"STUB_REPLACED": "difffuzz-someoneelse"})
assert rc != 0 and not any(c[0] == "delete" for c in calls) and len(live) == 1 and "left running" in out, (rc, out, calls)
rc, out, calls, live = vm_run({"STUB_DELFAIL": "1"})
assert rc != 0 and "could not delete" in out and len(live) == 1, (rc, out, calls)
rc, out, calls, live = vm_run({"STUB_SHOWFAIL": "1"})
assert rc != 0 and "could not look up" in out and not any(c[0] == "delete" for c in calls) and len(live) == 1, (rc, out, calls)
# two runs with the same NAME: each its own VM; the second run's cleanup leaves the first's VM alone
with tempfile.TemporaryDirectory() as d:
    vm_run({"STUB_DELFAIL": "1"}, d)
    first = sorted(f[3:] for f in os.listdir(d) if f.startswith("vm-"))
    rc, out, calls, live = vm_run((), d)
    made = [c[1] for c in calls if c[0] == "cheapest"]
    assert len(made) == 2 and made[0] != made[1] and live == first, (made, live, first)
print("ok")
