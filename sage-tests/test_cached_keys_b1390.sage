# cached_function and cached_method keys and caches against Sage (audit B1390 P1 items 4 and 6-9 and 12; item 5, Sage's defaults aligned across keyword-only parameters, is a ruled difference: keys stay injective)
def t(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR", type(e).__name__, e)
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
# Codex review of #9306, round 1 (exceptions by their type: Sage's messages are its internals')
def t2(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR", type(e).__name__)
def raw1(x=1): return x
c1 = cached_function(raw1)
first = c1()
raw1.__defaults__ = (2,)
t2("C1 defaults fixed after the first call", lambda: (first, c1()))
class N2:
    @cached_method
    def f(self): return 5
n2 = N2()
t2("C2 no-arg with an argument", lambda: n2.f(1))
t2("C2 no-arg through the class", lambda: N2.f(n2))
class S3:
    @cached_method(name='same')
    def f(self): return 'f'
    @cached_method(name='same')
    def g(self): return 'g'
s3 = S3()
t2("C3 no-arg methods sharing a name", lambda: (s3.f(), s3.g()))
class A4:
    @cached_method
    def f(self, x): return x + 1
class Sub4(A4): pass
a4 = A4(); a4.f.set_cache(7, 0)
t2("C4 inherited class call", lambda: Sub4.f(a4, 0))
def raw5(a, b, *, c=9): return (a, b, c)
raw5.__defaults__ = (15, 16, 17, 18)
c5 = cached_function(raw5)
c5.set_cache('seed', 1, 17, c=3)
t2("C5 extra defaults", lambda: c5(1, c=3))
class A7:
    @cached_method(name='g')
    def f(self, x): return 'f'
    @cached_method
    def g(self, x): return 'g'
a7b = A7()
t2("C7 name routes through the alias", lambda: (a7b.f(0), a7b.g(1)))
class A7c:
    @cached_method(name='alias')
    def f(self, x): return 'f'
a7c = A7c(); a7c.f(0)
t2("C7b alias exposed", lambda: (hasattr(a7c, 'alias'), a7c.f.__name__))
class A8:
    @cached_method(name='same')
    def f(self): return 'plain'
    @cached_method(name='same')
    def g(self, x): return x
a8b = A8()
t2("C8 shared name across arities", lambda: (a8b.f(), a8b.g(1), a8b.f()))
def raw9(self): return 1
t2("C9 third positional argument", lambda: type(cached_method(raw9, None, 'alias')).__name__)
def raw10(self, x): return x
t2("C10 a non-string name", lambda: type(cached_method(name=4)(raw10)).__name__)
