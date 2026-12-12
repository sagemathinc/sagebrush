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


# Codex final-round rows: del of a class nonlocal checks the cell; a class's annotation-only name leaves builtins
# locals/eval/exec direct; comprehension locals() with captured, shadowed and format names; parameter order; no
# inlining in a class's annotation scope; a class nonlocal __class__ read namespace-first; annotation reads of a
# class-bound name through the globals.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
# 1
def t1():
    x = 1
    class C:
        nonlocal x
        locals()['x'] = 10
        del x
        try:
            del x
            r = 'second ok'
        except NameError as e:
            r = 'NameError'
    return C.r
show("1 del twice", t1)
# 2
class C2:
    locals: object
    print("2 locals", type(locals()).__name__)
class C3:
    eval: object
    x = 5
    print("2 eval", eval('x'))
class C4:
    exec: object
    x = 6
    exec('print("2 exec", x)')
# 3
def o3():
    x = 2
    def inner():
        return [(x, locals()['x']) for i in (0,)]
    class K:
        r = [(x, locals()['x']) for i in (0,)]
    return inner(), K.r
show("3 captured", o3)
# 4
def t4():
    x = 42
    return [[x for x in sorted(locals())] for i in (1,)]
show("4 shadowed", t4)
# 5
class C5:
    x: [(lambda: None).__qualname__ for i in (0,)]
show("5 class annot", lambda: C5.__annotations__['x'][0].split('.')[-2])
# 6
def f6(*args, flag): return [list(locals()) for i in (0,)], list(locals())
show("6 order", lambda: f6(1, flag=2))
# 8
class Outer:
    def m(self): return __class__
    class Inner:
        nonlocal __class__
        locals()['__class__'] = 4
        try: print("8 class nonlocal", __class__)
        except NameError as e: print("8 class nonlocal NameError")
# 9
x9 = 'global'
def f9():
    x9 = 'closure'
    class C:
        x9: int
        y: x9
    return C.__annotations__['y']
show("9 annot read", f9)
# 11
def f11(x: [sorted(locals()) for i in (1,)]): pass
show("11 annot locals", lambda: f11.__annotations__['x'])


# Codex final-round rows at 5d40291b: a nested comprehension isolates its variable only for itself when the outer one
# reads it; comprehension locals() lists the comprehension's variables before captured names.
def f():
    x = 42
    return [(x, locals().get('x'), [x for x in (0,)]) for i in (0,)]
print("nested reader", f())
# (final check: the isolation point is the comprehension the reader's child is, so a middle comprehension that doesn't
# read the name hides it from its own locals() while the outer reader keeps its value; and the mirror case)
def f_middle():
    x = 42
    return [(x, [(locals().get('x'), [x for x in (0,)]) for j in (1,)]) for i in (0,)]
def f_mirror():
    x = 42
    return [(locals().get('x'), [(x, [x for x in (0,)]) for j in (1,)]) for i in (0,)]
print("middle comprehension", f_middle(), f_mirror())
# (an earlier sibling comprehension's read keeps the value a later sibling's binding would isolate; with no reader,
# the binding isolates it at the parent)
def f_sibling():
    x = 42
    return [([(x, locals().get('x')) for j in (0,)], [x for x in (1,)]) for i in (0,)]
def f_sibling_noread():
    x = 42
    return [([locals().get('x') for j in (0,)], [x for x in (1,)]) for i in (0,)]
print("sibling comprehensions", f_sibling(), f_sibling_noread())
# (only an earlier sibling's read keeps the value: a later sibling's read, a short-circuited one too, comes after the
# binding merged into the parent, which hides it; list, set and dict)
def f_later_read():
    x = 42
    return [([x for x in (1,)], [j or x for j in (2,)], locals().get('x')) for i in (0,)]
def f_later_read_set():
    x = 42
    return [({x for x in (1,)}, {j or x for j in (2,)}, locals().get('x')) for i in (0,)]
def f_later_read_dict():
    x = 42
    return [({x: x for x in (1,)}, {j: j or x for j in (2,)}, locals().get('x')) for i in (0,)]
print("later sibling read", f_later_read(), f_later_read_set(), f_later_read_dict())
# (a dict comprehension's value is visited before its key, as CPython's symtable: a read inside the value keeps the
# value a binding inside the key would isolate)
def f_dict_value_reads():
    x = 42
    return {sum([x for x in (1,)]): [(x, locals().get('x')) for j in (2,)] for i in (0,)}
def f_dict_key_binds():
    x = 42
    return [{[x for x in (1,)][0]: (x, locals().get('x')) for j in (0,)} for i in (0,)]
def f_dict_both_in_value():
    x = 42
    return [{j: ([(x, locals().get('x')) for k in (0,)], [x for x in (1,)]) for j in (0,)} for i in (0,)]
def f_dict_no_read():
    x = 42
    return {[x for x in (1,)][0]: locals().get('x') for j in (0,)}
print("dict comprehension value before key", f_dict_value_reads(), f_dict_key_binds(), f_dict_both_in_value(), f_dict_no_read())
def outer():
    x = 2
    def f():
        return [list(locals()) for i in (0,) if x], {tuple(locals()) for i in (0,) if x}, {k: list(locals()) for k in (0,) if x}
    return f()
print("capture order", outer())
def t4():
    x = 42
    return [[x for x in sorted(locals())] for i in (1,)]
print("shadowed", t4())
