# Power series rings in several variables are refused where Sage 10.10 has them: see test_series_multivariate_refused.deviations.md.
P.<p>=QQ[]
for B in (QQ,P,RR,GF(5)):
    for n in (['w','z'],['w,z'],['w, z'],[('w','z')]):
        try: print(n,B.__getitem__(n))
        except NotImplementedError as e: print(n,'NotImplementedError',e)
