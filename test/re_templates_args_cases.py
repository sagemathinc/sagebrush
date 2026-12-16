# re as CPython 3.14's (the Codex audit Y07): replacement templates parsed before any scan (an invalid one refused
# with nothing to replace), octal escapes in templates (\0, \0oo, \ooo up to 0o377) told from group numbers,
# IGNORECASE classes keeping a literal trailing hyphen, the count, split limit and search bounds taken by
# __index__ (floats and None refused, past ssize_t OverflowError), and a negative split limit splitting nothing.
# Values and exception types compared with CPython line for line by re-templates-args.test.ts
import re
def show(t, f):
    try:
        r = f()
        print(t, "|", repr(r.span() if isinstance(r, re.Match) else r))
    except Exception as e:
        print(t, "| !!", type(e).__name__)
# F1: a template is parsed before the scan
for tmpl in (r"\1", r"\g<bad>", r"\g<1>", r"\g<x", "\\", r"\q", r"ok"):
    for subject in ("", "b", "a"):
        show(f"sub {tmpl!r} on {subject!r}", lambda: re.sub("a", tmpl, subject))
        show(f"sub count=-1 {tmpl!r} on {subject!r}", lambda: re.sub("a", tmpl, subject, count=-1))
        show(f"subn bytes {tmpl!r} on {subject!r}", lambda: re.subn(b"a", tmpl.encode(), subject.encode()))
show("callable repl, nothing matched", lambda: re.sub("a", lambda m: 1 / 0, "b"))
# F3: octal escapes and group numbers
for tmpl in (r"\0", r"\00", r"\000", r"\07", r"\08", r"\012", r"\0123", r"\101", r"\123", r"\377", r"\400", r"\777",
             r"\1", r"\10", r"\18", r"\81", r"\9", r"\11", r"\177x", r"[\0]", r"\g<0>"):
    show(f"sub {tmpl!r}", lambda: re.sub("(a)(b)?", tmpl, "a"))
    show(f"sub 11 groups {tmpl!r}", lambda: re.sub("(a)" * 11, tmpl, "a" * 11))
    show(f"bytes {tmpl!r}", lambda: re.sub(b"a", tmpl.encode(), b"a"))
    show(f"expand {tmpl!r}", lambda: re.match("(a)", "a").expand(tmpl))
# F2: a literal trailing hyphen under IGNORECASE
for pat in (r"[\w-]+", r"[i-]+", r"[I-]+", r"[a-]+", r"[A-]+", r"[\w\-]+", r"[-i]+", r"[^\w-]+", r"[^i-]+", r"[z-]+",
            r"[\\-]+", r"[i\\-]+", r"[a-c-]+", r"[\d-]+"):
    for fl in (0, re.I, re.I | re.A, re.A):
        show(f"findall {pat} flags={int(fl)}", lambda: re.findall(pat, "a-b I-i İı z-Z \\ 1-2 x", fl))
    show(f"bytes {pat} I", lambda: re.findall(pat.encode(), b"a-b I-i z-Z \\ 1-2", re.I))
# F4: integer arguments by __index__
class Index:
    def __init__(self, v): self.v = v
    def __index__(self): return self.v
p = re.compile("a")
for v in (Index(1), Index(-1), True, 1.5, None, 2 ** 70, -(2 ** 70), 0, 2, -1):
    show(f"sub count={v!r:.20}", lambda: re.sub("a", "x", "aaa", count=v))
    show(f"subn count={v!r:.20}", lambda: p.subn("x", "aaa", v))
    show(f"split maxsplit={v!r:.20}", lambda: re.split(",", "a,b,c", maxsplit=v))
    show(f"search pos={v!r:.20}", lambda: p.search("baaa", pos=v))
    show(f"search endpos={v!r:.20}", lambda: p.search("baaa", 0, v))
    show(f"match pos={v!r:.20}", lambda: p.match("baaa", v))
    show(f"fullmatch endpos={v!r:.20}", lambda: p.fullmatch("aaa", endpos=v))
    show(f"findall pos={v!r:.20}", lambda: p.findall("baaa", v))
    show(f"finditer endpos={v!r:.20}", lambda: [m.span() for m in p.finditer("baaa", 0, v)])
show("search endpos omitted", lambda: p.search("baaa", 2))
# F5: a negative split limit
for v in (-1, -2, -(2 ** 40), 0, 1):
    show(f"split {v}", lambda: re.split(",", "a,b,c", maxsplit=v))
    show(f"bytes split {v}", lambda: re.split(b",", b"a,b,c", maxsplit=v))
    show(f"pattern split {v}", lambda: re.compile("(,)").split("a,b,c", maxsplit=v))
