# Generated from ../test_milp.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_0 = Integer(0); _sage_const_1p25 = RealNumber('1.25'); _sage_const_1p5 = RealNumber('1.5')# Program indexing and solve statuses, pinned with Sage 10.10.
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