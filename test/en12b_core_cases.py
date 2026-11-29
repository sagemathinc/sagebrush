# Python runtime semantics as CPython 3.14's (the Codex audit EN12b): next() resuming a generator with None, -inf
# to a fractional power, strip by code points (never half a supplementary character), Python's whitespace (not
# U+FEFF), an empty needle in a reversed interval, and str-subclass arguments to str methods and format().  Values
# and exception types compared with CPython line for line by en12b-core.test.ts
def show(t, f):
    try:
        print(t, "|", repr(f()))
    except Exception as e:
        print(t, "| !!", type(e).__name__)
# F1: next() sends None
def g():
    sent = yield 1
    yield sent is None
    yield sent
    x = yield 2
    yield type(x).__name__
it = g()
show("next 1", lambda: next(it)); show("next 2", lambda: next(it)); show("next 3", lambda: next(it)); show("next 4", lambda: next(it)); show("next 5", lambda: next(it))
it2 = g(); next(it2)
show("send None", lambda: it2.send(None))
it3 = g(); next(it3)
show("__next__", lambda: it3.__next__())
show("list of sends", lambda: list((lambda: (yield (yield)))()))
def acc():
    total = 0
    while True:
        v = yield total
        total += 1 if v is None else v
a = acc(); next(a)
show("acc", lambda: [next(a), a.send(5), next(a)])
def gen2():
    v = yield
    return v
def deleg():
    r = yield from gen2()
    yield r
d = deleg(); next(d)
show("yield from next", lambda: next(d))
# F2: -inf and inf to fractional powers
for b in (float("-inf"), float("inf"), -0.0, 0.0, -1.5, -1e308):
    for e in (0.5, -0.5, 1.5, -1.5, 2.0, -2.0, 3.0, float("inf"), float("-inf"), 0.0, 1 / 3):
        show(f"pow {b!r} {e!r}", lambda: b ** e)
        show(f"pow() {b!r} {e!r}", lambda: pow(b, e))
# F5: strip by code points
for s, c in (("🐍", "😀"), ("😀🐍😀", "😀"), ("🐍x🐍", "🐍"), ("a😀b", "😀"), ("😀", "\ud83d"), ("\ud83d", "😀"), ("x\ud83dy", "\ud83d"),
             ("😀😀", "😀"), ("é", "é"), ("abc", "")):
    for m in ("strip", "lstrip", "rstrip"):
        show(f"{m} {s!r} {c!r}", lambda: getattr(s, m)(c))
# F6: Python's whitespace
for s in ("﻿x﻿", "a﻿b", " 　x\xa0\x1c", "​x​", "\x85a\x85", "᠎x"):
    for m in ("strip", "lstrip", "rstrip", "split", "rsplit"):
        show(f"{m} ws {s!r}", lambda: getattr(s, m)())
    show(f"split max {s!r}", lambda: s.split(None, 1)); show(f"isspace {s!r}", lambda: [c.isspace() for c in s])
# F7: an empty needle in a reversed interval, str, bytes, bytearray
for obj in ("abc", b"abc", bytearray(b"abc"), "a😀c"):
    e = obj[:0]
    for st, en in ((2, 1), (1, 1), (3, 3), (4, 4), (0, 3), (-1, -2), (5, 2), (2, -2), (0, 0), (1, 2)):
        show(f"count {obj!r} {st} {en}", lambda: obj.count(e, st, en))
        show(f"startswith {obj!r} {st} {en}", lambda: obj.startswith(e, st, en))
        show(f"endswith {obj!r} {st} {en}", lambda: obj.endswith(e, st, en))
        show(f"find {obj!r} {st} {en}", lambda: obj.find(e, st, en))
    show(f"tuple {obj!r}", lambda: obj.startswith((e, e), 2, 1))
# F8: str-subclass arguments
class S(str): pass
s = S("b")
for name, f in [("strip", lambda: "abc".strip(S("a"))), ("lstrip", lambda: "abc".lstrip(S("a"))), ("rstrip", lambda: "abc".rstrip(S("c"))),
                ("split", lambda: "abc".split(S("b"))), ("split max", lambda: "abcb".split(S("b"), 1)), ("rsplit", lambda: "abcb".rsplit(S("b"), 1)),
                ("replace", lambda: "abc".replace(S("a"), S("x"))), ("replace count", lambda: "aaa".replace(S("a"), S("y"), 2)),
                ("partition", lambda: "abc".partition(S("b"))), ("rpartition", lambda: "abcb".rpartition(S("b"))),
                ("format", lambda: format(2, S("d"))), ("format f", lambda: format(1.5, S(".3f"))), ("format str", lambda: format("x", S(">3"))),
                ("fstring", lambda: f"{2:{S('03d')}}"), ("str.format", lambda: "{:{}}".format(7, S("x"))),
                ("find", lambda: "abc".find(s)), ("count", lambda: "abcb".count(s)), ("removeprefix", lambda: "abc".removeprefix(S("a"))),
                ("center", lambda: "a".center(3, S("*"))), ("join", lambda: S(",").join(["a", "b"])), ("in", lambda: s in "abc"),
                ("bad int", lambda: "abc".strip(1)), ("bad replace", lambda: "abc".replace(1, "x"))]:
    show(f"subclass {name}", f)
