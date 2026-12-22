# Variable families whose type is set as a whole, binary variables as the solver counts them, refused bounds
# and options.  set_binary(b) before the first b[i] left the later components real: b[0] == 1/2 was solved.
from sage.numerical.mip import MIPSolverException
def show(label, f):
    try:
        print(label, '|', f())
    except (ValueError, MIPSolverException) as e:
        print(label, '|', type(e).__name__, str(e)[:23])
def lp():
    return MixedIntegerLinearProgram(solver='GLPK')
def half():
    p = lp(); b = p.new_variable(real=True); p.set_binary(b)
    p.add_constraint(b[0] == 1/2)
    return p.solve()
show('b[0] == 1/2', half)
# (the lower bound after set_real is left out: Sage then reports 0.0 for a free variable that has none)
def types(kind, change, **kwds):
    p = lp(); x = p.new_variable(**kwds); x[0]
    getattr(p, change)(x)
    return [(p.is_binary(v), p.is_integer(v), p.is_real(v), p.get_min(v) if change != 'set_real' else '', p.get_max(v)) for v in (x[0], x[1])], x
for kwds in (dict(real=True), dict(integer=True), dict(binary=True), dict(nonnegative=True)):
    for change in ('set_binary', 'set_integer', 'set_real'):
        show('%s %s' % (list(kwds)[0], change), lambda: types(None, change, **kwds))
def bound(b, lo=None, hi=None, sign=1, **kwds):
    p = lp(); x = p.new_variable(**kwds)
    if lo is not None:
        p.set_min(x[0], lo)
    if hi is not None:
        p.set_max(x[0], hi)
    p.set_objective(sign*x[0])
    return p.is_binary(x[0]), p.is_integer(x[0]), p.solve()
show('binary <= 1/2', lambda: bound(0, hi=1/2, binary=True))
show('binary <= 5', lambda: bound(0, hi=5, binary=True))
show('binary >= 1', lambda: bound(0, lo=1, sign=-1, binary=True))
show('integer <= 5/2', lambda: bound(0, hi=5/2, integer=True, nonnegative=True))
show('integer 3..2', lambda: bound(0, lo=3, hi=2, integer=True))
show('integer 0..1', lambda: bound(0, lo=0, hi=1, integer=True))
show('real 3..2', lambda: bound(0, lo=3, hi=2, real=True))
show('real <= 5/2', lambda: bound(0, hi=5/2, real=True))
def row():
    p = lp(); x = p.new_variable(); p.add_constraint(x[0], min=3, max=2); p.set_objective(x[0])
    return p.solve()
show('row 3..2', row)
for kwds in (dict(binary=True, integer=True), dict(real=True, integer=True), dict(real=True, binary=True)):
    show(sorted(kwds), lambda: lp().new_variable(**kwds))
show('solver', lambda: MixedIntegerLinearProgram(solver='not-a-solver') and None)
show('solver', lambda: MixedIntegerLinearProgram(solver='glpk'))
