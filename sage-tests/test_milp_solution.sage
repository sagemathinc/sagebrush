# Copies, solution lookup and conversion, and the choice of the solver by the
# base ring, pinned with Sage 10.10. (The copies name GLPK: this Sage's HiGHS
# cannot copy a program. The same cases run with HiGHS in the docstrings.)
from copy import deepcopy
P = MixedIntegerLinearProgram

def attempt(action):
    try:
        r = action()
        print(r, type(r) is type(1) if r in ZZ else "")
    except Exception as e:
        print(type(e).__name__, str(e))

def program(**options):
    p = P(**options)
    x = p.new_variable(nonnegative=True)
    p.add_constraint(x[0] + x[1] <= 3)
    p.set_max(x[0], 2)
    p.set_objective(x[0] + 2*x[1])
    return p, x

print("copies")
p = P(solver='GLPK'); p.set_max(p['a'], 6); p.set_objective(p['a'])
q = copy(p); q.set_max(q['a'], 1)
print(p.solve(), q.solve(), p.get_max(p['a']), q.get_max(p['a']))
for duplicate in (copy, deepcopy):
    p, x = program(solver='GLPK'); q = duplicate(p)
    p.add_constraint(x[0] >= 1)
    print(p.number_of_constraints(), q.number_of_constraints(), p.solve(), q.solve())
    q.set_objective(x[0]); print(p.solve(), q.solve(), q.get_values(x[0]))
    q.set_binary(x[0]); print(p.is_binary(x[0]), q.is_binary(x[0]), p.get_max(x[0]), q.get_max(x[0]))
    p.remove_constraint(0); print(p.number_of_constraints(), q.number_of_constraints())
    y = q.new_variable(); print(y[0], p.number_of_variables(), q.number_of_variables())
    x[5]; x[6]; print(p.number_of_variables(), q.number_of_variables())
p, x = program(solver='GLPK'); p.solve(); q = copy(p); q.set_objective(x[0])
print(q.get_values(x[0], x[1]), q.solve(), p.get_objective_value(), p.get_values(x[0], x[1]))
p = P(solver='GLPK'); p[0]; p['b']; q = copy(p); q['c']
print(p.number_of_variables(), q.number_of_variables(), q['b'], q[0], p['d'])
p = P(solver='GLPK', check_redundant=True); p.add_constraint(p[0] <= 1); q = copy(p)
q.add_constraint(q[0] <= 1); q.add_constraint(q[0] <= 2); p.add_constraint(p[0] <= 2)
print(p.number_of_constraints(), q.number_of_constraints())
p, x = program(solver='GLPK', maximization=False); print(copy(p), copy(p).solve())
p, x = program(solver='PPL'); p.set_max(x[0], 1/3); q = copy(p); q.set_max(x[1], 1/7); print(p.solve(), q.solve(), q.base_ring())

print("lookups")
p, x = program(); q, y = program(); p.solve()
for v in (y[0], y, 2*x[0], x[0] + 1, x[0] + x[1], 5, "a", (x[0],), [y[0]], {0: x[0]}):
    attempt(lambda: p.get_values(v))
print(p.get_values(), p.get_values([]), p.get_values(x), p.get_values(x[1], [x[0], [x]]))
attempt(lambda: P().get_values(x[0]))

print("conversion")
def solved(value, **options):
    solver = options.pop('solver', None)
    p = P(solver=solver); v = p.new_variable(nonnegative=True, **options)
    p.set_max(v[0], value); p.set_objective(v[0]); p.solve()
    return p, v[0]
for solver in (None, 'PPL'):
    for kind in ({}, {'integer': True}):
        for value in (4, 1, 5/2):
            if kind and value not in ZZ:
                continue
            p, v = solved(value, solver=solver, **kind)
            for convert in (None, ZZ, bool, True, False, QQ, int, 1):
                for tolerance in (None, 1/1000, 3/4, 0, -1):
                    attempt(lambda: p.get_values(v, convert=convert, tolerance=tolerance))
p = P(); v = p.new_variable(binary=True); p.add_constraint(v[0] + v[1] <= 1); p.set_objective(v[0] + 2*v[1]); p.solve()
print(p.get_values(v, convert=bool, tolerance=1e-3), p.get_values(v, [v[1]], convert=True, tolerance=1e-3))
print(p.get_values(v[1], convert=ZZ, tolerance=1e-3)/3)

print("base rings")
for ring in (None, RDF, QQ, ZZ):
    for solver in (None, 'GLPK', 'HiGHS', 'PPL'):
        def answer():
            p = P(solver=solver, base_ring=ring); x = p.new_variable(nonnegative=True)
            p.add_constraint(3*x[0] <= 1 + 1/10^20); p.set_objective(x[0])
            return p.solve(), p.get_values(x[0]), p.base_ring()
        try:
            print(ring, solver, answer())
        except Exception as e:
            print(ring, solver, type(e).__name__, str(e))
def fails(build):
    p = P(base_ring=QQ); build(p); attempt(p.solve)
fails(lambda p: p.set_objective(p[0]))
fails(lambda p: (p.add_constraint(p[0] <= 1), p.add_constraint(p[0] >= 2)))
fails(lambda p: (p.set_integer(p[0]), p.add_constraint(2*p[0] == 1)))
fails(lambda p: (p.set_integer(p[0]), p.set_min(p[0], 0), p.set_objective(p[0])))
p = P(base_ring=QQ); x = p.new_variable(integer=True); p.add_constraint(2*x[0] <= 7); p.set_objective(x[0]/3); print(p.solve(), p.get_values(x))
# Unbounded, but with no integer point, by less than a float solver's tolerance.
def near(p):
    p.set_integer(p['n']); p.add_constraint(p['n'] == 1 - 1/10^9); p.set_objective(p['r'])
fails(near)

print("row names in show")
for solver in (None, 'GLPK'):
    p, x = program(solver=solver)
    p.add_constraint(x[0] - x[1] >= -1, name='low'); p.add_constraint(x[0] + x[1], min=0, max=5)
    p.show(); p.remove_constraint(0); p.show()

print("families, and variables the program does not have")
for solver in ('HiGHS', 'GLPK'):
    p, x = program(solver=solver)
    p.solve(); print(p.get_values(x[5]), p.get_values(x[1], convert=ZZ, tolerance=oo), p.get_values(x[1], convert=ZZ, tolerance=sqrt(2)/100))
    q = P(solver=solver); q[0]; n = p.number_of_constraints()
    for row in (lambda: q.add_constraint(x[5] <= 1), lambda: q.add_constraint(x[5], max=1), lambda: q.add_constraint(q[0] <= x[1]), lambda: q.add_constraint(0*x[1] + q[0] <= 1)):
        attempt(row)
    print(q.number_of_constraints())
p, x = program(solver='GLPK'); d = deepcopy({'p': p, 'x': x}); y = d['x']
print(d['p'].solve(), d['p'].get_values(y[0], y[1]), y is x, y.mip() is p)
y[7]; print(len(x), len(y), p.number_of_variables(), d['p'].number_of_variables())
q = copy(p); x[8]
attempt(lambda: q.set_integer(x))
