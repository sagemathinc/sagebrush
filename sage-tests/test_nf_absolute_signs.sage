# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    x = polygen(QQ)
    for p,q in ((x^2-2,x^2-3),(x^2-2,x^2-7),(x^2-5,x^2+2),(x^2+1,x^2-3),(x^2+7,x^2-2),
                (x^2-3,x^2-2),(x^2-7,x^2+2),(x^2+1,x^2+2),(x^2-2,x^2+2),(x^2-3,x^2-5),
                (x^2-2,x^2+x+1),(x^2+3*x-1,x^2-3),(x^2-1/2,x^2+2),(x^3-2,x^2-3),
                (x^2-5,x^3-7),(x^3+x-1,x^2+2)):
        def check():
            F = NumberField(p,'r').extension(q,'t')
            D = F.absolute_field('zz')
            fr,to = D.structure()
            print(F.absolute_polynomial(), F.absolute_generator(), fr(D.gen()))
            print(to(F.gen(0)), to(F.gen(1)))
            return [fr(to(v)) == v for v in F.gens()], to(fr(D.gen())) == D.gen()
        show(check)
    for p in (x^2-2, x^2-3):
        A = NumberField(p,'r')
        r = A.gen()
        y = polygen(A)
        for f in (y^2-r, y^2-r-1, y^2+y+r, y^2+r*y+1, y^3-r, y^3-r-2):
            def images():
                F = A.extension(f,'t')
                D = F.absolute_field('w')
                fr,to = D.structure()
                return F.absolute_generator(), F.absolute_polynomial(), fr(D.gen()), to(F.gen()), to(F.gen(1))
            show(images)
except Exception as err:
    print(type(err).__name__, str(err))
