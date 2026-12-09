# A call's arguments in the order written, as CPython 3.14 evaluates them: the callee, the positional ones (a *
# iterable unpacked where it stands), then each keyword in order, a ** mapping merged as soon as it is evaluated, so a
# later keyword's expression runs after an earlier mapping's merge and its errors. The .out is CPython 3.14.10's.
order = []


def note(tag, value):
    order.append(tag)
    return value


def show(label, f):
    order.clear()
    try:
        r = f()
        print(label, repr(r), order)
    except Exception as e:
        print(label, "!", type(e).__name__, e, order)


def f(*a, **k):
    return a, sorted(k.items())


class O:
    def m(self, *a, **k):
        return a, list(k)


show("map then kw", lambda: f(**note("m", {"p": 1}), q=note("q", 2)))
show("kw then map", lambda: f(q=note("q", 2), **note("m", {"p": 1})))
show("kw map kw map", lambda: f(a=note("a", 1), **note("m1", {"b": 2}), c=note("c", 3), **note("m2", {"d": 4})))
show("pos star kw map", lambda: f(note("x", 0), *note("s", [1, 2]), k=note("k", 3), **note("m", {"j": 4})))
show("callee first", lambda: note("callee", f)(**note("m", {}), z=note("z", 1)))
show("method", lambda: O().m(**note("m", {"p": 1}), q=note("q", 2)))
show("dict key order", lambda: list(dict(**note("m", {"p": 1}), q=note("q", 2))))
show("dict key order 2", lambda: list(dict(q=note("q", 2), **note("m", {"p": 1}), r=note("r", 3))))
show("not a mapping", lambda: f(**note("m", 5), q=note("q", 2)))
show("duplicate after map", lambda: f(**note("m", {"q": 1}), q=note("q", 2)))
show("duplicate map after kw", lambda: f(q=note("q", 2), **note("m", {"q": 1})))
show("duplicate two maps", lambda: f(**note("m1", {"q": 1}), **note("m2", {"q": 2}), r=note("r", 3)))
show("non-str key", lambda: f(**note("m", {1: 1}), q=note("q", 2)))
seen = []


def g():
    seen.append(1)
    return {"globals": {}}


def l():
    return {"x": len(seen)}


print("eval", eval("x", **g(), locals=l()))
seen.clear()
exec("print('exec', x)", **g(), locals=l())
seen.clear()
show("eval dup", lambda: eval("x", **note("m", {"locals": {"x": 1}}), locals=note("l", {"x": 2})))
show("eval order", lambda: eval(note("src", "x"), **note("m", {"globals": {"x": 5}})))
show("exec closure", lambda: exec("pass", **note("m", {"globals": {}}), closure=note("c", None)))


def inner():
    y = 9
    return eval("y", **note("m", {}), globals=note("g", {}))


show("eval in function", inner)


class Meta(type):
    def __new__(mcls, name, bases, ns, **kw):
        order.append(("meta", sorted(kw)))
        return super().__new__(mcls, name, bases, ns)


def make_class():
    class C(metaclass=note("meta", Meta), **note("m", {"p": 1}), q=note("q", 2)):
        pass
    return C.__name__


show("class keywords", make_class)


def class_from_map():
    class D(**note("m", {"metaclass": Meta, "r": 1})):
        pass
    return type(D).__name__


show("class metaclass from map", class_from_map)


def class_dup():
    class E(q=note("q", 1), **note("m", {"q": 2})):
        pass


show("class duplicate", class_dup)


def class_nonstr():
    class F(**note("m", {1: 2})):
        pass


show("class non-str", class_nonstr)
