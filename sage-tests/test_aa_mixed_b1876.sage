# AA mixed with ZZ, RR, RIF and RDF against Sage (audit B1876 P1 items 1-6)
import math
def show(label, f):
    try:
        r = f()
        print(label, "|", r, "|", type(r).__name__ if isinstance(r, bool) or not hasattr(r, "parent") else r.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
q = 2**313
c = QQ(math.isqrt(int(2*q*q)))/q
def x():
    return AA(2).sqrt() - c
show("1 reciprocal times an equal value is 1", lambda: (~x()) * x() == 1)
show("1b same operand", lambda: (lambda y: (~y) * y)(x()) == 1)
show("1c its minimal polynomial", lambda: ((~x()) * x()).minpoly())
show("1d quotient of equal values", lambda: x() / x() == 1)
show("2 ZZ of AA 3/2", lambda: ZZ(AA(QQ(3)/2)))
show("2b ZZ of AA 3", lambda: ZZ(AA(3)))
F = RealField(2, rnd='RNDU')
show("3 RNDU 1/AA(0)", lambda: F(1) / F(AA(0)))
show("3b RNDD 1/AA(0)", lambda: RealField(2, rnd='RNDD')(1) / RealField(2, rnd='RNDD')(AA(0)))
show("4 AA^RDF", lambda: AA(2) ** RDF(3))
show("4b AA^RR", lambda: AA(2) ** RR(3))
show("5 pow mod", lambda: pow(AA(2), ZZ(3), ZZ(5)))
show("6 AA in RIF", lambda: AA(1) in RIF(0, 2))
show("6b RIF of AA", lambda: RIF(AA(2)))
show("6c RIF of AA sqrt2", lambda: RIF(AA(2).sqrt()))
# Codex review of #9255, round 1
def t2(label, fn):
    try:
        r = fn(); print(label, "|", r, "|", type(r).__name__ if type(r) in (bool, float, complex) or not hasattr(r, "parent") else r.parent())
    except Exception as e: print(label, "| ERR", type(e).__name__)
t2("C1 AA(-2)^float(0.5)", lambda: AA(-2) ** float(0.5))
t2("C1 AA(2)^float(3)", lambda: AA(2) ** float(3))
t2("C1 AA(2)^float(0.5)", lambda: AA(2) ** float(0.5))
t2("C2 QQbar.gen()^RDF(3)", lambda: QQbar.gen() ** RDF(3))
t2("C2 QQbar(2)^RDF(3)", lambda: QQbar(2) ** RDF(3))
t2("C2 QQbar(2)^RR(3)", lambda: QQbar(2) ** RR(3))
t2("C2 QQbar(2)^float(3)", lambda: QQbar(2) ** float(3))
t2("C3 AA(2)^RealNumber 110 bits", lambda: AA(2) ** RealNumber('0.500000000000000000000000000000001'))
t2("C3 AA(2)^RealField(100)(3)", lambda: AA(2) ** RealField(100)(3))
tt = 10**40 * AA(2).sqrt() - math.isqrt(2 * 10**80)
t2("C4 cancelled value in RIF(0,1)", lambda: tt in RIF(0, 1))
t2("C4 its enclosure is tight", lambda: RIF(tt).absolute_diameter() < 1e-10)
class AlgebraicReal(int): pass
class RealNumber(int): pass
t2("C6 RIF of an int subclass", lambda: RIF(AlgebraicReal(2)))
t2("C6 int subclass in RIF", lambda: AlgebraicReal(1) in RIF(0, 2))
t2("C6 AA^int subclass", lambda: AA(2) ** RealNumber(3))
