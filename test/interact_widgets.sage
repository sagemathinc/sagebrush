# rewritten from public sources: ipywidgets 8.1.8 printed answers.
import sys
sys.tracebacklimit=0
standalone = "--standalone" in sys.argv
try:
    if standalone:
        import datetime, decimal, fractions, inspect, json, traceback
        sys.path.insert(0,"lib")
    import ipywidgets as iw
    reference = not standalone and sys.implementation.name != "pyjs"
    if reference:
        import contextlib, io
except Exception as e:
    print(type(e).__name__,str(e))

def collect(w,default):
    seen=[]
    def f(z=default):
        seen.append(z)
    if reference:
        with contextlib.redirect_stdout(io.StringIO()):
            iw.interact(f,z=w)
    else:
        iw.interact(f,z=w)
    return seen[0]

N=int(2)**int(53)
for i in range(12):
    try:
        z=collect((int(0),int(10)),float(i)+float(0.2))
        h=collect((N,N+int(8)),N+i)
        a=collect(iw.IntSlider(step=-i),None)
        b=collect(iw.IntRangeSlider(step=-i),None)
        c=collect(iw.FloatSlider(value=float('nan')),None)
        d=collect(iw.FloatRangeSlider(step=-i),None)
        print(i,z,isinstance(z,int),h,a,b,c,d)
    except Exception as e:
        print(type(e).__name__,str(e))
