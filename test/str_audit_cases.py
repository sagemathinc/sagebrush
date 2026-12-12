# Audit B2016 (str partition) as CPython 3.14.10: the separator itself, a str subclass's instance too, in the result of
# partition and rpartition, by any calling route. test/str-audit.test.ts; the .out is CPython's.
class S(str): pass
sep = S("b")
for f in (lambda: str.partition("abc", sep), lambda: "abc".partition(sep), lambda: S("abc").partition(sep), lambda: str.rpartition("abc", sep), lambda: S("abc").rpartition(sep), lambda: "abc".rpartition(sep)):
    r = f(); print(type(r[1]).__name__, r[1] is sep, r)
def g(s): return s.partition(sep)
print([type(g(x)[1]).__name__ for x in ("abc", S("abc"), "abc")])
for f in (lambda: str.partition("abc", S("z")), lambda: S("abc").rpartition(S("z")), lambda: str.partition(S("abc"), "b")):
    r = f(); print([type(x).__name__ for x in r], r)
try: "abc".partition(S(""))
except ValueError as e: print("empty", e)
try: str.partition("abc", 1)
except TypeError as e: print("type", e)
s = S('abc')
print("receiver itself", s.partition('z')[0] is s, s.rpartition('z')[2] is s, str.partition(s, 'z')[0] is s, [type(x).__name__ for x in S('abc').partition('z')])
