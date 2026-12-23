# Generated from ../test_equality_logs_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0p5 = RealNumber('0.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0p25 = RealNumber('0.25'); _sage_const_4 = Integer(4); _sage_const_2p5 = RealNumber('2.5'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_10 = Integer(10); _sage_const_0p3 = RealNumber('0.3'); _sage_const_3 = Integer(3); _sage_const_0p333333333333333 = RealNumber('0.333333333333333'); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_30 = Integer(30); _sage_const_7 = Integer(7); _sage_const_7p9 = RealNumber('7.9'); _sage_const_6p0 = RealNumber('6.0'); _sage_const_12 = Integer(12); _sage_const_1p0 = RealNumber('1.0'); _sage_const_100 = Integer(100); _sage_const_4p0 = RealNumber('4.0'); _sage_const_1000000 = Integer(1000000); _sage_const_1000000p0 = RealNumber('1000000.0'); _sage_const_999999 = Integer(999999)# Zero tests, comparisons, substitution, modular powers and module bases as Sage 10.10's.
def refused(f, *args, **kwds):
    try:
        return f(*args, **kwds)
    except (TypeError, ValueError, ArithmeticError) as e:
        return "%s: %s" % (type(e).__name__, e)

var('x y z n')
# a floating-point exponent is the exact number it is (#17405)
print(bool(x**_sage_const_0p5  == sqrt(x)), bool(x**_sage_const_0p5  != sqrt(x)), bool(x**_sage_const_2p0  == x**_sage_const_2 ), bool(x**_sage_const_2p0  + _sage_const_1  == x**_sage_const_2  + _sage_const_1 ), bool(x**_sage_const_0p25  == x**(_sage_const_1 /_sage_const_4 )))
print(bool(x**_sage_const_0p5 *y == y*sqrt(x)), bool(x**_sage_const_2p5  == x**_sage_const_2 *sqrt(x)), bool(_sage_const_2 **(_sage_const_0p5 *x) == _sage_const_2 **(x/_sage_const_2 )), (x**_sage_const_0p5  - sqrt(x)).is_zero())
print(bool(x**_sage_const_0p1  == x**(_sage_const_1 /_sage_const_10 )), bool(x**_sage_const_0p3  == x**(_sage_const_3 /_sage_const_10 )), bool(x**(_sage_const_1 /_sage_const_3 ) == x**_sage_const_0p333333333333333 ), bool(x**_sage_const_0p5  == sqrt(y)))
print(bool(x**_sage_const_0p5  <= sqrt(x)), bool(x**_sage_const_0p5  < sqrt(x)))
# two relations (#17401)
print(bool((x == _sage_const_3 ) == (SR(_sage_const_3 ) == x)), bool((x == _sage_const_3 ) != (SR(_sage_const_3 ) == x)), bool((x < _sage_const_3 ) == (SR(_sage_const_3 ) > x)), bool((x != _sage_const_3 ) == (SR(_sage_const_3 ) != x)))
print(bool((x == _sage_const_3 ) == (x == _sage_const_4 )), bool((x < _sage_const_3 ) == (x > _sage_const_3 )), bool((x < _sage_const_3 ) == (x <= _sage_const_3 )), bool((x < _sage_const_3 ) == (SR(_sage_const_3 ) < x)), bool((_sage_const_2 *x == _sage_const_6 ) == (x == _sage_const_3 )))
print((x == _sage_const_3 ) == (x == _sage_const_3 ), (x == _sage_const_3 ) in [SR(_sage_const_3 ) == x], [SR(_sage_const_3 ) == x].index(x == _sage_const_3 ), len({x == _sage_const_3 , SR(_sage_const_3 ) == x}), bool((x == y) == (y == x)))
# logarithms: orders, products, quotients, multiples (#16965 to #16969, #17137, #17138)
u = log(_sage_const_8 )/log(_sage_const_2 )
print(bool(u <= _sage_const_3 ), bool(u >= _sage_const_3 ), bool(u == _sage_const_3 ), bool(u < _sage_const_3 ), bool(u > _sage_const_3 ), bool(log(_sage_const_8 ) <= log(_sage_const_9 )))
print((log(_sage_const_2 )*log(_sage_const_4 ) - _sage_const_2 *log(_sage_const_2 )**_sage_const_2 ).is_zero(), (log(_sage_const_2 )/log(_sage_const_4 ) + log(_sage_const_3 )/log(_sage_const_9 ) - _sage_const_1 ).is_zero())
print((log(_sage_const_2 **sqrt(_sage_const_2 )) - sqrt(_sage_const_2 )*log(_sage_const_2 )).is_zero(), (x*(log(_sage_const_6 ) - log(_sage_const_2 ) - log(_sage_const_3 ))).is_zero())
a = log(_sage_const_8 )/log(_sage_const_2 )*log(_sage_const_5 ); b = _sage_const_3 *log(_sage_const_5 )
print(bool(a == b), (a - b).is_zero(), bool(a - b == _sage_const_0 ), bool(log(_sage_const_8 )/log(_sage_const_2 )*log(_sage_const_8 ) == _sage_const_3 *log(_sage_const_8 )))
print((log(-_sage_const_2 )*log(_sage_const_3 ) - log(_sage_const_2 )*log(_sage_const_3 ) - I*pi*log(_sage_const_3 )).is_zero(), (log(-_sage_const_2 )*log(_sage_const_3 ) - log(_sage_const_2 )*log(_sage_const_3 ) + I*pi*log(_sage_const_3 )).is_zero())
print((log(-_sage_const_4 )*log(_sage_const_3 ) - _sage_const_2 *log(-_sage_const_2 )*log(_sage_const_3 )).is_zero(), (log(_sage_const_2 )*log(_sage_const_3 ) - log(_sage_const_6 )).is_zero(), (log(_sage_const_2 )*log(_sage_const_4 ) - _sage_const_2 *log(_sage_const_2 )**_sage_const_2  + _sage_const_1 /_sage_const_10 **_sage_const_30 ).is_zero())
print((log(x)*log(_sage_const_4 ) - _sage_const_2 *log(x)*log(_sage_const_2 )).is_zero(), (log(x**_sage_const_2 )*log(_sage_const_4 ) - _sage_const_4 *log(x)*log(_sage_const_2 )).is_zero(), (log(_sage_const_1 /_sage_const_2 )*log(_sage_const_3 ) + log(_sage_const_2 )*log(_sage_const_3 )).is_zero())
# substitution: a symbolic power's reciprocal, and one expression with two values (#17473, #17474)
print((_sage_const_1 /x**y).subs({x**y: _sage_const_5 }), (_sage_const_1 /_sage_const_2 **n).subs({_sage_const_2 **n: x}), (_sage_const_2 /x**y + x**y).subs({x**y: _sage_const_5 }), (_sage_const_1 /x**(y + _sage_const_1 )).subs({x**(y + _sage_const_1 ): _sage_const_5 }), (_sage_const_1 /x**y).subs({x**y: z}))
print((x**y).subs({x**-y: _sage_const_5 }), (_sage_const_1 /exp(x)).subs({exp(x): _sage_const_5 }), (x**(_sage_const_2 *y)).subs({x**y: _sage_const_5 }))
print(refused((x**_sage_const_2 ).subs, [x**_sage_const_2  == _sage_const_0 , x**_sage_const_2  == _sage_const_4 ]))
print(refused((x**_sage_const_2  + x).subs, solve(x**_sage_const_2  == _sage_const_4 , x)))
print(refused((x + y).subs, {x: _sage_const_1 }, x=_sage_const_2 ))
print((x + y).subs([x == _sage_const_1 , y == _sage_const_2 ]))
# only explicit solutions (#17451)
print((solve(sin(x) == cos(x), x, algorithm='maxima', explicit_solutions=True), solve(x**_sage_const_5  - x + _sage_const_1  == _sage_const_0 , x, explicit_solutions=True)))
print((solve((x**_sage_const_5  - x + _sage_const_1 )*(x - _sage_const_1 )**_sage_const_2  == _sage_const_0 , x, explicit_solutions=True, multiplicities=True), solve(x**_sage_const_2  == _sage_const_4 , x, explicit_solutions=True)))
print((solve(x**_sage_const_5  - x + _sage_const_1  == _sage_const_0 , x, explicit_solutions=True, solution_dict=True), solve([x + y == _sage_const_3 , x - y == _sage_const_1 ], x, y, explicit_solutions=True)))
# powers modulo a polynomial (#17936)
P = GF(_sage_const_7 )['w']; (w,) = P._first_ngens(1)
print(power_mod(w + _sage_const_1 , -_sage_const_1 , w**_sage_const_2  + _sage_const_1 ), power_mod(w + _sage_const_1 , -_sage_const_2 , w**_sage_const_2  + _sage_const_1 ), power_mod(w + _sage_const_1 , _sage_const_5 , w**_sage_const_2  + _sage_const_1 ), power_mod(w + _sage_const_1 , _sage_const_0 , P(_sage_const_1 )))
print(refused(power_mod, w + _sage_const_1 , -_sage_const_1 , w + _sage_const_1 ))
Q = QQ['q']; (q,) = Q._first_ngens(1)
print(power_mod(q + _sage_const_1 , -_sage_const_1 , q**_sage_const_2  + _sage_const_1 ), power_mod(q + _sage_const_1 , _sage_const_3 , q**_sage_const_2  + _sage_const_1 ), power_mod(_sage_const_2 , -_sage_const_1 , q**_sage_const_2  + _sage_const_1 ), refused(power_mod, q + _sage_const_1 , -_sage_const_1 , _sage_const_0 ))
T = ZZ['t']; (t,) = T._first_ngens(1)
print(power_mod(t, -_sage_const_1 , t**_sage_const_2  + _sage_const_1 ), power_mod(t, -_sage_const_3 , t**_sage_const_2  + _sage_const_1 ), refused(power_mod, t + _sage_const_1 , -_sage_const_1 , t**_sage_const_2  + _sage_const_1 ))
print(power_mod(_sage_const_3 , -_sage_const_1 , _sage_const_7 ), power_mod(_sage_const_3 , _sage_const_2 , -_sage_const_7 ), power_mod(_sage_const_1 /_sage_const_2 , _sage_const_2 , _sage_const_7 ), refused(power_mod, _sage_const_3 , -_sage_const_1 , _sage_const_6 ), refused(power_mod, _sage_const_3 , _sage_const_1 /_sage_const_2 , _sage_const_7 ))
# sigma of an integer only (#17909)
for v in (_sage_const_2p5 , _sage_const_1 /_sage_const_2 , _sage_const_7p9 , _sage_const_6p0 , _sage_const_12 /_sage_const_2 ):
    print(refused(sigma, v))
print(refused(sigma, _sage_const_6 , _sage_const_1 /_sage_const_2 ), sigma(_sage_const_6 , _sage_const_1p0 ))
# eigenspaces with their multiplicities (#17388)
M = matrix(GF(_sage_const_5 ), [[_sage_const_2 , _sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_3 ]])
print(M.eigenspaces_right(algebraic_multiplicity=True))
print(M.eigenspaces_left(algebraic_multiplicity=True))
print(len(M.eigenspaces_right()[_sage_const_0 ]), refused(M.eigenspaces_right, format='foo'))
# the bases of subspaces of QQ^n are over QQ (#17366), and the zero space's coordinates (#17367)
v = zero_matrix(QQ, _sage_const_2 ).right_kernel().basis()[_sage_const_0 ]
print(v.base_ring(), v[_sage_const_0 ]//_sage_const_3 , matrix(QQ, [[_sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]).row_space().basis()[_sage_const_0 ].base_ring(), matrix(QQ, [[_sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_3 ]]).eigenvectors_right()[_sage_const_0 ][_sage_const_1 ][_sage_const_0 ].base_ring())
print(matrix(ZZ, [[_sage_const_1 , _sage_const_2 ]]).right_kernel().basis()[_sage_const_0 ].base_ring())
Z = identity_matrix(QQ, _sage_const_2 ).right_kernel()
print(refused(Z.coordinate_vector, vector(QQ, [_sage_const_1 , _sage_const_0 ])), Z.coordinate_vector([_sage_const_0 , _sage_const_0 ]))
# bases are pickled (#17415, #17384)
import pickle
for B in (matrix(GF(_sage_const_7 ), _sage_const_1 , _sage_const_3 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]).right_kernel().basis(), (QQ**_sage_const_2 ).basis()):
    C = pickle.loads(pickle.dumps(B))
    print(len(C), C == B, C[_sage_const_0 ].base_ring(), refused(C.append, _sage_const_1 ))
# x^2 - 2 and t^2 - 2 define two fields (#17978)
X = polygen(QQ, 'x'); S = polygen(QQ, 't')
K = NumberField(X**_sage_const_2  - _sage_const_2 , 'a'); L = NumberField(S**_sage_const_2  - _sage_const_2 , 'a')
print(K is L, K == L, K is NumberField(X**_sage_const_2  - _sage_const_2 , 'a'), K.gen() == L.gen(), K.has_coerce_map_from(L)); print(L, L.defining_polynomial())
# a real number and a complex one with no imaginary part (#17214)
r = RealField(_sage_const_100 )(_sage_const_3 )
print(r == CC(_sage_const_3 ), CC(_sage_const_3 ) == r, r == complex(_sage_const_3 ), complex(_sage_const_3 ) == r, r == CC(_sage_const_3 , _sage_const_1 ), r != CC(_sage_const_3 ), {r: _sage_const_1 }.get(CC(_sage_const_3 )), {CC(_sage_const_3 ): _sage_const_1 }.get(r), len({r, CC(_sage_const_3 )}))
print(QQ['x']({_sage_const_3 : _sage_const_1 /_sage_const_2 , _sage_const_0 : _sage_const_2 }), QQ['x']({_sage_const_10 **_sage_const_5 : _sage_const_1 }).degree())
# exponentials: the period, and one key for equal values
print(bool(exp(I*pi/_sage_const_7  + _sage_const_2 *I*pi) == exp(I*pi/_sage_const_7 )), {exp(log(_sage_const_8 )/log(_sage_const_2 ) - _sage_const_3 ): _sage_const_7 }.get(_sage_const_1 ))
# equal expressions are one key, and compare alike in relations
print({x**_sage_const_2p0 : _sage_const_7 }.get(x**_sage_const_2 ), {x + _sage_const_1p0 : _sage_const_7 }.get(x + _sage_const_1 ), hash(x**_sage_const_2p0 ) == hash(x**_sage_const_2 ), {log(_sage_const_8 )/log(_sage_const_2 )*x: _sage_const_7 }.get(_sage_const_3 *x))
a = log(_sage_const_2 )*log(_sage_const_4 ); b = _sage_const_2 *log(_sage_const_2 )**_sage_const_2 
print(bool(a == b), bool(a <= b), bool(a >= b), bool(a < b), bool(a > b), {a: _sage_const_7 }.get(b))
print((x**_sage_const_2p0  == y) == (x**_sage_const_2  == y), (x == CC(_sage_const_0 , _sage_const_1 )) == (x == I), (x == _sage_const_2p0 *I) == (x == _sage_const_2 *I), (x == log(_sage_const_8 )/log(_sage_const_2 )) == (x == _sage_const_3 ), (x == sqrt(_sage_const_4p0 )) == (x == _sage_const_2 ))
print((x*(x + _sage_const_1 ) == _sage_const_0 ) == (x**_sage_const_2  + x == _sage_const_0 ), (x == CC(_sage_const_1 , _sage_const_1 )) == (x == _sage_const_1  + I), (x**_sage_const_2p0  == y) == (x**_sage_const_3  == y), len({x**_sage_const_2p0  == y, x**_sage_const_2  == y, y == x**_sage_const_2 }))
# large exponents are compared without being expanded or evaluated
print(bool(_sage_const_1p0 *x**_sage_const_1000000  == y), (x**_sage_const_1000000 *log(_sage_const_2 ) - log(_sage_const_3 )).is_zero(), bool(x**_sage_const_1000000p0  == y), bool(x**(_sage_const_10 **_sage_const_9 )*log(_sage_const_2 ) == x*log(_sage_const_3 )))
print(bool(_sage_const_1p0 *x**_sage_const_1000000  + x**_sage_const_999999 *y == z), bool(_sage_const_2p0 **(_sage_const_10 **_sage_const_9 *x) == y), {x**_sage_const_1000000p0  == y: _sage_const_7 }.get(x**_sage_const_1000000  == y))
# reciprocals of symbolic powers, and one key written in two ways
print((_sage_const_1 /x**(_sage_const_1  - y)).subs({x**(_sage_const_1  - y): _sage_const_5 }), (_sage_const_1 /x**y).subs({x**y: log(_sage_const_2 )}), (_sage_const_1 /x**(-y)).subs({x**(-y): _sage_const_5 }), (_sage_const_1 /x**pi).subs({x**pi: _sage_const_5 }), (_sage_const_1 /_sage_const_2 **(_sage_const_1  - y)).subs({_sage_const_2 **(_sage_const_1  - y): _sage_const_5 }))
print(refused((_sage_const_1 /x**y).subs, {x**y: _sage_const_0 }), (x**_sage_const_2p0  + x).subs({x**_sage_const_2 : _sage_const_3 }))
try:
    print((x**_sage_const_2  + x).subs([x**_sage_const_2p0  == _sage_const_3 , x**_sage_const_2  == _sage_const_4 ]))
except ValueError as err:
    print(type(err).__name__)
# powers modulo a polynomial: the ring both are over, or none
v = polygen(GF(_sage_const_5 ), 't'); r = polygen(GF(_sage_const_7 ), 't'); u = polygen(QQ, 't')
for A, k, N in ((v + _sage_const_4 , _sage_const_2 , t**_sage_const_2  + _sage_const_1 ), (u + _sage_const_1 , -_sage_const_1 , t**_sage_const_2  + _sage_const_1 ), (u/_sage_const_2 , _sage_const_2 , t**_sage_const_2  + _sage_const_1 ), (t + _sage_const_1 , _sage_const_2 , u**_sage_const_2  + _sage_const_1 ), (w + _sage_const_1 , _sage_const_0 , _sage_const_2 ), (w + _sage_const_1 , _sage_const_0 , P(_sage_const_2 ))):
    B = power_mod(A, k, N); print(B, B.parent())
for A, N in ((w + _sage_const_1 , t**_sage_const_2  + _sage_const_1 ), (v + _sage_const_4 , r**_sage_const_2  + _sage_const_1 )):
    try:
        print(power_mod(A, _sage_const_2 , N))
    except TypeError as err:
        print(type(err).__name__)
for A, k, N in ((_sage_const_1 /_sage_const_2 , -_sage_const_1 , -_sage_const_7 ), (_sage_const_1 /_sage_const_2 , _sage_const_0 , -_sage_const_7 ), (_sage_const_1 /_sage_const_2 , _sage_const_2 , _sage_const_7 ), (_sage_const_1 /_sage_const_2 , _sage_const_2 , -_sage_const_7 ), (_sage_const_4 /_sage_const_2 , _sage_const_2 , _sage_const_7 ), (_sage_const_2 , -_sage_const_1 , -_sage_const_7 ), (_sage_const_2 , _sage_const_0 , -_sage_const_7 ), (_sage_const_3 , _sage_const_2 , -_sage_const_7 ), (_sage_const_4 , _sage_const_0 , _sage_const_1 )):
    B = power_mod(A, k, N); print(B, B.parent())
# the basis of a kernel is in the kernel, and the zero space reads what QQ reads
V = matrix(QQ, _sage_const_1 , _sage_const_2 , [_sage_const_1 , _sage_const_0 ]).right_kernel(); B = V.basis()[_sage_const_0 ]
print(B.parent().dimension(), B.parent() == V, (B + B).parent() == V, (B/_sage_const_2 ).parent() == V, hash(B.parent()) == hash(V))
print(Z.coordinate_vector(['0', '0']), refused(Z.coordinate_vector, vector(QQ, [_sage_const_0 , _sage_const_1 ])), V.coordinate_vector(['0', '1']))
# a symbolic expression in Q[x][y]: a variable that the ring doesn't have is refused, whatever the shape of the expression
def value(f):
    try:
        return f()
    except TypeError:
        return "TypeError"
for R in (QQ['x']['y'], ZZ['x']['y'], QQ['x','y']['z']):
    print([value(lambda: R(e)) for e in (x*z + y, z, x*z, _sage_const_2 *z**_sage_const_3  - x, y + z + _sage_const_1 , n, x*n + y, x*y + _sage_const_2 , x**_sage_const_2 *y**_sage_const_3  - _sage_const_5 *x, (x + y)**_sage_const_2 , (x + z)*(y + _sage_const_1 ), x - x + _sage_const_3 )])
print([value(lambda: QQ['x']['y'](e)) for e in (x*y/_sage_const_3  + _sage_const_1 /_sage_const_2 , z - z, x*z - z*x + y, sin(z), sin(x), x**z, sqrt(_sage_const_2 )*x)])