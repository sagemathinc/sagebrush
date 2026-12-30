# Integer programs whose variables have no bounds, or very many values: the
# search ends, with the optimum or the proof that there is no integer point.
# Sage 10.10 gives no answer to any of these within 8 seconds, but for the last.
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
print(solve('PPL', True, [((2, 2), 5, None)], (1, 1)))
print(solve('PPL', True, [((1, 1), -22/7, None)], (1, 1)))
print(solve('PPL', True, [((1, 1), -3.5, None)], (1, 1), least=-10^6))
print(solve('PPL', True, [((1, 1, 0), 3, None), ((1, -1, 0), 2, None), ((0, 1, 1), 1/2, None)], (3, 1, 1)))
print(solve('PPL', False, [((2, -2), 5, None)], (1, 1), True))
for s in ('GLPK', 'PPL'):
    # a real variable beside them
    print(solve(s, True, [((2, 2, 1), 5, None), ((0, 0, 1), None, 1/2)], (2, 2, 3), real=(2,)))
# no integer point, with a relaxation that has infinitely many
print(solve('GLPK', False, [((2, 2), 5, 5)], (0, 0)))
print(solve('GLPK', False, [((2, -2), 5, 5)], (0, 0), True))
print(solve('GLPK', True, [((3, -3), 1, 2)], (1, 1), True))
print(solve('GLPK', True, [((3, 5, 7), 1, 1), ((2, 4, -6), 3, 3)], (0, 0, 0)))
# no integer point; Sage has x = 19999900, y = 19999901 for this row, where its left side is -99
p = MixedIntegerLinearProgram(solver='GLPK'); v = p.new_variable(integer=True, nonnegative=True); x, y = v[0], v[1]
p.set_min(x, 19999900); p.set_max(x, 20000010)
p.add_constraint(20000000*x - 19999999*y == 1/2); p.set_objective(-x)
try: print(p.solve(), p.get_values(x), p.get_values(y))
except Exception as e: print(e)
