# Solver-specific behaviour and expression edge cases, pinned with Sage 10.10.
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
    x, y = v[0], v[1]
    p.set_objective(x + 2*y)
    return p, x, y

def chain(row):
    p, x, y = binaries()
    p.set_objective(x-y)
    c = row(x, y)
    p.add_constraint(c)
    print(c, p.solve(), p.number_of_constraints())

chain(lambda x, y: x >= y >= x >= 0)
chain(lambda x, y: x <= y <= x <= 0)
chain(lambda x, y: 0 == x == 0 == y)
chain(lambda x, y: x == 0 == x == y)
chain(lambda x, y: x == y == 0 == x)

# The relaxation can be arbitrarily close to one without admitting one.
for d in (10**9, 10**30):
    p = P(solver='PPL')
    x = p.new_variable(binary=True)[0]
    y = p[0]
    p.set_objective(x)
    p.set_min(y, 0)
    p.add_constraint(x + y <= 1 - QQ(1)/d)
    print(p.solve(), p.get_values(x))

for solver in (None, 'GLPK', 'PPL'):
    p = P(solver=solver)
    p.set_objective(5)
    print(solver, p.solve())
    x = p.new_variable(binary=True)[0]
    p.set_objective(5)
    print(p.solve(), p.is_binary(x), p.is_integer(x))
    p.set_objective(x)
    print(p.solve())
    p.set_objective(None)
    print(p.get_objective_value())
    p.set_objective(x + 3)
    print(p.solve())
    p.set_objective(None)
    print(p.get_objective_value())
    p.set_max(x, 0)
    print(p.get_objective_value(), p.solve())

p = P()
p.set_objective(5)
p.set_objective(None)
print(p.get_objective_value())

a = vector([1, 2])
for solver in ('PPL', 'GLPK'):
    p = P(solver=solver)
    x = p[0]
    print(QQ(1)/3*x, x*a <= vector([2, 3]))
    p.set_max(x, QQ(1)/3)
    p.set_objective(x/3)
    print(p.get_max(x), p.solve(), p.get_values(x))

p = P()
v = p.new_variable(binary=True)
x = v[0]
p.set_objective(vector([2, 5]))
y = v[1]
print(p.solve())

def binary_row(row):
    p, x, y = binaries()
    p.add_constraint(row(x, y))
    return p.solve(), p.number_of_constraints()

attempt(lambda: binary_row(lambda x, y: x <= 0 <= y*a))
rejected(lambda: binary_row(lambda x, y: x <= y*a))
rejected(lambda: binary_row(lambda x, y: x*a + [1, 2] <= a))
attempt(lambda: binary_row(lambda x, y: 2*(x*a) <= a))
attempt(lambda: binary_row(lambda x, y: x-y*a <= a))
b = vector([1., 2.])
attempt(lambda: binary_row(lambda x, y: x*b <= 1))
attempt(lambda: binary_row(lambda x, y: b*x <= 1))
p, x, y = binaries()
p.set_objective(b)
print(p.solve())

p, x, y = binaries()
attempt(lambda: p.add_constraint({0: x}, max=0))
print(p.add_constraint(x <= 1, return_indices=True), p.solve())
p.add_constraint({"0": 1}, max=0)
print(p.solve())

p = P(check_redundant=True)
x, y = p[0], p[1]
print([p.add_constraint(c, return_indices=True)
       for c in (x + 2*y <= 3, .3*x + .6*y <= .9, x <= 1, x + 0*y <= 1)])
attempt(lambda: p.add_constraint(x-x <= 0, return_indices=True))
print(p.number_of_constraints())

# Singleton bounds, then the residual across columns, in both row orders.
for reverse in (False, True):
    p = P()
    x = p[0]
    p.set_objective(x)
    rows = [.1*x <= .3, x >= 3]
    for c in (rows[::-1] if reverse else rows):
        p.add_constraint(c)
    attempt(p.solve)
    p = P()
    x = p.new_variable(binary=True)[0]
    y = p[0]
    p.set_objective(x)
    rows = [.1*x + .2*y <= .3, x >= 1, y >= 1]
    for c in (rows[::-1] if reverse else rows):
        p.add_constraint(c)
    attempt(p.solve)
    p.add_constraint(.1*x + .2*y <= .3 - 2e-8)
    attempt(p.solve)

def bounded(row):
    p = P()
    x = p.new_variable(integer=True, nonnegative=True)[0]
    p.set_max(x, 5)
    p.set_objective(x)
    p.add_constraint(row(x))
    return p.solve()

for d in (1e-8, 1.01e-8):
    print(bounded(lambda x: x <= 1-d), bounded(lambda x: (d/5)*x <= 0))
for d in (5e-9, 2e-8):
    attempt(lambda: binary_row(lambda x, y: .1*x + .2*y == .3-d))

for solver in (None, 'GLPK'):
    p = P(solver=solver)
    x = p[0]
    p.set_objective(x)
    p.add_constraint(x <= 1e20)
    attempt(p.solve)

p, x, y = binaries()
attempt(lambda: p.set_max(1.0*x, 0))
attempt(lambda: p.set_max(P()[0], 0))
print(p.solve())

# Bounds apply to current components. A later column has no solved value yet.
p = P()
v = p.new_variable(binary=True)
x = v[0]
p.set_objective(x)
print(p.solve())
y = v[1]
print(p.get_values(v))
p.set_max(v, 0)
print(p.solve(), p.get_max(v[2]))
attempt(lambda: p.add_constraint(x, max=float('nan')))

p = P(solver='GLPK')
v = p.new_variable(integer=True)
x = v[0]
p.set_min(x, 1)
p.set_real(v)
print(p.get_min(x))
v = p.new_variable(binary=True)
x = v[0]
p.set_integer(v)
print(p.is_binary(x), p.is_integer(x))

# Both sides of an exact constraint and the program display stay rational.
p = P(solver='PPL')
x = p[0]
p.set_objective(x/3 + 1/5)
p.set_min(x, 1/5)
print(x/3 <= 1/3)
p.add_constraint(x/3 <= 1/3)
print(p.constraints())
p.show()

# Decimal vector bounds and failed scalar conversions leave chain state clean.
p = P()
x = p.new_variable(binary=True)[0]
print(p.add_constraint(x*b, max=b, return_indices=True))
attempt(lambda: p.add_constraint(x*b, min=x))
print(p.add_constraint(x <= 1, return_indices=True))

# The same relaxation crosses the GLPK and HiGHS thresholds separately.
for solver in (None, 'GLPK', 'PPL'):
    for gap in (QQ(1)/10**9, QQ(1)/10**6, QQ(1)/10**5, QQ(101)/10**7):
        if solver == 'GLPK' and gap in (QQ(1)/10**6, QQ(1)/10**5):
            continue  # GLPK breaks the row here: design/sage-deviations.md
        p = P(solver=solver)
        x = p.new_variable(binary=True)[0]
        y = p[0]
        p.set_min(y, 0)
        p.set_objective(x)
        p.add_constraint(x + y <= 1 - gap)
        print(solver, gap, p.solve(), p.get_values(x))
