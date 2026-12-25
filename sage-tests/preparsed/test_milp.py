# Generated from ../test_milp.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_0 = Integer(0); _sage_const_1p25 = RealNumber('1.25'); _sage_const_1p5 = RealNumber('1.5'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p3 = RealNumber('0.3'); _sage_const_0p2 = RealNumber('0.2'); _sage_const_0p9 = RealNumber('0.9'); _sage_const_0p4 = RealNumber('0.4'); _sage_const_1en9 = RealNumber('1e-9'); _sage_const_2en8 = RealNumber('2e-8'); _sage_const_2en9 = RealNumber('2e-9'); _sage_const_1000 = Integer(1000); _sage_const_3000 = Integer(3000); _sage_const_2p5 = RealNumber('2.5'); _sage_const_1e15 = RealNumber('1e15'); _sage_const_6en9 = RealNumber('6e-9'); _sage_const_2en7 = RealNumber('2e-7'); _sage_const_1000p1 = RealNumber('1000.1'); _sage_const_2p0 = RealNumber('2.0')# Program indexing and solve statuses, pinned with Sage 10.10.
def attempt(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__, str(e))

# The implicit and explicit families share column numbering, not keys.
p = MixedIntegerLinearProgram()
v = p.new_variable(nonnegative=True)
a, b, c = p['a'], v['a'], p[_sage_const_2 , 'c']
print(a, b, c, p['a'] is a, p[(_sage_const_2 , 'c')] is c, p.number_of_variables())
print(p.get_min(a), p.get_max(a), p.get_min(b), p.is_real(c))
p.set_min(c, _sage_const_1 )
p.set_objective(a + _sage_const_4 *b - _sage_const_2 *c + _sage_const_3 )
p.add_constraint(-_sage_const_5  <= a + b <= -_sage_const_1 )
p.add_constraint(a - b + _sage_const_1 , min=-_sage_const_6 , max=-_sage_const_1 )
print(p.solve(), p.get_objective_value(), p.get_values(a, b, c), p.get_values(v))
p.set_objective(-_sage_const_2 *a - b - c)
print(p.solve(), p.get_values([a, b, c]))

# Bound the missing direction, then make the same model infeasible.
p = MixedIntegerLinearProgram(maximization=False)
p.set_objective(p[_sage_const_7 ] - p[_sage_const_0 ])
p.add_constraint(p[_sage_const_7 ] >= -_sage_const_3 )
attempt(p.solve)
p.add_constraint(p[_sage_const_0 ], max=_sage_const_4 )
print(p.solve(), p.get_values(p[_sage_const_7 ]), p.get_values(p[_sage_const_0 ]))
p.add_constraint(p[_sage_const_0 ] >= _sage_const_5 )
attempt(p.solve)

# The relaxation has a fractional optimum but the interval has no integer.
p = MixedIntegerLinearProgram()
x = p['count']
p.set_objective(x)
p.add_constraint(_sage_const_1p25  <= x <= _sage_const_1p5 )
print(p.solve(), p.get_values(x))
p.set_integer(p['count'])
attempt(p.solve)
attempt(p.solve)

# Invalid bounds must not silently add or discard a row.
attempt(lambda: p.add_constraint(x))
attempt(lambda: p.add_constraint(x <= _sage_const_1 , min=_sage_const_0 ))
attempt(lambda: p.add_constraint(False))
print(p.number_of_constraints())

p = MixedIntegerLinearProgram()
p.set_integer(p[_sage_const_0 ])
p.set_objective(p[_sage_const_0 ])
attempt(p.solve)
p = MixedIntegerLinearProgram(solver='GLPK')
p.set_objective(p[_sage_const_0 ])
attempt(p.solve)
p.add_constraint(_sage_const_4  <= p[_sage_const_0 ] <= _sage_const_3 )
attempt(p.solve)

# An unbounded relaxation: "infeasible" once the integer variables have no
# feasible value, "unbounded or infeasible" when they do, "unbounded" with none.
def _milp_status(add, integer=True):
    p = MixedIntegerLinearProgram()
    x = p.new_variable(real=True)
    p.set_objective(x[_sage_const_0 ])
    if integer:
        add(p, p.new_variable(integer=True)[_sage_const_0 ])
    try:
        print(p.solve())
    except Exception as e:
        print(type(e).__name__ + ": " + str(e))
_milp_status(lambda p, y: p.add_constraint(_sage_const_2 *y == _sage_const_1 ))
_milp_status(lambda p, y: (p.add_constraint(y >= _sage_const_1p25 ), p.add_constraint(y <= _sage_const_1p5 )))
_milp_status(lambda p, y: p.add_constraint(_sage_const_2 *y == _sage_const_2 ))
_milp_status(None, integer=False)

# Integer feasibility at decimal boundaries. Combine coefficients and
# shift constants before solving, including an equality in each form.
def decimal_model(row):
    p = MixedIntegerLinearProgram()
    i = p.new_variable(integer=True)[_sage_const_0 ]
    p.set_objective(i)
    p.add_constraint(row(i))
    attempt(p.solve)

decimal_model(lambda i: _sage_const_0p1 *i <= _sage_const_0p3 )
decimal_model(lambda i: _sage_const_0p1 *i == _sage_const_0p3 )
decimal_model(lambda i: _sage_const_0p1 *i + _sage_const_0p2 *i == _sage_const_0p9 )
decimal_model(lambda i: _sage_const_0p1 *i + _sage_const_0p1  <= _sage_const_0p4 )
p = MixedIntegerLinearProgram()
v = p.new_variable(binary=True)
b, c = v[_sage_const_0 ], v[_sage_const_1 ]
p.set_objective(b + c)
p.add_constraint(_sage_const_0p1 *b + _sage_const_0p2 *c <= _sage_const_0p3 )
print(p.solve())

# Both links matter, even when the shared operand is a scalar.
def binary_chain(row):
    p = MixedIntegerLinearProgram()
    v = p.new_variable(binary=True)
    b, c = v[_sage_const_0 ], v[_sage_const_1 ]
    p.set_objective(b)
    print(p.add_constraint(row(b, c), return_indices=True))
    attempt(p.solve)

binary_chain(lambda b, c: b == c == _sage_const_0 )
binary_chain(lambda b, c: b <= _sage_const_0  <= c)
binary_chain(lambda b, c: _sage_const_0  == b == _sage_const_1 )
binary_chain(lambda b, c: c >= _sage_const_0  >= b)

p = MixedIntegerLinearProgram()
v = p.new_variable(binary=True)
b, c = v[_sage_const_0 ], v[_sage_const_1 ]
attempt(lambda: p.add_constraint(b <= _sage_const_1 , max=_sage_const_0 ))
attempt(lambda: p.add_constraint(sum([]) >= _sage_const_1 ))
attempt(lambda: p.add_constraint([b <= _sage_const_0 ]))
attempt(lambda: p.add_constraint(b != _sage_const_1 ))
attempt(lambda: p.add_constraint(b <= c == _sage_const_0 ))
attempt(lambda: p.add_constraint(b == c >= _sage_const_0 ))
attempt(lambda: p.add_constraint(b <= c >= _sage_const_0 ))
print(p.number_of_constraints(), p.is_integer(b))

# Existing and future components share a family declaration.
p = MixedIntegerLinearProgram()
v = p.new_variable()
a = v[_sage_const_1 ]
p.set_binary(v)
p.set_objective(v[_sage_const_0 ])
p.add_constraint(v[_sage_const_0 ] <= _sage_const_2 )
print(p.solve(), p.is_binary(a), p.is_binary(v[_sage_const_0 ]))
p.set_objective(None)
print(p.get_objective_value(), p.solve())
p.set_objective(a + _sage_const_3 )
print(p.solve())
p.set_objective(None)
print(p.get_objective_value(), p.solve())
p.set_integer(v)
print(p.is_integer(v[_sage_const_2 ]), p.is_binary(v[_sage_const_2 ]))
p.set_real(v)
print(p.is_real(v[_sage_const_3 ]))
z = p.new_variable(True)[_sage_const_0 ]
p.set_objective(z)
p.add_constraint(z <= _sage_const_2 )
print(p.is_real(z), p.solve())
print(p.is_binary(p.new_variable(False, True)[_sage_const_0 ]))
# Sage 10.10 takes new_variable(real, binary, integer, ...) positionally and
# rejects an unknown keyword with TypeError (the message wording differs).
try:
    p.new_variable(foo=_sage_const_1 )
except TypeError as e:
    print(type(e).__name__)
attempt(lambda: p.new_variable(real=True, binary=True))
attempt(lambda: p.new_variable(indices=[_sage_const_0 ])[_sage_const_1 ])
attempt(lambda: p.new_variable(indices=[])[_sage_const_0 ])

# Row numbers count the rows actually added, including vector components.
p = MixedIntegerLinearProgram()
x, y = p['x'], p['y']
print(x, p.add_constraint(_sage_const_0  <= x <= _sage_const_1 , return_indices=True))
print(p.add_constraint(y == x == _sage_const_1 , return_indices=True))
print(p.constraints())
attempt(lambda: p.add_constraint(x, min=_sage_const_2 , max=_sage_const_1 ))
attempt(lambda: p.add_constraint(x, max=y))
attempt(lambda: p.add_constraint(x, min=y))
attempt(lambda: p.add_constraint({_sage_const_2 : _sage_const_1 }, max=_sage_const_2 ))
print(p.number_of_constraints())

p = MixedIntegerLinearProgram()
x = p[_sage_const_0 ]
p.set_objective(x)
p.add_constraint({_sage_const_0 : _sage_const_1 }, max=_sage_const_2 )
print(p.solve())
p.add_constraint({-_sage_const_1 : _sage_const_1 , _sage_const_0 : _sage_const_2 }, max=_sage_const_3 )
print(p.solve())
print(p.add_constraint(vector([_sage_const_1 , _sage_const_2 ])*x <= _sage_const_1 , return_indices=True))
print(p.solve())
print(p.add_constraint(x*vector([_sage_const_2 , _sage_const_4 ]) <= vector([_sage_const_2 , _sage_const_1 ]), return_indices=True))
print(p.solve())
p.add_constraint(vector([_sage_const_1 , _sage_const_2 ])*x, max=vector([_sage_const_1 , _sage_const_0 ]))
print(p.solve())
attempt(lambda: p.set_objective([x]))

p = MixedIntegerLinearProgram()
p.set_objective(_sage_const_1 )
print(p.solve())
b = p.new_variable(binary=True)[_sage_const_0 ]
p.set_objective(_sage_const_1 )
print(p.solve())
p.set_objective(vector([_sage_const_2 ]))
print(p.solve())
p.set_objective(b)
p.add_constraint(b, max=infinity)
print(p.solve())
x = p[_sage_const_0 ]
p.set_min(x, -infinity)
p.set_max(x, infinity)
p.add_constraint(x, min=-infinity, max=infinity)
print(p.get_min(x), p.get_max(x), p.constraints())
print(p.solve())

# Equivalent scaled inequalities, distinct bounds, removal and re-addition.
p = MixedIntegerLinearProgram(check_redundant=True)
x = p[_sage_const_0 ]
p.add_constraint(x <= _sage_const_1 )
p.add_constraint(x <= _sage_const_1 )
print(p.number_of_constraints())
print([p.add_constraint(row, return_indices=True)
       for row in (_sage_const_2 *x <= _sage_const_2 , -x >= -_sage_const_1 , x <= _sage_const_2 , x >= _sage_const_1 , x == _sage_const_1 , x == _sage_const_1 )])
p.remove_constraint(_sage_const_0 )
print(p.add_constraint(x <= _sage_const_1 , return_indices=True))

# Arithmetic on a scalar and on coefficients must agree, including floats.
def computed_row(row):
    p = MixedIntegerLinearProgram()
    x = p.new_variable(binary=True)[_sage_const_0 ]
    p.set_objective(x)
    p.add_constraint(row(x))
    print(p.solve(), p.get_values(x))

computed_row(lambda x: _sage_const_0p1 *x + _sage_const_0p2 *x == _sage_const_0p1  + _sage_const_0p2 )
computed_row(lambda x: _sage_const_0p3 *x - _sage_const_0p2 *x <= _sage_const_0p3  - _sage_const_0p2 )
computed_row(lambda x: float(_sage_const_0p1 )*x + float(_sage_const_0p2 )*x == float(_sage_const_0p1 ) + float(_sage_const_0p2 ))
p = MixedIntegerLinearProgram()
x = p.new_variable(nonnegative=True)[_sage_const_0 ]
p.set_max(x, _sage_const_4 )
p.set_objective(x)
p.add_constraint((_sage_const_0p1  + _sage_const_0p2 )*x <= _sage_const_0p1 *x + _sage_const_0p2 *x)
print(p.solve(), p.get_values(x))

# Rounding at an integer boundary depends on the coefficient scale.
decimal_model(lambda i: i <= _sage_const_3  - _sage_const_1en9 )
decimal_model(lambda i: i <= _sage_const_3  - _sage_const_2en8 )
decimal_model(lambda i: _sage_const_0p1 *i == _sage_const_0p3  - _sage_const_2en9 )
decimal_model(lambda i: _sage_const_1000 *i <= _sage_const_3000  - _sage_const_2en8 )
p = MixedIntegerLinearProgram()
x = p.new_variable(False, False, True)[_sage_const_0 ]
p.set_objective(x)
p.set_max(x, _sage_const_3  - _sage_const_1en9 )
print(p.solve())
p.add_constraint(x <= _sage_const_2p5 )
print(p.solve())
attempt(lambda: p.add_constraint(_sage_const_1en9 *x <= _sage_const_1 ))
attempt(lambda: p.add_constraint(_sage_const_1e15 *x <= _sage_const_1 ))
p = MixedIntegerLinearProgram()
x = p.new_variable(integer=True, nonnegative=True)[_sage_const_0 ]
p.set_max(x, _sage_const_4 )
p.set_objective(x)
p.add_constraint(_sage_const_2en9 *x == _sage_const_6en9 )
print(p.solve())
p = MixedIntegerLinearProgram()
x = p[_sage_const_0 ]
p.set_min(x, _sage_const_1 )
p.set_objective(x)
p.add_constraint(x <= _sage_const_1  - _sage_const_2en8 )
print(p.solve())
p.add_constraint(x <= _sage_const_1  - _sage_const_2en7 )
attempt(p.solve)

# Substitution and rounding must check the full row in a mixed model.
p = MixedIntegerLinearProgram()
x = p[_sage_const_0 ]
y = p.new_variable(binary=True)[_sage_const_0 ]
p.set_objective(y)
p.set_min(x, _sage_const_1 )
p.add_constraint(_sage_const_0p1 *x + _sage_const_0p2 *y <= _sage_const_0p3 )
print(p.solve(), p.get_values(y))
p.add_constraint(_sage_const_0p1 *x + _sage_const_1000 *y <= _sage_const_1000p1  - _sage_const_2en7 )
print(p.solve())
p = MixedIntegerLinearProgram()
x = p[_sage_const_0 ]
y = p.new_variable(binary=True)[_sage_const_0 ]
p.set_objective(x + y)
p.add_constraint(x == _sage_const_1 )
p.add_constraint(_sage_const_0p1 *x + _sage_const_0p2 *y == _sage_const_0p1  + _sage_const_0p2 )
print(p.solve(), p.get_values([x, y]))

# Reordering changes the submitted column order. Scaling preserves it.
p = MixedIntegerLinearProgram(check_redundant=True)
x, y = p[_sage_const_0 ], p[_sage_const_1 ]
p.set_objective(x + _sage_const_2 *y)
print([p.add_constraint(row, return_indices=True)
       for row in (x + _sage_const_2 *y <= _sage_const_3 , _sage_const_2 *y + x <= _sage_const_3 , _sage_const_2 *x + _sage_const_4 *y <= _sage_const_6 , _sage_const_4 *y + _sage_const_2 *x <= _sage_const_6 )])
print(p.number_of_constraints())
p.remove_constraint(_sage_const_0 )
print(p.solve())

# Infeasible even though the relaxation has an unbounded direction.
p = MixedIntegerLinearProgram()
x, y = p[_sage_const_0 ], p[_sage_const_1 ]
p.set_integer(x)
p.set_integer(y)
p.add_constraint(_sage_const_2 *x - _sage_const_2 *y == _sage_const_1 )
for obj in (x, None):
    p.set_objective(obj)
    attempt(p.solve)
p.remove_constraint(_sage_const_0 )
p.add_constraint(_sage_const_2 *x - _sage_const_2 *y == _sage_const_2 )
print(p.solve())

# Conversion resets existing lower bounds but preserves family defaults.
p = MixedIntegerLinearProgram()
v = p.new_variable(integer=True)
x = v[_sage_const_0 ]
p.set_min(x, _sage_const_1 )
p.set_max(x, _sage_const_4 )
p.set_real(v)
p.set_objective(-x)
print(p.get_min(x), p.get_max(x), p.solve(), p.get_values(x), p.get_min(v[_sage_const_1 ]))
v = p.new_variable(binary=True)
x = v[_sage_const_0 ]
p.set_real(v)
print([(p.get_min(t), p.get_max(t), p.is_real(t)) for t in (x, v[_sage_const_1 ])])

p.set_integer(v)
print(p.is_binary(x), p.is_binary(v[_sage_const_1 ]))

# The zero vector may be supplied as a scalar zero.
p = MixedIntegerLinearProgram()
x = p.new_variable(binary=True)[_sage_const_0 ]
p.set_objective(x)
a = vector([_sage_const_1 , _sage_const_2 ])
print(p.add_constraint(x*a, max=_sage_const_0 , return_indices=True), p.solve())
attempt(lambda: p.add_constraint(x*a, max=_sage_const_1 ))
p = MixedIntegerLinearProgram()
x = p.new_variable(binary=True)[_sage_const_0 ]
p.set_objective(x)
p.add_constraint(a + x*a <= a)
print(p.solve())
p.remove_constraint(_sage_const_1 )
p.remove_constraint(_sage_const_0 )
p.add_constraint(a - x*a >= a)
print(p.solve())

# Sage 10.10 retains only the final comparison for a vector chain.
def two_binaries(row):
    p = MixedIntegerLinearProgram()
    v = p.new_variable(binary=True)
    x, y = v[_sage_const_0 ], v[_sage_const_1 ]
    p.set_objective(x + _sage_const_2 *y)
    indices = p.add_constraint(row(x, y), return_indices=True)
    print(indices, p.solve(), p.get_values([x, y]))

two_binaries(lambda x, y: x*a <= y*a <= vector([_sage_const_0 , _sage_const_0 ]))
two_binaries(lambda x, y: x <= (y <= _sage_const_0 ))
two_binaries(lambda x, y: x == (y == _sage_const_0 ))
two_binaries(lambda x, y: (x == y) == _sage_const_0 )
attempt(lambda: two_binaries(lambda x, y: x <= (y == _sage_const_0 )))

# Failed setters leave the previous optimum intact. Successful edits clear it.
p = MixedIntegerLinearProgram()
x = p[_sage_const_0 ]
p.set_objective(x)
p.set_max(x, _sage_const_1 )
print(p.solve())
attempt(lambda: p.set_max(_sage_const_2 *x, _sage_const_2 ))
attempt(lambda: p.set_max(_sage_const_2p0 *x, _sage_const_2 ))
attempt(lambda: p.set_min(x + _sage_const_1 , _sage_const_2 ))
attempt(lambda: p.set_max(x, -infinity))
attempt(lambda: p.set_min(x, infinity))
print(p.get_min(x), p.get_max(x), p.get_objective_value())
p.set_max(x, _sage_const_0 )
print(p.get_objective_value(), p.solve())
p.set_max(x, _sage_const_2 )
print(p.solve())
p.set_min(x, _sage_const_0 )
print(p.get_objective_value(), p.solve())
p.add_constraint(x <= _sage_const_1 )
print(p.get_objective_value(), p.solve())
p.remove_constraint(_sage_const_0 )
print(p.get_objective_value(), p.solve())

p = MixedIntegerLinearProgram()
p.add_constraint(_sage_const_1 , max=_sage_const_0 )
print(p.solve())
x = p[_sage_const_0 ]
attempt(p.solve)
p = MixedIntegerLinearProgram()
v = p.new_variable(binary=True)
p.add_constraint(v[_sage_const_0 ] + v[_sage_const_1 ] <= _sage_const_1 )
p.set_objective(vector([_sage_const_3 , _sage_const_7 ]))
print(p.solve())