# Audit B1396 (scoping, PEP 709 inlined comprehensions) as CPython 3.14.10: a class's annotation-only name is its own
# (read from its namespace and the globals); a class body's nonlocal read checks its namespace first; locals() in an
# inlined comprehension is its enclosing function's plus the comprehensions'; functions defined in a list, set or
# dict comprehension are qualified as if it weren't there (a generator expression keeps its level); a class's
# unbound nonlocal is a SyntaxError. test/scoping-audit.test.ts; the .out is CPython's.
x = (1,)


def f():
    x = (2,)

    class C:
        x: int
        print("annotation-only", [i for i in x], x)
    print(C.__annotations__, hasattr(C, 'x'))


f()


class M(type):
    @classmethod
    def __prepare__(mcls, name, bases):
        return {'x': (1,)}


def g():
    x = (2,)

    class C(metaclass=M):
        nonlocal x
        print("prepared nonlocal", [i for i in x], x)
        x = (3,)
    print("after", x, C.__dict__.get('x'))


g()


class K:
    a = 5
    print("class locals", [[sorted(locals()) for j in (0,)] for i in (1,)], [[locals().get('i') for j in (0,)] for i in (1,)])


def h():
    b = 1
    print("function locals", [[sorted(locals()) for j in (0,)] for i in (1,)], [sorted(locals()) for i in (1,)])
    late = 2
    return late


h()
print("qualnames", [(lambda: 0).__qualname__ for i in (0,)], {(lambda: 0).__qualname__ for i in (0,)},
      {i: (lambda: 0).__qualname__ for i in (0,)}, next((lambda: 0).__qualname__ for i in (0,)))


def q():
    return [(lambda: 0).__qualname__ for i in (0,)], [[(lambda: 0).__qualname__ for j in (0,)] for i in (0,)], next((lambda: 0).__qualname__ for i in (0,))


print("function qualnames", q())


class Q:
    print("class qualnames", [(lambda: 0).__qualname__ for i in (0,)], [[(lambda: 0).__qualname__ for j in (0,)] for i in (0,)])

    def m(self):
        return [(lambda: 0).__qualname__ for i in (0,)]


print("method qualnames", Q().m())
for src in ("class C:\n nonlocal x", "def f():\n class C:\n  nonlocal x", "def f():\n nonlocal a, b"):
    try:
        compile(src, "<case>", "exec")
        print("compiled")
    except SyntaxError as e:
        print("SyntaxError", e.msg)


# locals() in an inlined comprehension includes the enclosing function's free variables, as CPython's.
def outer():
    z = 7

    def inner():
        y = z
        return [sorted(locals()) for i in (0,)], [locals().get('z') for i in (0,)]
    return inner()


print("free in locals", outer())
