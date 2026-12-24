# str, bytes and bytearray methods, formatting and their errors (test/str-bytes.test.ts); the .out is CPython 3.14.10's.
import warnings
warnings.simplefilter("ignore")
def P(s):
    try: print(s, "->", ascii(eval(s)))
    except Exception as e: print(s, "->", type(e).__name__, ascii(str(e)))
class I:
    def __index__(self): return 66
for s in r'''bytearray(b'abc').resize(-1)
bytearray(b'abc').resize('a')
(lambda b:(b.resize(5),b,b.resize(2),b,b.resize(0),b))(bytearray(b'abc'))
bytearray(b'abc').insert('a',1)
bytearray(b'abc').insert(1,256)
bytearray(b'abc').insert(1,'a')
bytearray(b'abc').insert(1,1.5)
bytearray(b'abc').remove(256)
bytearray(b'abc').append(I())
bytearray(b'abc').append(None)
bytearray(b'abc').append(b'a')
(lambda b:(b.__setitem__(0,I()),b.insert(I(),I()),b.remove(I()),b))(bytearray(b'abc'))
bytearray(b'abc').__setitem__('a','b')
bytearray(b'abc').__setitem__(9,'b')
bytearray(b'abc').__setitem__(9,1)
bytearray(b'abc').__setitem__(slice(1),5)
bytearray(b'abc').__setitem__(slice(1),'ab')
bytearray(b'abc').__setitem__(slice(1),[300])
bytearray(b'abc').__setitem__(slice(1),None)
bytearray(b'abc').__iadd__(5)
bytearray(b'abc').__iadd__(memoryview(b'xyz')[::2])
bytearray(b'abc').__iadd__(memoryview(b'xyz'))
bytearray(b'abc').__contains__(b'b')
b'abc'.__contains__('b')
b'abc'.__contains__(300)
bytearray(b'abc').__contains__(I())
b'abc'.hex(None)
b'abc'.hex(sep=None)
b'abc'.hex(1)
b'abc'.hex(':', bytes_per_sep=2)
b'abc'.hex(x=2)
b'abc'.hex('\xff')
b'abc'.hex(b'\xff')
b''.hex('ab')
b''.hex(5)
b'abc'.hex(':', 0)
b'abc'.hex(':', 'a')
b'abc'.hex(bytes_per_sep=2)
memoryview(b'abc').hex(sep=':', bytes_per_sep=-2)
memoryview(b'abc').hex(b'ab')
'aXa'.replace('a','b',count=1)
'aXa'.replace('a','b',count='a')
'aXa'.replace(1,'b',count='a')
b'aXa'.replace(b'a',b'b',count=1)
'a'.join(5)
b'a'.join(5)
b'a'.join(None)
'a'.join(None)
'a'.join([1])
b'a'.join(['a'])
'abc'['a']
'abc'[1.0]
b'abc'['a']
bytearray(b'abc')['a']
bytearray(b'abc').__delitem__('a')
bytearray(b'abc').__delitem__(7)
b'a'.center(5,'x')
b'a'.center(5,5)
b'a'.center(5,bytearray(b'xy'))
b'a'.zfill('a')
complex('1','2')
complex(1,'2')
complex('1',imag=2)
complex(real='1')
complex(imag='1')
complex([],1)
complex(1,[])
complex([])
complex(b'1')
complex(None)
complex(1,None)
complex('1',None)
'{0.}'.format(1)
'{0[}'.format(1)
'{0[]}'.format([1])
'{0[0}'.format([1])
'{0[0]x}'.format([1])
'{0[0]}}'.format([1])
'{0!}'.format(1)
'{0!'.format(1)
'{0!r'.format(1)
'{0!rx}'.format(1)
'{0!r:'.format(1)
'{0!r:}'.format(1)
'{0!\xe9}'.format(1)
'{0!\u20ac}'.format(1)
'{0! }'.format(1)
'{a{b}}'.format(a=1)
'{0:{1:{2}}}'.format(1,2,3)
'{0:{1}}'.format(1,2)
'{0:{{}}}'.format(1)
'{0:}}'.format(1)
'{0:x{'.format(1)
'{0'.format(1)
'{0[a:b]}'.format({'a:b':1})
'{0[a!b]}'.format({'a!b':1})
'{0[a}b]}'.format({'a}b':1})
'{0[a{b]}'.format({'a{b':1})
'{!r}'.format(3)
'{:}{'.format(3)
'}{'.format(3)
'a}'.format(3)
'{.real}'.format(3)
'{[0]}{}'.format([3],4)
'{0}{}'.format(1,2)
'{}{0}'.format(1,2)
'{0:{}}'.format(1,2)
'{:{}}'.format(1,5)
'{a.b[c].d}'.format(a=1)
'{ a}'.format(**{' a':5})
'{0 }'.format(1)
'{0.__class__!r:>20}'.format(1)
'{0!s:{w}}'.format(1,w=4)
'{0.real.imag}'.format(3)
'{0..real}'.format(3)
'{.}'.format(3)
'{[}'.format(3)
'{-1}'.format(3)
'{+1}'.format(3)
'{01}'.format(3,4)
'{a}'.format_map({'a':1})
'{}'.format_map({'':1})
'{0}'.format_map({'0':1})
'%d' % float('inf')
'%d' % float('nan')
'%i' % float('-inf')
'%x' % float('inf')
b'%d' % float('inf')
'%d' % 1e300
format(1e16,'#')
format(1e16,'#n')
format(float('inf'),'#')
format(1.0,'#')
format(1e16,'#,')
format(1e-7,'#_')
format(5,'-c')
format(5,'+c')
format(5,' c')
format(5,'#c')
format(5,'zc')
format(5,'+#c')
format('a','-')
format('a','+')
format('a',' ')
format('a','-#')
format('a','z')
format('a','z#')
format('a','#=5')
format('a','=5')
format('a','05')
format('a','z=5')
format('a',',')
format('a','-,')
format('a','_')
format('a','.1f')
format('a','-x')
format(1j,'05')
format(1j,'05d')
format(1j,'=5')
format(1j,'=5s')
format(1j,'c')
format(1j,'%')
format(1j,'0,')
'''.splitlines(): P(s)
# b += x changes b itself, seen through every name of it
import array
def Q(f):
    try: print(ascii(f()))
    except BaseException as e: print(type(e).__name__, e)
a = b = bytearray(b"x"); a += b"y"; print(a, b, a is b)
def f(x):
    a = b = bytearray(b"ab")
    a += x
    return a, b, a is b
class R:
    def __radd__(self, o): return ("radd", bytes(o))
class S(bytearray): pass
class E:
    def __buffer__(self, flags): return memoryview(b"EE")
class V(bytearray):
    def __iadd__(self, o): return "V"
for x in (b"c", bytearray(b"c"), memoryview(b"cd"), memoryview(b"cxd")[::2], array.array("h", [1]), "s", 5, None, [1], R(), S(b"q"), E(), b""): Q(lambda: f(x))
def g():
    s = t = S(b"1"); s += b"2"; return type(s).__name__, bytes(t), s is t
Q(g)
def h():
    v = V(b"1"); v += b"2"; return v
Q(h)
def k():
    a = bytearray(b"ab"); a += a; return a
Q(k)
d = {"k": bytearray(b"1")}; q = d["k"]; d["k"] += b"2"; print(q, d)
class C: z = bytearray(b"1")
q = C.z; C.z += b"3"; print(q)
class W(bytes):
    def __contains__(self, x): return "own"
print(3 in W(b"1"), b"1" in W(b"2"), W(b"a").__contains__(1), bytes.__contains__(W(b"a"), b"a"))
class BI(bytes): pass
print(b"a" in BI(b"abc"), 97 in BI(b"abc"))
import operator
a = b = bytearray(b"x"); print(operator.iadd(a, b"z") is b, operator.iconcat(a, b"w"), b)
a = bytearray(b"abcdefgh"); a[::3] = b""; print(a); a[5:1:-2] = b""; print(a); a[1:1:2] = b""; print(a)
class R2:
    def __radd__(self, o): return "radd"
class S2(bytearray): pass
class A2(bytearray):
    def __add__(self, o): return "add"
class N2(bytearray):
    __iadd__ = None
def tt(a, x):
    try:
        a += x; print(type(a).__name__, a)
    except Exception as e: print(type(e).__name__, e)
for c in (bytearray, S2, A2, N2):
    for x in (R2(), b"z", 5): tt(c(b"q"), x)
import sys
b = bytearray(b"abc"); b.resize(1); b.resize(3); print(b); b.clear(); b.append(1); b.insert(-5, 2); b.insert(99, 3); print(b)
print(bytearray(b"x").__iadd__.__name__, bytearray.insert.__name__, bytearray.replace.__qualname__)

# ---- a subclass's own methods, iterators taken once, conversions in CPython's order, and argument errors
import operator
class RB(bytes): __radd__ = lambda s, o: 42
class RA(bytearray): __radd__ = lambda s, o: 43
class RN(bytes): __radd__ = lambda s, o: NotImplemented
for r in (RB(b"y"), RA(b"y"), RN(b"y"), bytes(b"y"), bytearray(b"y"), memoryview(b"y")):
    a = b = bytearray(b"x"); a += r; print(type(r).__name__, a, b)
class BA(bytearray): pass
for r in (RB(b"y"), RN(b"y")):
    a = b = BA(b"x"); a += r; print(type(r).__name__, a, b)
def once(*groups):
    v = iter(groups)
    class I: __iter__ = lambda s: iter(next(v))
    return I()
a = bytearray(); a[:] = once([65], [66]); print(a); a = bytearray(b"abcd"); a[::2] = once([65, 66], [67, 68]); print(a); a = bytearray(b"z"); a.extend(once([65], [66])); print(a)
print(b"".join(once([b"a", b"b"], [b"c"])), "".join(once(["a", "b"], ["c"])))
class L(list): __iter__ = lambda s: iter([b"new"])
class TT(tuple): __iter__ = lambda s: iter([b"new"])
class LS(list): __iter__ = lambda s: iter(["new"])
class LP(list): pass
print(b"".join(L([b"old"])), bytearray(b"-").join(TT([b"old", b"x"])), "".join(LS(["old"])), b"-".join(LP([b"p", b"q"])), "-".join(LP(["p", "q"])), b"-".join((b"p", b"q")))
def e(f):
    try: return f()
    except BaseException as x: return "%s: %s" % (type(x).__name__, x)
class Bad: __index__ = lambda s: 1 // 0
class C(bytes): __index__ = lambda s: 97
class X:
    def __init__(s, v): s.v = v
    __buffer__ = lambda s, f: memoryview(s.v)
class XR: __buffer__ = lambda s, f: 1 // 0
class XB: __buffer__ = lambda s, f: memoryview(b"abc")[::2]
class IX(X): __index__ = lambda s: 98
class Big: __index__ = lambda s: 2**70
for t in (b"ab", bytearray(b"ab")):
    for x in (Bad(), C(b"z"), RB(b"b"), X(b"b"), X(b"zz"), XR(), XB(), IX(b"zz"), Big(), 97, 98, 99, True, 256, -1, 2**70, "a", None, 1.5, memoryview(b"b"), memoryview(b"axb")[::2], b"", b"ab", bytearray(b"b"), [97]):
        print(type(x).__name__, e(lambda: x in t), "|", e(lambda: t.__contains__(x)), "|", e(lambda: x not in t))
for grow in ("a += b'B'", "a.append(66)", "a.extend(b'BC')", "a[:] = b'WXYZ'", "a.insert(0, 1)"):
    a = bytearray(b"A"); it = iter(a); list(it); exec(grow); print(grow, next(it, None), operator.length_hint(it))
a = bytearray(b"A"); it = iter(a); print(next(it)); a += b"B"; print(next(it, None), next(it, None)); a += b"C"; print(next(it, None))
for v in (256, 1, "x"):
    for k in (2**63, -2**63 - 1, 2**70, 5, -5, Big(), "k", None, 1.0): print(repr(v), type(k).__name__, e(lambda: bytearray(b"ab").__setitem__(k, v)), "|", e(lambda: bytearray(b"ab").__delitem__(k)))
for s in ("ab", b"ab", bytearray(b"ab"), [1, 2], (1, 2)): print(type(s).__name__, e(lambda: s[2**63]), "|", e(lambda: s[-2**64]), "|", e(lambda: s[Big()]), "|", e(lambda: s[7]))
print(e(lambda: [1].__setitem__(2**63, 1)), "|", e(lambda: [1].__delitem__(2**63)), "|", e(lambda: operator.setitem([1], 2**63, 1)))
s = "aa"
for f in (lambda: s.replace("a", count=1), lambda: s.replace(count=1), lambda: s.replace(), lambda: s.replace("a", "x", 1, count=1), lambda: s.replace("a", "x", cnt=1), lambda: s.replace("a", "x", count=1), lambda: s.replace("a", "x", count=-1),
          lambda: s.replace("a", new="x"), lambda: s.replace(old="a", new="x"), lambda: s.replace("a", "x", 1, 2), lambda: s.replace("a", "x", count="k"), lambda: str.replace(), lambda: str.replace(count=1), lambda: str.replace(1, "a", "x", count=1), lambda: s.replace("a", "x", 1, 2, count=3), lambda: s.replace("a", "x", count=1, more=2)): print(e(f))
for t in (b"abcd", bytearray(b"abcd"), memoryview(b"abcd")):
    T = type(t)
    for f in (lambda: T.hex(self=t, sep=":"), lambda: T.hex(sep=":"), lambda: T.hex(), lambda: t.hex(":", sep=":"), lambda: t.hex(":", 2, bytes_per_sep=2), lambda: t.hex(sep=":"), lambda: t.hex(sep=":", bytes_per_sep=-3), lambda: t.hex(":", bytes_per_sep=2), lambda: t.hex(bytes_per_sep=2),
              lambda: t.hex(":", 1, 2), lambda: t.hex(x=1), lambda: t.hex(":", x=1), lambda: t.hex(":", bytes_per_sep="k"), lambda: t.hex(":", 1, sep=":", x=2)): print(T.__name__, e(f))
print(e(lambda: "{0!\x00:04d}".format(42)), e(lambda: "{0!\x00}".format(42)), e(lambda: "{0!\x01}".format(42)))
for n in (-9007199254740993, -1, -2**63, 2**63, -2**64): print(e(lambda: bytearray().resize(n)))
class Cx(complex): pass
class Fl(float): pass
class In(int): pass
for v in (Cx(1j), Fl(1.5), In(3)):
    for spec in ("0s", "s", "q", "05", "=5", "\x01"): print(type(v).__name__, repr(spec), e(lambda: format(v, spec)))
class S(str): __iter__ = lambda s: iter([97])
class Se(str): __iter__ = lambda s: 1 // 0
class N: __index__ = lambda s: 2; __iter__ = lambda s: iter([65])
for x in ("", "a", S("a"), S(""), Se(""), memoryview(b"abc")[::2], X(b"xy"), XR(), 5, 1.5, None, N(), [1, "a"], ["a"], [256], (x for x in [1, 2])):
    a = bytearray(b"-"); r = e(lambda: a.extend(x)); print(type(x).__name__, r, a)
for x in ("", "a", S("a"), memoryview(b"abc")[::2], X(b"xy"), XR(), 5, 1.5, 1j, None, N(), [1, "a"], [256], {5: 6}):
    for k in (slice(None), slice(0, 1), slice(None, None, 0), slice("a", None)):
        a = bytearray(b"-"); r = e(lambda: a.__setitem__(k, x)); print(type(x).__name__, k, r, a)
print(e(lambda: b",".join([X(b"q"), b"r"])), e(lambda: bytearray(b",").join([X(b"q"), X(b"r")])), e(lambda: b",".join([b"a", 5])), e(lambda: b",".join([b"a", "s"])), e(lambda: b",".join([memoryview(b"abc")[::2], b"x"])))
a = bytearray(b"abc"); a.reverse(); print(a, a.copy(), a.copy() is a, a.isascii(), bytearray(b"\x80").isascii(), bytearray(b"Ab Cd").istitle(), b"AB".istitle(), b"".istitle(), b"".isascii())
a = bytearray(b"ab"); a.resize(4); print(a); a.resize(1); print(a)
