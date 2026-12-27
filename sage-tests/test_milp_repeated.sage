# Rows that repeat one another but for the last bits of their doubles; PPL, which solves the rational rows it shows; large bounds beside small ones
# programs with rows that are multiples or sums of others, coefficients that are no simple numbers; the optimum in 9 digits
import random
random.seed(int(36))
def fl(v): return float(v)
def show(name,p):
    try: v=fl(p.solve()); r='%.9g'%(v if abs(v)>1e-9 else 0)
    except Exception as e: r=type(e).__name__
    print(name,r,flush=True)
base=[fl(sqrt(2)),fl(sqrt(3)),fl(pi),fl(e),0.123456789012,2.718281828,1.0,2.0,0.1,fl(1/3)]
for it in range(120):
    n=random.randint(2,3); isint=random.random()<0.2
    c=[random.choice(base+[random.random()*9 for _ in range(6)]) for _ in range(n)]; k=random.choice([6.0,7.77,1.0,fl(pi),random.random()*20])
    if isint: c=[fl(random.randint(1,5))*c[0] for _ in range(n)]; k=c[0]*fl(random.randint(4,12))/1.0
    kind=random.choice(['eq','eqsum','le_ge','eq_le','three']); m=random.choice([3.0,7.0,0.1,fl(1/3),-1.0,random.random()*5,1e-6,1e5]); d=[random.random()*4 for _ in range(n)]; h=random.random()*5+k
    obj=[random.randint(-2,5) for _ in range(n)]
    for sv in ['GLPK','HiGHS']:
        for order in (0,1):
            p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(nonnegative=True,integer=isint); L=lambda a:p.sum(a[i]*x[i] for i in range(n))
            mc=[m*t for t in c]
            if kind=='eq': rows=[L(c)==k, L(mc)==m*k]
            elif kind=='eqsum': rows=[L(c)==k, L(d)<=h, L([m*a+m*b for a,b in zip(c,d)])<=m*k+m*h] if m>0 else [L(c)==k,L(d)<=h,L([a+b for a,b in zip(c,d)])<=k+h]
            elif kind=='le_ge': rows=[L(c)<=k, L(mc)>=m*k] if m>0 else [L(c)<=k,L(mc)<=m*k]
            elif kind=='eq_le': rows=[L(c)==k, L(mc)<=m*k]
            else: rows=[L(c)==k, L(mc)==m*k, L([7.0*t for t in c])==7.0*k]
            for r in (rows[::-1] if order else rows): p.add_constraint(r)
            for i in range(n): p.set_max(x[i],50)
            p.set_objective(p.sum(obj[i]*x[i] for i in range(n)))
            show('%d %s %s %s %s'%(it,kind,sv,order,'int' if isint else 'real'),p)

# PPL: the optimum of the rational rows as they are shown
import random
random.seed(int(41))
def show(name,p):
    try: r=str(p.solve())
    except Exception as e: r=type(e).__name__
    print(name,r,flush=True)
def P(): return MixedIntegerLinearProgram(solver='PPL')
p=P(); n=p.new_variable(integer=True,nonnegative=True); p.add_constraint(0.1*n[0]<=0.7-0.4); p.add_constraint(n[1]<=1); p.set_objective(n[0]); show('a',p)
p=P(); x=p.new_variable(nonnegative=True); p.add_constraint(0.1*x[0]+0.1*x[1]<=0.7-0.4); p.add_constraint(x[0]>=3); p.set_objective(x[0]+x[1]); show('b',p)
p=P(); x=p.new_variable(nonnegative=True); p.add_constraint(x[0]+x[1]>=0.1+0.2); p.add_constraint(x[0]+x[1]<=0.3); p.set_objective(x[0]); show('c',p)
p=P(); x=p.new_variable(binary=True); p.add_constraint(x[0]+x[1]+x[2]<=(0.1+0.7)*10-5.000000000000001); p.set_objective(x[0]+x[1]+x[2]); show('d',p)
num=lambda: random.choice([0.1,0.2,0.3,0.7,1.1,1/3,2/3,float(1/3),0.1+0.2,0.7-0.4,random.random()*3,1,2,3,float(pi)])
for it in range(300):
    n=random.randint(2,4); p=P(); x=p.new_variable(nonnegative=True,integer=random.random()<0.5)
    for i in range(n): p.set_max(x[i],random.choice([1,3,5,float(num())*4.0]))
    for _ in range(random.randint(1,4)):
        f=p.sum(num()*x[i] for i in range(n)); b=random.choice([num(),float(num())*2.0,float(num())*0.5])
        c=random.random()
        if c<0.7: p.add_constraint(f<=b)
        elif c<0.9: p.add_constraint(f>=b/4)
        else: p.add_constraint(f==b)
    p.set_objective(p.sum(random.randint(1,5)*x[i] for i in range(n))); show('r%d'%it,p)

# large bounds that are doubles beside small exact ones
def show(name,f):
    try: r=f()
    except Exception as e: r=type(e).__name__
    print(name,r,flush=True)
def one(sv,M,isint,lo,mx):
    p=MixedIntegerLinearProgram(solver=sv,maximization=mx); x=p.new_variable(integer=isint)[0]; p.set_min(x,lo); p.set_max(x,M); p.set_objective(x); return p.solve()
def two(sv,M,isint):
    p=MixedIntegerLinearProgram(solver=sv,maximization=False); v=p.new_variable(integer=isint,nonnegative=True); p.set_max(v[0],M); p.set_max(v[1],M); p.add_constraint(v[0]+v[1]>=3); p.set_objective(2*v[0]+v[1]); return p.solve(),p.get_values(v[0]),p.get_values(v[1])
def bigm(sv,M):
    p=MixedIntegerLinearProgram(solver=sv,maximization=False); b=p.new_variable(binary=True)[0]; x=p.new_variable(nonnegative=True)[0]; p.add_constraint(x<=M*b); p.add_constraint(x>=2.5); p.set_objective(x+b); return p.solve(),p.get_values(x),p.get_values(b)
for sv in ['HiGHS','PPL']:
    for M in [1e3,1e6,1e9,1e12,1e14,1e15,3.7e15]:
        for i in (True,False):
            for lo in (0,2,0.5,-7):
                show('one %s %s %s %s min'%(sv,M,i,lo),lambda: one(sv,M,i,lo,False))
            show('two %s %s %s'%(sv,M,i),lambda: two(sv,M,i))
        if M<1e8: show('bigm %s %s'%(sv,M),lambda: bigm(sv,M))

# one integer or binary variable, a row and the same row at another scale the other way round
def t(sv,kind,rows,mx,lo=None):
    p=MixedIntegerLinearProgram(solver=sv,maximization=mx); x=p.new_variable(nonnegative=True,integer=(kind=='i'),binary=(kind=='b'))
    for a,s,b in rows:
        if s=='<': p.add_constraint(a*x[0]<=b)
        elif s=='>': p.add_constraint(a*x[0]>=b)
        else: p.add_constraint(a*x[0]==b)
    p.set_objective(x[0])
    try: return '%.9g'%float(p.solve())
    except Exception as e: return type(e).__name__+' '+str(e)[:70]
k=0
for a in [3300.0,0.1,0.7,1/3.0,110.0]:
    for f in [1000.0,10.0,0.1,3.0,0.7]:
        for v in [1,3]:
            for kind in 'ib':
                for (s1,s2) in ['<>','><','<=']:
                    r=[]
                    for sv in ('HiGHS','GLPK'):
                        for mx in (True,False): r.append(t(sv,kind,[(a,s1,a*v),(f*a,s2,f*a*v)],mx))
                    k+=1; print('grid',k,a,f,v,kind,s1+s2,'|'.join(r))
for (a,b) in [(1e-8,1e305),(1e-5,1e14)]: print('quotient',a,b,t('HiGHS','i',[(a,'<',b),(1.0,'<',7.0)],True))

# infinite and NaN sides: f <= oo and f >= -oo are no bound with HiGHS and GLPK, the rest is refused (GLPK itself stops at NaN, a lower bound -oo and an infinite coefficient)
INF=[('float',float('inf')),('oo',oo),('RR',RR(infinity)),('-float',float('-inf')),('-oo',-oo),('-RR',-RR(infinity)),('nan',float('nan')),('NaN',RR('NaN'))]
def t2(sv,kind,f,mx):
    try:
        p=MixedIntegerLinearProgram(solver=sv,maximization=mx); x=p.new_variable(nonnegative=True,integer=(kind=='i'))
        p.add_constraint(x[0]+2.5*x[1]<=7.5); p.add_constraint(x[0]<=5); f(p,x); p.set_objective(x[0]+x[1])
        return '%.9g'%float(p.solve())
    except Exception as e: return type(e).__name__
FORMS=[('sum<=v',lambda p,x,v:p.add_constraint(x[0]+x[1]<=v)),('sum>=v',lambda p,x,v:p.add_constraint(x[0]+x[1]>=v)),('sum==v',lambda p,x,v:p.add_constraint(x[0]+x[1]==v)),
 ('v>=sum',lambda p,x,v:p.add_constraint(v>=x[0]+x[1])),('one<=v',lambda p,x,v:p.add_constraint(x[0]<=v)),('one>=v',lambda p,x,v:p.add_constraint(x[0]>=v)),('.1one<=v',lambda p,x,v:p.add_constraint(0.1*x[0]<=v)),('-one<=v',lambda p,x,v:p.add_constraint(-x[0]<=v)),
 ('0<=sum<=v',lambda p,x,v:p.add_constraint(0<=x[0]+x[1]<=v)),('v<=sum<=3',lambda p,x,v:p.add_constraint(v<=x[0]+x[1]<=3)),
 ('max=v',lambda p,x,v:p.add_constraint(x[0]+x[1],max=v)),('min=v',lambda p,x,v:p.add_constraint(x[0]+x[1],min=v)),('min0max=v',lambda p,x,v:p.add_constraint(x[0]+0.1*x[1],min=0.3,max=v)),
 ('set_max',lambda p,x,v:p.set_max(x[0],v)),('set_min',lambda p,x,v:p.set_min(x[0],v)),('fam_max',lambda p,x,v:p.set_max(x,v)),('fam_min',lambda p,x,v:p.set_min(x,v)),
 ('sum+1<=v',lambda p,x,v:p.add_constraint(x[0]+x[1]+1<=v)),('.1sum+.5>=v',lambda p,x,v:p.add_constraint(0.1*x[0]+x[1]+0.5>=v)),('v==sum',lambda p,x,v:p.add_constraint(v==x[0]+x[1])),('0<=.1sum+1<=v',lambda p,x,v:p.add_constraint(0<=0.1*x[0]+x[1]+1<=v)),('v>=sum>=1',lambda p,x,v:p.add_constraint(v>=x[0]+x[1]>=1)),('sum-v<=0',lambda p,x,v:p.add_constraint(x[0]+x[1]-v<=0)),('v*x<=1',lambda p,x,v:p.add_constraint(v*x[0]<=1)),('pi sum<=v',lambda p,x,v:p.add_constraint(float(pi)*x[0]+x[1]<=v)),('twice',lambda p,x,v:(p.add_constraint(0.1*x[0]+0.7*x[1]<=v),p.add_constraint(0.2*x[0]+1.4*x[1]<=v)))]
for sv in ['HiGHS','GLPK','PPL']:
    for fn,f in FORMS:
        for vn,v in INF:
            if (fn=='sum-v<=0' and vn[-2:]=='oo') or (fn=='v*x<=1' and (sv=='GLPK' or vn in ('nan','NaN'))): continue
            if sv=='GLPK' and (vn in ('nan','NaN') or (fn in ('set_min','fam_min') and vn[0]=='-')): continue
            print(sv,fn,vn,'|'.join(t2(sv,k,lambda p,x:f(p,x,v),mx) for k in 'ri' for mx in (True,False)),flush=True)
