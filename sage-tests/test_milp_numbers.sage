# Exact bounds beside coefficients that are doubles, and the other way round: 1/10 and 0.1 are one number
def out(f):
    try: return f()
    except Exception as e: return type(e).__name__
def r6(v): return round(float(v), 6) if abs(float(v)) > 1e-9 else 0
B = [1/10, 1/3, 2/3, 1/7, 3/10, 0.1, 0.3, 1/3.0]; C = [0.1, 0.2, 0.3, 3, 1/3, 1/10, 10, 0.7]
for solver in (None, 'GLPK', 'PPL'):
    for t in B:
        for c in C:
            row = []
            q = QQ(t) if t in QQ else t
            for kind in range(6):
                p = MixedIntegerLinearProgram(solver=solver, maximization=kind not in (1, 4)); x = p.new_variable(real=True)[0]; b = p.new_variable(binary=True)[0]; n = p.new_variable(integer=True)[0]
                p.set_min(x, 0); p.set_max(x, 100); p.set_min(n, 0); p.set_max(n, 40)
                if kind == 0:     # t*b <= x <= t, by a bound above and a row below
                    p.set_max(x, t); p.add_constraint(t*b <= x); p.add_constraint(x <= 2*t*b); p.set_objective(20*x - b)
                elif kind == 1:   # x >= t by a bound, x <= t*b by a row
                    p.set_min(x, t); p.add_constraint(x <= t*b); p.set_objective(x + b)
                elif kind == 2:   # c*b <= x, x <= 2*c*b, x <= t
                    p.set_max(x, t); p.add_constraint(c*b <= x); p.add_constraint(x <= 2*c*b); p.set_objective(20*x - b)
                elif kind == 3:   # c*n <= t with an integer n
                    p.add_constraint(c*n <= t); p.set_objective(n)
                elif kind == 4:   # c*n >= x >= t
                    p.set_min(x, t); p.add_constraint(c*n >= x); p.set_objective(n)
                else:             # c*n == x, x <= 3*t
                    p.set_max(x, 3*t); p.add_constraint(c*n == x); p.set_objective(x)
                row.append((out(lambda: r6(p.solve())), out(lambda: "-" if kind == 4 else r6(p.get_values(x) if kind != 3 else p.get_values(n)))))
            print(solver, '| t', t, '| c', c, '|', *row)
for solver in (None, 'GLPK', 'PPL'):
    # sums of coefficients against a bound: 0.1 + 0.2 and 3/10
    for t, cs in ((3/10, (0.1, 0.2)), (0.3, (0.1, 0.2)), (3/10, (1/10, 1/5)), (0.3, (1/10, 1/5)), (1, (1/3, 1/3, 1/3)), (1, (0.1,)*10), (7/10, (0.1, 0.6)), (0.7, (0.1, 0.6)), (1, (0.7, 0.2, 0.1))):
        p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(real=True)[0]; b = p.new_variable(binary=True)
        p.set_min(x, 0); p.set_max(x, t); p.add_constraint(sum(c*b[i] for i, c in enumerate(cs)) <= x); p.set_objective(sum(b[i] for i in range(len(cs))))
        q = MixedIntegerLinearProgram(solver=solver, maximization=False); y = q.new_variable(real=True)[0]; d = q.new_variable(binary=True)
        q.set_max(y, 100); q.set_min(y, t); q.add_constraint(sum(c*d[i] for i, c in enumerate(cs)) >= y); q.set_objective(sum(d[i] for i in range(len(cs))))
        print(solver, 'sum', t, cs, out(lambda: r6(p.solve())), out(lambda: r6(q.solve())))
    p = MixedIntegerLinearProgram(solver=solver); x = p.new_variable(nonnegative=True)[0]; b = p.new_variable(binary=True)[0]
    p.set_max(x, 1/10); p.add_constraint(0.1*b <= x); p.add_constraint(x <= 0.2*b); p.set_objective(20*x - b); print(solver, 'first', p.solve())
