# Generated from ../test_small_globals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_48 = Integer(48); _sage_const_756 = Integer(756); _sage_const_120 = Integer(120); _sage_const_36 = Integer(36); _sage_const_26 = Integer(26); _sage_const_101 = Integer(101); _sage_const_13 = Integer(13); _sage_const_12 = Integer(12); _sage_const_3p5 = RealNumber('3.5'); _sage_const_20 = Integer(20)# Sage 10.10. Keep errors on their own rows so that later probes still run.
def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

items = [(_sage_const_4 , [_sage_const_5 , _sage_const_6 ]), [_sage_const_7 ], _sage_const_8 ]
print(flatten(items, max_level=_sage_const_1 ), flatten(items))
print(flatten([[_sage_const_4 ], (_sage_const_5 , _sage_const_6 )], ltypes=tuple), flatten([[_sage_const_1 ]], max_level=_sage_const_0 ))
print(add(i**_sage_const_2  for i in range(_sage_const_5 )), mul([_sage_const_2 , _sage_const_3 , _sage_const_4 ], _sage_const_5 ), reduce(lambda a, b: a-b, [_sage_const_2 , _sage_const_3 ], _sage_const_10 ))
print(add([]), mul([]), compose(lambda a: a+_sage_const_1 , lambda a: _sage_const_3 *a)(_sage_const_4 ))
it = iter([_sage_const_4 , _sage_const_7 , _sage_const_9 ])
print(exists(it, is_odd), next(it), exists([], is_odd))
print(is_odd(-_sage_const_5 ), is_odd(_sage_const_2 /_sage_const_3 ), is_odd(Mod(_sage_const_3 , _sage_const_8 )), odd_part(_sage_const_0 ), odd_part(-_sage_const_48 ), prime_to_m_part(-_sage_const_756 , _sage_const_6 ))
print(ZZ(_sage_const_120 ).odd_part(), ZZ(_sage_const_36 ).prime_to_m_part(_sage_const_2 ), prime_to_m_part(-_sage_const_8 , _sage_const_0 ))
error(lambda: is_odd(Mod(_sage_const_3 , _sage_const_7 )))
error(lambda: prime_to_m_part(_sage_const_0 , _sage_const_3 ))
error(lambda: odd_part(_sage_const_3 /_sage_const_4 ))
print(rational_reconstruction(_sage_const_26 , _sage_const_101 ), Mod(_sage_const_26 , _sage_const_101 ).rational_reconstruction(), Mod(_sage_const_7 , _sage_const_13 ).rational_reconstruction())
error(lambda: rational_reconstruction(_sage_const_5 , -_sage_const_12 ))
error(lambda: Mod(_sage_const_5 , _sage_const_12 ).rational_reconstruction())
print(charpoly(matrix(ZZ, [[_sage_const_1 , _sage_const_3 ], [_sage_const_2 , _sage_const_4 ]]), 'z'))
error(lambda: charpoly(_sage_const_2 ))
print(objgen(QQ['w']), gen(QQ['w'])**_sage_const_2 )
print(log2, float(log2), RR(log2), RealField(_sage_const_120 )(log2))
q = (_sage_const_1 -log2)/(_sage_const_1 +log2)
print(q, RealField(_sage_const_120 )(q), log(_sage_const_2 ))

v = Sequence([_sage_const_3 , _sage_const_5 /_sage_const_7 ])
print(v, type(v), type(v[_sage_const_0 ]), v.universe(), v.is_immutable(), isinstance(v, list))
v[_sage_const_1 ] = ZZ(_sage_const_4 )
v.append(_sage_const_5 )
print(list(v), parent(v[_sage_const_1 ]), parent(v[_sage_const_2 ]))
v.set_immutable()
print(v.is_immutable(), v[:].is_immutable(), v[:].universe())
error(lambda: v.__setitem__(_sage_const_0 , _sage_const_3 ))
error(lambda: v.append(_sage_const_2 ))
print(Sequence([_sage_const_3 , _sage_const_4 ]).universe(), Sequence([]).universe(), Sequence([_sage_const_3 , 'x']).universe())
print(Sequence([_sage_const_1 , _sage_const_3p5 ]).universe(), Sequence([_sage_const_2 ], QQ, immutable=True).is_immutable())
print(Sequence([_sage_const_2 /_sage_const_3 , pi]).universe(), Sequence([_sage_const_1 , _sage_const_2 /_sage_const_3 ], check=False)[_sage_const_0 ].parent())
B = basis(QQ**_sage_const_2 )
print(type(B), B.universe(), B.is_immutable(), list(B))
print(basis(QQ**_sage_const_0 ).universe(), basis(GF(_sage_const_5 )**_sage_const_2 ).universe())
print(latex(Sequence([_sage_const_1 , _sage_const_2 /_sage_const_3 ])), latex(basis(QQ**_sage_const_2 )))

# Mutable slices still coerce through the kernel or eigenspace.
K = matrix(QQ, [[_sage_const_1 , _sage_const_0 ]]).right_kernel()
F = matrix(GF(_sage_const_5 ), [[_sage_const_1 , _sage_const_0 ]]).right_kernel()
A = matrix(QQ, _sage_const_2 , [_sage_const_1 , _sage_const_0 , _sage_const_0 , _sage_const_2 ])
E = A.eigenspaces_right()[_sage_const_0 ][_sage_const_1 ]
for space in (K, E):
    C = space.basis()[:]
    C[_sage_const_0 ] = C[_sage_const_0 ]
    print(list(C), parent(C[_sage_const_0 ]) == space)
    C[:] = [[_sage_const_0 , _sage_const_2 ]]
    print(list(C), C[_sage_const_0 ].base_ring())
    error(lambda: C.__setitem__(_sage_const_0 , [_sage_const_1 , _sage_const_0 ]))
import pickle
for B in (K.basis(), K.gens(), Sequence([_sage_const_1 , _sage_const_2 ])):
    print(pickle.loads(pickle.dumps(B)) == B)
def repeat_basis(B):
    B *= (_sage_const_2 )
    return len(B)
for B in (basis(QQ**_sage_const_2 ), basis(GF(_sage_const_5 )**_sage_const_2 )):
    error(lambda: repeat_basis(B))
    print(len(B), B.is_immutable())
for B in (K.basis(), F.basis(), A.eigenvectors_right()[_sage_const_0 ][_sage_const_1 ]):
    print(parent(B[_sage_const_0 ]) == B.universe(), B.universe().dimension(), B[_sage_const_0 ].base_ring())
C = F.basis()[:]
C[_sage_const_0 ] = [_sage_const_0 , _sage_const_2 ]
error(lambda: C.__setitem__(_sage_const_0 , vector(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_0 ])))
print(list(C), parent(C[_sage_const_0 ]) == F)

# log2 is a constant, distinct from both log(2) and a symbol of the same name.
print(N((log2 + log(_sage_const_2 )).subs({log(_sage_const_2 ): _sage_const_5 })), log2.subs({_sage_const_2 : _sage_const_3 }), log2.subs({log2: _sage_const_3 }))
print(log2.operands(), log2.operator(), log2.variables(), log2.is_symbol(), latex(log2))
print((x*log2).diff(x), log2 - SR.var('log2'), log2 - log(_sage_const_2 ))

a = Sequence([[[_sage_const_1 ]]])
b = deepcopy(a)
b[_sage_const_0 ][_sage_const_0 ][_sage_const_0 ] = (_sage_const_9 )
print(a, b)
V = Sequence([vector(QQ, [_sage_const_1 , _sage_const_2 ]), vector(QQ, [_sage_const_3 , _sage_const_4 ])])
V.append([_sage_const_5 , _sage_const_6 ])
print(V.universe(), V, parent(V[-_sage_const_1 ]) == V.universe())
M = Sequence([matrix(QQ, [[_sage_const_1 , _sage_const_2 ]]), matrix(QQ, [[_sage_const_3 , _sage_const_4 ]])])
M.append([[_sage_const_5 , _sage_const_6 ]])
print(M.universe(), M, parent(M[-_sage_const_1 ]) == M.universe())
for pair in ([RR(_sage_const_1 ), RDF(_sage_const_1 )], [GF(_sage_const_5 )(_sage_const_1 ), Mod(_sage_const_3 , _sage_const_5 )], [RR(_sage_const_1 ), I], [ZZ['t'].gen(), _sage_const_1 /_sage_const_2 ], [CC(_sage_const_1 ), x], [QQ, ZZ]):
    for values in (pair, pair[::-_sage_const_1 ]):
        S = Sequence(values)
        print(S.universe(), S)
print(Sequence([_sage_const_1 , _sage_const_2 /_sage_const_3 , 'a'], check=False)[_sage_const_0 ].parent())
print(Sequence([True], use_sage_types=True).universe(), Sequence(range(_sage_const_3 )).universe())

print(flatten(basis(QQ**_sage_const_2 )), flatten([factor(_sage_const_12 )]))
print(flatten([factor(_sage_const_12 )], ltypes=type(factor(_sage_const_12 ))))
print(add(basis(QQ**_sage_const_2 )), add(basis(GF(_sage_const_5 )**_sage_const_2 )))
for space in (QQ**_sage_const_2 , GF(_sage_const_5 )**_sage_const_2 , RR**_sage_const_2 ):
    print(gen(space), objgen(space))
error(lambda: gen(QQ**_sage_const_0 ))
error(lambda: charpoly((_sage_const_1 , _sage_const_2 )))
for space in (K, F):
    error(lambda: space.basis()[:].__setitem__(_sage_const_0 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]))
print(Sequence([x, I, RR(_sage_const_1 )]), Sequence([RR(_sage_const_1 ), I, x]), Sequence([RR(_sage_const_1 ), -I]).universe())
print(N(log2 - log(_sage_const_2 )), N(log(_sage_const_2 ) - log2, _sage_const_120 ))

# log2 is a distinct constant whose value is exactly log(2): relations prove it.
print(bool(log2 == log(_sage_const_2 )), bool(log(_sage_const_2 ) == log2), bool(log2 != log(_sage_const_2 )), bool(log2 < log(_sage_const_3 )), bool(log2 > _sage_const_0 ))
print(bool(_sage_const_2 *log2 == log(_sage_const_4 )), bool(log2 + x == x + log(_sage_const_2 )), bool(log2 == pi), bool(log2**_sage_const_2  == log(_sage_const_2 )**_sage_const_2 ))
# digits: a rational as a digit or as the base, and a Sequence, which is a list
def digits(x, b):
    try: return ZZ(x, b)
    except TypeError as e: return type(e).__name__
print([digits(*v) for v in [([_sage_const_1 , _sage_const_2 ], _sage_const_20 /_sage_const_2 ), ([_sage_const_2 /_sage_const_1 , _sage_const_1 ], _sage_const_3 ), ([_sage_const_1 , _sage_const_2 ], _sage_const_5 /_sage_const_2 ), ([_sage_const_1 /_sage_const_2 ], _sage_const_3 ), (Sequence([_sage_const_1 , _sage_const_2 ]), _sage_const_3 ), (Sequence([_sage_const_2 /_sage_const_1 , _sage_const_1 ]), _sage_const_3 ), (Sequence([]), _sage_const_3 ), (vector([_sage_const_1 , _sage_const_2 ]), _sage_const_3 ), ((QQ**_sage_const_2 ).basis(), _sage_const_3 )]])