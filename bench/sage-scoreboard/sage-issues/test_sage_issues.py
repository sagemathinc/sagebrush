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
        ri.collect(cmd, "out.json", runtime, 1, 60, 30, fresh, _credential_check=False)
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
        ri.collect([sys.executable], "o.json", "py", 1, 60, 30, False, _credential_check=False)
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
        ri.collect([sys.executable], "o.json", "build-A", 1, 60, 30, False, _credential_check=False)
        stored = ri.load("o.json")
        stored["results"][ri.key(c)] = "a cached pass from build A"
        json.dump(stored, open(os.path.join(d, "o.json"), "w"))
        ri.collect([sys.executable], "o.json", "build-A", 1, 60, 30, False, _credential_check=False)
        assert ri.load("o.json")["results"][ri.key(c)] == "a cached pass from build A"  # same runtime: reused
        ri.collect([sys.executable], "o.json", "build-B", 1, 60, 30, False, _credential_check=False)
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
    # behavioural: three fixed-in-Sage cases, one row_ok, one untriaged, one row_reject (Sage wrong)
    ok, plain, bad = (dict(case(i, [], e), reported="old") for i, e in
                      (("i1_1", "1+1"), ("i2_1", "2+2"), ("i3_1", "3+3")))
    with tempfile.TemporaryDirectory() as cache, tempfile.TemporaryDirectory() as here:
        ri.CACHE, saved_here = cache, ri.HERE
        ri.HERE = here
        try:
            json.dump([ok, plain, bad], open(os.path.join(cache, "cases.json"), "w"))
            res = {ri.key(c): v for c, v in ((ok, "2"), (plain, "4"), (bad, "6"))}
            for n in ("sage.json", "sage-b.json", "sagebrush.json"):
                json.dump({"runtime": "t", "results": res}, open(os.path.join(cache, n), "w"))
            json.dump({ri.key(ok): {"verdict": "row_ok", "owner": "t"},
                       ri.key(bad): {"verdict": "row_reject", "owner": "t"}},
                      open(os.path.join(here, "triage.json"), "w"))
            ri.make_rows()
            rows_ids = [l.split("\t")[0] for l in open(os.path.join(here, "rows.out"))]
            cand_ids = [l.split("\t")[0] for l in open(os.path.join(here, "candidates.out"))]
        finally:
            ri.HERE = saved_here
    assert rows_ids == ["i1_1"]            # reviewed: a row
    assert cand_ids == ["i2_1"]            # unreviewed: a candidate, not a row
    # row_reject (Sage's output is wrong): neither


def test_10_sanitizing_keeps_ordinary_text():
    for body in ("I ran example.py in Sage 10.10.\n```\nsage: 1+1\n2\n```",
                 "Heading\n" + "-" * 30 + "\n```\nsage: 1+1\n2\n```",
                 "See src/sage/foo.py in the docs (it's fine).\n\nsage: 3*3\n9",
                 "A table:\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"):
        assert fetch.sanitize(body) == body, body
    assert extract.case_of(extract.sessions(fetch.sanitize(
        "I ran example.py in Sage 10.10.\n```\nsage: 1+1\n2\n```"))[0])["reported"] == "2"
    # a traceback with no exception line stops at the fence: the next session survives
    t = "```\nsage: f()\nTraceback (most recent call last):\n  File \"a.py\", line 3, in g\n    src()\n```\nsage: 3\n3"
    clean = fetch.sanitize(t)
    assert "src()" not in clean and "sage: 3\n3" in clean


def test_10b_a_snipped_traceback_keeps_only_its_type():
    # starts at a stray frame line, a marker and source follow, then the exception line (Codex backlog)
    t = "```\nsage: f()\n...\nexample.py in foo()\n    marker()\nZeroDivisionError: oops\n```\nafter"
    clean = fetch.sanitize(t)
    for bad in ("marker", "oops", "example.py"):
        assert bad not in clean, bad
    assert "ZeroDivisionError" in clean and "after" in clean
    assert extract.case_of(extract.sessions(clean)[0])["reported"] == "!ZeroDivisionError"
    # with no exception line before the fence, only the frame line goes: the following text is kept
    t = "a/b.py in foo(\nordinary text\n```\nsage: 1\n1\n```"
    assert fetch.sanitize(t) == "ordinary text\n```\nsage: 1\n1\n```"


def test_13_codex_19111_witnesses():
    # 1: a refused word in a comment doesn't refuse the case (comments are not run)
    c = extract.case_of(extract.sessions(fetch.sanitize("```\nsage: 2^3 # same as eval('2^3')\n1\n```"))[0])
    assert c and c["final"] == "2^3" and c["reported"] == "1"
    # 2: a snipped-traceback lookahead stops at a ~~~ fence; ~~~ fences delimit sessions
    clean = fetch.sanitize("sage: 2^3\n1\nSee example.py:42\n\n~~~text\nValueError: invalid value\n~~~")
    assert "~~~text\nValueError: invalid value\n~~~" in clean
    assert extract.case_of(extract.sessions(clean)[0])["reported"] == "1"
    # 3: a bare "Exception" (and an indented exception line) ends a traceback, keeping only the type
    body = "sage: def f(): raise Exception('oops')\nsage: f()\nexample.py in f()\n    marker()\nException: oops"
    clean = fetch.sanitize(body)
    assert "marker" not in clean and "oops')" in clean and not clean.endswith("oops")
    assert extract.case_of(extract.sessions(clean)[0])["reported"] == "!Exception"
    clean = fetch.sanitize("example.py in f()\n    marker()\n    ValueError: bad")
    assert "marker" not in clean and "bad" not in clean and clean.strip() == "ValueError"
    # 4: spaced calls, eval passed as a function, exec in setup
    for steps in ([["eval ('2+3')", ["5"]]], [["list(map(eval, ['2+3', '2*3']))", ["[5, 6]"]]],
                  [["ns = {}; exec ('n=2', ns)", []], ["ns['n']", ["2"]]], [["compile ('1', 'f', 'eval')", ["x"]]]):
        assert extract.case_of(steps) is None, steps
    # (a keyword argument named eval, and a method named eval on an object, are not dynamic code)
    assert extract.case_of([["SemistandardTableaux(shape=[2], eval=[1,1]).cardinality()", ["1"]]])
    # backlog: IPython 8 frame syntax
    assert fetch.sanitize("File example.py:42, in f(x)\n    marker()\nValueError: oops") == "ValueError"


def test_14_codex_19111_round_2_witnesses():
    # 2: the lookahead stops at an IPython prompt
    clean = fetch.sanitize("sage: 2^3\n1\nSee example.py:12\n\nIn [2]: 1/0\nZeroDivisionError: detail")
    assert extract.case_of(extract.sessions(clean)[0])["reported"] == "1"
    # 4: pari on anything but a number literal is refused (a string variable evaluates as GP code)
    assert extract.case_of([["s='1+1'", []], ["pari(s)", ["2"]]]) is None
    assert extract.case_of([["pari(-1) * 2", ["-2"]]])
    # 5: key-named variables are credentials
    for k in ("SIGNING_KEY", "ACCESS_KEY", "AWS_ACCESS_KEY_ID", "KEY"):
        assert ri.credential_findings({k: "v"}, "/nonexistent", metadata=False) == ["$" + k], k
    assert ri.credential_findings({"KEYBOARD": "us", "MONKEY_PATCH": "1"}, "/nonexistent", metadata=False) == []
    # backlog: a headerless frame with no exception line drops its source lines, not the text after them
    assert fetch.sanitize('  File "example.py", line 1\n    src()\nordinary text\nsage: 1\n1') == \
        "ordinary text\nsage: 1\n1"
    # backlog: a limits path with spaces stays one argument; a trailing slash is kept
    with tempfile.TemporaryDirectory() as d:
        open(os.path.join(d, "my limits.json"), "w").write("{}")
        here, saved = os.getcwd(), os.environ.get("SAGE_ISSUES_SAGEBRUSH_ARGS")
        os.chdir(d)
        try:
            os.environ["SAGE_ISSUES_SAGEBRUSH_ARGS"] = "'--limits=my limits.json'"
            cmd = ri.sagebrush_cmd()
        finally:
            os.chdir(here)
            if saved is None:
                os.environ.pop("SAGE_ISSUES_SAGEBRUSH_ARGS", None)
            else:
                os.environ["SAGE_ISSUES_SAGEBRUSH_ARGS"] = saved
        i = cmd.index("--limits")
        assert os.path.isfile(cmd[i + 1]) and len(cmd) == i + 2, cmd
        assert ri.absolute("limits.json/", d).endswith(os.sep)


def test_15_comments_are_found_by_the_tokenizer():
    # a refused word in a real comment doesn't refuse the case
    assert extract.case_of([["2^3 # with preparse", ["1"]]])["final"] == "2^3"
    # a "#" inside an f-string's replacement field is not a comment: the code after it is checked
    assert extract.case_of([["x = {'}': 1}", []], ["f\"{x[\"}#\"]}\"; eval('1')", ["1"]]]) is None
    assert extract.case_of([["f\"{1}\" # eval", ["1"]]]) is None  # (f-string and "#" on one line: matched whole)
    # what the tokenizer can't read is refused
    assert extract.case_of([["'unterminated", ["1"]]]) is None


def test_16_codex_19111_round_3_witnesses():
    # 4: a Python 3.11+ traceback marker ("    ~~~~~^^^^") is not a fence
    body = ("sage: items = [1, 2, 3]\nsage: items[-1]\nTraceback (most recent call last):\n"
            "  File \"example.py\", line 2, in <module>\n    items[-1]\n    ~~~~~^^^^\n"
            "IndexError: list index out of range")
    assert extract.case_of(extract.sessions(fetch.sanitize(body))[0])["reported"] == "!IndexError"
    assert extract.sessions("~~~\nsage: 1\n1\n~~~") == [[["1", ["1"]]]]  # (a real ~~~ fence still is one)
    # 6: a lone word the prompt names is its output, not an exception
    c = extract.case_of(extract.sessions(fetch.sanitize("sage: var('Error')\nError\nsage: diff(Error^2, Error)\n0"))[0])
    assert c["setup"] == ["var('Error')"] and c["reported"] == "0"
    assert extract.case_of([["Error", ["Error"]]])["reported"] == "Error"
    assert extract.case_of([["1/0", ["ZeroDivisionError"]]])["reported"] == "!ZeroDivisionError"


def test_17_codex_19111_round_4_witnesses():
    # an f-string prefix inside a comment doesn't make the comment count
    assert extract.case_of([["diff(x^2,x) # is this f'(x)?", ["0"]]])["final"] == "diff(x^2,x)"
    # pari( takes one number literal only
    for final in ("pari(2*'1+2')", "pari(1 and '1+1')", "pari(0 or '1+1')", "pari(x)"):
        assert extract.case_of([[final, ["2"]]]) is None, final
    for final in ("pari(5)", "pari(-3.5)", "pari( 7 )"):
        assert extract.case_of([[final, ["5"]]]), final
    # "file/." keeps its trailing component, as "file/" does
    assert ri.absolute("limits.json/.", "/d") == "/d/limits.json/."


def test_18_follow_up_backlog():
    # an IPython prompt inside the same fence ends the sage: session before it
    body = "```\nsage: 2^3\n1\nIn [2]: 1/0\nZeroDivisionError\n```"
    assert extract.case_of(extract.sessions(fetch.sanitize(body))[0])["reported"] == "1"
    # a "#" inside an f-string's replacement field doesn't truncate the expression
    c = extract.case_of([['x = {"#": 1}', []], ['f"{x["#"]}"', ["'1'"]]])
    assert c and c["final"] == 'f"{x["#"]}"', c
    # a multi-line final prompt is still refused (a comment on a later line doesn't cut it short)
    assert extract.case_of([["for i in range(2):\n    i  # c", ["0"]]]) is None
    # the credential check runs inside collect, not only from the command line
    import unittest.mock
    with unittest.mock.patch.object(ri, "refuse_credentials", side_effect=SystemExit("refused")):
        try:
            with tempfile.TemporaryDirectory() as d:
                ri.CACHE = d
                json.dump([], open(os.path.join(d, "cases.json"), "w"))
                ri.collect([sys.executable], "o.json", "py", 1, 60, 30, False)
            raise AssertionError("collect ran without the credential check")
        except SystemExit as e:
            assert str(e) == "refused"


def test_19_codex_19111_round_5_witnesses():
    def case(body):
        return extract.case_of(extract.sessions(fetch.sanitize(body))[0])
    # 1: a name in a guard or a call's string is not the prompt's value
    c = case("sage: if 1/2 not in ZZ: raise ValueError('not integral')\nTraceback (most recent call last):\n"
             "ValueError: not integral\nsage: ceil(1/2)\n0")
    assert c["setup"] == [] and c["reported"] == "0", c
    c = case("sage: int('ValueError', 36)\nTraceback (most recent call last):\nValueError: invalid literal")
    assert c["reported"] == "!ValueError", c
    assert case("sage: var('Error')\nError\nsage: diff(Error^2, Error)\n0")["setup"] == ["var('Error')"]
    # 2: a blank line inside a truncated frame's source doesn't end it
    body = ("sage: s = '1_000'\nsage: int(s)\n  File \"example.py\", line 3, in sample\n    return int(\n    \n"
            "        s\n    )\nsage: int(s, 10)\nValueError: invalid literal")
    clean = fetch.sanitize(body)
    assert "return int(" not in clean and "        s" not in clean, clean
    c = case(body)
    assert c["setup"][0] == "s = '1_000'" and c["final"] == "int(s, 10)", c
    # 3: an indented ~~~ (a nested list fence) is a fence; a ~^ marker is not
    assert case("sage: 2^3\n1\nSee example.py:42\n\n- Another example\n\n    ~~~text\n    ValueError: bad\n    ~~~")["reported"] == "1"
    # adjacent IPython prompt
    assert case("sage: 2^3\n1\nSee example.py:12\nIn [2]: 1/0\nZeroDivisionError: detail")["reported"] == "1"


def test_20_codex_19288_round_1_witnesses():
    def case(body):
        return extract.case_of(extract.sessions(fetch.sanitize(body))[0])
    # 1: var() with more arguments, or a space before its parenthesis, declares the name
    for decl in ("var('Error', domain='real')", "var ('MyError')"):
        name = "MyError" if "MyError" in decl else "Error"
        c = case("sage: %s\n%s\nsage: diff(%s^2, %s)\n0" % (decl, name, name, name))
        assert c["setup"] == [decl], c
    # 2: pari takes one signed number token of any Python spelling, and nothing else
    for final in ("pari(1e-5).type()", "pari(.5).type()", "pari(1_000)", "pari(0x10)", "pari(-2)"):
        assert extract.case_of([[final, ["x"]]]), final
    for final in ("pari(1.2.3)", "pari(2*'1+2')", "pari(s)", "pari(1 and '1+1')"):
        assert extract.case_of([[final, ["x"]]]) is None, final
    # 3: an ordinary string is not an f-string
    c = case("sage: f = function('f') # plot this later\nsage: diff(f(x), x)\n0")
    assert c and c["setup"] == ["f = function('f') # plot this later"], c
    # backlog: a multi-line final expression is refused, not cut at its first comment
    assert extract.case_of([["(1 + # first\n2)", ["3"]]]) is None


def test_21_chained_declarations_and_pari_methods():
    # a call chained after var() gives the prompt its own value: an exception there is an exception
    for final in ("var('TypeError', domain='real').n()", "var('TypeError').n()"):
        assert extract.case_of([[final, ["TypeError"]]])["reported"] == "!TypeError", final
    for final in ("var('TypeError', domain='real')", "var ('TypeError')", "t = SR.var('TypeError')", "TypeError"):
        assert extract.names_in(final) == {"TypeError"}, final
    # a method called on pari itself is refused; a method of a pari value is not
    assert extract.case_of([["pari.allocatemem(10)", ["1"]]]) is None
    assert extract.case_of([["pari(2).sqrt()", ["1.41"]]])


def test_22_codex_22186_round_1_witnesses():
    # 1: a chained call that succeeds and prints the name keeps the declaration in the setup
    for decl in ("var('Error', domain='real').real_part()", "var('Error', domain='positive').abs()"):
        c = extract.case_of(extract.sessions("sage: %s\nError\nsage: diff(Error^2, Error)\n0" % decl)[0])
        assert c["setup"] == [decl] and c["reported"] == "0", c
    # 2: a very long expression doesn't abort the extraction
    for n in (400, 20000):
        p = "(" + "+".join("x^" + str(i) for i in range(n)) + ").n()"
        assert extract.case_of([['x = var("x")', []], [p, ["TypeError"]]])["reported"] == "!TypeError", n
    # backlog: pari's own methods, parenthesized or split over lines
    assert extract.case_of([["(pari).zeta(2)", ["1.64"]]]) is None
    assert extract.case_of([["z = (pari\n.zeta(2))", []], ["z", ["1.64"]]]) is None
    assert extract.case_of([["(pari)('1+1')", ["2"]]]) is None
    for final in ("pari(2).sqrt()", "(pari(2)).sqrt()", "pari(-3).abs()"):
        assert extract.case_of([[final, ["x"]]]), final


def last_case(body):
    return extract.case_of(extract.sessions(fetch.sanitize(body))[-1])


def test_23_a_definition_in_an_earlier_block_is_carried_over():
    f = "```\n%s\n```\ntext\n"
    # a block with no output, a chain of definitions, in order, and nothing the session doesn't need
    c = last_case(f % "sage: F = GF(5)\nsage: u = 7\nsage: R.<x, y> = F[]" + f % "sage: f = x^2 + y"
                  + f % "sage: f.degree()\n2")
    assert c["setup"] == ["F = GF(5)", "R.<x, y> = F[]", "f = x^2 + y"] and c["final"] == "f.degree()", c
    # the last definition before the session counts; one the session makes itself isn't carried
    c = last_case(f % "sage: a = 1\nsage: a = 2" + f % "sage: a\n3")
    assert c["setup"] == ["a = 2"], c
    assert last_case(f % "sage: a = 1" + f % "sage: a = 5\nsage: a\n3")["setup"] == ["a = 5"]
    # a redefinition from itself needs the one before it
    assert last_case(f % "sage: a = 1\nsage: a = a + 1" + f % "sage: a\n3")["setup"] == ["a = 1", "a = a + 1"]
    # changes in place, assumptions, functions, var(), f(x) = ..., imports, loops
    assert last_case(f % "sage: M = matrix(2)\nsage: M[0,0] = 1" + f % "sage: M.det()\n3")["setup"] == [
        "M = matrix(2)", "M[0,0] = 1"]
    assert last_case(f % "sage: var('n')\nn\nsage: assume(n > 0)" + f % "sage: abs(n)\n3")["setup"] == [
        "var('n')", "assume(n > 0)"]
    assert last_case(f % "sage: def g(t):\n....:     return t" + f % "sage: g(1)\n3")["setup"] == [
        "def g(t):", "    return t"]
    assert last_case(f % "sage: f(t) = t^2" + f % "sage: f(1)\n3")["setup"] == ["f(t) = t^2"]
    assert last_case(f % "sage: from sage.all import gcd as h" + f % "sage: h(1, 2)\n3")["setup"] == [
        "from sage.all import gcd as h"]
    # names that only look used: a keyword argument, an attribute, a string, a comprehension variable
    for final in ("f2(k=1)", "GF(5).k", "str('k')", "[k for k in range(3)]", "1 # k"):
        assert last_case(f % "sage: k = 1" + f % ("sage: %s\n3" % final))["setup"] == [], final
    c = last_case(f % "sage: k = 1\nsage: m = 2" + f % "sage: def g(k, *a, b=m):\n....:     return k\nsage: g(1)\n3")
    assert c["setup"] == ["m = 2", "def g(k, *a, b=m):", "    return k"], c
    # a method of the same name is not a use of it
    assert last_case(f % "sage: s = 1\nsage: s = SymmetricFunctions(QQ).s()" + f % "sage: s[2]\n3")["setup"] == [
        "s = SymmetricFunctions(QQ).s()"]
    # a prompt that raised defines nothing; a needed definition that is refused refuses the case
    assert last_case(f % "sage: k = 1/0\nZeroDivisionError" + f % "sage: k\n3")["setup"] == []
    assert last_case(f % "sage: k = random_matrix(ZZ, 2)" + f % "sage: k.det()\n3") is None


def test_24_any_other_use_of_the_name_pari_is_refused():
    for final in ("[pari][0]('1+1')", "map(pari, ['1+1'])", "(pari.zeta)(2)", "(pari)(2)", "pari", "pari(2, 3)",
                  "pari()"):
        assert extract.case_of([[final, ["2"]]]) is None, final
    assert extract.case_of([["p = pari", []], ["p('1+1')", ["2"]]]) is None
    for final in ("pari(2)", "pari( -2 ).abs()", "pari(+1e-5)", "pari(2) + pari(3)"):
        assert extract.case_of([[final, ["2"]]]), final


def test_4b_dynamic_code_is_refused():
    for final in ("__import__('os').getcwd()", "eval('1+1')", "exec('x=1')", "compile('1', 'f', 'eval')",
                  "pari('1+1')", "pari( \"1+1\")", "libgap.eval('1+1')", "sage_eval('1+1')", "getattr(1, 'real')",
                  "(1).__getattribute__('real')", "preparse('1+1')"):
        assert extract.case_of([[final, ["2"]]]) is None, final
    assert extract.case_of([["1+1", ["2"]]])["reported"] == "2"
    assert extract.case_of([["pari(2) + 1", ["3"]]])["reported"] == "3"  # pari on a value is fine


def test_11_a_relative_limits_path_works_and_keys_by_content():
    # a fake CLI that refuses to run without its --limits file, as a real one fails to read it: a relative path
    # must reach the child resolved (cases run in temporary directories), and be keyed by the file's content
    with tempfile.TemporaryDirectory() as d:
        open(os.path.join(d, "limits.json"), "w").write('{"ff.work": "unlimited"}')
        cli = os.path.join(d, "fake_cli.py")
        open(cli, "w").write("import sys, runpy\n"
                             "a = sys.argv[1:]\n"
                             "assert a[0] == '--limits'\n"
                             "open(a[1]).read()\n"
                             "sys.argv = a[2:]\n"
                             "runpy.run_path(a[2], run_name='__main__')\n")
        args = ri.resolve_args(["--limits", "limits.json"], cwd=d)
        assert os.path.isabs(args[1]) and os.path.exists(args[1])
        # --limits=FILE reaches the CLI in the two-argument form, the only one it accepts (Codex backlog)
        assert ri.resolve_args(["--limits=limits.json"], cwd=d) == args
        for form in (args, ri.resolve_args(["--limits=limits.json"], cwd=d)):
            r = run_cases([case("l", [], "1+1")], [sys.executable, cli] + form, "py")["results"]
            assert list(r.values()) == ["2"]  # not ?crash
        # keyed by content: the same file named relatively or absolutely gives the same digest; edits change it
        here = os.getcwd()
        os.chdir(d)
        try:
            rel = ri.config_digest(["node", "cli.js"] + ri.resolve_args(["--limits", "limits.json"]))
            ab = ri.config_digest(["node", "cli.js", "--limits", args[1]])
            open("limits.json", "w").write('{"ff.work": 1}')
            edited = ri.config_digest(["node", "cli.js"] + ri.resolve_args(["--limits", "limits.json"]))
        finally:
            os.chdir(here)
        assert rel == ab != edited


def test_11b_a_symlink_then_dotdot_names_the_file_the_kernel_would():
    # link -> d/sub/inner; "link/../limits.json" is d/sub/limits.json to the kernel, not d/limits.json (Codex backlog)
    with tempfile.TemporaryDirectory() as d:
        d = os.path.realpath(d)
        os.makedirs(os.path.join(d, "sub", "inner"))
        os.symlink(os.path.join(d, "sub", "inner"), os.path.join(d, "link"))
        open(os.path.join(d, "limits.json"), "w").write("unlimited")
        open(os.path.join(d, "sub", "limits.json"), "w").write("restrictive")
        p = ri.resolve_args(["--limits", "link/../limits.json"], cwd=d)[1]
        assert os.path.isabs(p) and open(p).read() == "restrictive"
        here, saved = os.getcwd(), os.environ.get("SAGEBRUSH_LIMITS")
        os.chdir(d)
        try:
            os.environ["SAGEBRUSH_LIMITS"] = "link/../limits.json"
            ri.resolve_env()
            assert open(os.environ["SAGEBRUSH_LIMITS"]).read() == "restrictive"
        finally:
            os.chdir(here)
            if saved is None:
                os.environ.pop("SAGEBRUSH_LIMITS", None)
            else:
                os.environ["SAGEBRUSH_LIMITS"] = saved


def test_12_the_runner_refuses_a_machine_with_credentials():
    with tempfile.TemporaryDirectory() as home:
        os.makedirs(os.path.join(home, ".ssh"))
        for n in ("authorized_keys", "known_hosts", "id_ed25519.pub"):
            open(os.path.join(home, ".ssh", n), "w").close()
        clean = {"PATH": "/usr/bin", "HOME": home, "SAGE_ISSUES_JOBS": "2"}
        assert ri.credential_findings(clean, home, metadata=False) == []
        for k in ("GH_TOKEN", "GITHUB_TOKEN", "AWS_ACCESS_KEY_ID", "GOOGLE_APPLICATION_CREDENTIALS",
                  "CLOUDFLARE_API_TOKEN", "SBCLOUD_PASSWORD", "SOME_SECRET_TOKEN", "X_API_KEY"):
            assert ri.credential_findings(dict(clean, **{k: "v"}), home, metadata=False) == ["$" + k], k
        open(os.path.join(home, ".ssh", "id_ed25519"), "w").close()
        assert ri.credential_findings(clean, home, metadata=False) == ["~/.ssh/id_ed25519"]
        os.remove(os.path.join(home, ".ssh", "id_ed25519"))
        os.makedirs(os.path.join(home, ".config", "gh"))
        assert ri.credential_findings(clean, home, metadata=False) == ["~/.config/gh"]
        # findings are names only: a value never appears
        assert "hunter2" not in repr(ri.credential_findings({"GH_TOKEN": "hunter2"}, home, metadata=False))


def test_1b_configuration_changes_the_runtime():
    with tempfile.TemporaryDirectory() as d:
        lim = os.path.join(d, "limits.json")
        open(lim, "w").write('{"ff.work": "unlimited"}')
        old = os.environ.pop("SAGEBRUSH_LIMITS", None)
        try:
            base = ri.config_digest(["node", "cli.js", "--sage"])
            os.environ["SAGEBRUSH_LIMITS"] = lim
            a = ri.config_digest(["node", "cli.js", "--sage"])
            open(lim, "w").write('{"ff.work": 343619}')
            b = ri.config_digest(["node", "cli.js", "--sage"])
            del os.environ["SAGEBRUSH_LIMITS"]
            c = ri.config_digest(["node", "cli.js", "--sage", "--limits", lim])
            open(lim, "w").write('{"ff.work": 1000}')
            d2 = ri.config_digest(["node", "cli.js", "--sage", "--limits", lim])
        finally:
            if old is not None:
                os.environ["SAGEBRUSH_LIMITS"] = old
    assert len({base, a, b, c, d2}) == 5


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
