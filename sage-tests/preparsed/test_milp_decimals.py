# Generated from ../test_milp_decimals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_1000p01 = RealNumber('1000.01'); _sage_const_500 = Integer(500); _sage_const_1000 = Integer(1000); _sage_const_1p000009 = RealNumber('1.000009'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_1000p006 = RealNumber('1000.006'); _sage_const_2000p01 = RealNumber('2000.01'); _sage_const_1500 = Integer(1500); _sage_const_3500 = Integer(3500); _sage_const_750 = Integer(750); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_2 = Integer(2); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p2 = RealNumber('0.2'); _sage_const_0p3 = RealNumber('0.3'); _sage_const_19p99 = RealNumber('19.99'); _sage_const_5p01 = RealNumber('5.01'); _sage_const_25 = Integer(25); _sage_const_0p7 = RealNumber('0.7'); _sage_const_0p8 = RealNumber('0.8'); _sage_const_1100000000p1 = RealNumber('1100000000.1'); _sage_const_2200000000p2 = RealNumber('2200000000.2'); _sage_const_3300000000p3 = RealNumber('3300000000.3'); _sage_const_5 = Integer(5); _sage_const_0p6 = RealNumber('0.6'); _sage_const_0p9 = RealNumber('0.9'); _sage_const_0p4 = RealNumber('0.4'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_0p = RealNumber('0.'); _sage_const_100000 = Integer(100000); _sage_const_0p008 = RealNumber('0.008'); _sage_const_1en6 = RealNumber('1e-6'); _sage_const_2p000004 = RealNumber('2.000004'); _sage_const_1000000 = Integer(1000000); _sage_const_1en5 = RealNumber('1e-5'); _sage_const_4p00001 = RealNumber('4.00001'); _sage_const_0p003 = RealNumber('0.003'); _sage_const_3en6 = RealNumber('3e-6'); _sage_const_6p000018 = RealNumber('6.000018'); _sage_const_6 = Integer(6)# Rounding and scalar versus vector coercion, pinned with Sage 10.10.
P = MixedIntegerLinearProgram

def attempt(action):
    try:
        action()
    except Exception as e:
        print(type(e).__name__, str(e))

# A small error in a column can still exceed the row budget.
def budget(cost, weight, limit, lower):
    p = P(solver='GLPK')
    v = p.new_variable(binary=True)
    x, y = v[_sage_const_0 ], v[_sage_const_1 ]
    p.set_objective(_sage_const_3 *x + y)
    row = cost*x + weight*y
    if lower:
        p.add_constraint(-row, min=-limit)
    else:
        p.add_constraint(row <= limit)
    print(p.solve(), p.get_values(v))

for lower in (False, True):
    attempt(lambda: budget(_sage_const_1000p01 , _sage_const_500 , _sage_const_1000 , lower))
    attempt(lambda: budget(_sage_const_1p000009 , _sage_const_0p5 , _sage_const_1 , lower))
    attempt(lambda: budget(_sage_const_1000 , _sage_const_500 , _sage_const_1000 , lower))

# Decimal budgets with and without room for both. (Where GLPK overspends,
# the answer is not Sage's: design/sage-deviations.md.)
for row in ((_sage_const_1000p006 , _sage_const_500 , _sage_const_1000 ), (_sage_const_2000p01 , _sage_const_1500 , _sage_const_3500 ), (_sage_const_1000p01 , _sage_const_750 , _sage_const_1000 ), (_sage_const_10 **_sage_const_9  + _sage_const_1 , _sage_const_10 **_sage_const_9 , _sage_const_2 *_sage_const_10 **_sage_const_9 ),
            (_sage_const_0p1 , _sage_const_0p2 , _sage_const_0p3 ), (_sage_const_19p99 , _sage_const_5p01 , _sage_const_25 ), (_sage_const_0p7 , _sage_const_0p1 , _sage_const_0p8 ), (_sage_const_1100000000p1 , _sage_const_2200000000p2 , _sage_const_3300000000p3 )):
    for lower in (False, True):
        attempt(lambda: budget(*row, lower))

def integer_model():
    p = P(solver='PPL')
    i = p.new_variable(integer=True, nonnegative=True)[_sage_const_0 ]
    p.set_objective(i)
    return p, i

a = vector([QQ(_sage_const_1 )/_sage_const_10 , QQ(_sage_const_1 )/_sage_const_5 ])
b = vector([_sage_const_0p3 , _sage_const_0p6 ])

def bounded(add):
    p, i = integer_model()
    add(p, i)
    print(p.constraints())
    print(p.solve(), p.get_values(i))

attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a <= b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a, max=b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a, min=b, max=b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(_sage_const_0p1 *i <= _sage_const_0p3 )))
attempt(lambda: bounded(lambda p, i: p.add_constraint(_sage_const_0p1 *i + _sage_const_0p2 *i == _sage_const_0p9 )))
attempt(lambda: bounded(lambda p, i: p.add_constraint(_sage_const_0p1 *i + _sage_const_0p1 , max=_sage_const_0p4 )))
attempt(lambda: bounded(lambda p, i: p.add_constraint({_sage_const_0 : _sage_const_0p1 }, max=_sage_const_0p3 )))

def objectives():
    p = P(solver='PPL')
    x = p.new_variable(binary=True)[_sage_const_0 ]
    p.set_objective(_sage_const_0p1 *x)
    opt = p.solve()
    print(opt, _sage_const_10 *opt == _sage_const_1 )
    p.set_objective(_sage_const_0p1 *x + _sage_const_0p2 *x + _sage_const_0p1 )
    print(p.solve(), p.get_objective_value())
    p.set_objective(x/_sage_const_0p1 )
    print(p.solve())
    q = P(solver='PPL')
    y = q[_sage_const_0 ]
    q.set_max(y, _sage_const_0p3 )
    q.set_objective(_sage_const_0p1 *y)
    print(q.solve(), q.get_values(y))

attempt(objectives)

# Decimal vectors are valid bounds, but cannot be extended to QQ as factors.
p, i = integer_model()
attempt(lambda: print(i*vector([_sage_const_0p1 , _sage_const_0p2 ])))
attempt(lambda: print(vector([_sage_const_0p1 , _sage_const_0p2 ])*i))
attempt(lambda: print(i*vector([_sage_const_1p0 ])))
attempt(lambda: print(i*a <= b))
attempt(lambda: print(b == i*a))

def check_factor(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__)

check_factor(lambda: i*a + b)
check_factor(lambda: i*a - b)
check_factor(lambda: i*a * _sage_const_0p1 )

# An invalid vector cost is detected at solve time. Zeros are omitted.
def cost(v):
    p.set_objective(v)
    print("set", v.base_ring())
    print(p.solve())

p.set_max(i, _sage_const_1 )
attempt(lambda: cost(vector([_sage_const_0p1 ])))
attempt(lambda: cost(vector(RDF, [_sage_const_0p1 ])))
attempt(lambda: cost(vector([_sage_const_0p0 ])))
attempt(lambda: cost(vector([_sage_const_0p0 , _sage_const_0p1 ])))
attempt(lambda: cost(vector([_sage_const_1 /_sage_const_10 ])))

def display():
    p = P()
    x, y = p[_sage_const_0 ], p[_sage_const_1 ]
    v, z = vector([_sage_const_1 , _sage_const_2 ]), vector([_sage_const_0 , _sage_const_0 ])
    print(x*v, x*v+z, x*v-z, x*v+v-v)
    print(x*v == z, z == y*v)
    print(x*v == z == y*v)
    print(x*v == vector([_sage_const_0p , _sage_const_0p ]) == y*v)
    print((x + _sage_const_0 )*v, x*z, x*v-x*v)

attempt(display)

# Rounding a relaxation can lower the objective: a better point may be left.
def tight(c, row, upper):
    p = P(solver='GLPK'); v = p.new_variable(integer=True, nonnegative=True); x, y = v[_sage_const_0 ], v[_sage_const_1 ]
    p.set_max(x, _sage_const_5 ); p.set_max(y, upper); p.set_objective(c[_sage_const_0 ]*x + c[_sage_const_1 ]*y); p.add_constraint(row[_sage_const_0 ]*x + row[_sage_const_1 ]*y <= row[_sage_const_2 ])
    print(p.solve(), p.get_values(x), p.get_values(y))
attempt(lambda: tight((_sage_const_100000 , _sage_const_0p008 ), (_sage_const_1 , _sage_const_1en6 , _sage_const_2p000004 ), _sage_const_3 ))
attempt(lambda: tight((_sage_const_1000000 , _sage_const_0p4 ), (_sage_const_2 , _sage_const_1en5 , _sage_const_4p00001 ), _sage_const_5 ))
attempt(lambda: tight((_sage_const_1000 , _sage_const_0p003 ), (_sage_const_3 , _sage_const_3en6 , _sage_const_6p000018 ), _sage_const_6 ))