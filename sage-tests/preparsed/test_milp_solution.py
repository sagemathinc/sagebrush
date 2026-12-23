# Generated from ../test_milp_solution.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_1000 = Integer(1000); _sage_const_1en3 = RealNumber('1e-3'); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_9 = Integer(9); _sage_const_100 = Integer(100); _sage_const_8 = Integer(8)# Copies, solution lookup and conversion, and the choice of the solver by the
# base ring, pinned with Sage 10.10. (The copies name GLPK: this Sage's HiGHS
# cannot copy a program. The same cases run with HiGHS in the docstrings.)
from copy import deepcopy
P = MixedIntegerLinearProgram

def attempt(action):
    try:
        r = action()
        print(r, type(r) is type(_sage_const_1 ) if r in ZZ else "")
    except Exception as e:
        print(type(e).__name__, str(e))

def program(**options):
    p = P(**options)
    x = p.new_variable(nonnegative=True)
    p.add_constraint(x[_sage_const_0 ] + x[_sage_const_1 ] <= _sage_const_3 )
    p.set_max(x[_sage_const_0 ], _sage_const_2 )
    p.set_objective(x[_sage_const_0 ] + _sage_const_2 *x[_sage_const_1 ])
    return p, x

print("copies")
p = P(solver='GLPK'); p.set_max(p['a'], _sage_const_6 ); p.set_objective(p['a'])
q = copy(p); q.set_max(q['a'], _sage_const_1 )
print(p.solve(), q.solve(), p.get_max(p['a']), q.get_max(p['a']))
for duplicate in (copy, deepcopy):
    p, x = program(solver='GLPK'); q = duplicate(p)
    p.add_constraint(x[_sage_const_0 ] >= _sage_const_1 )
    print(p.number_of_constraints(), q.number_of_constraints(), p.solve(), q.solve())
    q.set_objective(x[_sage_const_0 ]); print(p.solve(), q.solve(), q.get_values(x[_sage_const_0 ]))
    q.set_binary(x[_sage_const_0 ]); print(p.is_binary(x[_sage_const_0 ]), q.is_binary(x[_sage_const_0 ]), p.get_max(x[_sage_const_0 ]), q.get_max(x[_sage_const_0 ]))
    p.remove_constraint(_sage_const_0 ); print(p.number_of_constraints(), q.number_of_constraints())
    y = q.new_variable(); print(y[_sage_const_0 ], p.number_of_variables(), q.number_of_variables())
    x[_sage_const_5 ]; x[_sage_const_6 ]; print(p.number_of_variables(), q.number_of_variables())
p, x = program(solver='GLPK'); p.solve(); q = copy(p); q.set_objective(x[_sage_const_0 ])
print(q.get_values(x[_sage_const_0 ], x[_sage_const_1 ]), q.solve(), p.get_objective_value(), p.get_values(x[_sage_const_0 ], x[_sage_const_1 ]))
p = P(solver='GLPK'); p[_sage_const_0 ]; p['b']; q = copy(p); q['c']
print(p.number_of_variables(), q.number_of_variables(), q['b'], q[_sage_const_0 ], p['d'])
p = P(solver='GLPK', check_redundant=True); p.add_constraint(p[_sage_const_0 ] <= _sage_const_1 ); q = copy(p)
q.add_constraint(q[_sage_const_0 ] <= _sage_const_1 ); q.add_constraint(q[_sage_const_0 ] <= _sage_const_2 ); p.add_constraint(p[_sage_const_0 ] <= _sage_const_2 )
print(p.number_of_constraints(), q.number_of_constraints())
p, x = program(solver='GLPK', maximization=False); print(copy(p), copy(p).solve())
p, x = program(solver='PPL'); p.set_max(x[_sage_const_0 ], _sage_const_1 /_sage_const_3 ); q = copy(p); q.set_max(x[_sage_const_1 ], _sage_const_1 /_sage_const_7 ); print(p.solve(), q.solve(), q.base_ring())

print("lookups")
p, x = program(); q, y = program(); p.solve()
for v in (y[_sage_const_0 ], y, _sage_const_2 *x[_sage_const_0 ], x[_sage_const_0 ] + _sage_const_1 , x[_sage_const_0 ] + x[_sage_const_1 ], _sage_const_5 , "a", (x[_sage_const_0 ],), [y[_sage_const_0 ]], {_sage_const_0 : x[_sage_const_0 ]}):
    attempt(lambda: p.get_values(v))
print(p.get_values(), p.get_values([]), p.get_values(x), p.get_values(x[_sage_const_1 ], [x[_sage_const_0 ], [x]]))
attempt(lambda: P().get_values(x[_sage_const_0 ]))

print("conversion")
def solved(value, **options):
    solver = options.pop('solver', None)
    p = P(solver=solver); v = p.new_variable(nonnegative=True, **options)
    p.set_max(v[_sage_const_0 ], value); p.set_objective(v[_sage_const_0 ]); p.solve()
    return p, v[_sage_const_0 ]
for solver in (None, 'PPL'):
    for kind in ({}, {'integer': True}):
        for value in (_sage_const_4 , _sage_const_1 , _sage_const_5 /_sage_const_2 ):
            if kind and value not in ZZ:
                continue
            p, v = solved(value, solver=solver, **kind)
            for convert in (None, ZZ, bool, True, False, QQ, int, _sage_const_1 ):
                for tolerance in (None, _sage_const_1 /_sage_const_1000 , _sage_const_3 /_sage_const_4 , _sage_const_0 , -_sage_const_1 ):
                    attempt(lambda: p.get_values(v, convert=convert, tolerance=tolerance))
p = P(); v = p.new_variable(binary=True); p.add_constraint(v[_sage_const_0 ] + v[_sage_const_1 ] <= _sage_const_1 ); p.set_objective(v[_sage_const_0 ] + _sage_const_2 *v[_sage_const_1 ]); p.solve()
print(p.get_values(v, convert=bool, tolerance=_sage_const_1en3 ), p.get_values(v, [v[_sage_const_1 ]], convert=True, tolerance=_sage_const_1en3 ))
print(p.get_values(v[_sage_const_1 ], convert=ZZ, tolerance=_sage_const_1en3 )/_sage_const_3 )

print("base rings")
for ring in (None, RDF, QQ, ZZ):
    for solver in (None, 'GLPK', 'HiGHS', 'PPL'):
        def answer():
            p = P(solver=solver, base_ring=ring); x = p.new_variable(nonnegative=True)
            p.add_constraint(_sage_const_3 *x[_sage_const_0 ] <= _sage_const_1  + _sage_const_1 /_sage_const_10 **_sage_const_20 ); p.set_objective(x[_sage_const_0 ])
            return p.solve(), p.get_values(x[_sage_const_0 ]), p.base_ring()
        try:
            print(ring, solver, answer())
        except Exception as e:
            print(ring, solver, type(e).__name__, str(e))
def fails(build):
    p = P(base_ring=QQ); build(p); attempt(p.solve)
fails(lambda p: p.set_objective(p[_sage_const_0 ]))
fails(lambda p: (p.add_constraint(p[_sage_const_0 ] <= _sage_const_1 ), p.add_constraint(p[_sage_const_0 ] >= _sage_const_2 )))
fails(lambda p: (p.set_integer(p[_sage_const_0 ]), p.add_constraint(_sage_const_2 *p[_sage_const_0 ] == _sage_const_1 )))
fails(lambda p: (p.set_integer(p[_sage_const_0 ]), p.set_min(p[_sage_const_0 ], _sage_const_0 ), p.set_objective(p[_sage_const_0 ])))
p = P(base_ring=QQ); x = p.new_variable(integer=True); p.add_constraint(_sage_const_2 *x[_sage_const_0 ] <= _sage_const_7 ); p.set_objective(x[_sage_const_0 ]/_sage_const_3 ); print(p.solve(), p.get_values(x))
# Unbounded, but with no integer point, by less than a float solver's tolerance.
def near(p):
    p.set_integer(p['n']); p.add_constraint(p['n'] == _sage_const_1  - _sage_const_1 /_sage_const_10 **_sage_const_9 ); p.set_objective(p['r'])
fails(near)

print("row names in show")
for solver in (None, 'GLPK'):
    p, x = program(solver=solver)
    p.add_constraint(x[_sage_const_0 ] - x[_sage_const_1 ] >= -_sage_const_1 , name='low'); p.add_constraint(x[_sage_const_0 ] + x[_sage_const_1 ], min=_sage_const_0 , max=_sage_const_5 )
    p.show(); p.remove_constraint(_sage_const_0 ); p.show()

print("families, and variables the program does not have")
for solver in ('HiGHS', 'GLPK'):
    p, x = program(solver=solver)
    p.solve(); print(p.get_values(x[_sage_const_5 ]), p.get_values(x[_sage_const_1 ], convert=ZZ, tolerance=oo), p.get_values(x[_sage_const_1 ], convert=ZZ, tolerance=sqrt(_sage_const_2 )/_sage_const_100 ))
    q = P(solver=solver); q[_sage_const_0 ]; n = p.number_of_constraints()
    for row in (lambda: q.add_constraint(x[_sage_const_5 ] <= _sage_const_1 ), lambda: q.add_constraint(x[_sage_const_5 ], max=_sage_const_1 ), lambda: q.add_constraint(q[_sage_const_0 ] <= x[_sage_const_1 ]), lambda: q.add_constraint(_sage_const_0 *x[_sage_const_1 ] + q[_sage_const_0 ] <= _sage_const_1 )):
        attempt(row)
    print(q.number_of_constraints())
p, x = program(solver='GLPK'); d = deepcopy({'p': p, 'x': x}); y = d['x']
print(d['p'].solve(), d['p'].get_values(y[_sage_const_0 ], y[_sage_const_1 ]), y is x, y.mip() is p)
y[_sage_const_7 ]; print(len(x), len(y), p.number_of_variables(), d['p'].number_of_variables())
q = copy(p); x[_sage_const_8 ]
attempt(lambda: q.set_integer(x))