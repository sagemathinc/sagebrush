# dict: a str key finds an equal str-subclass key, live values from vars(), o.__dict__ = d keeps d the instance's
# dict, popitem without hashing again, and %-formatting through a mapping's own __getitem__ (bytes keys for bytes
# formats). test/dict-audit.test.ts; the .out is CPython 3.14.10's.


def show(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, e)


class M(dict):
    def __missing__(self, k):
        return "missing"


class S(str):
    def __hash__(self):
        return str.__hash__(self)

    def __eq__(self, o):
        return str.__eq__(self, o)


m = M()
m[S("x")] = 1
show("strsub missing", lambda: (m["x"], m.get("x"), "x" in m))
d = {S("x"): 1, "y": 2}
show("strsub get", lambda: (d.get("x"), d["x"], "x" in d, d.get("z")))
d["x"] = 3
show("strsub set", lambda: (len(d), [type(k).__name__ for k in d], d["x"]))
del d["x"]
show("strsub del", lambda: (len(d), list(d)))
d[S("a")] = 1
show("strsub pop", lambda: (d.pop("a"), d.pop("a", "gone"), d.setdefault("q", 9), d))


class C:
    pass


c = C()
c.x = 1
c.y = 1
i = iter(vars(c).values())
it = iter(vars(c).items())
c.x = 2
c.y = 3
show("vars values", lambda: list(i))
show("vars items", lambda: list(it))

c6 = C()
c6.old = 0
d6 = {"x": 1}
c6.__dict__ = d6
show("alias", lambda: (d6.popitem(), hasattr(c6, "x"), hasattr(c6, "old")))
d6["y"] = 2
c6.z = 3
show("alias both ways", lambda: (c6.y, d6["z"], vars(c6) is d6, c6.__dict__ is d6, sorted(d6)))
del c6.z
show("alias del", lambda: (sorted(d6), "z" in d6))

log = []


class K:
    def __init__(self, fail=False):
        self.fail = fail

    def __hash__(self):
        log.append("hash")
        if self.fail and len(log) > 1:
            raise ValueError("second hash")
        return 7


d7 = {K(): 1}
show("popitem hashes", lambda: (d7.popitem()[1], log))
log.clear()
d8 = {K(True): 1}
show("popitem second hash", lambda: (d8.popitem()[1], len(d8), log))


class G(dict):
    def __getitem__(self, k):
        return "override"


show("% getitem", lambda: "%(x)s" % G(x="base"))
show("% missing", lambda: "%(x)s %(y)s" % M(y=1))
show("% plain", lambda: ("%(x)s" % {"x": 1}, "%(x)s" % {S("x"): "sub"}))
show("% plain miss", lambda: "%(x)s" % {})
show("bytes %", lambda: b"%(x)s" % {b"x": b"bytes", "x": b"text"})
show("bytes % miss", lambda: b"%(x)s" % {"x": b"text"})
show("bytearray %", lambda: bytearray(b"%(k)s") % {b"k": b"v"})
