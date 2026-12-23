# Generated from ../test_polynomial_calls_and_conversions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_9 = Integer(9); _sage_const_257 = Integer(257); _sage_const_16 = Integer(16); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_17 = Integer(17); _sage_const_8 = Integer(8)# What a polynomial in one variable takes when it is called and in subs, and what converts into finite and number
# fields: every ring against every form of the call.  Each line is Sage 10.10's.  The rows in APART differ, and are
# left out: a zero polynomial over any ring converts to a finite field's 0 here, where Sage refuses some; a constant
# over Zmod(n) has no value in a number field here.
import warnings
warnings.simplefilter("ignore")
APART = set("""15b; GF2^16(CCt 0); GF2^16(GF9bt 0); GF2^16(GF9t 0); GF2^16(Kt 0); GF2^16(RDFt 0); GF2^16(RRt 0); GF2^17(CCt 0); GF2^17(GF9bt 0); GF2^17(GF9t 0); GF2^17(Kt 0); GF2^17(RDFt 0); GF2^17(RRt 0); GF8(CCt 0); GF8(GF9bt 0); GF8(GF9t 0); GF8(Kt 0); GF8(RDFt 0); GF8(RRt 0); GF9 None; GF9(CCt 0); GF9(GF9t 0); GF9(Kt 0); GF9(RDFt 0); GF9(RRt 0); K(CCt 0); K(GF2t 0); K(GF2t 1); K(GF2t 2g+1); K(GF3t 0); K(GF3t 1); K(GF3xy 0); K(GF3xy 1); K(GF5t 0); K(GF5t 1); K(GF9bt 0); K(GF9t 0); K(Z6t 0); K(Z6t 1); b3; b4""".split("; "))
line = []
def q(n, f):
    if n in APART: return
    try: v = f(); r = repr(v) + (":" + type(v).__name__ if isinstance(v, bool) else "")
    except Exception as z: r = type(z).__name__
    line.append(r.replace("\n", " "))
def flush(n):
    print(n, " | ".join(line)); line.clear()
x=QQ['x'].gen(); t=QQ['t'].gen(); f=t**_sage_const_2 +_sage_const_1 ; K=QuadraticField(_sage_const_2 ,'a')
q("1",lambda:f.subs(_sage_const_2 ,t=_sage_const_3 )); q("2",lambda:x.subs(_sage_const_2 ,x=_sage_const_3 )); q("3",lambda:RDF['t'].gen().subs(x=_sage_const_3 ))
q("4a",lambda:f.subs({'t':_sage_const_2 })); q("4b",lambda:f.subs({GF(_sage_const_5 )['t'].gen():_sage_const_2 })); q("4c",lambda:f.subs({t:_sage_const_2 ,_sage_const_0 :_sage_const_3 }))
q("5",lambda:f.subs({_sage_const_0 :_sage_const_2 })); q("6a",lambda:f.subs(t=[_sage_const_2 ])); q("6b",lambda:f([_sage_const_2 ],t=_sage_const_3 )); q("6c",lambda:x.subs(x={x:_sage_const_3 }))
g=GF(_sage_const_9 ,'b')['x'].gen(); q("7a",lambda:g(_sage_const_2 ,z=_sage_const_3 )); q("7b",lambda:g(x=_sage_const_2 ,z=_sage_const_3 ))
q("8",lambda:K['t'](vector(ZZ,[_sage_const_1 ,_sage_const_0 ]))); q("9a",lambda:K['t'](vector(ZZ,[_sage_const_1 ,_sage_const_2 ]))); q("9b",lambda:K['t'](vector(ZZ,[_sage_const_1 ])))
G=GF(_sage_const_257 **_sage_const_2 ,'b'); q("10a",lambda:G(GF(_sage_const_5 )['t'].gen())); q("10b",lambda:G(GF(_sage_const_9 ,'a')['t'].gen()))
q("11",lambda:GF(_sage_const_2 **_sage_const_16 ,'b')(GF(_sage_const_5 )['t'](_sage_const_1 ))); q("12a",lambda:K(vector(ZZ,[_sage_const_1 ]))); q("12b",lambda:K(vector(ZZ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ])))
G=GF(_sage_const_9 ,'b'); q("13a",lambda:G(G['x,y'](G.gen()))); q("13b",lambda:G(RR['x'].gen()))
h=GF(_sage_const_7 )['x'].gen(); q("14",lambda:h.subs({h:ZZ['z'].gen()}))
u=K['x'].gen(); q("15a",lambda:u(x=SR.var('z'))); q("15b",lambda:u([RR(_sage_const_2 )]))
q("b1",lambda:x([])); q("b2",lambda:x.substitute({x:_sage_const_2 })); q("b3",lambda:vector(GF(_sage_const_3 ),[_sage_const_1 ,_sage_const_1 ],sparse=True)); q("b4",lambda:factor(_sage_const_6 )==Factorization([(_sage_const_3 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 )]))
flush('rows')
Rs=[("QQ",QQ),("ZZ",ZZ),("GF7",GF(_sage_const_7 )),("GF9",GF(_sage_const_9 ,'b')),("K",K),("RR",RR),("RDF",RDF),("CC",CC),("Z6",Zmod(_sage_const_6 )),("AA",AA)]
def ring(n,R):
    v=R['t'].gen(); p=v**_sage_const_2 +_sage_const_1 
    q(n+" subs()",lambda:p.subs()); q(n+" 2",lambda:p.subs(_sage_const_2 )); q(n+" 2 t3",lambda:p.subs(_sage_const_2 ,t=_sage_const_3 )); q(n+" z3",lambda:p.subs(z=_sage_const_3 )); q(n+" 2 z3",lambda:p.subs(_sage_const_2 ,z=_sage_const_3 ))
    q(n+" t2 z3",lambda:p.subs(t=_sage_const_2 ,z=_sage_const_3 )); q(n+" d",lambda:p.subs({v:_sage_const_2 })); q(n+" d+t",lambda:p.subs({v:_sage_const_2 },t=_sage_const_3 )); q(n+" d+z",lambda:p.subs({v:_sage_const_2 },z=_sage_const_3 )); q(n+" {}",lambda:p.subs({})); q(n+" {'t'}",lambda:p.subs({'t':_sage_const_2 }))
    q(n+" {0}",lambda:p.subs({_sage_const_0 :_sage_const_2 })); q(n+" {1}",lambda:p.subs({_sage_const_1 :_sage_const_2 })); q(n+" {2v}",lambda:p.subs({_sage_const_2 *v:_sage_const_2 })); q(n+" {ZZt}",lambda:p.subs({ZZ['t'].gen():_sage_const_2 })); q(n+" {QQz}",lambda:p.subs({QQ['z'].gen():_sage_const_2 }))
    q(n+" [2]",lambda:p.subs([_sage_const_2 ])); q(n+" None",lambda:p.subs(None)); q(n+" call()",lambda:p()); q(n+" call z",lambda:p(z=_sage_const_2 )); q(n+" call 2 z",lambda:p(_sage_const_2 ,z=_sage_const_2 )); q(n+" call t z",lambda:p(t=_sage_const_2 ,z=_sage_const_3 )); q(n+" call [2]",lambda:p([_sage_const_2 ])); q(n+" call (2,)",lambda:p((_sage_const_2 ,))); q(n+" call []",lambda:p([])); q(n+" call 2,3",lambda:p(_sage_const_2 ,_sage_const_3 )); q(n+" call 2 t",lambda:p(_sage_const_2 ,t=_sage_const_3 ))
    q(n+" call [2] t",lambda:p([_sage_const_2 ],t=_sage_const_3 )); q(n+" call [2,3]",lambda:p([_sage_const_2 ,_sage_const_3 ])); q(n+" call SR",lambda:p(SR.var('z'))); q(n+" call poly",lambda:p(ZZ['z'].gen())); q(n+" t=v",lambda:p.subs(t=v+_sage_const_1 )); q(n+" subs(v)",lambda:p.subs(v+_sage_const_1 ))
    q(n+" t='a'",lambda:p.subs(t='a')); q(n+" call 'a'",lambda:p('a')); q(n+" t=None",lambda:p.subs(t=None)); q(n+" call None",lambda:p(None)); q(n+" mat",lambda:p(matrix(ZZ,_sage_const_2 ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ])))
    for e in (vector(ZZ,[_sage_const_1 ,_sage_const_0 ]),vector(ZZ,[_sage_const_1 ,_sage_const_2 ]),vector(QQ,[_sage_const_1 /_sage_const_2 ]),vector(ZZ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]),vector(RR,[_sage_const_1 ,_sage_const_2 ]),vector(GF(_sage_const_3 ),[_sage_const_1 ,_sage_const_2 ])):
        q(n+" t"+repr(e)+repr(e.base_ring()),lambda:R['t'](e)); q(n+" "+repr(e)+repr(e.base_ring()),lambda:R(e))
for n,R in Rs: ring(n,R); flush(n)
Fs=[("GF9",GF(_sage_const_9 ,'b')),("GF257^2",GF(_sage_const_257 **_sage_const_2 ,'b')),("GF2^16",GF(_sage_const_2 **_sage_const_16 ,'b')),("GF2^17",GF(_sage_const_2 **_sage_const_17 ,'b')),("GF8",GF(_sage_const_8 ,'b')),("K",K),("GF7",GF(_sage_const_7 ))]
Ps=[("QQt",QQ['t']),("ZZt",ZZ['t']),("GF5t",GF(_sage_const_5 )['t']),("GF3t",GF(_sage_const_3 )['t']),("GF2t",GF(_sage_const_2 )['t']),("GF9t",GF(_sage_const_9 ,'a')['t']),("GF9bt",GF(_sage_const_9 ,'b')['t']),("RRt",RR['t']),("CCt",CC['t']),("Z6t",Zmod(_sage_const_6 )['t']),("QQxy",QQ['x,y']),("GF3xy",GF(_sage_const_3 )['x,y']),("GF9xy",GF(_sage_const_9 ,'b')['x,y']),("Kt",K['t']),("RDFt",RDF['t'])]
def conv(n,F,m,P):
    q("%s(%s 1)"%(n,m),lambda:F(P(_sage_const_1 ))); q("%s(%s gen)"%(n,m),lambda:F(P.gen(_sage_const_0 ))); q("%s(%s 0)"%(n,m),lambda:F(P(_sage_const_0 ))); q("%s(%s 2g+1)"%(n,m),lambda:F(_sage_const_2 *P.gen(_sage_const_0 )+_sage_const_1 )); q("%s(%s g^3)"%(n,m),lambda:F(P.gen(_sage_const_0 )**_sage_const_3 ))
for n,F in Fs:
    for m,P in Ps: conv(n,F,m,P)
    flush(n)