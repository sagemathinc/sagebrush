"""Matrix and vector shapes, matrix powers, and entries converted into ZZ
and QQ (strings included), in Sage mode, against Sage's own answers recorded
once (Sage run as a black-box oracle; fixtures/matrix_checks_sage.json): the
same result, or the same exception type and message.  Each case was once a
silent wrong answer or a different error (a 2 x 2 plus a 3 x 3 matrix was a
2 x 2 matrix; A^(1/2) was the identity; a string was kept as an entry of a
matrix over QQ).

    python engine/py/test_matrix_checks.py
    node dist/src/cli.js engine/py/test_matrix_checks.py   (the same cases in pyjs)
"""
import json
import os

try:
    import sagebrush.sage as S  # the native wheel
except ImportError:
    import sage_all as S  # pyjs, through the CLI: node dist/src/cli.js engine/py/test_matrix_checks.py

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = json.load(open(os.path.join(HERE, "fixtures", "matrix_checks_sage.json")))


def main():
    ns = {k: getattr(S, k) for k in S.__all__}
    exec(DATA["setup"], ns)
    bad = []
    for want in DATA["cases"]:
        c = want["case"]
        try:
            r = eval(c, ns)
            got = {"ok": True, "str": str(r)}
        except Exception as e:  # noqa: BLE001 (the exception is the answer)
            got = {"ok": False, "exc": type(e).__name__, "msg": str(e)}
        if want["ok"] != got["ok"] or (want["ok"] and want["str"] != got["str"]) or (
                not want["ok"] and (want["exc"], want["msg"]) != (got["exc"], got["msg"])):
            bad.append((c, want, got))
    for c, want, got in bad:
        print("MISMATCH", c, "\n  Sage:", want, "\n  here:", got)
    assert not bad, "%d of %d cases differ from Sage" % (len(bad), len(DATA["cases"]))
    # a refusal of a long malformed string is short: a preview and the length
    huge = "1" * 4000000 + "x"
    for c in ("QQ(huge)", "ZZ(huge)", "matrix(QQ, [[huge]])", "matrix(ZZ, [[huge]])", "vector(QQ, [huge])", "vector(ZZ, [huge])"):
        try:
            eval(c, dict(ns, huge=huge))
        except TypeError as e:
            assert len(str(e)) < 300 and "4000001 characters" in str(e), (c, str(e)[:300])
        else:
            raise AssertionError(c + " must be refused")
    # (and bytes that aren't UTF-8: the same short refusal)
    hb = b"\xff" * 4000001
    for c in ("QQ(hb)", "Rational(hb)"):
        try:
            eval(c, dict(ns, hb=hb))
        except TypeError as e:
            assert len(str(e)) < 300 and "4000001 characters" in str(e), (c, str(e)[:300])
        else:
            raise AssertionError(c + " must be refused")
    # str(repr) makes each entry anew, and a later one may have the id of an earlier one (in CPython every entry was the
    # first one's text); Sage 10.10's answers
    assert S.matrix(S.ZZ, [[1, 2, 3, 4, 5, 6]]).str(repr) == "[1 2 3 4 5 6]"
    assert S.matrix(S.QQ, [[S.QQ(1)/2, 2, 3], [4, S.QQ(5)/7, 6]]).str(repr) == "[1/2   2   3]\n[  4 5/7   6]"
    big = S.matrix(S.ZZ, 2, 3, [10**30 + i for i in range(6)])
    assert big.str(rep_mapping=repr) == "\n".join("[%s]" % " ".join(str(10**30 + 3*r + c) for c in range(3)) for r in range(2))
    # (id(-1) == id(-2) in pyjs)
    assert str(S.matrix(S.ZZ, [[-1, -2]])) == S.matrix(S.ZZ, [[-1, -2]]).str(repr) == "[-1 -2]"
    assert str(S.matrix(S.QQ, [[-1, -2], [S.QQ(1)/2, 3]])) == "[ -1  -2]\n[1/2   3]"
    span = list(range(-300, 301)) + [s*2**k + d for s in (1, -1) for k in range(20, 80, 3) for d in (-2, -1, 0, 1, 2)]
    for R in (S.ZZ, S.QQ):
        for m in (S.matrix(R, [span]), S.matrix(R, len(span), 1, span)):
            assert m.str().replace("[", " ").replace("]", " ").split() == [str(v) for v in span], R
    if S.__name__ == "sagebrush.sage":
        # (in pyjs, where an Integer is an int, ~c of an argument is Python's)
        m = S.matrix(S.ZZ, [[2, 3]])
        assert m.apply_map(lambda c: ~c).list() == [~m[0, 0], ~m[0, 1]] == [S.QQ(1)/2, S.QQ(1)/3]
    print("matrix checks against Sage: %d cases ok" % len(DATA["cases"]))


if __name__ == "__main__":
    main()
