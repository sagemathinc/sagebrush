# Generated from ../test_matrix_numpy_numbers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_2p5 = RealNumber('2.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2j = ComplexNumber(0, '2'); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_70 = Integer(70); _sage_const_11 = Integer(11); _sage_const_4 = Integer(4); _sage_const_3p5 = RealNumber('3.5'); _sage_const_6 = Integer(6); _sage_const_200 = Integer(200); _sage_const_5p5 = RealNumber('5.5'); _sage_const_100 = Integer(100); _sage_const_1p25 = RealNumber('1.25'); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10); _sage_const_0p5 = RealNumber('0.5'); _sage_const_20 = Integer(20); _sage_const_1p5 = RealNumber('1.5'); _sage_const_15 = Integer(15); _sage_const_3p7 = RealNumber('3.7'); _sage_const_0p3 = RealNumber('0.3'); _sage_const_0p6 = RealNumber('0.6'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p7 = RealNumber('0.7'); _sage_const_0p0 = RealNumber('0.0')# Matrices and vectors beside NumPy's numbers: remainders, comparisons, zeros, strings and arrays without entries.
import operator, warnings
import numpy as np
warnings.filterwarnings("ignore")

def show(r):
    if isinstance(r, np.ndarray):
        return "array %s %s" % (r.dtype, [str(e) for e in r.reshape(-_sage_const_1 ).tolist()])
    if hasattr(r, "base_ring"):
        return "%s over %s" % (r.list(), r.base_ring())
    return str(r)

def ask(f, *args):
    try:
        return show(f(*args))
    except Exception as e:
        return type(e).__name__

numbers = [("3", _sage_const_3 ), ("1", _sage_const_1 ), ("0", _sage_const_0 ), ("True", True), ("int64 2", np.int64(_sage_const_2 )), ("int64 -3", np.int64(-_sage_const_3 )), ("int64 0", np.int64(_sage_const_0 )),
           ("float64 2", np.float64(_sage_const_2 )), ("float64 2.5", np.float64(_sage_const_2p5 )), ("float64 0", np.float64(_sage_const_0 )), ("inf", np.float64("inf")),
           ("float32 2", np.float32(_sage_const_2 )), ("array 3", np.array(_sage_const_3 )), ("array 2.0", np.array(_sage_const_2p0 )), ("array 0", np.array(_sage_const_0 )),
           ("array [1, 2]", np.array([_sage_const_1 , _sage_const_2 ])), ("array [3]", np.array([_sage_const_3 ])), ("list", [_sage_const_1 , _sage_const_2 ]), ("complex", np.complex128(_sage_const_2j ))]
for R, xs in [(ZZ, [_sage_const_5 , -_sage_const_7 ]), (ZZ, [_sage_const_2 **_sage_const_70  + _sage_const_1 , _sage_const_3 ]), (QQ, [_sage_const_3 , _sage_const_5 ]), (QQ, [-_sage_const_7 /_sage_const_3 , _sage_const_11 /_sage_const_4 ]), (RDF, [_sage_const_2p5 , -_sage_const_3p5 ]), (CDF, [_sage_const_3 , _sage_const_5 ]), (GF(_sage_const_7 ), [_sage_const_3 , _sage_const_5 ]),
              (Zmod(_sage_const_6 ), [_sage_const_3 , _sage_const_5 ]), (GF(_sage_const_4 , "a"), [_sage_const_1 , _sage_const_0 ]), (SR, [_sage_const_3 , _sage_const_5 ])]:
    print(R, xs)
    for name, x in numbers:
        if name == "float32 2" and R in (GF(_sage_const_7 ), Zmod(_sage_const_6 )):
            continue  # (Sage's answer depends on what the session did before)
        print("  % " + name, "|", ask(operator.mod, vector(R, xs), x), "|", ask(operator.mod, matrix(R, [xs]), x))
print("RR")
for name, x in numbers:
    if name != "float32 2":
        print("  % " + name, "|", ask(operator.mod, matrix(RR, [[_sage_const_3 , _sage_const_5 ]]), x))
for x in (np.bool_(True), np.bool_(False)):
    print(vector([_sage_const_1 , _sage_const_2 ]) % x, matrix([[_sage_const_1 , _sage_const_2 ]]) % x, vector([_sage_const_2 **_sage_const_70 , _sage_const_3 ]) % np.bool_(True), vector(RDF, [_sage_const_1 , _sage_const_2 ]) % x, ask(operator.mod, vector(QQ, [_sage_const_1 , _sage_const_2 ]), x))
print(ask(operator.mod, vector(GF(_sage_const_2 ), [_sage_const_1 , _sage_const_0 ]), _sage_const_1 ), matrix(GF(_sage_const_2 ), [[_sage_const_1 , _sage_const_0 ]]) % _sage_const_1 , vector(GF(_sage_const_7 ), [_sage_const_3 , _sage_const_5 ]) % np.int64(_sage_const_7 ))
v = vector([_sage_const_5 , _sage_const_7 ]); w = v
w = operator.imod(w, _sage_const_3 )
print(v, w, vector(CDF, []) % _sage_const_0 , matrix(CDF, _sage_const_0 , _sage_const_2 ) % [_sage_const_1 , _sage_const_2 ])

print("equality")
for A in (zero_matrix(GF(_sage_const_5 ), _sage_const_2 ), matrix(GF(_sage_const_5 ), [[_sage_const_1 ]]), identity_matrix(Zmod(_sage_const_6 ), _sage_const_2 ), matrix(GF(_sage_const_7 ), [[_sage_const_3 , _sage_const_5 ]]), vector(GF(_sage_const_7 ), [_sage_const_0 , _sage_const_0 ]), identity_matrix(_sage_const_2 )):
    for x in (np.float64(_sage_const_0 ), np.float64(_sage_const_1 ), np.complex128(_sage_const_0 ), np.int64(_sage_const_1 ), np.int64(_sage_const_0 ), float(_sage_const_0 )):
        print(show(A == x), show(A != x))

print("zeros")
f, c = np.float64(_sage_const_0 ), np.complex128(_sage_const_0 )
print(vector([_sage_const_1 , _sage_const_2 ]) / f, vector(QQ, [_sage_const_1 /_sage_const_2 , -_sage_const_5 ]) / f, vector([_sage_const_0 , _sage_const_0 ]) / f, vector([_sage_const_1 , _sage_const_2 ]) / c, vector(CDF, [_sage_const_1 , _sage_const_2 ]) / c, matrix(RR, [[_sage_const_1 , _sage_const_2 ]]) / c)
print(vector(RDF, [_sage_const_1 , _sage_const_2 ]) < f, vector(RDF, [_sage_const_1 , _sage_const_2 ]) >= np.int64(_sage_const_0 ), vector(GF(_sage_const_7 ), [_sage_const_1 , _sage_const_2 ]) < np.int64(_sage_const_0 ))

print("arrays without dimensions")
for A in (matrix(RDF, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]), matrix(CDF, [[_sage_const_3 , _sage_const_5 ]]), matrix([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]])):
    for x in (np.array(_sage_const_3 ), np.array(_sage_const_2p0 )):
        print(show(A + x), show(A - x), show(A * x), show(A / x))

print("floors and orders")
for A in (matrix(GF(_sage_const_4 , "a"), [[_sage_const_1 , _sage_const_1 ]]), vector(SR, [_sage_const_3 , _sage_const_5 ])):
    print(ask(operator.floordiv, A, np.int64(_sage_const_3 )), ask(operator.floordiv, np.float64(_sage_const_3 ), A), ask(operator.floordiv, A, np.array(_sage_const_3 )))
print(show(matrix([[_sage_const_5 , _sage_const_7 ]]) // np.int64(_sage_const_2 )))

print("NumPy's arrays")
for A in (vector([_sage_const_1 , _sage_const_2 ]), matrix([[_sage_const_1 , -_sage_const_200 ]]), vector(RDF, [_sage_const_3 , _sage_const_5p5 ]), matrix(RR, [[_sage_const_3 , _sage_const_5p5 ]]), vector(GF(_sage_const_7 ), [_sage_const_3 , _sage_const_5 ]), matrix([[_sage_const_2 **_sage_const_70 , _sage_const_1 ]])):
    a = A.numpy(dtype=str)
    a.flat[_sage_const_0 ] = "123"
    print(a.dtype, a.tolist())
print(ask(lambda: vector(CDF, [_sage_const_1 , _sage_const_2 ]).numpy(dtype=str)), ask(lambda: matrix(QQ, [[_sage_const_1 /_sage_const_2 , _sage_const_2 ]]).numpy(dtype=str)))
for R in (ZZ, QQ, RDF, CDF, GF(_sage_const_7 )):
    print(vector(R, []).numpy().dtype, matrix(R, _sage_const_0 , _sage_const_2 ).numpy().dtype, vector(R, []).numpy(None).dtype, np.array(vector(R, [])).dtype, vector(R, [_sage_const_1 , _sage_const_2 ]).numpy(None).dtype)

print("floors by a float")
R = RealField(_sage_const_100 )
for A in (vector(R, [_sage_const_3 , _sage_const_5 ]), vector(R, [-_sage_const_1p25 , _sage_const_7 ]), matrix(R, [[_sage_const_3 , _sage_const_5 ], [_sage_const_7 , _sage_const_9 ]]), matrix(ZZ, _sage_const_1 , _sage_const_2 , [_sage_const_2 **_sage_const_70  + _sage_const_1 , -_sage_const_5 ]), vector([_sage_const_2 **_sage_const_70 , _sage_const_3 ]), vector(R, [_sage_const_1 /_sage_const_3 , -_sage_const_1 /_sage_const_3 , _sage_const_3 /_sage_const_10 ])):
    for k in (np.float64(_sage_const_2 ), np.float32(-_sage_const_0p5 )):
        print(ask(operator.floordiv, A, k), ask(operator.floordiv, k, A), ask(operator.mod, k, A))
A = vector(NumberField(polygen(QQ)**_sage_const_3  - _sage_const_2 , "d"), [_sage_const_3 , _sage_const_5 ])
print(ask(operator.floordiv, A, np.float64(_sage_const_2 )), ask(operator.floordiv, np.float64(_sage_const_2 ), A))

print("remainders of a real vector by a float")
for R in (RR, RealField(_sage_const_100 ), RealField(_sage_const_20 ), RDF):
    for x in (np.float64(_sage_const_2 ), np.float64(-_sage_const_1p5 ), np.float32(_sage_const_0p5 ), np.float64(_sage_const_0 ), np.float64("inf"), np.bool_(True), np.array(_sage_const_2p0 ), np.array(_sage_const_3 )):
        v = vector(R, [_sage_const_5 /_sage_const_2 , -_sage_const_15 /_sage_const_4 , _sage_const_4 ]) % x
        print(v.base_ring() == R, [float(e) for e in v])
print([float(e) for e in vector(RR, [_sage_const_2p5 , -_sage_const_3p7 , _sage_const_4 ]) % np.float64(_sage_const_2 )], vector(RR, []) % np.float64(_sage_const_2 ))
print([float(e) for e in vector(RR, [_sage_const_0p3 , _sage_const_0p6 ]) % np.float32(_sage_const_0p3 )], [float(e) for e in vector(R, [_sage_const_0p1 , -_sage_const_2 ]) % np.float32(-_sage_const_0p7 )])
print(ask(operator.mod, vector(RealField(_sage_const_100 ), [_sage_const_1 ]), np.array(_sage_const_0p0 )))
for A in (vector(NumberField(polygen(QQ)**_sage_const_3  - _sage_const_2 , "d"), [_sage_const_3 , _sage_const_5 ]), matrix(QuadraticField(_sage_const_2 , "a"), [[_sage_const_1 /_sage_const_2 , _sage_const_3 ]])):
    print(A // np.bool_(True), np.bool_(True) // A, A // np.array(_sage_const_2 ), A // np.array([_sage_const_2 , _sage_const_3 ]))

print("integers past int64 as strings")
print([[np.array(v, dtype=d).tolist(), np.array(v).astype(d).dtype.str] for v in (matrix([[_sage_const_2 **_sage_const_70 , _sage_const_1 ]]), vector([_sage_const_2 **_sage_const_70 , _sage_const_1 ])) for d in (str, "U5")])