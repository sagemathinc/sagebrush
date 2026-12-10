# cached_function and cached_method keys and caches against Sage (audit B1390 P1 items 4-9 and 12)
def t(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR", type(e).__name__, e)
@cached_function
def f(a=1, b=2, /, *, c=None): return 1
for lab, fn in [("po f(0)", lambda: f.get_key(0)), ("po f(0,2)", lambda: f.get_key(0, 2)), ("po f()", lambda: f.get_key()), ("po f(0,c=3)", lambda: f.get_key(0, c=3))]: t(lab, fn)
@cached_function
def g(n, k=1): return n
for lab, fn in [("g(2)", lambda: g.get_key(2)), ("g(2,k=1)", lambda: g.get_key(2, k=1)), ("g(n=2)", lambda: g.get_key(n=2)), ("g(k=3,n=2)", lambda: g.get_key(k=3, n=2))]: t(lab, fn)
@cached_function
def h(x, *args, y=5, **kw): return x
for lab, fn in [("h(1)", lambda: h.get_key(1)), ("h(1,2,3)", lambda: h.get_key(1, 2, 3)), ("h(1,y=6)", lambda: h.get_key(1, y=6)), ("h(1,z=7)", lambda: h.get_key(1, z=7)), ("h(x=1)", lambda: h.get_key(x=1))]: t(lab, fn)
def raw(x=1): return x
dd = cached_function(raw)
raw.__defaults__ = (2,)
t("late defaults", lambda: (dd(), dd(1), dd.get_key()))
kf = cached_function(lambda x: x, key=lambda *a, **kw: (a, tuple(sorted(kw.items()))))
t("custom key x=1", lambda: kf.get_key(x=1)); t("custom key 1", lambda: kf.get_key(1))
@cached_function
def k2(x, y=3): return x
t("k2(1,y=3)", lambda: k2.get_key(1, y=3)); t("k2(y=4,x=1)", lambda: k2.get_key(y=4, x=1)); t("k2(x=1)", lambda: k2.get_key(x=1))
# 4: a custom key gets the arguments as positional ones
kk = cached_function(lambda x: x, key=lambda *a, **kw: a)
t("4 custom key calls", lambda: (kk(x=1), kk(x=2)))
# 5: mixed signature entries stay apart
@cached_function
def ms(a=1, b=2, /, *, c=None): return 1
ms.set_cache('seed', 0)
t("5 mixed signature", lambda: ms(0, 2))
# 6: defaults read at call time
def raw6(x=1): return x
g6 = cached_function(raw6)
raw6.__defaults__ = (2,)
t("6 late defaults", lambda: (g6(), g6(1)))
# 7: a method called through its class uses the instance's cache
class A7:
    @cached_method
    def f(self, x): return 3
a7 = A7(); a7.f.set_cache(7, 0)
t("7 through the class", lambda: A7.f(a7, 0))
# 8: a retained caller on a slotted instance keeps its entries
class A8:
    __slots__ = ()
    @cached_method
    def f(self, x): return 5
a8 = A8(); g8 = a8.f; g8.set_cache(7, 1)
t("8 slotted retained caller", lambda: (g8.is_in_cache(1), g8(1)))
# 9: a no-argument method's None is not a cached value
class A9:
    @cached_method
    def f(self): return 5
a9 = A9(); a9.f.set_cache(None)
t("9 no-arg None", lambda: (a9.f.is_in_cache(), a9.f()))
# 12: an explicit cache name is shared
class A12:
    @cached_method(name='name')
    def d(self, x): return 'd'
    @cached_method(name='name')
    def e(self, x): return 'e'
a12 = A12()
t("12 shared name", lambda: (a12.d(1), a12.e(1)))
