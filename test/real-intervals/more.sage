def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
a=RIF(1,2); t=RIF(1/3); P=RIF(1,inf); N=RIF(nan); Z=RIF(0)
print("--- != with floating-point numbers")
for s in ["a != 1.5","1.5 != a","a != RR(1)","a != float(1.5)","float(1.5) != a","a != RDF(1.5)","a != RealField(100)(1.5)","a != RealField(20)(1.5)","RIF(1) != 1.0","RIF(1) != RR(1)","RIF(1) == 1.0","1.0 == RIF(1)","RIF(1) == float(1)","RIF(1) != RDF(1)","RIF(1)==int(1)","RIF(1)!=int(1)","Z != 0.0","a < 3.0",
 "RIF.has_coerce_map_from(RR)","RR.has_coerce_map_from(RIF)","RIF.has_coerce_map_from(RealIntervalField(100))","RIF.has_coerce_map_from(RealIntervalField(20))","RIF.has_coerce_map_from(QQ)","RIF.has_coerce_map_from(float)","RIF.has_coerce_map_from(RDF)",
 "RIF(3/2) != RealIntervalField(20)(1/3)","RealIntervalField(20)(1/3) != 1/3","a.overlaps(RIF(2,3))","N.overlaps(a)","N.overlaps(N)","P != 0.5"]: show(s)
print("--- construction, more")
for s in ["RIF(1,nan).endpoints()","RIF(nan,1).endpoints()","RealIntervalField(2)(1/3).str(style='brackets')","RealIntervalField(1)(1/3)","RealIntervalField(1)(1,3).absolute_diameter()","RealIntervalField(0)","RealIntervalField(-1)",
 "B(RealIntervalField(5)(RealField(100)(1/3), 1/3))","B(RealIntervalField(5)(1/3, RealField(100)(1/7)))","B(RealIntervalField(5)(RealIntervalField(100)(1/3),7/9))","B(RIF(0.1))","B(RIF(float(0.1)))","B(RIF(RR(1/3),1/3))","B(RIF('0.1'))","B(RIF('0.2','0.1'))","B(RIF(-1/3,-2/3))","B(RIF((RIF(1,2),5)))","B(RIF(((1,2),(3,4))))","B(RIF(None))","B(RIF(None,1))","B(RIF('abc'))","B(RIF(1,'abc'))",
 "RIF(1,2).diameter().parent()","RIF(1,2).relative_diameter().parent().rounding_mode()","RIF(0).diameter()"]: show(s)
