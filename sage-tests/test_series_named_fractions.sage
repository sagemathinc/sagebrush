# Series beside fractions and polynomials that share names of variables: == and !=, both ways round.
def t(s, f):
    try: print(s, '->', *f())
    except Exception as e: print(s, '->', type(e).__name__)
A.<X,Y> = QQ[]
R.<x> = QQ[[]]; y = polygen(QQ,'y')
L.<z> = LaurentSeriesRing(QQ)
S.<X1> = QQ[[]]
for nm, s in [('x',x),('1+x',1+x),('R(1)',R(1)),('x+O(x^3)',x+O(x^3)),('L z',z),('L 1/z',1/z),('L(1)',L(1))]:
    for fn, q in [('X/Y',X/Y),('X/1',X/A(1)/Y*Y),('Y/Y',Y/Y),('1/2',A(1)/2*Y/Y)]:
        t(nm+' == '+fn, lambda: (s == q, q == s, s != q))
T.<X> = QQ[[]]
B.<X,Y> = QQ[]; FB = B.fraction_field(); X2, Y2 = FB.gens()
tx = T.gen(); LL = LaurentSeriesRing(QQ,'X'); lx = LL.gen()
for nm, s in [('T X',tx),('T 1',T(1)),('LL X',lx),('LL 1/X',1/lx)]:
    for fn, q in [('X',X2),('1/X',1/X2),('X/Y',X2/Y2),('1',FB(1)),('X^2/X',X2^2/X2)]:
        t(nm+' == '+fn, lambda: (s == q, q == s, s != q))
k = GF(9,'a'); a = k.gen()
for m in (3,6,9,4):
    t('a+Zmod(%d)(4)'%m, lambda: (a+Zmod(m)(4), Zmod(m)(4)*a, k(1)==Zmod(m)(4), a==Zmod(m)(1)))
# (the same in one, two and three variables; Sage finds a common parent for some only, see the deviations file)
B.<X,Y> = QQ[]; F = B.fraction_field(); X2,Y2 = F.gens()
A.<X> = QQ[]; G = A.fraction_field(); X1 = G.gen()
C.<Y,Z> = QQ[]; H = C.fraction_field()
for rn, R in [('T', PowerSeriesRing(QQ,'X')), ('L', LaurentSeriesRing(QQ,'X')), ('TY', PowerSeriesRing(QQ['Y'],'X')), ('LY', LaurentSeriesRing(QQ['Y'],'X')), ('LFY', LaurentSeriesRing(QQ['Y'].fraction_field(),'X')), ('TFY', PowerSeriesRing(QQ['Y'].fraction_field(),'X'))]:
    s = R.gen()
    for sn, u in [('X', s), ('1+X', 1+s), ('1', R(1)), ('0', R(0)), ('X+O4', s+O(s^4))]:
        for fn, q in [('F X', X2), ('F X/Y', X2/Y2), ('F 1', F(1)), ('F 0', F(0)), ('B X', B.gen(0)), ('B 1', B(1)), ('G X', X1), ('G 1/(1+X)', 1/(1+X1)), ('A X', A.gen()), ('H 1', H(1)), ('H Y/Z', H.gen(0)/H.gen(1)), ('C 1', C(1))]:
            t(rn+' '+sn+' '+fn+' ==', lambda: (u == q, q == u, u != q, q != u))
