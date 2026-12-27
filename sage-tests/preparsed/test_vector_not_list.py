# Generated from ../test_vector_not_list.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_1p5 = RealNumber('1.5'); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_9 = Integer(9); _sage_const_8 = Integer(8); _sage_const_5 = Integer(5); _sage_const_2p0 = RealNumber('2.0'); _sage_const_11 = Integer(11); _sage_const_1p0 = RealNumber('1.0'); _sage_const_77 = Integer(77); _sage_const_40 = Integer(40); _sage_const_1en300 = RealNumber('1e-300'); _sage_const_0p0 = RealNumber('0.0')# A vector is no list: what a list has and a vector doesn't, assignment into the base ring, 0 + v, immutable rows, bool(M).
from copy import copy, deepcopy
K = QuadraticField(_sage_const_2 , names=('a',)); (a,) = K._first_ngens(1)
R = QQ[['s']]; (s,) = R._first_ngens(1)

def t(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    return r

makers = [("ZZ", lambda: vector([_sage_const_1 , _sage_const_2 , _sage_const_3 ])), ("QQ", lambda: vector(QQ, [_sage_const_1 , _sage_const_2 /_sage_const_3 , _sage_const_3 ])), ("RR", lambda: vector(RR, [_sage_const_1p5 , _sage_const_2 , -_sage_const_3 ])),
          ("RDF", lambda: vector(RDF, [_sage_const_1p5 , _sage_const_2 , -_sage_const_3 ])), ("SR", lambda: vector([x, _sage_const_1 , x**_sage_const_2 ])), ("GF(7)", lambda: vector(GF(_sage_const_7 ), [_sage_const_1 , _sage_const_2 , _sage_const_3 ])),
          ("K", lambda: vector(K, [a, _sage_const_1 , _sage_const_2 *a + _sage_const_1 ])), ("CC", lambda: vector(CC, [_sage_const_1 , I, _sage_const_2 ])), ("QQbar", lambda: vector(QQbar, [sqrt(_sage_const_2 ), _sage_const_1 , _sage_const_2 ])),
          ("Z/6", lambda: vector(Zmod(_sage_const_6 ), [_sage_const_1 , _sage_const_2 , _sage_const_3 ])), ("QQ[[s]]", lambda: vector(R, [s, _sage_const_1 , _sage_const_2 ]))]

def delete(v, i): del v[i]
def put(v, i, y): v[i] = y
def add_to(v, y): v += y; return v
def times(v, y): v *= y; return v

print("== list methods and resizing")
calls = [("append", lambda v: v.append(_sage_const_4 )), ("clear", lambda v: v.clear()), ("copy", lambda v: v.copy()), ("count", lambda v: v.count(_sage_const_1 )),
         ("extend", lambda v: v.extend([_sage_const_4 ])), ("index", lambda v: v.index(_sage_const_1 )), ("insert", lambda v: v.insert(_sage_const_0 , _sage_const_4 )), ("pop", lambda v: v.pop()),
         ("remove", lambda v: v.remove(_sage_const_1 )), ("reverse", lambda v: v.reverse()), ("sort", lambda v: v.sort()),
         ("del v[0]", lambda v: delete(v, _sage_const_0 )), ("del v[0:2]", lambda v: delete(v, slice(_sage_const_0 , _sage_const_2 ))), ("del v[9]", lambda v: delete(v, _sage_const_9 )),
         ("v[0:2] = [7]", lambda v: put(v, slice(_sage_const_0 , _sage_const_2 ), [_sage_const_7 ])), ("v[0:2] = [7, 8, 9]", lambda v: put(v, slice(_sage_const_0 , _sage_const_2 ), [_sage_const_7 , _sage_const_8 , _sage_const_9 ])),
         ("v[1:1] = [7, 7]", lambda v: put(v, slice(_sage_const_1 , _sage_const_1 ), [_sage_const_7 , _sage_const_7 ])), ("v[:] = 1..4", lambda v: put(v, slice(None), [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ])),
         ("v[0:2] = 7", lambda v: put(v, slice(_sage_const_0 , _sage_const_2 ), _sage_const_7 )), ("v[3] = 1", lambda v: put(v, _sage_const_3 , _sage_const_1 )), ("v[-4] = 1", lambda v: put(v, -_sage_const_4 , _sage_const_1 )),
         ("[0] + v", lambda v: [_sage_const_0 ] + v), ("(0,) + v", lambda v: (_sage_const_0 ,) + v), ("v + [1, 2, 3]", lambda v: v + [_sage_const_1 , _sage_const_2 , _sage_const_3 ]), ("v + [1]", lambda v: v + [_sage_const_1 ]),
         ("v + (1, 2, 3)", lambda v: v + (_sage_const_1 , _sage_const_2 , _sage_const_3 )), ("v - [1, 2, 3]", lambda v: v - [_sage_const_1 , _sage_const_2 , _sage_const_3 ]), ("[1, 2, 3] - v", lambda v: [_sage_const_1 , _sage_const_2 , _sage_const_3 ] - v),
         ("v += [1, 2, 3]", lambda v: add_to(v, [_sage_const_1 , _sage_const_2 , _sage_const_3 ])), ("v * [1, 2, 3]", lambda v: v * [_sage_const_1 , _sage_const_2 , _sage_const_3 ]), ("v * (1, 2, 3)", lambda v: v * (_sage_const_1 , _sage_const_2 , _sage_const_3 )),
         ("v *= [1, 2, 3]", lambda v: times(v, [_sage_const_1 , _sage_const_2 , _sage_const_3 ])), ("[1, 2, 3] * v", lambda v: [_sage_const_1 , _sage_const_2 , _sage_const_3 ] * v), ("(1, 2, 3) * v", lambda v: (_sage_const_1 , _sage_const_2 , _sage_const_3 ) * v),
         ("v * 'a'", lambda v: v * "a"), ("'a' * v", lambda v: "a" * v), ("v + 'a'", lambda v: v + "a"), ("v * None", lambda v: v * None),
         ("None * v", lambda v: None * v), ("v + None", lambda v: v + None), ("hash(v)", lambda v: hash(v)), ("{v}", lambda v: {v})]
for name, make in makers:
    for call, f in calls:
        v = make()
        print(name, "|", call, "|", t(lambda: f(v)), "|", v)

print("== lists take a vector's entries")
v = vector([_sage_const_3 , _sage_const_1 , _sage_const_2 ])
items = [_sage_const_0 ]; items += v; items.extend(v); items[_sage_const_1 :_sage_const_1 ] = v
print(items, [_sage_const_0 ] + list(v), [*v, _sage_const_9 ], sorted(v), list(reversed(v)), max(v))

print("== zero")
for name, make in makers:
    v = make()
    w = v + _sage_const_0 ; w[_sage_const_0 ] = _sage_const_1 
    print(name, "|", v + _sage_const_0 , _sage_const_0  + v, v - _sage_const_0 , _sage_const_0  - v, "|", sum([v, v]), sum([v, v, -v]), sum([v]), "|", w, v)
    print(name, "|", [t(f) for f in [lambda: v + _sage_const_1 , lambda: _sage_const_1  + v, lambda: v - _sage_const_1 , lambda: _sage_const_1  - v, lambda: v + _sage_const_1 /_sage_const_2 , lambda: sum([v, v], _sage_const_1 )]], add_to(v, _sage_const_0 ) == v)
print(sum(matrix([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]).rows()), sum(matrix(QQ, [[_sage_const_1 , _sage_const_1 /_sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]).columns()), sum(matrix(GF(_sage_const_5 ), [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]).rows()))

print("== entries go into the base ring")
values = [("5", _sage_const_5 ), ("1/2", _sage_const_1 /_sage_const_2 ), ("4/2", _sage_const_4 /_sage_const_2 ), ("1.5", _sage_const_1p5 ), ("2.0", _sage_const_2p0 ), ("'2'", "2"), ("GF(7)(3)", GF(_sage_const_7 )(_sage_const_3 )), ("True", True), ("pi", pi), ("[1, 2, 3]", [_sage_const_1 , _sage_const_2 , _sage_const_3 ])]
for name, make in [("ZZ", lambda: vector([_sage_const_1 , _sage_const_2 ])), ("ZZ given", lambda: vector(ZZ, [_sage_const_1 , _sage_const_2 ])), ("QQ", lambda: vector(QQ, [_sage_const_1 , _sage_const_2 ])), ("SR", lambda: vector(SR, [_sage_const_1 , _sage_const_2 ])),
                   ("GF(7)", lambda: vector(GF(_sage_const_7 ), [_sage_const_1 , _sage_const_2 ])), ("RDF", lambda: vector(RDF, [_sage_const_1 , _sage_const_2 ]))]:
    for value, y in values:
        v, w = make(), make()
        r, q = t(lambda: put(v, _sage_const_0 , y)), t(lambda: put(w, slice(None), [y, _sage_const_7 ]))
        print(name, "|", value, "|", r, v, v.base_ring(), "|", q, w)
for name, y in [("None", None), ("x", x), ("I", I), ("'a'", "a")]:
    v, w = vector([_sage_const_1 , _sage_const_2 ]), vector(QQ, [_sage_const_1 , _sage_const_2 ])
    print(name, "|", t(lambda: put(v, _sage_const_0 , y)), v, "|", t(lambda: put(w, _sage_const_0 , y)), w)
def with_half(v): v[_sage_const_0 ] = _sage_const_1 /_sage_const_2 ; return v
A, B = matrix([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]), matrix(QQ, [[_sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]])
for f in [lambda: with_half(_sage_const_2 *vector([_sage_const_1 , _sage_const_2 ])), lambda: with_half(vector([_sage_const_1 , _sage_const_2 ]) + vector([_sage_const_1 , _sage_const_2 ])), lambda: with_half(-vector([_sage_const_1 , _sage_const_2 ])), lambda: with_half(vector([_sage_const_2 , _sage_const_4 ])/_sage_const_2 ),
          lambda: with_half(vector([_sage_const_1 , _sage_const_2 , _sage_const_3 ])[:_sage_const_2 ]), lambda: with_half(A*vector([_sage_const_1 , _sage_const_2 ])), lambda: with_half(vector([_sage_const_1 , _sage_const_2 ])*A), lambda: with_half(B*vector([_sage_const_1 , _sage_const_2 ])),
          lambda: with_half(A.solve_right(vector([_sage_const_5 , _sage_const_11 ]))), lambda: with_half(A.row(_sage_const_0 )), lambda: with_half(B.column(_sage_const_0 )), lambda: with_half(copy(A[_sage_const_0 ])), lambda: with_half(copy(B[_sage_const_0 ])),
          lambda: with_half(vector([_sage_const_4 /_sage_const_2 , _sage_const_1 ])), lambda: with_half(vector([QQ(_sage_const_1 ), _sage_const_1 ])), lambda: with_half(vector([_sage_const_1 , _sage_const_2 ])*_sage_const_1p0 )]:
    print(t(f))
v = vector([_sage_const_1 , _sage_const_2 , _sage_const_3 ]); v[::_sage_const_2 ] = [_sage_const_8 , _sage_const_9 ]; v[::-_sage_const_1 ] = v; v[_sage_const_1 :] = (k for k in [_sage_const_5 , _sage_const_6 ]); print(v)

print("== immutable")
for M in [A, B, matrix(GF(_sage_const_7 ), [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]), matrix(RDF, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]), matrix(SR, [[x, _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]])]:
    print([t(lambda: put(f(), _sage_const_0 , _sage_const_77 )) for f in [lambda: M[_sage_const_0 ], lambda: M[-_sage_const_1 ], lambda: M.rows()[_sage_const_0 ], lambda: M.columns()[_sage_const_1 ], lambda: M.row(_sage_const_0 ), lambda: M.column(_sage_const_0 ), lambda: copy(M[_sage_const_0 ])]])
    print(M[_sage_const_0 ].is_immutable(), M.row(_sage_const_0 ).is_immutable(), M.rows()[_sage_const_1 ].is_mutable(), [r.is_mutable() for r in M], len(set(M.rows() + M.rows())), {M[_sage_const_0 ]: _sage_const_5 }[M[_sage_const_0 ]])
    for r in M:
        r[_sage_const_0 ] = _sage_const_0 
        print(r)
    print(M)
for V in [QQ**_sage_const_2 , GF(_sage_const_7 )**_sage_const_2 , VectorSpace(QQ, _sage_const_2 )]:
    z = V(_sage_const_0 ); z[_sage_const_0 ] = _sage_const_1 
    print(t(lambda: put(V.zero(), _sage_const_0 , _sage_const_1 )), t(lambda: put(V.basis()[_sage_const_0 ], _sage_const_0 , _sage_const_5 )), z, V.zero(), V.basis())
print(t(lambda: put(matrix(QQ, [[_sage_const_1 , _sage_const_2 ], [_sage_const_2 , _sage_const_4 ]]).right_kernel().basis()[_sage_const_0 ], _sage_const_0 , _sage_const_5 )))
for name, make in makers:
    v = make(); before = (v.is_immutable(), v.is_mutable()); v.set_immutable()
    w = copy(v); w[_sage_const_0 ] = _sage_const_1 ; u = v; u += v
    print(name, "|", before, v.is_immutable(), t(lambda: put(v, _sage_const_0 , _sage_const_1 )), t(lambda: put(v, slice(_sage_const_0 , _sage_const_1 ), [_sage_const_1 ])), t(lambda: put(v, _sage_const_9 , _sage_const_1 )), v)
    print(name, "|", w, w.is_mutable(), u, u.is_mutable(), deepcopy(v).is_mutable(), hash(v) == hash(deepcopy(v)), len({v, v}), {v: _sage_const_1 }[v])
    print(name, "|", [y.is_mutable() for y in [v + v, v - v, -v, _sage_const_2 *v, v[_sage_const_0 :_sage_const_2 ], v + _sage_const_0 , _sage_const_0  + v, v - _sage_const_0 ]])
p, q = vector([_sage_const_1 , _sage_const_2 ]), vector(QQ, [_sage_const_1 , _sage_const_2 ]); p.set_immutable(); q.set_immutable(); print(len({p, q}))

print("== bool of a matrix")
for M in [A, matrix(ZZ, _sage_const_2 , _sage_const_2 ), matrix(QQ, _sage_const_0 , _sage_const_3 ), matrix(ZZ, _sage_const_3 , _sage_const_0 ), matrix(QQ, [[_sage_const_1 /_sage_const_3 ]]), matrix(SR, _sage_const_2 , _sage_const_2 , [x, _sage_const_0 , _sage_const_0 , _sage_const_0 ]), matrix(SR, _sage_const_1 , _sage_const_1 , [(x + _sage_const_1 )**_sage_const_2  - x**_sage_const_2  - _sage_const_2 *x - _sage_const_1 ]),
          matrix(SR, _sage_const_1 , _sage_const_1 , [sin(x)**_sage_const_2  + cos(x)**_sage_const_2  - _sage_const_1 ]), matrix(GF(_sage_const_7 ), _sage_const_1 , _sage_const_2 , [_sage_const_7 , _sage_const_0 ]), matrix(GF(_sage_const_2 ), _sage_const_2 , _sage_const_2 , _sage_const_1 ), matrix(GF(_sage_const_2 ), _sage_const_40 , _sage_const_40 ), matrix(RR, _sage_const_1 , _sage_const_2 , [_sage_const_0 , _sage_const_1en300 ]),
          matrix(RDF, _sage_const_1 , _sage_const_2 , [_sage_const_0p0 , -_sage_const_0p0 ]), matrix(CC, _sage_const_1 , _sage_const_2 , [_sage_const_0 , I]), matrix(K, _sage_const_1 , _sage_const_2 , [a, _sage_const_0 ]), matrix(K, _sage_const_1 , _sage_const_2 ), matrix(QQbar, _sage_const_1 , _sage_const_2 ), matrix(Zmod(_sage_const_6 ), _sage_const_1 , _sage_const_2 , [_sage_const_6 , _sage_const_3 ]),
          matrix(GF(_sage_const_9 , "b"), _sage_const_2 , _sage_const_2 ), matrix(Qp(_sage_const_5 , _sage_const_5 ), _sage_const_1 , _sage_const_1 , [_sage_const_0 ]), matrix(Qp(_sage_const_5 , _sage_const_5 ), _sage_const_1 , _sage_const_1 , [_sage_const_5 ])]:
    print(M.base_ring(), M.dimensions(), bool(M), not M, bool(M - M), M.is_zero(), [_sage_const_1  for _ in [_sage_const_0 ] if M])
n = _sage_const_0 
while A:
    A = A - A; n += _sage_const_1 
print(n, A or "zero")