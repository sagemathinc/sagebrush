# Rounding and scalar versus vector coercion, pinned with Sage 10.10.
P = MixedIntegerLinearProgram

def attempt(action):
    try:
        action()
    except Exception as e:
        print(type(e).__name__, str(e))

# A small error in a column can still exceed the row budget.
def budget(cost, weight, limit, lower):
    p = P(solver='GLPK')
    v = p.new_variable(binary=True)
    x, y = v[0], v[1]
    p.set_objective(3*x + y)
    row = cost*x + weight*y
    if lower:
        p.add_constraint(-row, min=-limit)
    else:
        p.add_constraint(row <= limit)
    print(p.solve(), p.get_values(v))

for lower in (False, True):
    attempt(lambda: budget(1000.01, 500, 1000, lower))
    attempt(lambda: budget(1.000009, 0.5, 1, lower))
    attempt(lambda: budget(1000, 500, 1000, lower))

# Decimal budgets with and without room for both. (Where GLPK overspends,
# the answer is not Sage's: design/sage-deviations.md.)
for row in ((1000.006, 500, 1000), (2000.01, 1500, 3500), (1000.01, 750, 1000), (10^9 + 1, 10^9, 2*10^9),
            (0.1, 0.2, 0.3), (19.99, 5.01, 25), (0.7, 0.1, 0.8), (1100000000.1, 2200000000.2, 3300000000.3)):
    for lower in (False, True):
        attempt(lambda: budget(*row, lower))

def integer_model():
    p = P(solver='PPL')
    i = p.new_variable(integer=True, nonnegative=True)[0]
    p.set_objective(i)
    return p, i

a = vector([QQ(1)/10, QQ(1)/5])
b = vector([0.3, 0.6])

def bounded(add):
    p, i = integer_model()
    add(p, i)
    print(p.constraints())
    print(p.solve(), p.get_values(i))

attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a <= b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a, max=b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(i*a, min=b, max=b)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(0.1*i <= 0.3)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(0.1*i + 0.2*i == 0.9)))
attempt(lambda: bounded(lambda p, i: p.add_constraint(0.1*i + 0.1, max=0.4)))
attempt(lambda: bounded(lambda p, i: p.add_constraint({0: 0.1}, max=0.3)))

def objectives():
    p = P(solver='PPL')
    x = p.new_variable(binary=True)[0]
    p.set_objective(0.1*x)
    opt = p.solve()
    print(opt, 10*opt == 1)
    p.set_objective(0.1*x + 0.2*x + 0.1)
    print(p.solve(), p.get_objective_value())
    p.set_objective(x/0.1)
    print(p.solve())
    q = P(solver='PPL')
    y = q[0]
    q.set_max(y, 0.3)
    q.set_objective(0.1*y)
    print(q.solve(), q.get_values(y))

attempt(objectives)

# Decimal vectors are valid bounds, but cannot be extended to QQ as factors.
p, i = integer_model()
attempt(lambda: print(i*vector([0.1, 0.2])))
attempt(lambda: print(vector([0.1, 0.2])*i))
attempt(lambda: print(i*vector([1.0])))
attempt(lambda: print(i*a <= b))
attempt(lambda: print(b == i*a))

def check_factor(action):
    try:
        print(action())
    except Exception as e:
        print(type(e).__name__)

check_factor(lambda: i*a + b)
check_factor(lambda: i*a - b)
check_factor(lambda: i*a * 0.1)

# An invalid vector cost is detected at solve time. Zeros are omitted.
def cost(v):
    p.set_objective(v)
    print("set", v.base_ring())
    print(p.solve())

p.set_max(i, 1)
attempt(lambda: cost(vector([0.1])))
attempt(lambda: cost(vector(RDF, [0.1])))
attempt(lambda: cost(vector([0.0])))
attempt(lambda: cost(vector([0.0, 0.1])))
attempt(lambda: cost(vector([1/10])))

def display():
    p = P()
    x, y = p[0], p[1]
    v, z = vector([1, 2]), vector([0, 0])
    print(x*v, x*v+z, x*v-z, x*v+v-v)
    print(x*v == z, z == y*v)
    print(x*v == z == y*v)
    print(x*v == vector([0., 0.]) == y*v)
    print((x + 0)*v, x*z, x*v-x*v)

attempt(display)

# Rounding a relaxation can lower the objective: a better point may be left.
def tight(c, row, upper):
    p = P(solver='GLPK'); v = p.new_variable(integer=True, nonnegative=True); x, y = v[0], v[1]
    p.set_max(x, 5); p.set_max(y, upper); p.set_objective(c[0]*x + c[1]*y); p.add_constraint(row[0]*x + row[1]*y <= row[2])
    print(p.solve(), p.get_values(x), p.get_values(y))
attempt(lambda: tight((100000, 0.008), (1, 1e-6, 2.000004), 3))
attempt(lambda: tight((1000000, 0.4), (2, 1e-5, 4.00001), 5))
attempt(lambda: tight((1000, 0.003), (3, 3e-6, 6.000018), 6))
