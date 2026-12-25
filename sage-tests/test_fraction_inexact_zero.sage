# Zero among the fractions of polynomials over a real field, and division by an inexact zero.
def k(f):
    try:
        r=f(); return "%r | %r | %r"%(r, r.denominator() if hasattr(r,'denominator') else '', r.parent() if hasattr(r,'parent') else '')
    except Exception as e: return type(e).__name__+": "+str(e)
y=QQ['y'].gen(); Y=RR['y'].gen(); f=1/y; o=0/Y; u=(Y-Y)/(Y^2)
E0=RR(0); q=(Y+1)/Y; w=q-q
for n,t in [("f*0",lambda:f*E0),("0*f",lambda:E0*f),("0/q",lambda:E0/q),("0/f",lambda:E0/((y+1)/y)),("w",lambda:w),("w+q",lambda:w+q),("q+w",lambda:q+w),("q-w",lambda:q-w),("w-q",lambda:w-q),("w*q",lambda:w*q),("q/w",lambda:q/w),("w/q",lambda:w/q),("w+w",lambda:w+w),("w+1",lambda:w+1),("1-w",lambda:1-w),("o+q",lambda:o+q),("o*o",lambda:o*o),("q/0.",lambda:q/E0),("q/RDF0",lambda:q/RDF(0)),("f/CC0",lambda:f/CC(0)),("f/float0",lambda:f/float(0)),("f/CDF0",lambda:f/CDF(0)),("2./0",lambda:float(2)/(0/y)),("Y/0",lambda:Y/(0/y)),("g/0",lambda:1/QuadraticField(2,"a")["y"].gen()/RR(0)),("latex",lambda:latex(w)),("w**0",lambda:w^0),("w**2",lambda:w^2),("w^-1",lambda:w^-1),("q^-1",lambda:q^-1),("nan",lambda:f*RR('nan')),("inf0",lambda:(f*RR('inf'))*0)]: print(n,'::',k(t))
