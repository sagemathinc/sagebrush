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
# Rows with one variable: doubles have a tolerance of 2^-48 of their size, and exact numbers none
def c5(s,a,b,lower=False,neg=False):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]
    e=(-a)*x if neg else a*x; b=-b if neg else b
    p.add_constraint(e>=b if lower!=neg else e<=b); p.set_objective(x); return p.solve()
for s in ('HiGHS','GLPK'):
    for a,b in ((2,'1999999999999999.0'),(7,'999999999999999.5'),(1,'99999999999999.75'),(3,'299999999999999.0'),(1/2,'49999999999999.75'),(4,'399999999999999.5')):
        print('5', s, a, b, *(out(lambda: c5(s,a,float(b),l,n)) for l in (False,True) for n in (False,True)))
def c7(a,b):
    p=M(); x=p.new_variable()[0]; p.add_constraint(a*x<=float(b)); p.set_objective(x); return p.solve()
print('7', *(out(lambda: c7(*t)) for t in ((1,'99999999999999.75'),(2,'99999999999999.75'),(0.1,'99999999999999.75'))))
def c8(s,a,b,rel,lower,k=0):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]; f=k+a*x if k else a*x
    if k>1 or k<-1: p.set_min(x,0); p.set_max(x,100)
    if rel in ('max','min'): p.add_constraint(f,**{rel:b})
    else: p.add_constraint(f<=b if rel=='<=' else f>=b if rel=='>=' else f==b)
    p.set_objective(x); return p.solve()
for s,a,b in (('GLPK','1e-9','2'),('GLPK','1e-9','1.0'),('HiGHS','0.7','2100000000'),('HiGHS','19.99','19990000000')):
    a,b=RR(a),RR(b); print('8',s,a,b,out(lambda: c8(s,a,b,'==',False)),out(lambda: c8(s,-a,b,'==',True)))
a,b=RR('1e-3'),RR('7000000000000.999'); print('8 GLPK',a,b,*(out(lambda: c8('GLPK',c*a,d*b,rel,low)) for c,d,rel,low in ((1,1,'<=',False),(-1,-1,'>=',False),(1,-1,'>=',True),(-1,1,'<=',True),(1,1,'==',False),(-1,1,'==',True))))
for s,k,a,b in (('GLPK','200000.01','0.0001','200000.02'),('GLPK','1','1','99999999999999.75'),('HiGHS','600000.06','0.01','600000.07'),('HiGHS','1','1','99999999999999.75')):
    k,a,b=RR(k),RR(a),RR(b); print('9',s,k,a,b,*(out(lambda: c8(s,c*a,c*b,rel,low,c*k)) for c,rel,low in ((1,'<=',False),(1,'max',False),(1,'min',True),(1,'==',False),(-1,'>=',False),(-1,'min',False),(-1,'max',True),(-1,'==',True))))
print('exact HiGHS', *(out(lambda: c8('HiGHS',*t)) for t in ((1/3,55249244110721/3,'>=',True),(1/7,992349634/7,'>=',True),(1/49,205155502890/49,'==',False),(77558932/9,232676796,'==',False))))
print('row', *(out(lambda: c5('HiGHS',1,float(b))) for b in ('99999999999999.75','999999999999999.5','4503599627370495.5')))
