# Polynomials over power series: values at 0, equality with QQ['x,y,z'], negative powers of units
S=QQ[['x']]; x=S.gen(); P=S['y']; y=P.gen(); F=P.fraction_field(); w=O(x^2); C=GF(5)[['x']]['y']
try: print((y==QQ['x,y,z'].gen(1), QQ['x,y,z'].gen(1)==y, y==QQ['x,y,z'].gen(2), y+x==QQ['x,y,z'].gen(0)+QQ['x,y,z'].gen(1)))
except Exception as err: print(type(err).__name__)
try: print(((P(2)^(-1)).parent()==P, (y^-1).parent()==F, P(2)^-1))
except Exception as err: print(type(err).__name__)
try: print(((P(1+x)^-1), parent(P(1+x)^-1)==P, P(1+x)^-2))
except Exception as err: print(type(err).__name__)
try: print((~y, ~(y+1), ~P(2)))
except Exception as err: print(type(err).__name__)
try: print((((x+w)*y+1)(0), ((x+w)*y+1)(0)==1+x^2, ((x+w)*y+1)(1), ((x+w)*y+1)(x)))
except Exception as err: print(type(err).__name__)
try: print(((C(2)^-1), parent(C(2)^-1)==C, 1/C.gen()+C(1)/2))
except Exception as err: print(type(err).__name__)
