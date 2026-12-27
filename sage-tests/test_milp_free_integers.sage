# Integer programs whose variables have no bounds, or very many values: the
# search ends, with the optimum or the proof that there is no integer point.
def solve(solver, low, rows, obj, nonnegative=False, real=(), least=None):
    p = MixedIntegerLinearProgram(solver=solver, maximization=not low)
    v = p.new_variable(integer=True, nonnegative=nonnegative); r = p.new_variable(real=True, nonnegative=True)
    w = [r[i] if i in real else v[i] for i in range(len(obj))]
    for a, lower, upper in rows:
        p.add_constraint(p.sum(c*x for c, x in zip(a, w)), min=lower, max=upper)
    if least is not None:
        for x in w: p.set_min(x, least)
    p.set_objective(p.sum(c*x for c, x in zip(obj, w)) if any(obj) else None)
    try:
        return p.solve()
    except Exception as e:
        return e
print(solve('GLPK', True, [((2, 2), 5, None)], (1, 1)))
print(solve('GLPK', True, [((1, -1), 1/2, None)], (1, 1), True), solve('PPL', True, [((1, -1), 1/2, None)], (1, 1), True))
print(solve('GLPK', True, [((1, 1), 3.5, None)], (1, 1)))
print(solve('GLPK', True, [((1, 1), -3.5, None)], (1, 1)))
print(solve('GLPK', True, [((1, 1), -22/7, None)], (1, 1)))
print(solve('GLPK', True, [((1, 1), -3.5, None)], (1, 1), least=-10^6))
print(solve('GLPK', True, [((2, 2, 2), 5, None)], (1, 1, 1)))
print(solve('GLPK', False, [((1, 1), None, 9000000.75)], (1, 2), True), solve('PPL', False, [((1, 1), None, 9000000.75)], (1, 2), True))
print(solve('GLPK', True, [((1, 1, 0), 3, None), ((1, -1, 0), 2, None), ((0, 1, 1), 1/2, None)], (3, 1, 1)))
# no integer point
for s in ('GLPK', 'PPL'):
    print(solve(s, True, [((6, 10, 15), 1, 1)], (1, 1, 1), True))
    print(solve(s, False, [((2, 2), 5, 5)], (0, 0), True))
# unbounded: GLPK looks at the relaxation only
print(solve('GLPK', False, [((2, 2), 5, 5)], (1, 0)))
print(solve('GLPK', False, [((2, -2), 5, None)], (1, 1), True))
print(solve('GLPK', True, [((1, 1), 7/2, None)], (1, 0)))
# a row with no value between its sides once they are whole, and large doubles
p = MixedIntegerLinearProgram(solver='GLPK'); v = p.new_variable(integer=True, nonnegative=True); x, y = v[0], v[1]
p.set_min(x, 10000000); p.set_max(x, 10000200)
p.add_constraint(20000000*x - 19999999*y == 0.5); p.set_objective(-x)
try: p.solve()
except Exception as e: print(e)
# sides that the tolerance moves to the same value
t = 1/10^10
print(solve('GLPK', True, [((2, 2), 6 + t, 6 + t)], (1, 1)), solve('GLPK', True, [((1, 1), 3 + t, 7/2)], (1, 1)), solve('GLPK', False, [((2, 2), 6 - 2*t, 6 - t)], (1, 1)))
# the same in a program that needs the second search (z is 1 within the tolerance)
print(solve('GLPK', False, [((2, 2, 0), None, 241), ((0, 0, 1), 1 + t, 1 + t)], (1, 1, 1), True))
# many real variables, in every row and in three
def reals(n, rows):
    p = MixedIntegerLinearProgram(solver='GLPK'); v = p.new_variable(integer=True, nonnegative=True); w = p.new_variable(real=True)
    p.add_constraint(2*v[0] + 2*v[1] <= 401)
    for a in rows: p.add_constraint(p.sum(a[j]*w[j] for j in range(n)), min=-1, max=1)
    p.add_constraint(p.sum(w[j] for j in range(n)) + v[0], min=-1, max=500); p.set_objective(v[0] + v[1])
    return p.solve()
print(reals(24, [[1 + (i == j) for j in range(24)] for i in range(24)]), reals(40, [[(i == j) + 2*(i == j + 1) - (i == j + 2) for j in range(40)] for i in range(40)]))
