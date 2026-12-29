# What Sagebrush's library gained for the packages it carries that read files and Python source (pint, flexparser,
# platformdirs): tokenize, configparser, importlib.util.find_spec, built-in functions' signatures, hashlib's constructors
# as built-ins, itertools.product and chain as they go, the user's numbers in os. Run by test/package-library.test.ts;
# test/package_library_cases.out is CPython 3.14.10's (python3 -I test/package_library_cases.py).
import collections
import configparser
import hashlib
import inspect
import io
import itertools
import math
import operator
import os
import sys
import tempfile
import token
import tokenize
import types
from importlib.util import find_spec, resolve_name


def show(label, f):
    try:
        r = f()
    except Exception as e:
        r = f"{type(e).__name__}: {e}"
    print(f"{label} -> {r}".rstrip())


print("== tokenize")
SNIPPETS = [
    "x = 1 + 2.5e3 # one\n",
    "def f(a, *b, c=1):\n    return a\n\n\n  # late\nif x:\n\ty\n",
    "meter/second**2 -> kilogram\n",
    "f'{x!r:>{w}} {{}} {y=}' rb'a\\n' '''two\nlines'''\n",
    "t'{a}' if 1_000 else 0x1F | 0b11\n",
    "a \\\n  + b\n",
    "é = 'ü' # ñ\n",
    "(1,\n 2,\n   3)\n",
    "a = '''é\né''' + ü * b # ß\n",
    "x",
    "",
    "\n\n",
    "a := b ... @ c != d\n",
    "if x:\n  y\n z\n",
    "'abc\n",
    "(1\n",
    "'''abc\n",
    "1__0\n",
    "0o9\n",
    "$ ? !\n",
    "a\r\nb\r\n",
]
for text in SNIPPETS:
    show(repr(text), lambda: [(token.tok_name[t.type], t.string, t.start, t.end)
                              for t in tokenize.generate_tokens(io.StringIO(text, newline="").readline)])
show("bytes", lambda: [tuple(t) for t in tokenize.tokenize(io.BytesIO(b"# -*- coding: latin-1 -*-\nx = '\xe9'\n").readline)])
show("exact types", lambda: [token.tok_name[t.exact_type] for t in tokenize.generate_tokens(io.StringIO("a**b//c->[d]").readline)])
show("encodings", lambda: [tokenize.detect_encoding(io.BytesIO(b).readline)
                           for b in (b"", b"\xef\xbb\xbfx", b"#!x\n# coding: latin-1\ny", b"x = 1\n")])
show("a wrong encoding", lambda: tokenize.detect_encoding(io.BytesIO(b"# coding: nonsense\n").readline))
show("untokenize", lambda: tokenize.untokenize(tokenize.generate_tokens(io.StringIO("def  f( a ):\n  return a+1\n").readline)))
show("untokenize pairs", lambda: tokenize.untokenize([(token.NUMBER, "1"), (token.OP, "+"), (token.NAME, "a"), (token.NAME, "in"), (token.NAME, "b")]))
with open(__file__, "rb") as own:
    show("this file", lambda: collections.Counter(token.tok_name[t.type] for t in tokenize.tokenize(own.readline)).most_common(4))

print("== configparser")
INI = """[DEFAULT]
base = /srv
[paths]
# a comment
data = %(base)s/data
log: %(data)s/log
list =
    one
    two
empty =
[flags]
on = yes
n = 42
x = 2.5
"""


def parsed(text, section=None, make=configparser.ConfigParser, **options):
    c = make(**options)
    c.read_string(text)
    return c if section is None else dict(c[section])


c = parsed(INI)
show("sections", c.sections)
show("items", lambda: dict(c["paths"]))
show("types", lambda: (c.getboolean("flags", "on"), c["flags"].getint("n"), c.getfloat("flags", "x"), c.get("flags", "no", fallback="-")))
show("no section", lambda: c.get("nope", "a"))
show("no option", lambda: c.get("paths", "nope"))
show("not a boolean", lambda: c.getboolean("flags", "n"))
show("twice", lambda: parsed("[a]\nx=1\nx=2\n"))
show("no header", lambda: parsed("x=1\n"))
show("a loop", lambda: parsed("[a]\nx=%(y)s\ny=%(x)s\n", "a"))
show("extended", lambda: parsed("[a]\nx=1\n[b]\ny=${a:x}2\n", "b", interpolation=configparser.ExtendedInterpolation()))
show("raw", lambda: parsed("[a]\nx=%(y)s\nflag\n", "a", configparser.RawConfigParser, allow_no_value=True))


def written():
    c["new"] = {"k": "v", "two": "a\nb"}
    c.remove_section("paths")
    out = io.StringIO()
    c.write(out)
    return out.getvalue()


show("written", written)

print("== signatures of built-in functions")
for f in (len, sorted, print, round, pow, sum, isinstance, abs, math.sin, math.hypot, math.gcd, math.isclose, math.log, operator.add, operator.eq):
    show(f.__name__, lambda: (f.__text_signature__, str(inspect.signature(f)) if f.__text_signature__ else None))
show("bind", lambda: inspect.signature(sorted).bind([3, 1], reverse=True).arguments)

print("== hashlib")


class Hasher:
    make = hashlib.sha1


show("a class attribute", lambda: Hasher().make(b"abc").hexdigest())
show("kind", lambda: (type(hashlib.md5).__name__, hashlib.md5.__name__, hashlib.sha256.__module__))

print("== itertools")


def noisy(n):
    for i in range(n):
        print("item", i)
        yield i


def returns():
    x = yield from noisy(1)
    y = yield from (z for z in ())
    return x, y


p = itertools.product(range(3000), range(3000), "ab")
show("a long product", lambda: [next(p) for _ in range(3)])
show("products", lambda: (list(itertools.product("ab", repeat=2)), list(itertools.product()), list(itertools.product("a", "")),
                          next(itertools.product([1], repeat=0))))
show("a product of four", lambda: ["".join(t) for t in itertools.product("ab", "cde", "fg", "hi")])
show("a wrong product", lambda: itertools.product(3))
show("chain reads as it goes", lambda: next(itertools.chain(noisy(2), noisy(3))))
show("chain", lambda: list(itertools.chain.from_iterable([[1, 2], (3,), "ab"])))
show("a wrong chain", lambda: list(itertools.chain([1], 2)))
show("yield from a generator's end", lambda: list(returns()))

print("== os")
show("ids", lambda: [type(getattr(os, n)()).__name__ for n in ("getuid", "geteuid", "getgid", "getegid")])

print("== find_spec")
def s(x):
    if x is None: return None
    return (x.name, x.origin and os.path.basename(x.origin), x.parent, x.has_location, x.submodule_search_locations and [os.path.basename(p) for p in x.submodule_search_locations], type(x).__module__, type(x).__name__)
for n in ["json","json.decoder","json.nothing","string","sys","math","fractions","a.b","string.nothing","__main__","xml","..x",""]:
    show(repr(n), lambda: s(find_spec(n)))
import json, fractions, math
for n in ["json","math","fractions"]: show("loaded "+n, lambda: s(find_spec(n)))
print("json.tool" in sys.modules)
show("relative", lambda: s(find_spec(".decoder","json")))
show("relative no package", lambda: s(find_spec(".decoder")))
m=types.ModuleType("made"); sys.modules["made"]=m
show("made", lambda: find_spec("made"))
del m.__spec__
show("made, no spec", lambda: find_spec("made"))
sys.modules["none"]=None
show("None", lambda: find_spec("none"))
with tempfile.TemporaryDirectory() as d:
    os.mkdir(d+"/nsp"); os.mkdir(d+"/pk"); open(d+"/pk/__init__.py","w").write("raise RuntimeError"); open(d+"/one.py","w").write("raise RuntimeError")
    sys.path.insert(0,d)
    x=find_spec("nsp"); print(x.origin, x.has_location, [os.path.basename(p) for p in x.submodule_search_locations], x.parent)
    show("pk", lambda: s(find_spec("pk"))); show("one", lambda: s(find_spec("one")))
    show("pk.x", lambda: s(find_spec("pk.x")))
    show("one.x", lambda: type(find_spec("one.x")))
print("pk" in sys.modules, "one" in sys.modules, find_spec("json")==find_spec("json"), find_spec("json")==find_spec("fractions"))
show("hash", lambda: hash(find_spec("json")))
