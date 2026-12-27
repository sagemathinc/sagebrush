# Bounds and kinds given to a whole family of variables (p.new_variable()), before, between and after
# its components are used, and bounds or rows of integer variables that are doubles.
import itertools, random
def out(f):
    try: return repr(f())
    except Exception as e: return type(e).__name__

# The optimum of the audit's example: x[0] <= 1 comes from the family
M = MixedIntegerLinearProgram
def f(): p = M(); x = p.new_variable(); p.set_max(x, 1); p.add_constraint(x[0] <= 2); p.set_objective(x[0]); return p.solve()
print(out(f))
def f(): p = M(); x = p.new_variable(); p.set_max(x, 1); return p.get_max(x), p.get_min(x), p.get_max(x['new']), x
print(out(f))
def f(): p = M(maximization=False); x = p.new_variable(); p.set_min(x, -3/2); p.set_objective(x['a'] + x['b']); return p.solve(), x
print(out(f))
def f(): p = M(); x = p.new_variable(nonnegative=True); p.set_integer(x); p.set_max(x, 7/2); p.set_objective(x[0] + x[1]); return p.solve(), x
print(out(f))
def f(): p = M(); x = p.new_variable(real=True); x[0]; p.set_max(x, 5); p.set_objective(x[0] + x[1]); return p.solve(), p.get_max(x[0]), p.get_max(x[1])
print(out(f))
def f(): p = M(); x = p.new_variable(); p.set_max(x, 3); q = copy(p); x[0]; return p.get_max(x[0]), x, q.number_of_variables()
print(out(f))

# Every pair of calls, before and after the first component
ops = {'min0': lambda p, x: p.set_min(x, 0), 'min-2': lambda p, x: p.set_min(x, -2), 'min1/2': lambda p, x: p.set_min(x, 1/2), 'minNone': lambda p, x: p.set_min(x, None),
  'max1': lambda p, x: p.set_max(x, 1), 'max7/2': lambda p, x: p.set_max(x, 7/2), 'maxNone': lambda p, x: p.set_max(x, None),
  'integer': lambda p, x: p.set_integer(x), 'binary': lambda p, x: p.set_binary(x), 'real': lambda p, x: p.set_real(x), 'use': lambda p, x: x[len(x.keys())]}
def state(p, x, n): return [(int(p.is_real(x[k])), int(p.is_integer(x[k])), int(p.is_binary(x[k])), p.get_min(x[k]), p.get_max(x[k])) for k in range(n)]
def optimum(p, x):
    p.add_constraint(sum(x[k] for k in range(3)) <= 100); p.add_constraint(x[0] - x[1] <= 9); p.add_constraint(x[1] - x[2] <= 9); p.add_constraint(x[2] - x[0] <= 9)
    p.set_objective(x[0] + 2*x[1] + 3*x[2]); return p.solve()
for solver in (None, 'GLPK', 'PPL'):
    for first in ({}, {'integer': True}, {'binary': True}, {'nonnegative': True}):
        for (a, f), (b, g) in itertools.product(ops.items(), repeat=2):
            if solver and a > b: continue
            if solver == 'GLPK' and '/' in a + b: continue  # (GLPK refuses an integer variable with a fractional bound)
            for pre in (0, 1):
                p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(**first)
                if pre: x[0]
                f(p, x); g(p, x)
                print(solver, *first, pre, a, b, out(lambda: (p.get_min(x), p.get_max(x))), state(p, x, 3), x, out(lambda: optimum(p, x)))

# c*x <= c for a large rational c: x <= 1, not 0
for solver in (None, 'GLPK'):
    for c in (10^9/3, 10^8/3, 10^12/7, 123456789/7, 10^9 + 1/3):
        for k in (1, 2, 3):
            p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(integer=True)[0]; p.add_constraint(c*x <= k*c); p.set_objective(x); print(solver, c, k, p.solve())

# A bound that is a double is not exceeded (with four rows x <= b it is, by the tolerance: test_milp_large_bounds_dev)
for b in ('99999999999999.75', '999999999999999.5', '9999999999999.875', '4503599627370495.5', '123456789012.375', '1e15', '1000000.9999'):
    for kind in ({}, {'integer': True}):
        r = []
        for way in range(3):
            if way == 1 and (b, len(kind)) in (('99999999999999.75', 0), ('99999999999999.75', 1), ('999999999999999.5', 1), ('4503599627370495.5', 1)): continue
            p = MixedIntegerLinearProgram(maximization=way < 2); x = p.new_variable(**kind)[0]
            if way == 0: p.set_max(x, float(b))
            elif way == 1: p.add_constraint(x <= float(b))
            else: p.set_min(x, -float(b))
            p.set_objective(x); r.append(p.solve())
        print(b, *kind, r)
