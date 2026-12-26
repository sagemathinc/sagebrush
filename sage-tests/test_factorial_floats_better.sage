# factorial(x) at doubles where the nearest double to the true value is not what Sage 10.10 prints.
f = factorial(x)
print([f(x=RDF(t)) for t in (0.37, 2.57, 3.25, 15.43, -170.5, -172.10869394075823, -172.5)])
print(f(x=CDF(-172.5)), f(x=55/7.0), f(x=CDF(171)))
