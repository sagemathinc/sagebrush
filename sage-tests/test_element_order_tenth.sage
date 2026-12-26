# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-11
import operator as op
import sys
sys.tracebacklimit = 0

def compare(label, pairs):
    for i, (a, b) in enumerate(pairs):
        row = []
        for u, t in ((a,b), (b,a)):
            flags = []
            for test in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge):
                try:
                    flags.append('T' if bool(test(u,t)) else 'F')
                except Exception as err:
                    flags.append(type(err).__name__)
            row.append(' '.join(flags))
        print(label, i, row[0], '|', row[1])

try:
    x = SR.var('x')
    s = AA(2).sqrt()
    k = QuadraticField(2,'k',embedding=1.4).gen()
    J = RealIntervalField(100)
    j = QuadraticField(-1,'j',embedding=I).gen()
    compare('interval', [
        (RIF(1,2),pi), (AA(1/10),RIF(1,2)), (s,RIF(1)), (k,RIF(1,2)),
        (RIF(3,4),e), (RIF(-3,-2),-pi), (J(0,1),sqrt(2)), (J(2,3),SR(s)),
        (RIF(-2,-1),SR(0)), (J(3,4),SR(7/3)), (RIF(-2,2),oo), (J(-2,3),-oo),
        (J(2,3),k), (J(1,2),s), (J(1,2),QQbar(2)^(1/3)), (RIF(3),QQbar(3)),
        (RIF(2,3),QQbar(-1).sqrt()), (J(0),QQbar(-1).sqrt()), (RIF(1/3),AA(1/3)),
        (RIF(0,1),SR(CC(1,1))), (RIF(0,1),1+pi), (RIF(1,2),-k),
        (QQbar(1),RIF(1,2)), (AA(1),RIF(1,2)), (j,RIF(1,2)), (j+1,RIF(1)),
        (k.parent()(1/3),RIF(0,1)), (RIF(0),SR(CC(1,1))),
        (pi,RIF(RIF(pi).upper().exact_rational(),4))])
    for r in (x<RIF(1,2), RIF(1,2)<x, (RIF(1,2)<pi).negation()):
        print('relation',r.is_relational(),r.variables(),r.lhs(),r.rhs(),r.operator()==op.lt)
    print('rounded', s == RR(s), RR(s) in {s})

    a = SR(AA(1/3)); b = SR(QQbar(1/4)); c = SR(AA(2)); h = SR(AA(1/2))
    for i, call in enumerate([
        lambda: cos(pi*a), lambda: gamma(c), lambda: arcsin(h),
        lambda: cos(x).subs(x=pi*a), lambda: exp(SR(AA(0))),
        lambda: sin(pi*a), lambda: tan(pi*b), lambda: cos(b*pi),
        lambda: sin(x*pi).subs(x=h), lambda: exp(x).subs(x=SR(AA(0))),
        lambda: gamma(SR(QQbar(6))), lambda: cos(pi*SR(AA(-1/3))),
        lambda: sin(SR(QQbar(3/2))*pi), lambda: cos(3*pi*h),
        lambda: arccos(SR(QQbar(-1/2))), lambda: arctan(SR(AA(-1))),
        lambda: sinh(SR(QQbar(0))), lambda: cosh(SR(AA(0))),
        lambda: sin(x).subs(x=pi*SR(QQbar(1/6))), lambda: gamma(x).subs(x=SR(AA(4))),
        lambda: cos(pi*(a+2)), lambda: sin(pi*SR(AA(2).sqrt()^2)),
        lambda: erf(SR(QQbar(0))), lambda: a.pyobject().parent(), lambda: cos(pi*SR(s))]):
        try: print('function',i,call())
        except Exception as err: print('function',i,type(err).__name__)

    S = QQ[['x']]; v = S.gen(); P = QQ['x']; p = P.gen(); z = ZZ['x'].gen()
    y = QQ['y'].gen(); U = S['y']; Y = U.gen(); T = P['y']; w = T.gen()
    H = SR['y']; h = H.gen(); M = QQ['x,y']; a,b = M.gens()
    compare('tower', [
        (y,Y+v), (y,v), (h,Y), (H(1),U(1)), (y,Y), (y^2,Y+v),
        (y+1,Y+v), (y,Y-v), (y-1,Y-2), (p,U(1)), (z,U(v)), (w+p,Y+v),
        (w+1,Y+v), (w,v), (w^2,Y^2+v^2), (y^2+2*y,Y^2+3*Y), (a,Y), (b,Y),
        (T(1),H(1)), (M(1),H(1)), (h,a), (T(1),s)])
    compare('series', [
        (p,v), (p,v+1), (z,v), (p^2,v), (p^2,v^2), (p,v^3),
        (p+1,v-1), (p-p^2,v), (p, v-v^2), (-p,-v), (P(0),-v),
        (P(-1),S(0)), (P(1),v), (P(1),v+1), (p+p^3,v+O(v^3)),
        (p+p^2,v+O(v^3)), (-p,O(v^2)), (a,v), (b,v), (v,1/p), (v,1/z),
        (v,a/b), (S(1),T.fraction_field()(1)), (S(1),M.fraction_field()(1))])
    f = 1/(Y+v)
    compare('fraction', [
        (w,f), (Y,f), (w+1,1/(Y-v)), (w+p,1/Y), (T(0),f), (T(1),f),
        (T(1),Y/(Y+v)), (T(1),(Y+1)/(Y+v)), (w,1/w), (y,1/w),
        (1/(w+p),f), (1/(w+p),1/Y), (p,1/p), (P(1),p/(p+1)),
        (1/p,1/(p+1)), (p,1/y), (y,1/p), (P(0),-1/p), (p^2,(p+1)/p),
        (1/w,h), (1/h,w), (H(1),T.fraction_field()(1)), (1/w,s),
        (Y,a/b), (1/(Y+v),1/(w-p)), (Y,1/z), (U(1),M.fraction_field()(1))])
    a,b = QQ['a,b'].gens()
    compare('algebraic', [
        (s,a/b), (s,b/a), (s,1/b), (s,-a/b), (s,a/(a+b)), (s,(a+1)/b),
        (AA(0),a/b), (AA(-1),b/a), (AA(3).sqrt(),a^2/b), (-s,b/a^2),
        (AA(3/2),2*a/b), (AA(3).sqrt(),(a+b)/a), (s,(2*a+b)/a),
        (AA(2),a.parent().fraction_field()(2)), (s,a.parent().fraction_field()(1))])
except Exception as err:
    print('setup',type(err).__name__,str(err))
