print(version())
def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
for s in ["B(RIF(1,2))","B(RIF(2,1))","B(RIF((1,2)))","B(RIF((2,1)))","B(RIF([2,1]))","B(RIF(1/3))","B(RIF(1/3,1/3))","B(RIF(2/3,1/3))",
 "B(RIF(0.0,-0.0))","B(RIF(-0.0,0.0))","B(RIF(-0.0))","B(RIF(inf))","B(RIF(-inf,inf))","B(RIF(inf,-inf))","B(RIF(5,-inf))","B(RIF(inf,3))",
 "B(RIF(nan))","B(RIF(nan,1))","B(RIF(1,nan))","B(RIF((1,nan)))","RIF((1,2,3))","RIF((1,))","RIF(())","RIF(1,2,3)","B(RIF(1,None))","B(RIF())",
 "B(RIF(RIF(1,2),RIF(3,4)))","B(RIF(RIF(3,4),RIF(1,2)))","B(RIF(2^100+1))","B(RealIntervalField(10)(RIF(1/3)))","B(RIF('[2 .. 1]'))","B(RIF('[1 .. 2]'))","B(RIF(1,I))",
 "B(RIF(10^400))","B(RIF(oo))","B(RIF(-oo,3))","RIF(2,1).endpoints()"]: show(s)
