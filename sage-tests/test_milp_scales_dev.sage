# Rows, bounds and objectives multiplied by 1e-300 ... 1e100, and graph weights of such sizes: the optimum, but for one row at HiGHS's own tolerance

scales=[1.0,1e-3,1e-6,1e-8,1e-9,1e-10,1e-12,1e-14,1e-15,1e-16,1e-17,1e-20,1e-50,1e-70,1e-100,1e-300,1e6,1e12,1e15,1e17,1e20,1e70,1e100]
def run(name,f):
    for sv in ["GLPK","HiGHS","PPL"]:
        for s in scales:
            try: r=f(sv,s)
            except Exception as ex: r=type(ex).__name__+": "+str(ex)
            print(name,sv,s,r)
def rows(sv,s):          # knapsack, row scaled
    p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(binary=True)
    p.add_constraint(3*s*x[0]+2*s*x[1]+2*s*x[2]<=4*s); p.set_objective(3*x[0]+2*x[1]+2*x[2])
    v=p.solve(); return v,[p.get_values(x[i]) for i in range(3)]
def obj(sv,s):           # objective scaled
    p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(binary=True)
    p.add_constraint(3*x[0]+2*x[1]+2*x[2]<=4); p.set_objective(3*s*x[0]+2*s*x[1]+2*s*x[2])
    v=p.solve(); return v,[p.get_values(x[i]) for i in range(3)]
def bound(sv,s):         # a continuous variable with a scaled bound
    p=MixedIntegerLinearProgram(solver=sv); x=p.new_variable(nonnegative=True)
    p.set_max(x[0],3*s); p.add_constraint(x[1]<=2*s); p.set_objective(x[0]+x[1])
    v=p.solve(); return v,p.get_values(x[0]),p.get_values(x[1])
def mix(sv,s):           # small beside large in one row: s*b <= x, x <= s
    p=MixedIntegerLinearProgram(solver=sv); b=p.new_variable(binary=True); x=p.new_variable(nonnegative=True)
    p.add_constraint(x[0]<=3*s*b[0]); p.add_constraint(x[0]+x[1]==2*s); p.set_objective(x[0]-x[1])
    v=p.solve(); return v,p.get_values(x[0]),p.get_values(x[1]),p.get_values(b[0])
def load(sv,s):          # least largest load
    p=MixedIntegerLinearProgram(solver=sv,maximization=False); b=p.new_variable(binary=True); t=p.new_variable(nonnegative=True)
    p.add_constraint(3*s*b[0]+2*s*b[1]+s*b[2]<=t[0]); p.add_constraint(3*s*(1-b[0])+2*s*(1-b[1])+s*(1-b[2])<=t[0]); p.set_objective(t[0])
    v=p.solve(); return v,p.get_values(t[0])
for n,f in [("rows",rows),("obj",obj),("bound",bound),("mix",mix),("load",load)]: run(n,f)

# brute force least largest load, exact values of the doubles
import itertools
def best(E,ws):
    b=None
    for o in itertools.product((0,1),repeat=len(E)):
        d={}
        for (u,v),s_,w_ in zip(E,o,ws): t=v if s_ else u; d[t]=d.get(t,0)+w_
        m=max(d.values()); b=m if b is None or m<b else b
    return b
def T(l,f):
    try: r=repr(f())
    except Exception as e: r="E:"+type(e).__name__
    print(l,"=>",r[:300],flush=True)
W=[("e-10",(1e-10,2e-10,3e-10)),("e-30",(1e-30,2e-30,3e-30)),("e-60",(1e-60,2e-60,3e-60)),("e-70",(1e-70,2e-70,3e-70)),("e-300",(1e-300,2e-300,3e-300)),("mix",(1e-70,1.0,2.0)),("dec",(0.1,0.2,0.3)),("noise",(0.1+0.2,0.3,0.3)),("ulp",(1.0+2.0^-52,1.0,1.0)),("third",(RR(1/3),1/3,RR(1/3)))]
for conv in ("RR","float","RDF"):
    for n,w in W:
        for g,E in (("K3",[(0,1),(1,2),(0,2)]),("K4",[(0,1),(1,2),(0,2),(0,3),(1,3),(2,3)]),("star",[(0,1),(0,2),(0,3),(1,2)])):
            c={"RR":RR,"float":float,"RDF":RDF}[conv]
            def f():
                G=Graph([(u,v,c(w[i%3])) for i,(u,v) in enumerate(E)]); D=G.minimum_outdegree_orientation(by_weight=True)
                L={}
                for u,v,l in D.edges(): L[u]=L.get(u,0)+RR(l).exact_rational()
                return sorted(D.edges(labels=False)),max(L.values())==best(E,[RR(c(w[i%3])).exact_rational() for i in range(len(E))])
            T("%s %s %s"%(conv,n,g),f)
import random
random.seed(int(4))
for i in range(60):
    k=random.choice([0,-20,-45,-60,-65,-75,-150,-290]); E=[e for e in [(0,1),(1,2),(0,2),(0,3),(1,3),(2,3)] if random.random()<.85]
    if not E: continue
    ws=[RR(random.random()*10.0**(k+random.choice([0,0,1,3]))) for _ in E]
    def f():
        G=Graph([(u,v,w_) for (u,v),w_ in zip(E,ws)]); D=G.minimum_outdegree_orientation(by_weight=True); x=[w_.exact_rational() for w_ in ws]
        load={}
        for u,v,l in D.edges(): load[u]=load.get(u,0)+l.exact_rational()
        return max(load.values())==best(E,x)
    T("opt %d e%d"%(i,k),f)
