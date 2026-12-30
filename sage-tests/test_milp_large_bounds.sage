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
    for a,b in ((2,'1999999999999999.0'),(7,'999999999999999.5'),(1,'99999999999999.75'),(3,'299999999999999.0'),(1/2,'49999999999999.75'),(4,'399999999999999.5'))*(s=='PPL')+((3,'8.999999999999998'),(1,'999999.999999999'),(5,'1e15')):
        print('5', s, a, b, *(out(lambda: c5(s,a,float(b),l,n)) for l in (False,True) for n in (False,True)))
    print('5b', s, out(lambda: c5(s,0.1,0.3)), out(lambda: c5(s,float(0.1),float(3*0.1))), out(lambda: c5(s,float(0.1),float('0.7')+float('0.1'))), out(lambda: c5(s,float('0.3'),float('1e14')*float('0.3'))))
    print('5c', s, *(out(lambda: c5(s,c,c,l,n)) for c in (10^9/3,10^12/7,10^15/3) for l in (False,True) for n in (False,True)))
def c7(b):
    p=M(); x=p.new_variable()[0]; p.set_max(x,float(b)); p.set_objective(x); return p.solve()
print('7', *(out(lambda: c7(b)) for b in ('99999999999999.75','999999999999999.5','0.3')))
# Decimal coefficients before one integer variable: <= and >= with both signs, ==; then with a constant, as max= and min= too
def c8(s,a,b,rel,lower,k=0):
    p=M(solver=s,maximization=not lower); x=p.new_variable(integer=True)[0]; f=k+a*x if k else a*x
    if k>1 or k<-1: p.set_min(x,0); p.set_max(x,100)
    if rel in ('max','min'): p.add_constraint(f,**{rel:b})
    else: p.add_constraint(f<=b if rel=='<=' else f>=b if rel=='>=' else f==b)
    p.set_objective(x); return p.solve()
for s in ('GLPK','HiGHS','PPL'):
    for a,b in (('0.1','200000000'),('1e-9','2'),('0.001','5000000'),('0.05','100000000'),('0.01','100000000'),('1.1','11000000000'),('0.2','400000000'),('0.3','900000000'),('0.7','2100000000'),('19.99','19990000000'),('1e-9','1.0'),('1e-3','7000000000000.999')):
        if (s,b)==('GLPK','7000000000000.999'): continue
        a,b=RR(a),RR(b); print('8',s,a,b,*(out(lambda: c8(s,c*a,d*b,rel,low)) for c,d,rel,low in ((1,1,'<=',False),(-1,-1,'>=',False),(1,-1,'>=',True),(-1,1,'<=',True))+((1,1,'==',False),(-1,1,'==',True))*((s,a) not in (('GLPK',RR('1e-9')),('HiGHS',RR('0.7')),('HiGHS',RR('19.99'))))))
    for k,a,b in (('600000.06','0.01','600000.07'),('200000.01','0.0001','200000.02'),('1','1','99999999999999.75')):
        if (s,k) in (('GLPK','200000.01'),('GLPK','1'),('HiGHS','600000.06'),('HiGHS','1')): continue
        k,a,b=RR(k),RR(a),RR(b); print('9',s,k,a,b,*(out(lambda: c8(s,c*a,c*b,rel,low,c*k)) for c,rel,low in ((1,'<=',False),(1,'max',False),(1,'min',True),(1,'==',False),(-1,'>=',False),(-1,'min',False),(-1,'max',True),(-1,'==',True))))
def c9(s,k,a,b,m):
    p=M(solver=s); x=p.new_variable(integer=True,nonnegative=True)[0]; p.set_max(x,m); p.add_constraint(k+a*x,max=b); p.set_objective(x); return p.solve()
print('10', *(out(lambda: c9(s,*t)) for s in ('GLPK','HiGHS','PPL') for t in ((600000.06,0.01,600000.07,1),(200000.01,0.0001,200000.02,100))))
# A row of two integer variables whose side isn't a multiple of its step
def c11(s):
    p=M(solver=s); v=p.new_variable(integer=True); B=(3*10^12,2*10^12)
    for i in (0,1): p.set_min(v[i],-B[i]); p.set_max(v[i],B[i])
    p.add_constraint(v[0]+v[1]>=-4642285290914/7); p.set_objective(-v[0]-3*v[1]); return p.solve()
print('11', out(lambda: c11('HiGHS')))
