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

# Integer feasibility at decimal boundaries. Combine coefficients and
# shift constants before solving, including an equality in each form.
def decimal_model(row):
    p = MixedIntegerLinearProgram()
    i = p.new_variable(integer=True)[0]
    p.set_objective(i)
    p.add_constraint(row(i))
    attempt(p.solve)

decimal_model(lambda i: 0.1*i <= 0.3)
decimal_model(lambda i: 0.1*i == 0.3)
decimal_model(lambda i: 0.1*i + 0.2*i == 0.9)
decimal_model(lambda i: 0.1*i + 0.1 <= 0.4)
p = MixedIntegerLinearProgram()
v = p.new_variable(binary=True)
b, c = v[0], v[1]
p.set_objective(b + c)
p.add_constraint(0.1*b + 0.2*c <= 0.3)
print(p.solve())

# Both links matter, even when the shared operand is a scalar.
def binary_chain(row):
    p = MixedIntegerLinearProgram()
    v = p.new_variable(binary=True)
    b, c = v[0], v[1]
    p.set_objective(b)
    print(p.add_constraint(row(b, c), return_indices=True))
    attempt(p.solve)

binary_chain(lambda b, c: b == c == 0)
binary_chain(lambda b, c: b <= 0 <= c)
binary_chain(lambda b, c: 0 == b == 1)
binary_chain(lambda b, c: c >= 0 >= b)

p = MixedIntegerLinearProgram()
v = p.new_variable(binary=True)
b, c = v[0], v[1]
attempt(lambda: p.add_constraint(b <= 1, max=0))
attempt(lambda: p.add_constraint(sum([]) >= 1))
attempt(lambda: p.add_constraint([b <= 0]))
attempt(lambda: p.add_constraint(b != 1))
attempt(lambda: p.add_constraint(b <= c == 0))
attempt(lambda: p.add_constraint(b == c >= 0))
attempt(lambda: p.add_constraint(b <= c >= 0))
print(p.number_of_constraints(), p.is_integer(b))

# Existing and future components share a family declaration.
p = MixedIntegerLinearProgram()
v = p.new_variable()
a = v[1]
p.set_binary(v)
p.set_objective(v[0])
p.add_constraint(v[0] <= 2)
print(p.solve(), p.is_binary(a), p.is_binary(v[0]))
p.set_objective(None)
print(p.get_objective_value(), p.solve())
p.set_objective(a + 3)
print(p.solve())
p.set_objective(None)
print(p.get_objective_value(), p.solve())
p.set_integer(v)
print(p.is_integer(v[2]), p.is_binary(v[2]))
p.set_real(v)
print(p.is_real(v[3]))
z = p.new_variable(True)[0]
p.set_objective(z)
p.add_constraint(z <= 2)
print(p.is_real(z), p.solve())
print(p.is_binary(p.new_variable(False, True)[0]))
# Sage 10.10 takes new_variable(real, binary, integer, ...) positionally and
# rejects an unknown keyword with TypeError (the message wording differs).
try:
    p.new_variable(foo=1)
except TypeError as e:
    print(type(e).__name__)
attempt(lambda: p.new_variable(real=True, binary=True))
attempt(lambda: p.new_variable(indices=[0])[1])
attempt(lambda: p.new_variable(indices=[])[0])

# Row numbers count the rows actually added, including vector components.
p = MixedIntegerLinearProgram()
x, y = p['x'], p['y']
print(x, p.add_constraint(0 <= x <= 1, return_indices=True))
print(p.add_constraint(y == x == 1, return_indices=True))
print(p.constraints())
attempt(lambda: p.add_constraint(x, min=2, max=1))
attempt(lambda: p.add_constraint(x, max=y))
attempt(lambda: p.add_constraint(x, min=y))
attempt(lambda: p.add_constraint({2: 1}, max=2))
print(p.number_of_constraints())

p = MixedIntegerLinearProgram()
x = p[0]
p.set_objective(x)
p.add_constraint({0: 1}, max=2)
print(p.solve())
p.add_constraint({-1: 1, 0: 2}, max=3)
print(p.solve())
print(p.add_constraint(vector([1, 2])*x <= 1, return_indices=True))
print(p.solve())
print(p.add_constraint(x*vector([2, 4]) <= vector([2, 1]), return_indices=True))
print(p.solve())
p.add_constraint(vector([1, 2])*x, max=vector([1, 0]))
print(p.solve())
attempt(lambda: p.set_objective([x]))

p = MixedIntegerLinearProgram()
p.set_objective(1)
print(p.solve())
b = p.new_variable(binary=True)[0]
p.set_objective(1)
print(p.solve())
p.set_objective(vector([2]))
print(p.solve())
p.set_objective(b)
p.add_constraint(b, max=infinity)
print(p.solve())
x = p[0]
p.set_min(x, -infinity)
p.set_max(x, infinity)
p.add_constraint(x, min=-infinity, max=infinity)
print(p.get_min(x), p.get_max(x), p.constraints())
print(p.solve())

# Equivalent scaled inequalities, distinct bounds, removal and re-addition.
p = MixedIntegerLinearProgram(check_redundant=True)
x = p[0]
p.add_constraint(x <= 1)
p.add_constraint(x <= 1)
print(p.number_of_constraints())
print([p.add_constraint(row, return_indices=True)
       for row in (2*x <= 2, -x >= -1, x <= 2, x >= 1, x == 1, x == 1)])
p.remove_constraint(0)
print(p.add_constraint(x <= 1, return_indices=True))
