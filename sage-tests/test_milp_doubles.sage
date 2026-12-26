# Doubles that are no simple numbers: bounds and coefficients such as pi and pi/2 meet at a point, whatever their last bits
import math
vals=[('pi',math.pi),('sqrt2',float(sqrt(2))),('e',math.e),('rnd',0.7364519283746511),('rnd2',5.318200937461e-3),('RRpi',RR(pi)),('0.1',0.1),('1/3',1/3.0)]
def codex(sv,ineq):
    p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(nonnegative=True); n=p.new_variable(integer=True,nonnegative=True)
    if ineq=='row': p.add_constraint(x[0]<=math.pi)
    else: p.set_max(x[0],math.pi)
    p.add_constraint((math.pi/2)*n[0]<=x[0]); p.add_constraint(x[0]<=2*n[0]); p.set_objective(x[0]-n[0]); return p,x,n
def show(name,p,x,n):
    try: v='%.10g'%p.solve(); print(name,v,'%.10g'%p.get_values(x[0]),'%.10g'%p.get_values(n[0]))
    except Exception as e: print(name,type(e).__name__,e)
for sv in ['GLPK','HiGHS']:
    for q in ['row','max']:
        show('codex %s %s'%(sv,q),*codex(sv,q))
# x <= c, k*n <= x, maximize n: n = c/k exactly when k is c times a power of 2
def most(sv,c,k,q):
    p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(nonnegative=True); n=p.new_variable(integer=True,nonnegative=True)
    if q=='row': p.add_constraint(x[0]<=c)
    else: p.set_max(x[0],c)
    p.add_constraint(k*n[0]<=x[0]); p.set_objective(n[0]); return p,x,n
for sv in ['GLPK','HiGHS']:
    for nm,c in vals:
        for m in [1/4,1/2,1,2]:
            for q in ['row','max']:
                for d in [2,4]:
                    show('most %s %s*%s /%s %s'%(sv,nm,m,d,q),*most(sv,float(c)*float(m),float(c)*float(m)/d,q))

import math, random
random.seed(int(5))
vs=[('pi',math.pi),('e',math.e),('sqrt2',float(sqrt(2))),('1/3',float(1)/float(3)),('0.1',float(0.1)),('0.7',float(0.7)),('9dig',float(0.123456789)),('9digb',float(3.14159265)),('100.1',float(100.1)),('1/7',float(1)/float(7))]+[('r%d'%i,random.random()*float(10)**random.randint(int(-3),int(3))) for i in range(12)]
bad=0
for sv in ['GLPK','HiGHS']:
    for nm,v in vs:
        for k in range(2,14):
            for q in ['max','row']:
                k_=float(k); p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(nonnegative=True)[0]; y=p.new_variable(integer=True,nonnegative=True)[0]
                c=v/k_
                if q=='max': p.set_max(x,v)
                else: p.add_constraint(x<=v)
                p.add_constraint(c*y<=x); p.add_constraint(x<=(c*float(1.05))*y); p.set_objective(x-v*y/float(40*k))
                try: p.solve(); a='%d %.9g'%(round(p.get_values(y)),p.get_values(x)/v)
                except Exception as ex: a=type(ex).__name__
                print(sv,nm,k,q,a)
