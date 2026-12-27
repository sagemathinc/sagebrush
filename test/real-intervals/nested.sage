def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
for s in ["B(RIF(RIF(1,4),RIF(2,3)))","B(RIF(RIF(2,3),RIF(1,4)))","B(RIF(RIF(1,4),2))","B(RIF(2,RIF(1,4)))","B(RIF(RIF(nan),1))","B(RIF(RIF('[2 .. 1]'),RIF('[2 .. 1]')))","B(RIF(RIF('[2 .. 1]')))","B(RIF(oo,-oo))","B(RIF(oo,1/3))",
 "RIF(inf) != oo","RIF(-inf) != oo","RIF(-inf) != -oo","RIF(nan) != oo","RIF(nan) != -oo","RIF('[2 .. 1]') != oo","RIF(1/3).intersection(RIF(5))"]: show(s)
