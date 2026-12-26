def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
a=RIF(1,2); t=RIF(1/3); N=RIF(nan); J=RIF(-inf,inf); P=RIF(1,inf); M=RIF(-inf,-1); rev=RIF('[2 .. 1]'); Z=RIF(0)
R100=RealField(100); S=RealIntervalField(100)
print("--- !=")
for s in ["a != a","a != RIF(2,3)","a != RIF(3,4)","a != RIF(0,1)","RIF(1) != RIF(1)","RIF(1) != RIF(2)","Z != 0","Z != -0.0","a != 1","a != 3","3 != a","1 != a","a != 5/2","a != 3/2","t != 1/3","1/3 != t",
 "t != (1/3+1/10^17)","t != (1/3+1/10^30)","a != (2+1/2^90)","a != R100(2)+R100(2)^-90","a != S(2+1/2^90,3)","S(2+1/2^90,3) != a","a != S(3,4)","RIF(2^70) != 2^70+1","2^70+1 != RIF(2^70)",
 "a != float(3)","a != 3.0","N != N","N != a","a != N","N != 1","J != a","J != J","P != 0","P != 1","P != oo","P != -oo","M != oo","M != -oo","J != oo","J != -oo","a != oo","a != -oo","P != inf","a != inf","J != inf","P != -inf","RIF(inf) != RIF(inf)","RIF(inf) != P","RIF(inf) != RIF(-inf)","P != RIF(inf)","a != nan",
 "rev != rev","rev != a","a != None","a != 'x'","a != pi","a != sqrt(2)","a != CC(3)","a != (1,2)","a == 1","a == a","RIF(1)==RIF(1)","N == N"]: show(s)
print("--- bool")
for s in ["bool(Z)","bool(RIF(-0.0))","bool(a)","bool(RIF(-1,1))","bool(RIF(0,1))","bool(RIF(-1,0))","bool(RIF(-2,-1))","bool(N)","bool(J)","bool(P)","bool(RIF(inf))","bool(RIF('[1 .. -1]'))","bool(rev)","bool(RIF(2)^-100000)","not Z","Z.is_zero()","RIF(-1,1).is_zero()","RIF(0,1)!=0","N.is_zero()"]: show(s)
