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
