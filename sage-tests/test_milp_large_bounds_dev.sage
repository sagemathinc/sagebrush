# Where Sage refuses the bound, or its answer is a consequence of a tolerance
def out(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
M=MixedIntegerLinearProgram
def c2(s,b,eq,lower=False):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]; (p.set_min if lower else p.set_max)(x,b)
    if eq is not None: p.add_constraint(x==eq)
    p.set_objective(x); return p.solve()
print('GLPK', out(lambda: c2('GLPK',float('0.999999999'),1)), out(lambda: c2('GLPK',float('0.999999999'),None)), out(lambda: c2('GLPK',float('1.000000001'),1,True)), out(lambda: c2('GLPK',float('1.000000001'),None,True)), out(lambda: c2('GLPK',float('99999999999999.75'),None)), out(lambda: c2('GLPK',float('99999999999999.25'),None,True)), out(lambda: c2('GLPK',3*0.1*10,None)), out(lambda: c2('GLPK',float('2.9999999999999996'),None)))
def c4(k):
    p=M(); x=p.new_variable()[0]; p.set_max(x,float('99999999999999.75')); y=p.new_variable(integer=True)[0]
    if k: p.add_constraint(y==x)
    else: p.set_min(x,10^14)
    p.set_objective(x); return p.solve()
print('4', out(lambda: c4(True)), out(lambda: c4(False)))
def c6(m):
    p=M(); x=p.new_variable(); x[0]; q=copy(p); getattr(q,m)(x,1); p.add_constraint(x[0]<=3); p.add_constraint(x[1]<=3); p.set_objective(x[0]+x[1]); return (p.get_max(x[0]),p.get_max(x[1]),p.get_min(x[0]),p.get_min(x[1]),q.get_max(x[0]),q.get_min(x[0]),p.solve())
print('6', out(lambda: c6('set_max')), out(lambda: c6('set_min')))
