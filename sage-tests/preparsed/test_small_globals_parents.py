# Generated from ../test_small_globals_parents.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_1p0 = RealNumber('1.0'); _sage_const_25 = Integer(25); _sage_const_6 = Integer(6)# Sage 10.10. Keep the named constant through structural operations.
d = log2 - log(_sage_const_2 )
print(_sage_const_1  if log2 != log(_sage_const_2 ) else _sage_const_0 , bool(log(_sage_const_2 ) != log2), bool(d), d.is_zero(), d.is_trivial_zero())
print(d.simplify(), d.simplify_full(), log2.simplify(), (x*log2).simplify())
print(bool(d >= _sage_const_0 ), bool(d <= _sage_const_0 ), bool(d < _sage_const_0 ), bool(d > _sage_const_0 ))
print((log2 != log(_sage_const_2 )).is_zero(), (log2 == log(_sage_const_2 )).is_zero(), (log2 != log(_sage_const_2 )).simplify())
print(bool(_sage_const_2 *log2 <= log(_sage_const_4 )), bool(log(_sage_const_4 ) >= _sage_const_2 *log2))
print((log2**_sage_const_2  - log(_sage_const_2 )**_sage_const_2 ).is_zero(), (_sage_const_2 *log2 - log(_sage_const_4 )).is_zero(), (d + _sage_const_1 ).is_zero())
print((x*log2).diff(x), (x + log2).subs({x: _sage_const_0 }), log2.subs({log(_sage_const_2 ): _sage_const_3 }))

# The same printed I has different coercions in SR and the Gaussian field.
for z in (sqrt(-_sage_const_1 )/_sage_const_5 , SR(I)/_sage_const_5 , -sqrt(-_sage_const_1 )/_sage_const_5 ):
    S = Sequence([_sage_const_1p0 , z])
    print(S.universe(), S[_sage_const_1 ]**_sage_const_2  + _sage_const_1 /_sage_const_25 )
    T = Sequence([z, _sage_const_1p0 ])
    print(T.universe(), T[_sage_const_0 ]**_sage_const_2  + _sage_const_1 /_sage_const_25 )
for z in (I/_sage_const_5 , -I, _sage_const_1  + I, I**_sage_const_2 ):
    print(Sequence([_sage_const_1p0 , z]).universe(), Sequence([z, _sage_const_1p0 ]).universe())

import pickle
for z in (I/_sage_const_5 , sqrt(-_sage_const_1 )/_sage_const_5 ):
    print(Sequence([_sage_const_1p0 , pickle.loads(pickle.dumps(z))]).universe())

# Sums and linear combinations in a kernel, and a sum in the ambient space.
for R in (QQ, GF(_sage_const_5 )):
    K = matrix(R, [[_sage_const_1 , _sage_const_0 , _sage_const_0 ]]).right_kernel()
    B = K.basis()
    print(add(B), parent(add(B)).dimension(), parent(add(B)) == K)
    print([parent(v).dimension() for v in (B[_sage_const_0 ]-B[_sage_const_1 ], -B[_sage_const_1 ], _sage_const_2 *B[_sage_const_0 ], B[_sage_const_0 ]*_sage_const_2  + B[_sage_const_1 ])])
    print(parent(B[_sage_const_0 ] + vector(R, [_sage_const_1 , _sage_const_0 , _sage_const_0 ])).dimension())
    L = matrix(R, [[_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]]).right_kernel()
    print(add(L.basis()), parent(add(list(L.basis()))) == L)

def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

for M in (matrix(GF(_sage_const_5 ), [[_sage_const_1 , _sage_const_2 ]]), matrix(RR, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]])):
    S = Sequence([M, M])
    S.append(M)
    print(S.universe(), S[_sage_const_0 ] is M, parent(S[-_sage_const_1 ]) == S.universe())
    error(lambda: S.append(matrix(M.base_ring(), [[_sage_const_1 ]])))

S = Sequence([vector([_sage_const_1 , _sage_const_2 ]), vector([_sage_const_3 , _sage_const_4 ])])
error(lambda: S.append([_sage_const_3 ]))
error(lambda: S.append([_sage_const_1 /_sage_const_2 , _sage_const_3 ]))
error(lambda: S.__setitem__(_sage_const_0 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]))
S.append([_sage_const_5 , _sage_const_6 ])
print(S, parent(S[-_sage_const_1 ]) == S.universe())

def repeat(S):
    S *= (_sage_const_2 )
    return S

S = Sequence([_sage_const_1 , _sage_const_2 ])
error(lambda: repeat(S))
print(S)

# The conjugate of a Gaussian value stays Gaussian: the sequence lives in
# Sage's 53-bit complex field and the squares cancel exactly.
z = I/_sage_const_5 
S = Sequence([_sage_const_1p0 , z, z.conjugate()])
print(S.universe(), S[_sage_const_1 ]**_sage_const_2  - S[_sage_const_2 ]**_sage_const_2 )