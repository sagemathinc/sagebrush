# Elements of Z/m and Z/n meet in Z/gcd(m, n); discrete logarithms through log(x, b); power_mod and inverse_mod;
# GF(q) with a given modulus; membership.  The expected output is Sage 10.10's.
# Part of #2858, #2863, #2929, #2990 and #3071.


def show(text, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__ + ": " + str(e)
    print(text, "->", r, flush=True)


show('[log(GF(p)(a),GF(p)(b)) for p,a,b in [(11,3,2),(101,5,2),(10007,3,5)]]', lambda: [log(GF(p)(a),GF(p)(b)) for p,a,b in [(11,3,2),(101,5,2),(10007,3,5)]])
show('log(GF(7)(3),GF(7)(2))', lambda: log(GF(7)(3),GF(7)(2)))
show('log(Mod(4,9),Mod(2,9))', lambda: log(Mod(4,9),Mod(2,9)))
def f1():
    F.<a>=GF(9)
    return (log(a^5,a), log(a^4,a^3))
show('F.<a>=GF(9); (log(a^5,a), log(a^4,a^3))', f1)
def f2():
    F.<a>=GF(9)
    return log(a^3,a^2)
show('F.<a>=GF(9); log(a^3,a^2)', f2)
show('log(GF(7)(2))', lambda: log(GF(7)(2)))
show('log(GF(7)(2),2)', lambda: log(GF(7)(2),2))
show('log(GF(7)(2),3)', lambda: log(GF(7)(2),3))
show('log(2,GF(7)(3))', lambda: log(2,GF(7)(3)))
show('parent(log(GF(7)(2),GF(7)(3)))', lambda: parent(log(GF(7)(2),GF(7)(3))))
def f3():
    F.<a>=GF(9)
    return log(a,a,)
show('F.<a>=GF(9); log(a,a,)', f3)
show('GF(7)(2).log(GF(7)(0))', lambda: GF(7)(2).log(GF(7)(0)))
show('GF(7)(0).log(GF(7)(3))', lambda: GF(7)(0).log(GF(7)(3)))
show('GF(7)(1).log(GF(7)(1))', lambda: GF(7)(1).log(GF(7)(1)))
show('Mod(3,9).log(Mod(2,9))', lambda: Mod(3,9).log(Mod(2,9)))
show('Mod(2,9).log(Mod(3,9))', lambda: Mod(2,9).log(Mod(3,9)))
show('Mod(0,1).log(Mod(0,1))', lambda: Mod(0,1).log(Mod(0,1)))
show('Mod(2,7).log()', lambda: Mod(2,7).log())
show('Mod(3,8).log(Mod(3,8))', lambda: Mod(3,8).log(Mod(3,8)))
show('log(Mod(2,7),Mod(3,11))', lambda: log(Mod(2,7),Mod(3,11)))
show('GF(2)(0).log(GF(2)(1))', lambda: GF(2)(0).log(GF(2)(1)))
show('GF(2)(1).log(1)', lambda: GF(2)(1).log(1))
show('log(GF(7)(2),base=GF(7)(4))', lambda: log(GF(7)(2),base=GF(7)(4)))
show('[[(Mod(a,m)+Mod(b,n)).parent() for op in [1]] for a,m,b,n in [(1,4,1,6),(1,8,1,12),(1,6,1,10)]]', lambda: [[(Mod(a,m)+Mod(b,n)).parent() for op in [1]] for a,m,b,n in [(1,4,1,6),(1,8,1,12),(1,6,1,10)]])
show('[Mod(5,8)*Mod(7,12), Mod(5,8)-Mod(7,12), Mod(5,8)+Mod(7,12), Mod(5,8)/Mod(7,12), Mod(1,6)/Mod(3,10)]', lambda: [Mod(5,8)*Mod(7,12), Mod(5,8)-Mod(7,12), Mod(5,8)+Mod(7,12), Mod(5,8)/Mod(7,12), Mod(1,6)/Mod(3,10)])
show('[Mod(a,4)==Mod(b,6) for a in range(4) for b in range(6)]', lambda: [Mod(a,4)==Mod(b,6) for a in range(4) for b in range(6)])
show('Mod(1,4)+Mod(1,9)', lambda: Mod(1,4)+Mod(1,9))
show('Mod(1,4)==Mod(1,9)', lambda: Mod(1,4)==Mod(1,9))
show('Mod(1,1)+Mod(1,9)', lambda: Mod(1,1)+Mod(1,9))
show('Mod(1,4)!=Mod(3,6)', lambda: Mod(1,4)!=Mod(3,6))
show('GF(5)(1)+Mod(1,15)', lambda: GF(5)(1)+Mod(1,15))
def f4():
    r=Mod(1,15)+GF(5)(1)
    return (r,r.parent())
show('r=Mod(1,15)+GF(5)(1); (r,r.parent())', f4)
def f5():
    r=Mod(1,5)+GF(5)(1)
    return r.parent()
show('r=Mod(1,5)+GF(5)(1); r.parent()', f5)
show('GF(5)(1)+Mod(1,6)', lambda: GF(5)(1)+Mod(1,6))
show('GF(5)(1)==Mod(1,6)', lambda: GF(5)(1)==Mod(1,6))
show('GF(5)(1)==Mod(6,15)', lambda: GF(5)(1)==Mod(6,15))
show('GF(5)(1)==GF(7)(1)', lambda: GF(5)(1)==GF(7)(1))
show('GF(4)(0)==Zmod(4)(2)', lambda: GF(4)(0)==Zmod(4)(2))
show('(Mod(1,4)<Mod(2,6))', lambda: (Mod(1,4)<Mod(2,6)))
def f6():
    r=GF(4).gen()+Mod(3,6)
    return (r,r.parent())
show('r=GF(4).gen()+Mod(3,6); (r,r.parent())', f6)
show('sum([Mod(1,4),Mod(1,6),Mod(1,10)])', lambda: sum([Mod(1,4),Mod(1,6),Mod(1,10)]))
def f7():
    r=GF(5)(1)+Mod(1,10)+Mod(1,15)
    return (r,r.parent())
show('r=GF(5)(1)+Mod(1,10)+Mod(1,15); (r,r.parent())', f7)
show('GF(3)(1)+Mod(1,4)', lambda: GF(3)(1)+Mod(1,4))
def f8():
    r=Mod(3,10)+GF(5)(1)
    return r.parent()
show('r=Mod(3,10)+GF(5)(1); r.parent()', f8)
show('(Mod(3,10)*GF(2)(1)).parent()', lambda: (Mod(3,10)*GF(2)(1)).parent())
show('Mod(1,4)//Mod(1,6)', lambda: Mod(1,4)//Mod(1,6))
show('[power_mod(a,k,m) for a in [-2,2,3] for k in [0,1,2,5] for m in [1,-1,5,-5,8,-8]]', lambda: [power_mod(a,k,m) for a in [-2,2,3] for k in [0,1,2,5] for m in [1,-1,5,-5,8,-8]])
show('[power_mod(a,-1,m) for a in [2,3,-2] for m in [5,-5,7,-7,1,-1]]', lambda: [power_mod(a,-1,m) for a in [2,3,-2] for m in [5,-5,7,-7,1,-1]])
show('power_mod(2,-1,4)', lambda: power_mod(2,-1,4))
show('power_mod(2,-3,-7)', lambda: power_mod(2,-3,-7))
show('power_mod(2,3,0)', lambda: power_mod(2,3,0))
show('power_mod(2,0,0)', lambda: power_mod(2,0,0))
def f9():
    r=power_mod(Mod(2,7),3,5)
    return (r,parent(r))
show('r=power_mod(Mod(2,7),3,5); (r,parent(r))', f9)
show('power_mod(QQ(4),2,5)', lambda: power_mod(QQ(4),2,5))
show('power_mod(1/2,2,5)', lambda: power_mod(1/2,2,5))
show('power_mod(2,1/2,5)', lambda: power_mod(2,1/2,5))
show('power_mod(2,3.0,5)', lambda: power_mod(2,3.0,5))
show('parent(power_mod(2,2,7))', lambda: parent(power_mod(2,2,7)))
def f10():
    R.<t>=QQ[]
    return (power_mod(t,3,t^2+1), power_mod(t,0,t), power_mod(t,0,R(1)), power_mod(t,-1,t^2+1))
show('R.<t>=QQ[]; (power_mod(t,3,t^2+1), power_mod(t,0,t), power_mod(t,0,R(1)), power_mod(t,-1,t^2+1))', f10)
def f11():
    R.<t>=GF(7)[]
    return (power_mod(t,3,t^2+1), power_mod(t,0,t), power_mod(t,0,R(1)), power_mod(t,5,R(3)))
show('R.<t>=GF(7)[]; (power_mod(t,3,t^2+1), power_mod(t,0,t), power_mod(t,0,R(1)), power_mod(t,5,R(3)))', f11)
def f12():
    R.<t>=ZZ[]
    return (power_mod(t,3,t^2+1), power_mod(t,0,t))
show('R.<t>=ZZ[]; (power_mod(t,3,t^2+1), power_mod(t,0,t))', f12)
show('inverse_mod(2,0)', lambda: inverse_mod(2,0))
show('inverse_mod(1,0)', lambda: inverse_mod(1,0))
show('inverse_mod(3.0,7)', lambda: inverse_mod(3.0,7))
show('power_mod(Mod(3,10),2,4)', lambda: power_mod(Mod(3,10),2,4))
def f13():
    R.<t>=QQ[]
    return inverse_mod(t+1,t^2)
show('R.<t>=QQ[]; inverse_mod(t+1,t^2)', f13)
def f14():
    R.<t>=GF(7)[]
    return inverse_mod(t+1,t^2)
show('R.<t>=GF(7)[]; inverse_mod(t+1,t^2)', f14)
show('power_mod(5,1,3)', lambda: power_mod(5,1,3))
show('power_mod(2,int(3),int(5))', lambda: power_mod(2,int(3),int(5)))
show('power_mod(True,2,5)', lambda: power_mod(True,2,5))
show("GF(9,'a',modulus=[2,2,1]) is GF(9,'a')", lambda: GF(9,'a',modulus=[2,2,1]) is GF(9,'a'))
def f15():
    F=GF(9,'a',modulus=[2,2,1])
    return GF(9,'a')(F.gen())
show("F=GF(9,'a',modulus=[2,2,1]); GF(9,'a')(F.gen())", f15)
show("GF(9,'a',modulus=[1,0,1]) is GF(9,'a')", lambda: GF(9,'a',modulus=[1,0,1]) is GF(9,'a'))
show("GF(9,'a',modulus=[1,0,1]) == GF(9,'a')", lambda: GF(9,'a',modulus=[1,0,1]) == GF(9,'a'))
show("GF(4,'z2',modulus=[1,1,1]) is GF(4)", lambda: GF(4,'z2',modulus=[1,1,1]) is GF(4))
show("GF(4,'z2',modulus=[1,1,1]) == GF(4)", lambda: GF(4,'z2',modulus=[1,1,1]) == GF(4))
show("GF(4,'z2') == GF(4)", lambda: GF(4,'z2') == GF(4))
def f16():
    F=GF(5,modulus=[4,1])
    return (F.gen(),F.modulus(),F is GF(5))
show('F=GF(5,modulus=[4,1]); (F.gen(),F.modulus(),F is GF(5))', f16)
show('GF(5,modulus=[1,1,1])', lambda: GF(5,modulus=[1,1,1]))
show('GF(5,modulus=[1,0])', lambda: GF(5,modulus=[1,0]))
def f17():
    F=GF(7,modulus=[1,3])
    return (F.gen(),F.modulus())
show('F=GF(7,modulus=[1,3]); (F.gen(),F.modulus())', f17)
show("GF(5,modulus='primitive').gen()", lambda: GF(5,modulus='primitive').gen())
def f18():
    F=GF(5,modulus=[1,1])
    return (F.multiplicative_generator(), list(F), F.primitive_element())
show('F=GF(5,modulus=[1,1]); (F.multiplicative_generator(), list(F), F.primitive_element())', f18)
show('GF(5,modulus=[1,1]) is GF(5,modulus=[1,1])', lambda: GF(5,modulus=[1,1]) is GF(5,modulus=[1,1]))
show('[GF(4).has_coerce_map_from(R) for R in [ZZ,QQ,GF(2),Zmod(4),Zmod(6),GF(4),GF(3),RR,Zmod(3)]]', lambda: [GF(4).has_coerce_map_from(R) for R in [ZZ,QQ,GF(2),Zmod(4),Zmod(6),GF(4),GF(3),RR,Zmod(3)]])
show('[GF(5).has_coerce_map_from(R) for R in [ZZ,QQ,GF(25),Zmod(5),Zmod(10),GF(5),GF(3),RR,Zmod(3)]]', lambda: [GF(5).has_coerce_map_from(R) for R in [ZZ,QQ,GF(25),Zmod(5),Zmod(10),GF(5),GF(3),RR,Zmod(3)]])
show('[Zmod(6).has_coerce_map_from(R) for R in [ZZ,QQ,GF(3),Zmod(12),Zmod(6),Zmod(3),RR]]', lambda: [Zmod(6).has_coerce_map_from(R) for R in [ZZ,QQ,GF(3),Zmod(12),Zmod(6),Zmod(3),RR]])
show("[z in GF(4) for z in [0,1,5,QQ(1),QQ(0),1/3,1.0,float(1),GF(2)(1),GF(3)(1),Mod(1,4),Mod(1,3),GF(4).gen(),GF(16)(1),GF(16).gen(),'1',None,[1,1]]]", lambda: [z in GF(4) for z in [0,1,5,QQ(1),QQ(0),1/3,1.0,float(1),GF(2)(1),GF(3)(1),Mod(1,4),Mod(1,3),GF(4).gen(),GF(16)(1),GF(16).gen(),'1',None,[1,1]]])
show("[z in GF(5) for z in [0,1,5,QQ(1),QQ(0),1/3,1/5,1.0,float(1),GF(5)(1),GF(3)(1),Mod(1,10),Mod(1,3),GF(25)(1),GF(25).gen(),'1',None,[1]]]", lambda: [z in GF(5) for z in [0,1,5,QQ(1),QQ(0),1/3,1/5,1.0,float(1),GF(5)(1),GF(3)(1),Mod(1,10),Mod(1,3),GF(25)(1),GF(25).gen(),'1',None,[1]]])
show("[z in Zmod(6) for z in [0,1,7,QQ(1),1/5,1/2,1.0,Mod(1,12),Mod(1,3),Mod(1,5),GF(3)(1),'1',None]]", lambda: [z in Zmod(6) for z in [0,1,7,QQ(1),1/5,1/2,1.0,Mod(1,12),Mod(1,3),Mod(1,5),GF(3)(1),'1',None]])
show("GF(4,'a')([1,1,1])", lambda: GF(4,'a')([1,1,1]))
show("GF(4,'a')([0,0,0])", lambda: GF(4,'a')([0,0,0]))
show("GF(2^16,'a')([1]*17)", lambda: GF(2^16,'a')([1]*17))
show("GF(25,'a')([1,2,0])", lambda: GF(25,'a')([1,2,0]))
show("GF(3^11,'a')([1]*12)", lambda: GF(3^11,'a')([1]*12))
def f19():
    R.<x>=GF(2)[]
    return GF(4,'a')(x^2)
show("R.<x>=GF(2)[]; GF(4,'a')(x^2)", f19)
show("GF(4,'a')([])", lambda: GF(4,'a')([]))
show("GF(4,'a')([1])", lambda: GF(4,'a')([1]))
show('GF(4)([0,1])*1', lambda: GF(4)([0,1])*1)
show("GF(5, modulus=[1,1]).gens(), GF(5, modulus='primitive').gens(), GF(7).gens()", lambda: (GF(5, modulus=[1,1]).gens(), GF(5, modulus='primitive').gens(), GF(7).gens()))
show("[GF(p, modulus='conway').gen() for p in [2, 3, 5, 71, 191, 409]]", lambda: [GF(p, modulus='conway').gen() for p in [2, 3, 5, 71, 191, 409]])
show("[GF(5, modulus=m).gen() for m in ['ffprimroot', 'first_lexicographic', 'adleman-lenstra']]", lambda: [GF(5, modulus=m).gen() for m in ['ffprimroot', 'first_lexicographic', 'adleman-lenstra']])
show("GF(5, modulus='conway').modulus(), GF(3, modulus='first_lexicographic').modulus()", lambda: (GF(5, modulus='conway').modulus(), GF(3, modulus='first_lexicographic').modulus()))
show("GF(5, modulus='random').modulus().degree()", lambda: GF(5, modulus='random').modulus().degree())
show("GF(2, modulus='minimal_weight').gen()", lambda: GF(2, modulus='minimal_weight').gen())
show("GF(5, modulus='minimal_weight')", lambda: GF(5, modulus='minimal_weight'))
show("GF(5, modulus='foo')", lambda: GF(5, modulus='foo'))
show("GF(5, modulus='conway') == GF(5), GF(5, modulus='first_lexicographic') == GF(5)", lambda: (GF(5, modulus='conway') == GF(5), GF(5, modulus='first_lexicographic') == GF(5)))
show("GF(1009^2, 'a', modulus=[11, 1008, 1]) == GF(1009^2, 'a')", lambda: GF(1009^2, 'a', modulus=[11, 1008, 1]) == GF(1009^2, 'a'))
