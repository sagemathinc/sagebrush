# An element of the base ring, itself a tower or a power series, as a constant polynomial
R=QQ['s']['t,u']; s=QQ['s'].gen(); t,u=R.gens(); T=QQ['p']['q']['t,u']; p=QQ['p'].gen(); q=QQ['p']['q'].gen()
try: print((T(q), T(p), T(q+1), T(-q)))
except Exception as err: print(type(err).__name__)
try: print((QQ[['s']]['t,u'](QQ[['s']].gen()), QQ[['s']]['t,u'](1+QQ[['s']].gen())))
except Exception as err: print(type(err).__name__)
