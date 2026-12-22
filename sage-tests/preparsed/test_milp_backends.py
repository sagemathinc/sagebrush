# Generated from ../test_milp_backends.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_30 = Integer(30); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_1p = RealNumber('1.'); _sage_const_2p = RealNumber('2.'); _sage_const_p3 = RealNumber('.3'); _sage_const_p6 = RealNumber('.6'); _sage_const_p9 = RealNumber('.9'); _sage_const_p1 = RealNumber('.1'); _sage_const_p2 = RealNumber('.2'); _sage_const_2en8 = RealNumber('2e-8'); _sage_const_1en8 = RealNumber('1e-8'); _sage_const_1p01en8 = RealNumber('1.01e-8'); _sage_const_5en9 = RealNumber('5e-9'); _sage_const_1e20 = RealNumber('1e20'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_6 = Integer(6); _sage_const_101 = Integer(101); _sage_const_7 = Integer(7)# Solver-specific behaviour and expression edge cases, pinned with Sage 10.10.
P = MixedIntegerLinearProgram

def attempt(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__, str(e))

def rejected(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__)

def binaries(solver=None):
    p = P(solver=solver)
    v = p.new_variable(binary=True)
    x, y = v[_sage_const_0 ], v[_sage_const_1 ]
    p.set_objective(x + _sage_const_2 *y)
    return p, x, y

def chain(row):
    p, x, y = binaries()
    p.set_objective(x-y)
    c = row(x, y)
    p.add_constraint(c)
    print(c, p.solve(), p.number_of_constraints())

chain(lambda x, y: x >= y >= x >= _sage_const_0 )
chain(lambda x, y: x <= y <= x <= _sage_const_0 )
chain(lambda x, y: _sage_const_0  == x == _sage_const_0  == y)
chain(lambda x, y: x == _sage_const_0  == x == y)
chain(lambda x, y: x == y == _sage_const_0  == x)

# The relaxation can be arbitrarily close to one without admitting one.
for d in (_sage_const_10 **_sage_const_9 , _sage_const_10 **_sage_const_30 ):
    p = P(solver='PPL')
    x = p.new_variable(binary=True)[_sage_const_0 ]
    y = p[_sage_const_0 ]
    p.set_objective(x)
    p.set_min(y, _sage_const_0 )
    p.add_constraint(x + y <= _sage_const_1  - QQ(_sage_const_1 )/d)
    print(p.solve(), p.get_values(x))

for solver in (None, 'GLPK', 'PPL'):
    p = P(solver=solver)
    p.set_objective(_sage_const_5 )
    print(solver, p.solve())
    x = p.new_variable(binary=True)[_sage_const_0 ]
    p.set_objective(_sage_const_5 )
    print(p.solve(), p.is_binary(x), p.is_integer(x))
    p.set_objective(x)
    print(p.solve())
    p.set_objective(None)
    print(p.get_objective_value())
    p.set_objective(x + _sage_const_3 )
    print(p.solve())
    p.set_objective(None)
    print(p.get_objective_value())
    p.set_max(x, _sage_const_0 )
    print(p.get_objective_value(), p.solve())

p = P()
p.set_objective(_sage_const_5 )
p.set_objective(None)
print(p.get_objective_value())

a = vector([_sage_const_1 , _sage_const_2 ])
for solver in ('PPL', 'GLPK'):
    p = P(solver=solver)
    x = p[_sage_const_0 ]
    print(QQ(_sage_const_1 )/_sage_const_3 *x, x*a <= vector([_sage_const_2 , _sage_const_3 ]))
    p.set_max(x, QQ(_sage_const_1 )/_sage_const_3 )
    p.set_objective(x/_sage_const_3 )
    print(p.get_max(x), p.solve(), p.get_values(x))

p = P()
v = p.new_variable(binary=True)
x = v[_sage_const_0 ]
p.set_objective(vector([_sage_const_2 , _sage_const_5 ]))
y = v[_sage_const_1 ]
print(p.solve())

def binary_row(row):
    p, x, y = binaries()
    p.add_constraint(row(x, y))
    return p.solve(), p.number_of_constraints()

attempt(lambda: binary_row(lambda x, y: x <= _sage_const_0  <= y*a))
rejected(lambda: binary_row(lambda x, y: x <= y*a))
rejected(lambda: binary_row(lambda x, y: x*a + [_sage_const_1 , _sage_const_2 ] <= a))
attempt(lambda: binary_row(lambda x, y: _sage_const_2 *(x*a) <= a))
attempt(lambda: binary_row(lambda x, y: x-y*a <= a))
b = vector([_sage_const_1p , _sage_const_2p ])
attempt(lambda: binary_row(lambda x, y: x*b <= _sage_const_1 ))
attempt(lambda: binary_row(lambda x, y: b*x <= _sage_const_1 ))
p, x, y = binaries()
p.set_objective(b)
print(p.solve())

p, x, y = binaries()
attempt(lambda: p.add_constraint({_sage_const_0 : x}, max=_sage_const_0 ))
print(p.add_constraint(x <= _sage_const_1 , return_indices=True), p.solve())
p.add_constraint({"0": _sage_const_1 }, max=_sage_const_0 )
print(p.solve())

p = P(check_redundant=True)
x, y = p[_sage_const_0 ], p[_sage_const_1 ]
print([p.add_constraint(c, return_indices=True)
       for c in (x + _sage_const_2 *y <= _sage_const_3 , _sage_const_p3 *x + _sage_const_p6 *y <= _sage_const_p9 , x <= _sage_const_1 , x + _sage_const_0 *y <= _sage_const_1 )])
attempt(lambda: p.add_constraint(x-x <= _sage_const_0 , return_indices=True))
print(p.number_of_constraints())

# Singleton bounds, then the residual across columns, in both row orders.
for reverse in (False, True):
    p = P()
    x = p[_sage_const_0 ]
    p.set_objective(x)
    rows = [_sage_const_p1 *x <= _sage_const_p3 , x >= _sage_const_3 ]
    for c in (rows[::-_sage_const_1 ] if reverse else rows):
        p.add_constraint(c)
    attempt(p.solve)
    p = P()
    x = p.new_variable(binary=True)[_sage_const_0 ]
    y = p[_sage_const_0 ]
    p.set_objective(x)
    rows = [_sage_const_p1 *x + _sage_const_p2 *y <= _sage_const_p3 , x >= _sage_const_1 , y >= _sage_const_1 ]
    for c in (rows[::-_sage_const_1 ] if reverse else rows):
        p.add_constraint(c)
    attempt(p.solve)
    p.add_constraint(_sage_const_p1 *x + _sage_const_p2 *y <= _sage_const_p3  - _sage_const_2en8 )
    attempt(p.solve)

def bounded(row):
    p = P()
    x = p.new_variable(integer=True, nonnegative=True)[_sage_const_0 ]
    p.set_max(x, _sage_const_5 )
    p.set_objective(x)
    p.add_constraint(row(x))
    return p.solve()

for d in (_sage_const_1en8 , _sage_const_1p01en8 ):
    print(bounded(lambda x: x <= _sage_const_1 -d), bounded(lambda x: (d/_sage_const_5 )*x <= _sage_const_0 ))
for d in (_sage_const_5en9 , _sage_const_2en8 ):
    attempt(lambda: binary_row(lambda x, y: _sage_const_p1 *x + _sage_const_p2 *y == _sage_const_p3 -d))

for solver in (None, 'GLPK'):
    p = P(solver=solver)
    x = p[_sage_const_0 ]
    p.set_objective(x)
    p.add_constraint(x <= _sage_const_1e20 )
    attempt(p.solve)

p, x, y = binaries()
attempt(lambda: p.set_max(_sage_const_1p0 *x, _sage_const_0 ))
attempt(lambda: p.set_max(P()[_sage_const_0 ], _sage_const_0 ))
print(p.solve())

# Bounds apply to current components. A later column has no solved value yet.
p = P()
v = p.new_variable(binary=True)
x = v[_sage_const_0 ]
p.set_objective(x)
print(p.solve())
y = v[_sage_const_1 ]
print(p.get_values(v))
p.set_max(v, _sage_const_0 )
print(p.solve(), p.get_max(v[_sage_const_2 ]))
attempt(lambda: p.add_constraint(x, max=float('nan')))

p = P(solver='GLPK')
v = p.new_variable(integer=True)
x = v[_sage_const_0 ]
p.set_min(x, _sage_const_1 )
p.set_real(v)
print(p.get_min(x))
v = p.new_variable(binary=True)
x = v[_sage_const_0 ]
p.set_integer(v)
print(p.is_binary(x), p.is_integer(x))

# Both sides of an exact constraint and the program display stay rational.
p = P(solver='PPL')
x = p[_sage_const_0 ]
p.set_objective(x/_sage_const_3  + _sage_const_1 /_sage_const_5 )
p.set_min(x, _sage_const_1 /_sage_const_5 )
print(x/_sage_const_3  <= _sage_const_1 /_sage_const_3 )
p.add_constraint(x/_sage_const_3  <= _sage_const_1 /_sage_const_3 )
print(p.constraints())
p.show()

# Decimal vector bounds and failed scalar conversions leave chain state clean.
p = P()
x = p.new_variable(binary=True)[_sage_const_0 ]
print(p.add_constraint(x*b, max=b, return_indices=True))
attempt(lambda: p.add_constraint(x*b, min=x))
print(p.add_constraint(x <= _sage_const_1 , return_indices=True))

# The same relaxation crosses the GLPK and HiGHS thresholds separately.
for solver in (None, 'GLPK', 'PPL'):
    for gap in (QQ(_sage_const_1 )/_sage_const_10 **_sage_const_9 , QQ(_sage_const_1 )/_sage_const_10 **_sage_const_6 , QQ(_sage_const_1 )/_sage_const_10 **_sage_const_5 , QQ(_sage_const_101 )/_sage_const_10 **_sage_const_7 ):
        if solver == 'GLPK' and gap in (QQ(_sage_const_1 )/_sage_const_10 **_sage_const_6 , QQ(_sage_const_1 )/_sage_const_10 **_sage_const_5 ):
            continue  # GLPK breaks the row here: design/sage-deviations.md
        p = P(solver=solver)
        x = p.new_variable(binary=True)[_sage_const_0 ]
        y = p[_sage_const_0 ]
        p.set_min(y, _sage_const_0 )
        p.set_objective(x)
        p.add_constraint(x + y <= _sage_const_1  - gap)
        print(solver, gap, p.solve(), p.get_values(x))