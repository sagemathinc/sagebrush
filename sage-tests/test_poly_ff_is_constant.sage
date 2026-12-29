# is_constant of polynomials over finite fields, Zmod(n), AA and QQbar
A=AA['t']; B=QQbar['t']; N=QuadraticField(2,'a')['t']; R=RR['t']; S=GF(4,'z')['t']; T=QQ['s']['t']; Z=Zmod(6)['t']; Y=SR['t']
try: print(([f(0).is_constant() for f in (A,B,N,R,S,T,Z,Y)]))
except Exception as err: print(type(err).__name__)
try: print(([f.gen().is_constant() for f in (A,B,N,R,S,T,Z,Y)]))
except Exception as err: print(type(err).__name__)
try: print((GF(7)['x'].gen().is_constant(), GF(7)['x'](3).is_constant()))
except Exception as err: print(type(err).__name__)
try: print(([f(3).is_constant() for f in (A,B,N,R,S,T,Z,Y)]))
except Exception as err: print(type(err).__name__)
try: print((T(Frac(AA['t']).gen()), Frac(QQ['s'])['t'](Frac(AA['t']).gen()^2)))
except Exception as err: print(type(err).__name__)
