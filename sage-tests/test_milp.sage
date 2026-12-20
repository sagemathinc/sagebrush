# Program indexing and solve statuses, pinned with Sage 10.10.
def attempt(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__, str(e))

# The implicit and explicit families share column numbering, not keys.
p = MixedIntegerLinearProgram()
v = p.new_variable(nonnegative=True)
a, b, c = p['a'], v['a'], p[2, 'c']
print(a, b, c, p['a'] is a, p[(2, 'c')] is c, p.number_of_variables())
print(p.get_min(a), p.get_max(a), p.get_min(b), p.is_real(c))
p.set_min(c, 1)
p.set_objective(a + 4*b - 2*c + 3)
p.add_constraint(-5 <= a + b <= -1)
p.add_constraint(a - b + 1, min=-6, max=-1)
print(p.solve(), p.get_objective_value(), p.get_values(a, b, c), p.get_values(v))
p.set_objective(-2*a - b - c)
print(p.solve(), p.get_values([a, b, c]))

# Bound the missing direction, then make the same model infeasible.
p = MixedIntegerLinearProgram(maximization=False)
p.set_objective(p[7] - p[0])
p.add_constraint(p[7] >= -3)
attempt(p.solve)
p.add_constraint(p[0], max=4)
print(p.solve(), p.get_values(p[7]), p.get_values(p[0]))
p.add_constraint(p[0] >= 5)
attempt(p.solve)

# The relaxation has a fractional optimum but the interval has no integer.
p = MixedIntegerLinearProgram()
x = p['count']
p.set_objective(x)
p.add_constraint(1.25 <= x <= 1.5)
print(p.solve(), p.get_values(x))
p.set_integer(p['count'])
attempt(p.solve)
attempt(p.solve)

# Invalid bounds must not silently add or discard a row.
attempt(lambda: p.add_constraint(x))
attempt(lambda: p.add_constraint(x <= 1, min=0))
attempt(lambda: p.add_constraint(False))
print(p.number_of_constraints())

p = MixedIntegerLinearProgram()
p.set_integer(p[0])
p.set_objective(p[0])
attempt(p.solve)
p = MixedIntegerLinearProgram(solver='GLPK')
p.set_objective(p[0])
attempt(p.solve)
p.add_constraint(4 <= p[0] <= 3)
attempt(p.solve)

# An unbounded relaxation: "infeasible" once the integer variables have no
# feasible value, "unbounded or infeasible" when they do, "unbounded" with none.
def _milp_status(add, integer=True):
    p = MixedIntegerLinearProgram()
    x = p.new_variable(real=True)
    p.set_objective(x[0])
    if integer:
        add(p, p.new_variable(integer=True)[0])
    try:
        print(p.solve())
    except Exception as e:
        print(type(e).__name__ + ": " + str(e))
_milp_status(lambda p, y: p.add_constraint(2*y == 1))
_milp_status(lambda p, y: (p.add_constraint(y >= 1.25), p.add_constraint(y <= 1.5)))
_milp_status(lambda p, y: p.add_constraint(2*y == 2))
_milp_status(None, integer=False)
