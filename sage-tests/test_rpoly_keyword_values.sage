# Values of real polynomials at the variable's keyword and at a rational number near 1
t=RR['t'].gen(); T=RDF['t'].gen(); a=RR(11)/10
try: print(((t^4-a^4).substitute(t=a)))
except Exception as err: print(type(err).__name__)
try: print(((t^4-a^4).subs(t=a), (t^4-a^4)(t=a), (t^4-a^4)(a)))
except Exception as err: print(type(err).__name__)
try: print(((t^2+2^53*t-2^53)(1+1/2^54)))
except Exception as err: print(type(err).__name__)
try: print(((T^4-RDF(a)^4)(RDF(a)), (T^6-RDF(a)^6)(t=RDF(a))))
except Exception as err: print(type(err).__name__)
try: print(((t^3-a^3)(t=a), (t^2-a^2)(t=a), (t^5-a^5)(t=a)))
except Exception as err: print(type(err).__name__)
try: print((RR['t']([1/7,0,2/7,0,0,0,3])(t=RR(5)/3), RR['t']([1/7,0,2/7,0,0,0,3])(RR(5)/3)))
except Exception as err: print(type(err).__name__)
