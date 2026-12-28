# Units among polynomials over Zmod(n) in several levels, and inverses of polynomials over series
def t(f):
    try: r=f(); print(str(r)[:100],end=' | ')
    except Exception as e: print(type(e).__name__,end=' | ')
for R in (Zmod(8)['s']['x,y'],Zmod(8)['x,y'],Zmod(6)['s']['x,y'],Zmod(12)['s']['x,y'],ZZ['s']['x,y'],QQ['s']['x,y'],GF(5)['s']['x,y'],Zmod(8)['s,t']['x,y']):
    x,y=R.gens(); b=y if R.base_ring().ngens()==0 or R is Zmod(8)['x,y'] else R(R.base_ring().gen())
    for f in (1+2*x,1+2*b,1+2*b*x,x+1,2*x,3+4*x+2*b,1+x*b,R(3),R(2),5+6*x,1+3*b+6*x*b): t(lambda:f.is_unit())
    print('.')
for S in (LaurentSeriesRing(QQ,'t'),QQ[['t']],LaurentSeriesRing(GF(5),'t')):
    s=S.gen(); P=S['x']; x=P.gen()
    for f in (P(1+s),P(s),P(2),x,x+s,P(1+s+O(s^3)),P(0)): t(lambda:~f)
    t(lambda:(~P(1+s)).denominator()[0].precision_absolute())
    print('.')
