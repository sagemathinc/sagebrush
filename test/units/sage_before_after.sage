# Units leave no trace: every answer of solve(), assume(), assumptions() and simplification with variables named foot,
# meter, bar, day is the same before a unit was used, after all 295 were, and with the units themselves.
var('foot meter x y bar day')

def ask():
    out = []
    def show(f):
        try:
            out.append(str(f()))
        except Exception as e:
            out.append(type(e).__name__ + ': ' + str(e))
        forget()
    def under(i):
        [lambda: None, lambda: assume(foot < 0), lambda: assume(SR(0) < foot), lambda: assume(foot > 0, meter > 0), lambda: assume(meter < 0), lambda: assume(day < 0, bar < 0),
         lambda: assume(foot, 'real'), lambda: assume(bar == 2), lambda: assume(foot*meter > 0)][i]()
    for e in [bar^2 == 4, foot*x == meter, foot*x == 3*meter, day*x == 3, foot*x^2 == meter, meter*x^2 + foot*x == 0, x/foot == meter, x^2 == foot^2, sqrt(x) == foot, x^2 - bar == 0]:
        show(lambda: solve([e, y == x], x, y))
        show(lambda: solve(e, e.variables()[0]))
        for i in range(9):
            def f():
                under(i)
                r = solve(e, x) if x in e.variables() else solve(e)
                return r, assumptions()
            show(f)
    for i in range(9):
        def f():
            under(i)
            return sqrt(foot^2).simplify(), sqrt(bar^2).canonicalize_radical(), abs(foot), bool(foot > 0), bool(meter == 0), assumptions(), log(foot*meter).expand_log(), sqrt(foot*meter), foot.is_real()
        show(f)
    show(lambda: (latex(foot), SR('2*foot'), integrate(1/(x^2 + bar), x), limit(x*foot, x=oo)))
    return out

before = ask()
n = 0
for kind in units._names():
    for name in units._names()[kind]:
        u = getattr(getattr(units, kind), name)
        n += 1
        if kind != 'temperature':
            u.convert(), (3*u).convert(u)
solve(units.length.foot*x == units.length.meter, x)
units.length.foot.convert(units.length.meter)
print(assumptions(), n, 'units,', len(before), 'answers')
after = ask()
foot, meter, bar, day = units.length.foot, units.length.meter, units.pressure.bar, units.time.day
themselves = ask()
for a, b, c in zip(before, after, themselves):
    if not a == b == c:
        print('CHANGED:', a, '|', b, '|', c)
