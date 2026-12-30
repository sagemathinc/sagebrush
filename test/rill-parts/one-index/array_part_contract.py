"""What one_index.py needs from array_part() (lib/_rill/adapt.py).  The expected values are what R 4.5.3 printed."""
import rill_stub as R

_, NULL, bad, done = R.MISSING, R.NULL, 0, 0


def array(n, dim, labels=None, tags=None):
    a = {"dim": R.int_(dim)}
    if labels: a["dimnames"] = R.RList([NULL if k is None else R.chr_(k) for k in labels], {"names": R.chr_(tags)} if tags else None)
    return R.RVector("integer", list(range(1, n + 1)), a)


def flat(v):
    if v is NULL: return None
    a = {k: flat(e) for k, e in (v.attrs or {}).items() if e is not None and e is not NULL}
    d = [flat(e) for e in v.data] if isinstance(v, R.RList) else list(v.data)
    return (d, a) if a else d


def check(what, x, subs, drop, want):
    global bad, done
    done += 1
    try: got = flat(R.array_part(x, [_ if s is _ else R.int_(s) for s in subs], drop))
    except Exception as e: got = repr(e)
    if got != want: bad += 1; print("DIFFERENT", what, "\n  got ", got, "\n  want", want)


A, N = array(24, [2, 3, 4]), array(8, [2, 2, 2], ["ab", "cd", "ef"], ["p", "q", "r"])
one = array(2, [2, 1, 1], ["ab", None, None])
M = array(6, [3, 2], [None, "ab"])
check("one value", A, [[1], [2], [3]], True, [15])
check("one table", A, [_, _, [1]], True, ([1, 2, 3, 4, 5, 6], {"dim": [2, 3]}))
check("nothing dropped", A, [_, _, [1]], False, ([1, 2, 3, 4, 5, 6], {"dim": [2, 3, 1]}))
check("all", A, [_, _, _], True, (list(range(1, 25)), {"dim": [2, 3, 4]}))
check("a missing place", A, [[1, None], [1], [1]], True, [1, None])
check("no place", A, [[], [1, 2], [1]], True, ([], {"dim": [0, 2]}))
check("names of dimnames", N, [_, _, [1]], True, ([1, 2, 3, 4], {"dim": [2, 2], "dimnames": ([["a", "b"], ["c", "d"]], {"names": ["p", "q"]})}))
check("one extent left", N, [[1], [1], _], True, ([1, 5], {"names": ["e", "f"]}))
check("three labels, no name", N, [[1], [1], [1]], True, [1])
check("one label, a name", one, [[1], [1], [1]], True, ([1], {"names": ["a"]}))
check("label of a missing place", N, [[1, None], [1], _], True, ([1, None, 5, None], {"dim": [2, 2], "dimnames": ([["a", None], ["e", "f"]], {"names": ["p", "r"]})}))
check("labels of no place", M, [_, []], True, ([], {"dim": [3, 0], "dimnames": [None, None]}))
check("a column", M, [_, [2]], True, [4, 5, 6])
check("a column, kept", M, [_, [2]], False, ([4, 5, 6], {"dim": [3, 1], "dimnames": [None, ["b"]]}))
print("array_part(): tried", done, "different", bad)
