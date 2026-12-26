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
for p in (2,3,4,5,6):
    F=RealIntervalField(p); V=[m*QQ(2)^e for e in range(-2,3) for m in range(2^(p-1),2^p)]
    V=sorted(set(V+[-v for v in V]+[QQ(0)]))
    n=da=dr=less=dd=0; ex=[]
    for i,u in enumerate(V):
        for v in V[i:]:
            x=F(u,v); n+=1
            if x.absolute_diameter().exact_rational()!=ru(v-u,p): da+=1
            if u+v!=0:
                w=2*(v-u)/abs(u+v); s=x.relative_diameter().exact_rational()
                if s<w: less+=1
                if s!=ru(w,p):
                    dr+=1
                    if len(ex)<4: ex.append((u,v,"exact",w,"sage",s,"rounded up",ru(w,p)))
            z = x.absolute_diameter() if u<=0<=v else x.relative_diameter()
            if not (x.diameter()==z): dd+=1
    print("p",p,"pairs",n,"absolute differs",da,"relative differs",dr,"relative below exact",less,"diameter not by the rule",dd)
    for y in ex: print("   ",y)
