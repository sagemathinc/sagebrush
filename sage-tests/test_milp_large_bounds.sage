# Bounds of integer variables that are doubles near a whole number, large ones too; coefficients are read as they stand
def out(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
M=MixedIntegerLinearProgram
def c1(cap):
    p=M(); v=p.new_variable(nonnegative=True); x,y=v[0],v[1]; p.add_constraint(x==10*y)
    if cap: p.set_max(y,10^8)
    p.set_objective(1000000001*y-float('100000000.1')*x); return p.solve()
print('1', out(lambda: c1(True)), out(lambda: c1(False)))
def c2(s,b,eq,lower=False):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]; (p.set_min if lower else p.set_max)(x,b)
    if eq is not None: p.add_constraint(x==eq)
    p.set_objective(x); return p.solve()
print('HiGHS', [out(lambda: c2('HiGHS',float(b),None,l)) for l in (False,True) for b in ('0.999999999','0.9999999','1.000000001','99999999999999.75','99999999999999.25','2.9999999999999996','999999999999999.5','-99999999999999.75')])
def c3(b,lower=False):
    p=M(solver='PPL',maximization=not lower); x=p.new_variable(integer=True)[0]; (p.set_min if lower else p.set_max)(x,b); p.set_objective(x); return p.solve()
print('3', out(lambda: c3(10^400)==10^400), out(lambda: c3(-10^400,True)==-10^400), out(lambda: c3(10^30+1/2)), out(lambda: c3(float(2.5))), out(lambda: c3(float('99999999999999.75'))))
def c5(s,a,b,lower=False,neg=False):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]
    e=(-a)*x if neg else a*x; b=-b if neg else b
    p.add_constraint(e>=b if lower!=neg else e<=b); p.set_objective(x); return p.solve()
for s in ('HiGHS','GLPK','PPL'):
    for a,b in ((2,'1999999999999999.0'),(7,'999999999999999.5'),(1,'99999999999999.75'),(3,'299999999999999.0'),(1/2,'49999999999999.75'),(4,'399999999999999.5'),(3,'8.999999999999998'),(1,'999999.999999999'),(5,'1e15')):
        print('5', s, a, b, *(out(lambda: c5(s,a,float(b),l,n)) for l in (False,True) for n in (False,True)))
    print('5b', s, out(lambda: c5(s,0.1,0.3)), out(lambda: c5(s,float(0.1),float(3*0.1))), out(lambda: c5(s,float(0.1),float('0.7')+float('0.1'))), out(lambda: c5(s,float('0.3'),float('1e14')*float('0.3'))))
def c7(b):
    p=M(); x=p.new_variable()[0]; p.set_max(x,float(b)); p.set_objective(x); return p.solve()
def c8(a,b):
    p=M(); x=p.new_variable()[0]; p.add_constraint(a*x<=float(b)); p.set_objective(x); return p.solve()
print('7', [out(lambda: c7(b)) for b in ('99999999999999.75','999999999999999.5','0.3')], [out(lambda: c8(a,b)) for a in (1,2,-3,0.1) for b in ('99999999999999.75','199999999999999.5')])
