# Text, None and containers beside a polynomial: never a number, in any operation.
import operator
t=polygen(QQ,'t'); D=NumberField(t^3-2,'d'); L=D.extension(t^2-7,'l'); M=L.extension(t^2-11,'m')
def s(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
for B in (QQ,ZZ,GF(7),GF(9,'c'),Zmod(6),D,L,M,AA,SR,QQ['u'],QQ['u','v'],QQ[['q']],L['w']):
    R=B['x']; x=R.gen()
    for n,z in (('zero',R(0)),('x + 1',x+1)):
        for o in (None,'0',{}):
            print(B,'|',n,repr(o),s(lambda:z==o),s(lambda:o==z),s(lambda:z!=o),s(lambda:z+o),s(lambda:o+z),s(lambda:z-o),s(lambda:z*o) if not isinstance(o,str) else '-',s(lambda:z//o),s(lambda:z%o),s(lambda:z.gcd(o)))
