# Fractions with denominator 1 in QQ[s,u][t]
M=QQ['s,u']['t']; z=Frac(QQ['t']).gen()
try: print((z in M, M(z), M(z) == z, z^2/2 + 1 in M, 1/z in M))
except Exception as err: print(type(err).__name__)
try: print((Frac(ZZ['t'])(3) in M, Frac(QQ['w']).gen() in M, z in Frac(QQ['s,u'])['t'], z in QQ['s']['t'], z in ZZ['s,u']['t']))
except Exception as err: print(type(err).__name__)
