def show(s):
    try: r = eval(preparse(s), globals())
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%-52s %s" % (s, r))
inf=RR(infinity); nan=RR(NaN)
def B(x): return x.str(style='brackets')
def X(r): return r.parent()(r).str(16) if r.is_NaN() or r.is_infinity() else "%s = %s, %d bits, %s" % (r, r.exact_rational() if abs(r.exact_rational()).height()<2^80 else "big", r.prec(), r.sign_mantissa_exponent())
def D(s):
    x = eval(preparse(s), globals())
    print(s, "  ", B(x) if not x.is_NaN() else "NaN")
    for m in ("absolute_diameter","relative_diameter","diameter"):
        try: r = X(getattr(x,m)())
        except Exception as e: r = "%s: %s" % (type(e).__name__, e)
        print("    %-18s %s" % (m, r))
for s in ["RIF(1,2)","RIF(-2,-1)","RIF(-3,1)","RIF(-1,3)","RIF(-1,1)","RIF(0,1)","RIF(-1,0)","RIF(5)","RIF(-5)","RIF(0)","RIF(1/3)","RIF(-1/3)",
 "RIF(inf)","RIF(-inf)","RIF(1,inf)","RIF(-inf,-1)","RIF(-1,inf)","RIF(-inf,1)","RIF(-inf,inf)","RIF(0,inf)","RIF(-inf,0)","RIF(nan)","RIF('[2 .. 1]')","RIF('[1 .. -1]')",
 "RealIntervalField(3)(1,2)","RealIntervalField(3)(5/4,7)","RealIntervalField(5)(1,1+2^-4)","RealIntervalField(5)(-1-2^-4,-1)","RealIntervalField(2)(1/8,3)","RealIntervalField(200)(1,2)"]: D(s)
