"""Tests for the sage-issues pipeline (no Sage or Sagebrush needed: the harness's program is plain Python, so the
isolation, setup-error and cache rows run it with python3). One test per item of the Codex review of #17431.

    python3 -m pytest -q test_sage_issues.py      (or: python3 test_sage_issues.py)
"""
import importlib.util, json, os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec)
    argv, sys.argv = sys.argv, ["x"]
    try:
        spec.loader.exec_module(m)
    finally:
        sys.argv = argv
    return m


fetch, extract, ri = load("fetch"), load("extract"), load("run_issues")


def test_9_tracebacks_are_sanitized_before_storage():
    body = ("```\nsage: 1/0\n" + "-" * 75 + "\nZeroDivisionError                Traceback (most recent call last)\n"
            "<ipython-input-1-x> in <module>()\n----> 1 Integer(1)/Integer(0)\n"
            "/x/integer.pyx in sage.rings.integer.Integer.__truediv__()\n   2080   raise SECRET_SOURCE_LINE\n"
            "ZeroDivisionError: rational division by zero\n```\nplain\nTraceback (most recent call last):\n"
            '  File "f.py", line 3, in g\n    also_source()\nTypeError: no\nafter')
    clean = fetch.sanitize(body)
    for marker in ("Traceback", "File \"", "ipython-input", "---->", "SECRET_SOURCE_LINE", "also_source", ".pyx"):
        assert marker not in clean, marker
    assert "ZeroDivisionError" in clean and "TypeError" in clean and "after" in clean
    # and the extractor still reads the reported exception from the sanitized body
    steps = extract.sessions(clean)[0]
    assert extract.case_of(steps)["reported"] == "!ZeroDivisionError"


def run_cases(cases, cmd, runtime, fresh=False):
    with tempfile.TemporaryDirectory() as d:
        ri.CACHE = d
        json.dump(cases, open(os.path.join(d, "cases.json"), "w"))
        ri.collect(cmd, "out.json", runtime, 1, 60, 30, fresh)
        return ri.load("out.json")


def case(i, setup, final, area="x"):
    return {"id": i, "number": 1, "area": area, "setup": setup, "final": final, "reported": "0"}


def test_3_rows_are_isolated_from_each_other():
    # row 1 injects a global (as var() does); row 2 must not see it, whatever the chunk composition
    a = case("a", ["globals()['t'] = 5"], "t")
    b = case("b", [], "t")
    with tempfile.TemporaryDirectory() as d:
        ri.CACHE = d
        json.dump([a, b], open(os.path.join(d, "cases.json"), "w"))
        ri.collect([sys.executable], "o.json", "py", 1, 60, 30, False)
        r = ri.load("o.json")["results"]
    assert r[ri.key(a)] == "5" and r[ri.key(b)] == "!NameError"


def test_6_a_setup_error_is_not_the_tested_lines_result():
    r = run_cases([case("s", ["l = [1, 2]", "l[5]"], "l[1]")], [sys.executable], "py")["results"]
    assert list(r.values()) == ["?setup:IndexError"]
    # and the extractor drops a setup prompt the issue shows raising (the REPL went on after it)
    steps = [["A = [[1,2],[3,4]]", []], ["A[2][2]", ["IndexError"]], ["A[1][1]", ["4"]]]
    assert extract.case_of(steps) == {"setup": ["A = [[1,2],[3,4]]"], "final": "A[1][1]", "reported": "4"}


def test_1_a_new_runtime_discards_cached_results():
    c = case("c", [], "1+1")
    with tempfile.TemporaryDirectory() as d:
        ri.CACHE = d
        json.dump([c], open(os.path.join(d, "cases.json"), "w"))
        ri.collect([sys.executable], "o.json", "build-A", 1, 60, 30, False)
        stored = ri.load("o.json")
        stored["results"][ri.key(c)] = "a cached pass from build A"
        json.dump(stored, open(os.path.join(d, "o.json"), "w"))
        ri.collect([sys.executable], "o.json", "build-A", 1, 60, 30, False)
        assert ri.load("o.json")["results"][ri.key(c)] == "a cached pass from build A"  # same runtime: reused
        ri.collect([sys.executable], "o.json", "build-B", 1, 60, 30, False)
        assert ri.load("o.json")["results"][ri.key(c)] == "2"  # another runtime: rerun
    # the Sagebrush runtime identity changes with the content of its build
    with tempfile.TemporaryDirectory() as d:
        open(os.path.join(d, "f"), "w").write("work = 1")
        x = ri.tree_digest([d])
        open(os.path.join(d, "f"), "w").write("work = 2")
        assert ri.tree_digest([d]) != x


def test_4_random_inputs_are_refused():
    for line in ("MatrixSpace(GF(2),1000).random_element().rank()", "random_matrix(ZZ, 3)", "randint(1, 6)",
                 "shuffle(l)", "ZZ.random_element()"):
        assert extract.UNSAFE.search(line), line
    assert not extract.UNSAFE.search("matrix(ZZ, 3).rank()")


def test_2_rows_round_trip_through_the_scoreboard_parser():
    # a backslash continuation can't round-trip: refused at extraction
    assert extract.case_of([["f = x^2 + \\", []], ["f", ["x^2"]]]) is None
    # blank and comment-only setup lines are dropped, as the parser drops them
    c = case("i1_1", ["a = 1", "", "# note", "b = 2"], "a + b")
    with tempfile.TemporaryDirectory() as d:
        here, ri.HERE = ri.HERE, d
        try:
            ri.write_rows("t", [(c, "3")], "# header\n")
            ri.run.ROWS = d
            (_, rid, setup, expr), = ri.run.parse("t")
        finally:
            ri.HERE = here
    assert (rid, setup, expr) == ("i1_1", ["a = 1", "b = 2"], "a + b")


def test_7_type_and_html_results_are_values_not_sentinels():
    assert not ri.sentinel("<class 'list'>") and not ri.sentinel("<html><b>x</b></html>")
    assert ri.sentinel("?crash") and ri.sentinel("?setup:NameError") and ri.sentinel(None)
    r = run_cases([case("t", [], "type([1, 2])")], [sys.executable], "py")["results"]
    assert list(r.values()) == ["<class 'list'>"]


def test_8_triage_follows_case_content_not_its_number():
    one = case("i17_1", [], "1+1")
    two = case("i17_2", [], "GF(7)(2)^GF(5)(2)")
    renumbered = dict(two, id="i17_1")  # the first session was removed: the second is now i17_1
    assert ri.key(renumbered) == ri.key(two) != ri.key(one)


def test_5_rows_are_only_reviewed_cases():
    # make_rows puts a case in rows.sage only with an owner's row_ok; row_reject never becomes a candidate either
    src = open(os.path.join(HERE, "run_issues.py")).read()
    assert 't == "row_ok"' in src and 't != "row_reject"' in src


def test_backlog_matrix_spacing_is_kept():
    assert ri.norm("[1 2]") != ri.norm("[12]")
    assert ri.norm("( 1,  2 )") == ri.norm("(1, 2)")
    assert ri.norm("[1 0]\n[0 1]") == ri.norm("[1 0]  [0 1]")


if __name__ == "__main__":
    fails = 0
    for name, f in sorted(globals().items()):
        if name.startswith("test_"):
            try:
                f()
                print("ok  ", name)
            except Exception as e:
                fails += 1
                print("FAIL", name, repr(e))
    sys.exit(1 if fails else 0)
