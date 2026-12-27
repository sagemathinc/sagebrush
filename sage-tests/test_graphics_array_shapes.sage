# rewritten from public sources: Sage reference manual, plotting pages, and Sage 10.10's printed answers.
# graphics_array(): every shape of the first argument with every nrows and
# ncols, the list operations, and multi_graphics().
import sys, os, tempfile
sys.tracebacklimit = 0
from itertools import product
p, q, r = point((0, 0)), point((1, 1)), line([(0, 0), (1, 1)])
name = {id(p): "p", id(q): "q", id(r): "r"}
def names(l):
    return "".join(name.get(id(g), "." if len(g) == 0 else "?") for g in l)
def attempt(f, *args):
    try:
        return f(*args)
    except Exception as e:
        return type(e).__name__ + ": " + str(e)

print("== shapes")
shapes = [("[]", []), ("[[]]", [[]]), ("[[], []]", [[], []]), ("[p]", [p]), ("[p, q]", [p, q]), ("[p, q, r]", [p, q, r]),
          ("[[p], [q]]", [[p], [q]]), ("[[p, q], [r]]", [[p, q], [r]]), ("[[p], q]", [[p], q]), ("[p, [q]]", [p, [q]]),
          ("(p, q)", (p, q)), ("((p, q),)", ((p, q),)), ("[(p, q), [r, p]]", [(p, q), [r, p]])]
def shape(g):
    return "%s x %s %s" % (g.nrows(), g.ncols(), names(g))
for text, cells in shapes:
    for m, n in product((None, 0, -1, 1, 2, 3), repeat=2):
        print(text, m, n, "|", attempt(lambda: shape(graphics_array(cells, m, n))))
print(attempt(graphics_array, [p, q], 1, 2, 3, 4)[:10], shape(graphics_array([p, q], nrows=2)), shape(graphics_array([p, q], ncols=1)))

print("== list operations")
def put(k, v):
    return lambda a: a.__setitem__(k, v)
s = slice
ops = [("a[:2] = [p, p]", put(s(None, 2), [p, p])), ("a[:2] = [p]", put(s(None, 2), [p])), ("a[:0] = [p]", put(s(None, 0), [p])),
       ("a[:] = []", put(s(None), [])), ("a[::2] = [q, q]", put(s(None, None, 2), [q, q])), ("a[::2] = [q]", put(s(None, None, 2), [q])),
       ("a[:2] = (p, p)", put(s(None, 2), (p, p))), ("a[1:] = [r]", put(s(1, None), [r])), ("a[:2] = 5", put(s(None, 2), 5)),
       ("a[-1] = p", put(-1, p)), ("a[ZZ(0)] = r", put(ZZ(0), r)), ("a[9] = p", put(9, p)),
       ("del a[0]", lambda a: a.__delitem__(0)), ("a[9]", lambda a: a[9]), ("a[-1]", lambda a: a[-1] is a[2]),
       ("a[::-1]", lambda a: names(a[::-1])), ("a[1:]", lambda a: names(a[1:])), ("list(a)", lambda a: names(list(a))),
       ("p in a", lambda a: p in a), ("reversed", lambda a: names(reversed(a))), ("a + a", lambda a: a + a),
       ("append", lambda a: a.append(p)), ("extend", lambda a: a.extend([p])), ("pop", lambda a: a.pop()), ("insert", lambda a: a.insert(0, p)),
       ("remove", lambda a: a.remove(p)), ("clear", lambda a: a.clear()), ("plot", lambda a: a.plot() is a), ("bool", bool)]
folder = tempfile.mkdtemp()
def drawn(a):
    a.save(os.path.join(folder, "a.png"))
    return "drawn"
for text, op in ops:
    a = graphics_array([p, q, r])
    out = attempt(op, a)
    print(text, "|", out, "|", a, len(a), names(a), attempt(drawn, a))

print("== multi_graphics")
P = (0.2, 0.55, 0.3, 0.3)
def places(g):
    return [tuple(float(round(v, 4)) for v in g.position(i)) for i in range(len(g))]
for text, cells in [("[]", []), ("[p]", [p]), ("[p, (q, P)]", [p, (q, P)]), ("(p, (q, P))", (p, (q, P))), ("[(q, P)]", [(q, P)]),
                    ("[[q, list(P)]]", [[q, list(P)]]), ("[(q, None)]", [(q, None)]), ("[(q, rational)]", [(q, (1/10, 1/5, 3/10, 2/5))]),
                    ("[(q, sqrt)]", [(q, (sqrt(2)/4, 1/5, 3/10, 2/5))]), ("outside", [(q, (-1, 0, 1, 1))]), ("generator", (g for g in [p, q])),
                    ("array", graphics_array([p, q])), ("[(q, 3)]", [(q, (1, 2, 3))]), ("[(q, 5)]", [(q, (1, 2, 3, 4, 5))]),
                    ("[(q, 'abcd')]", [(q, "abcd")]), ("[None]", [None]), ("[1]", [1]), ("[(1, P)]", [(1, P)]), ("[(q, P, 1)]", [(q, P, 1)]),
                    ("[(P, q)]", [(P, q)])]:
    g = attempt(multi_graphics, cells)
    print(text, "|", g, "" if isinstance(g, str) else (len(g), names(g), places(g)))
print(multi_graphics([p, p, p]), multi_graphics([p])[0] is p)
ops = [("a[0]", lambda a: a[0] is p), ("a[:]", lambda a: names(a[:])), ("a[2]", lambda a: a[2]), ("a[0] = r", put(0, r)),
       ("a[:] = [r]", put(s(None), [r])), ("a[9] = r", put(9, r)), ("del a[0]", lambda a: a.__delitem__(0)),
       ("append", lambda a: a.append(r)), ("append with a place", lambda a: a.append(r, (0, 0, .5, .5))),
       ("append pos=", lambda a: a.append(r, pos=(0, 0, .5, .5))), ("append 1", lambda a: a.append(1)),
       ("append a bad place", lambda a: a.append(r, (1, 2))), ("append a pair", lambda a: a.append((r, P))),
       ("inset", lambda a: (a.inset(r), places(a.inset(r)))), ("inset pos=", lambda a: places(a.inset(r, pos=(.1, .2, .3, .4)))),
       ("plot", lambda a: a.plot() is a), ("position(-1)", lambda a: a.position(-1)), ("position(5)", lambda a: a.position(5)),
       ("in", lambda a: p in a), ("+", lambda a: a + a), ("nrows", lambda a: a.nrows()), ("pop", lambda a: a.pop())]
for text, op in ops:
    a = multi_graphics([p, (q, P)])
    print(text, "|", attempt(op, a), "|", a, names(a), places(a))
a = graphics_array([p, q])
b = a.inset(r)
print(a, len(a), b, names(b), type(b).__name__, [round(float(v), 3) for v in b.position(2)])
G = p.inset(q)
print(type(G).__name__, G, names(G), places(G), places(p.inset(q, pos=(0.1, 0.6, 0.2, 0.3))))
for ext in ("png", "svg", "pdf"):
    path = os.path.join(folder, "m." + ext)
    b.save(path)
    print(ext, open(path, "rb").read(4) in (b"\x89PNG", b"<svg", b"<?xm", b"%PDF"))
