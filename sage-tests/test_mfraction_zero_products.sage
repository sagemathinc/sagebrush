# 0 times a fraction over a real field has a value at the denominator's zeros
x,y=RR['x,y'].gens(); q=x/y
try: print(((0*q)(1,0), (q*0)(1,0), (0/q)(1,0), (q*RR(0))(1,0)))
except Exception as err: print(type(err).__name__)
try: print(((0*q).denominator(), (0/q).denominator(), ((q-q)*q).denominator(), (q-q).denominator()))
except Exception as err: print(type(err).__name__)
try: print((q/(0*q)))
except Exception as err: print(type(err).__name__)
