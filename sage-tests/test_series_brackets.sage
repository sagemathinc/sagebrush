# T.<w> = P[[]] and P[['w']] are a power series ring over every ring P (they gave the polynomial ring P['w'] over most).
def show(k,f):
    try: r=f(); print(k,r,"@",r.parent() if hasattr(r,"coefficients") else "")
    except Exception as e: print(k,type(e).__name__,e if 'variable' in str(e) else '')
P.<p>=QQ[]; K.<a>=NumberField(x^2-2); M.<u,v>=ZZ[]; S.<s>=QQ[[]]
T.<w>=P[[]]; show(1,lambda:w+O(w^3)); show(2,lambda:1/(1-w)+O(w^5)); show(3,lambda:(1+p*w+O(w^4))^-1); show(4,lambda:T)
T.<w>=K[[]]; show(5,lambda:1/(1-a*w)+O(w^4)); T.<w>=M[[]]; show(6,lambda:1/(1-u*w)+O(w^3)); T.<w>=GF(5)['q'][[]]; show(7,lambda:w)
T.<w>=Frac(P)[[]]; show(8,lambda:w/p); T.<w>=QQ['c,d'][[]]; show(9,lambda:w); T.<w>=SR[[]]; show(10,lambda:exp(w)+O(w^3)); T.<w>=QQbar[[]]; show(11,lambda:w)
T.<w>=K['y'][[]]; show(12,lambda:w); T.<w>=P['y'][[]]; show(13,lambda:w); T.<w>=S[[]]; show(14,lambda:1/(1-T(s)*w)+O(w^3)); T.<w>=Zmod(6)[[]]; show(15,lambda:w)
T.<w>=GF(9,'b')[[]]; show(16,lambda:w); show(17,lambda:LaurentSeriesRing(QQ,'l')[['w']].gen())
for i,B in enumerate([P,K,M,S,RR,CC,RDF,CDF,AA,SR,RR['x'],Frac(QQ['a,b']),RealField(100),GF(7)['q'],Zp(5)]): show((i,"[['w']]"),lambda:B[['w']]); show((i,"[[]]"),lambda:B[[]])
for i,B in enumerate([P,K,M,SR,QQbar,RR['x'],Frac(P)]): show((i,' x '),lambda:B[' x ']); show((i,'2'),lambda:B['2']); show((i,'x, y'),lambda:B[' x, y']); show((i,'x x'),lambda:B[['x','x']])
# one entry is split at its commas or is a tuple of names; several entries are one name each
for n in (['a,b','c'],['c','a,b'],['a','b','c,d'],['a,b','a'],[('a,b',)],[' a'],[('w',)],[(' w',)],[()],[''],['x,'],[2],['a',2],['a','a'],['a,a'],[('a','a')],['a b'],['_a'],['a',('b',)],[var('t')],[True],[QQ]):
    for i,B in enumerate((QQ,P,GF(5),RR,Zp(5),K)): show((str(n),i),lambda:B.__getitem__(n))
show('list',lambda:QQ[[['w']]])
# rings that had no brackets
R.<z>=ZZ[]; k.<c>=GF(5)[]
for i,B in enumerate((Zp(5)['t'],Qp(5)['t'],RIF,RealIntervalField(100),P.quotient(p^2+1,'j'),R.quotient(z^2+1,'j'),k.quotient(c^2+2,'j'),M.quotient(M.ideal(u^2-v),'c,d'),K.ring_of_integers(),K.order(3*a))):
    show((i,'ser'),lambda:B[['w']]); show((i,'none'),lambda:B[[]]); show((i,'gen'),lambda:B[['w']].gen()^2)
    if i>1: show((i,'inv'),lambda:1/(1-B[['w']].gen())+O(B[['w']].gen()^3))
