def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
def W(s):
    x=eval(preparse(s),globals())
    f=lambda r:"-0" if r.is_zero() and r.sign_mantissa_exponent()[0]<0 else ("0" if r.is_zero() else str(r))
    print("%-34s ends %s  abs %s  rel %s  diam %s" % (s, tuple(map(f,x.endpoints())), f(x.absolute_diameter()), f(x.relative_diameter()), f(x.diameter())))
for s in ["RIF(0)","RIF(0,0)","RIF((0,0))","RIF(0/1)","RIF(QQ(0),QQ(0))","RIF(0,QQ(0))","RIF(0.0)","RIF(-0.0)","RIF(0.0,0.0)","RIF(-0.0,-0.0)","RIF(0.0,-0.0)","RIF(-0.0,0.0)","RIF(0,0.0)","RIF(0.0,0)","RIF(int(0))","RIF(int(0),int(0))","RIF(float(0),float(0))","RIF(RIF(0),RIF(0))","RIF(RIF(0,0))","RIF(RIF(0,0),0)","RIF(RIF(0),0)","RIF('0')","RIF()",
 "RIF(-1,0)","RIF(0,-1)","RIF(-1,0.0)","RIF(-1.0,0)","RIF(-1.0,0.0)","RIF(-1.0,-0.0)","RIF(-1/2,0)","RIF(-1,QQ(0))","RIF(0,1)","RIF(-0.0,1)","RIF(-0.0,1.0)","RIF(0.0,1.0)","RIF(-inf,0)","RIF(-oo,0)","RIF(0,oo)","RIF(-0.0,inf)","RIF(2,2)","RIF(RIF(-1,0),RIF(-2,0))","RIF(1)-RIF(1)","-RIF(0,0)","RIF(0,0)+RIF(0,0)","RIF(0,0)*2","RealIntervalField(100)(0,0)"]: W(s)
