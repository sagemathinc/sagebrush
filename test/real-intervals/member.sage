def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
R100=RealField(100); R5=RealField(5); I=RIF
a=RIF(1,2); t=RIF(1/3); N=RIF(nan); J=RIF(-inf,inf); P=RIF(1,inf); rev=RIF('[2 .. 1]'); Z=RIF(0)
print("--- membership")
for s in ["1 in a","2 in a","3/2 in a","3 in a","0 in a","1/3 in t","1/3 in RIF(0.333,0.334)","t.lower() in t","t.upper() in t",
 "(1/3+1/10^17) in t","(1/3+1/10^16) in t","(t.upper().exact_rational()+1/10^30) in t","R100(1/3) in t","R100(2)+R100(2)^-90 in a","(2+1/2^90) in a","(2^70+1) in RIF(2^70)","(2^70) in RIF(2^70)","int(1) in a","float(1.5) in a","RR(1.5) in a","R5(2) in a",
 "R100(2)^-1000 in Z","0 in Z","-0.0 in Z","RIF(1,2) in a","RIF(1,3/2) in a","RIF(1,3) in a","RIF(3,4) in a","RealIntervalField(100)(1/3) in t","t in RealIntervalField(100)(1/3)","RealIntervalField(100)(2,2+2^-90) in a","RealIntervalField(5)(1,2) in a",
 "inf in J","-inf in J","oo in J","-oo in J","oo in P","inf in P","-oo in P","5 in J","inf in RIF(inf)","nan in a","nan in J","nan in N","1 in N","N in N","N in a","a in N","a in J","J in J","J in a","P in J",
 "3/2 in rev","1 in rev","rev in a","a in rev","sqrt(2) in a","pi in a","pi in RIF(pi)","pi in RIF(3)","'1.5' in a","'abc' in a","None in a","CC(1.5) in a","I in a","(1,2) in a","QQbar(2).sqrt() in a","QQbar(2).sqrt() in RIF(QQbar(2).sqrt())","RDF(1.5) in a","True in a","Mod(1,5) in a","RBF(1.5) in a","x in a"]: show(s)
