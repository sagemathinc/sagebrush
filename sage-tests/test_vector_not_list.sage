# A vector is no list: what a list has and a vector doesn't, assignment into the base ring, 0 + v, immutable rows, bool(M).
from copy import copy, deepcopy
K.<a> = QuadraticField(2)
R.<s> = QQ[[]]

def t(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    return r

makers = [("ZZ", lambda: vector([1, 2, 3])), ("QQ", lambda: vector(QQ, [1, 2/3, 3])), ("RR", lambda: vector(RR, [1.5, 2, -3])),
          ("RDF", lambda: vector(RDF, [1.5, 2, -3])), ("SR", lambda: vector([x, 1, x^2])), ("GF(7)", lambda: vector(GF(7), [1, 2, 3])),
          ("K", lambda: vector(K, [a, 1, 2*a + 1])), ("CC", lambda: vector(CC, [1, I, 2])), ("QQbar", lambda: vector(QQbar, [sqrt(2), 1, 2])),
          ("Z/6", lambda: vector(Zmod(6), [1, 2, 3])), ("QQ[[s]]", lambda: vector(R, [s, 1, 2]))]

def delete(v, i): del v[i]
def put(v, i, y): v[i] = y
def add_to(v, y): v += y; return v
def times(v, y): v *= y; return v

print("== list methods and resizing")
calls = [("append", lambda v: v.append(4)), ("clear", lambda v: v.clear()), ("copy", lambda v: v.copy()), ("count", lambda v: v.count(1)),
         ("extend", lambda v: v.extend([4])), ("index", lambda v: v.index(1)), ("insert", lambda v: v.insert(0, 4)), ("pop", lambda v: v.pop()),
         ("remove", lambda v: v.remove(1)), ("reverse", lambda v: v.reverse()), ("sort", lambda v: v.sort()),
         ("del v[0]", lambda v: delete(v, 0)), ("del v[0:2]", lambda v: delete(v, slice(0, 2))), ("del v[9]", lambda v: delete(v, 9)),
         ("v[0:2] = [7]", lambda v: put(v, slice(0, 2), [7])), ("v[0:2] = [7, 8, 9]", lambda v: put(v, slice(0, 2), [7, 8, 9])),
         ("v[1:1] = [7, 7]", lambda v: put(v, slice(1, 1), [7, 7])), ("v[:] = 1..4", lambda v: put(v, slice(None), [1, 2, 3, 4])),
         ("v[0:2] = 7", lambda v: put(v, slice(0, 2), 7)), ("v[3] = 1", lambda v: put(v, 3, 1)), ("v[-4] = 1", lambda v: put(v, -4, 1)),
         ("[0] + v", lambda v: [0] + v), ("(0,) + v", lambda v: (0,) + v), ("v + [1, 2, 3]", lambda v: v + [1, 2, 3]), ("v + [1]", lambda v: v + [1]),
         ("v + (1, 2, 3)", lambda v: v + (1, 2, 3)), ("v - [1, 2, 3]", lambda v: v - [1, 2, 3]), ("[1, 2, 3] - v", lambda v: [1, 2, 3] - v),
         ("v += [1, 2, 3]", lambda v: add_to(v, [1, 2, 3])), ("v * [1, 2, 3]", lambda v: v * [1, 2, 3]), ("v * (1, 2, 3)", lambda v: v * (1, 2, 3)),
         ("v *= [1, 2, 3]", lambda v: times(v, [1, 2, 3])), ("[1, 2, 3] * v", lambda v: [1, 2, 3] * v), ("(1, 2, 3) * v", lambda v: (1, 2, 3) * v),
         ("v * 'a'", lambda v: v * "a"), ("'a' * v", lambda v: "a" * v), ("v + 'a'", lambda v: v + "a"), ("v * None", lambda v: v * None),
         ("None * v", lambda v: None * v), ("v + None", lambda v: v + None), ("hash(v)", lambda v: hash(v)), ("{v}", lambda v: {v})]
for name, make in makers:
    for call, f in calls:
        v = make()
        print(name, "|", call, "|", t(lambda: f(v)), "|", v)

print("== lists take a vector's entries")
v = vector([3, 1, 2])
items = [0]; items += v; items.extend(v); items[1:1] = v
print(items, [0] + list(v), [*v, 9], sorted(v), list(reversed(v)), max(v))

print("== zero")
for name, make in makers:
    v = make()
    w = v + 0; w[0] = 1
    print(name, "|", v + 0, 0 + v, v - 0, 0 - v, "|", sum([v, v]), sum([v, v, -v]), sum([v]), "|", w, v)
    print(name, "|", [t(f) for f in [lambda: v + 1, lambda: 1 + v, lambda: v - 1, lambda: 1 - v, lambda: v + 1/2, lambda: sum([v, v], 1)]], add_to(v, 0) == v)
print(sum(matrix([[1, 2], [3, 4]]).rows()), sum(matrix(QQ, [[1, 1/2], [3, 4]]).columns()), sum(matrix(GF(5), [[1, 2], [3, 4]]).rows()))

print("== entries go into the base ring")
values = [("5", 5), ("1/2", 1/2), ("4/2", 4/2), ("1.5", 1.5), ("2.0", 2.0), ("'2'", "2"), ("GF(7)(3)", GF(7)(3)), ("True", True), ("pi", pi), ("[1, 2, 3]", [1, 2, 3])]
for name, make in [("ZZ", lambda: vector([1, 2])), ("ZZ given", lambda: vector(ZZ, [1, 2])), ("QQ", lambda: vector(QQ, [1, 2])), ("SR", lambda: vector(SR, [1, 2])),
                   ("GF(7)", lambda: vector(GF(7), [1, 2])), ("RDF", lambda: vector(RDF, [1, 2]))]:
    for value, y in values:
        v, w = make(), make()
        r, q = t(lambda: put(v, 0, y)), t(lambda: put(w, slice(None), [y, 7]))
        print(name, "|", value, "|", r, v, v.base_ring(), "|", q, w)
for name, y in [("None", None), ("x", x), ("I", I), ("'a'", "a")]:
    v, w = vector([1, 2]), vector(QQ, [1, 2])
    print(name, "|", t(lambda: put(v, 0, y)), v, "|", t(lambda: put(w, 0, y)), w)
def with_half(v): v[0] = 1/2; return v
A, B = matrix([[1, 2], [3, 4]]), matrix(QQ, [[2, 0], [0, 2]])
for f in [lambda: with_half(2*vector([1, 2])), lambda: with_half(vector([1, 2]) + vector([1, 2])), lambda: with_half(-vector([1, 2])), lambda: with_half(vector([2, 4])/2),
          lambda: with_half(vector([1, 2, 3])[:2]), lambda: with_half(A*vector([1, 2])), lambda: with_half(vector([1, 2])*A), lambda: with_half(B*vector([1, 2])),
          lambda: with_half(A.solve_right(vector([5, 11]))), lambda: with_half(A.row(0)), lambda: with_half(B.column(0)), lambda: with_half(copy(A[0])), lambda: with_half(copy(B[0])),
          lambda: with_half(vector([4/2, 1])), lambda: with_half(vector([QQ(1), 1])), lambda: with_half(vector([1, 2])*1.0)]:
    print(t(f))
v = vector([1, 2, 3]); v[::2] = [8, 9]; v[::-1] = v; v[1:] = (k for k in [5, 6]); print(v)

print("== immutable")
for M in [A, B, matrix(GF(7), [[1, 2], [3, 4]]), matrix(RDF, [[1, 2], [3, 4]]), matrix(SR, [[x, 2], [3, 4]])]:
    print([t(lambda: put(f(), 0, 77)) for f in [lambda: M[0], lambda: M[-1], lambda: M.rows()[0], lambda: M.columns()[1], lambda: M.row(0), lambda: M.column(0), lambda: copy(M[0])]])
    print(M[0].is_immutable(), M.row(0).is_immutable(), M.rows()[1].is_mutable(), [r.is_mutable() for r in M], len(set(M.rows() + M.rows())), {M[0]: 5}[M[0]])
    for r in M:
        r[0] = 0
        print(r)
    print(M)
for V in [QQ^2, GF(7)^2, VectorSpace(QQ, 2)]:
    z = V(0); z[0] = 1
    print(t(lambda: put(V.zero(), 0, 1)), t(lambda: put(V.basis()[0], 0, 5)), z, V.zero(), V.basis())
print(t(lambda: put(matrix(QQ, [[1, 2], [2, 4]]).right_kernel().basis()[0], 0, 5)))
for name, make in makers:
    v = make(); before = (v.is_immutable(), v.is_mutable()); v.set_immutable()
    w = copy(v); w[0] = 1; u = v; u += v
    print(name, "|", before, v.is_immutable(), t(lambda: put(v, 0, 1)), t(lambda: put(v, slice(0, 1), [1])), t(lambda: put(v, 9, 1)), v)
    print(name, "|", w, w.is_mutable(), u, u.is_mutable(), deepcopy(v).is_mutable(), hash(v) == hash(deepcopy(v)), len({v, v}), {v: 1}[v])
    print(name, "|", [y.is_mutable() for y in [v + v, v - v, -v, 2*v, v[0:2], v + 0, 0 + v, v - 0]])
p, q = vector([1, 2]), vector(QQ, [1, 2]); p.set_immutable(); q.set_immutable(); print(len({p, q}))

print("== bool of a matrix")
for M in [A, matrix(ZZ, 2, 2), matrix(QQ, 0, 3), matrix(ZZ, 3, 0), matrix(QQ, [[1/3]]), matrix(SR, 2, 2, [x, 0, 0, 0]), matrix(SR, 1, 1, [(x + 1)^2 - x^2 - 2*x - 1]),
          matrix(SR, 1, 1, [sin(x)^2 + cos(x)^2 - 1]), matrix(GF(7), 1, 2, [7, 0]), matrix(GF(2), 2, 2, 1), matrix(GF(2), 40, 40), matrix(RR, 1, 2, [0, 1e-300]),
          matrix(RDF, 1, 2, [0.0, -0.0]), matrix(CC, 1, 2, [0, I]), matrix(K, 1, 2, [a, 0]), matrix(K, 1, 2), matrix(QQbar, 1, 2), matrix(Zmod(6), 1, 2, [6, 3]),
          matrix(GF(9, "b"), 2, 2), matrix(Qp(5, 5), 1, 1, [0]), matrix(Qp(5, 5), 1, 1, [5])]:
    print(M.base_ring(), M.dimensions(), bool(M), not M, bool(M - M), M.is_zero(), [1 for _ in [0] if M])
n = 0
while A:
    A = A - A; n += 1
print(n, A or "zero")
