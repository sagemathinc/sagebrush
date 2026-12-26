def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
def ru(q,p):
    if q==0: return QQ(0)
    e = q.numerator().nbits()-q.denominator().nbits()-p-1
    while q/QQ(2)^e > 2^p: e += 1
    return ceil(q/QQ(2)^e)*QQ(2)^e
def rel(x):
    u=x.lower().exact_rational(); v=x.upper().exact_rational(); return 2*(v-u)/abs(u+v)
print("--- documented examples: Sage's value, and the exact value rounded up once")
for x in [RIF(1,2),RIF(1,pi),RIF(pi),RIF(pi)-RIF(3,22/7)]:
    r=x.relative_diameter(); w=RR(ru(rel(x),53)); print(r, w, r==w, x.absolute_diameter())
set_random_seed(37)
for p in (53,100):
    F=RealIntervalField(p); R=RealField(p)
    for kind in ("two random numbers in [1,1000]","neighbours"):
        n=300; dif=txt=less=mx=0
        for i in range(n):
            u=R.random_element(1,1000); v=R.random_element(1,1000) if kind[0]=="t" else u.nextabove()
            x=F(u,v); r=x.relative_diameter(); w=R(ru(rel(x),p))
            dif+= r!=w; txt+= str(r)!=str(w); less+= r<w; mx=max(mx,(r-w)/w.ulp())
        print(p,kind,": of",n,"value differs",dif,"printed text differs",txt,"below",less,"largest excess in ulps",mx)
print("--- underflow of the absolute diameter")
s=RR(2)^(-2^62+2); s=s/4
x=RIF(s,s.nextabove()); d=x.absolute_diameter(); print("s = 2^-(2^62):", s.sign_mantissa_exponent(), "diameter", d.sign_mantissa_exponent(), "equals s", d==s)
