# locals() of a function with closures (#6222), in CPython's frame locals'
# order: the parameters (positional, keyword-only, *args, **kwargs), the
# other local variables, the cells sorted by name, then the free variables
# sorted by name, those passed through to an inner scope too.

def reads():
    z = 1
    a = 2
    def inner():
        b = 3
        z, a
        return list(locals())
    def bare():
        z, a
        return list(locals())
    return inner(), bare()
print(reads())

def cells(m, b):
    zz = 1
    w = 2
    aa = 3
    def inner():
        return aa, zz, b
    k = 0
    return list(locals())
print(cells(1, 2))

def passed_through():
    x = 1
    m = 2
    def mid(t):
        s = 5
        def inner():
            return s, x, m, t
        return list(locals())
    return mid(0)
print(passed_through())

def through_class_and_comprehension():
    zeta = 1
    alpha = 2
    k = 3
    def mid():
        class C:
            def m(self):
                return zeta
            v = alpha
        [k for _ in "x"]
        return list(locals())
    return mid()
print(through_class_and_comprehension())

def nonlocal_names():
    u = 1
    b = 2
    def inner():
        nonlocal u
        u = 5
        b
        return list(locals())
    def mid():
        def deep():
            nonlocal u
        return list(locals())
    return inner(), mid()
print(nonlocal_names())

def inlined():
    zz = 1
    y = 2
    aa = 3
    l = [y + i for i in range(2)]
    g = list(aa + i for i in range(2))
    f = [(lambda: zz) for _ in "x"]
    return list(locals())
print(inlined())

def views():
    q = 1
    c = 2
    def inner():
        x = q + c
        return list(locals()), list(vars()), dir(), eval("list(locals())")
    return inner()
print(views())

def generator():
    zz = 1
    aa = 2
    def gen():
        yield list(locals())
        yield zz, aa
    return next(gen())
print(generator())

def annotations():
    y = 1
    zz = 2
    w = 3
    v = 4
    def inner(p: y) -> zz:
        return list(locals())
    def local_annotations():
        z: w
        t: [v for _ in "x"]
        return list(locals())
    return list(locals()), inner(0), local_annotations()
print(annotations())

def params(a, *args, b, **kw):
    return list(locals())
print(params(1, b=2))
print((lambda q, *r, s: list(locals()))(1, s=2))

try:
    exec("def f(b, *a, a, b): pass")
except SyntaxError as e:
    print(e.msg)

# (review of #6222) a lexical __class__, nonlocal or read, and one `super`
# reads; a class's annotation scope reading a name the class binds; names
# sorted by code point; a cell of an inlined comprehension's own target
exec("def outer():\n __class__=1\n def f():\n  nonlocal __class__\n  __class__=2\n  return locals()\n return f()\nprint(outer())")
exec("def outer():\n z=1\n def f():\n  class C:\n   z=2\n   def m(self, arg: z): pass\n  return list(locals()), C.m.__annotations__\n return f()\nprint(outer())")
exec("def outer():\n z=1\n def f():\n  class C:\n   z=2\n   y: z\n  return list(locals()), C.__annotations__\n return f()\nprint(outer())")
exec("def outer():\n z=1\n def f():\n  class C:\n   nonlocal z\n   z=2\n   y: z\n  return list(locals()), C.__annotations__\n return f()\nprint(outer())")
exec("def outer():\n z=1\n def f():\n  class C:\n   def m(self, arg: z): pass\n  return list(locals()), C.m.__annotations__\n return f()\nprint(outer())")
exec("def outer():\n z=1\n def f():\n  class C:\n   z=2\n   def m(self, arg: (lambda: z)()): pass\n  return list(locals()), C.m.__annotations__\n return f()\nprint(outer())")
exec("def outer():\n \ufa0e=2\n \U00010400=1\n def g():\n  \ufa0e, \U00010400\n  return list(locals())\n return list(locals()), g()\nprint(outer())")
exec("def f():\n z=1\n a=2\n [lambda: z for z in [0]]\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [[lambda: z for _ in [0]] for z in [0]]\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n list(lambda: z for z in [0])\n return list(locals())\nprint(f())")
exec("def outer():\n __class__=1\n def f():\n  super\n  return list(locals())\n return list(locals()), f()\nprint(outer())")
exec("def outer():\n __class__=1\n def f():\n  return [super for _ in 'x'], list(locals())\n return list(locals()), f()\nprint(outer())")
exec("def outer():\n __class__=1\n def f():\n  super = 3\n  return list(locals())\n return list(locals()), f()\nprint(outer())")
exec("def outer():\n __class__=1\n class C:\n  super\n return list(locals())\nprint(outer())")
exec("def outer():\n __class__=1\n def f():\n  __class__\n  return list(locals())\n return list(locals()), f()\nprint(outer())")

# (review of #6222, round 2) a name an inlined comprehension's own cell
# shares takes its place where the first such comprehension begins; a
# class's annotated name (`z: int`) is the class's, not a free variable
exec("def f():\n z=1\n [lambda: z for z in [0]]\n a=2\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [lambda: z for z in [0]]\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n b=0\n [lambda: z for z in [0]]\n a=2\n return list(locals())\nprint(f())")
exec("def f():\n [lambda: z for z in [0]]\n z=1\n a=2\n return list(locals())\nprint(f())")
exec("def f():\n a=2\n [lambda: z for z in [0]]\n z=1\n b=3\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n y=5\n [lambda: z for z in [0]]\n a=2\n def g(): return y\n return list(locals())\nprint(f())")
exec("def f():\n c=0\n z=1\n [lambda: z for z in [0]]\n a=2\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [lambda: z for z in [0]]\n b=3\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n [lambda: z for z in [0]]\n a=2\n [lambda: z for z in [0]]\n b=3\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [lambda: z for z in [0]]\n b=3\n def g(): return z\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [z for z in [0]]\n b=3\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [[lambda: z for _ in [0]] for z in [0]]\n b=3\n return list(locals())\nprint(f())")
exec("def f():\n z=1\n a=2\n [[lambda: z for z in [0]] for _ in [0]]\n b=3\n return list(locals())\nprint(f())")
exec("def f(z):\n a=2\n [lambda: z for z in [0]]\n b=3\n return list(locals())\nprint(f(1))")
exec("def f():\n z=1\n a=2\n [lambda: w for z in [0] for w in [z]]\n w = 5\n b=3\n return list(locals())\nprint(f())")
exec("def outer():\n z=1\n def mid():\n  class C:\n   z: int\n   x: z\n  return list(locals())\n return mid()\nprint(outer())")
exec("def outer():\n z=1\n def mid():\n  class C:\n   x: z\n  return list(locals())\n return mid()\nprint(outer())")
exec("def outer():\n z=1\n def mid():\n  class C:\n   z: int\n   def m(self, a: z): pass\n  return list(locals())\n return mid()\nprint(outer())")
