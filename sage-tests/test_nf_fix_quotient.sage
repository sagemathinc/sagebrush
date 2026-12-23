# Sage 10.10. Division over ZZ may leave a nonzero remainder of unchanged degree.
R = ZZ['t']
t = R.gen()
for f in [t^2+2,t^2-2,t^2]:
    z = R.quotient(f,'z').gen()
    for u in [z,z+1,z-1,2*z+1,z.parent()(0),z.parent()(-1)]:
        try: print(1/u)
        except Exception as e: print(type(e).__name__)
