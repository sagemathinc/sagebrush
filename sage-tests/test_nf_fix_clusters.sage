# Sage 10.10. Compare the lists themselves, including multiplicity and order.
x = polygen(QQ,'x')
for p in [2,3,5,7]:
    for F in [Qp,Zp]:
        K = F(p,4)
        for k in range(1,5):
            f = (x-1)*(x-1-p^k)
            print(f.roots(K),f.roots(K,multiplicities=False))
        print(((x-1)^2*(x-1-p^4)).roots(K),(x*(x-p^4)).roots(K))
        for mode in ['digits','bars']:
            try: F(p,4,print_mode=mode,print_max_terms=2)
            except Exception as e: print(type(e).__name__,str(e))
f = (x-1/2)*(x-17/2)
print(f.roots(Qp(2,4)))
try: print(f.roots(Zp(2,4)))
except Exception as e: print(type(e).__name__)
# Distinct factors can give equal displayed roots after division.
for p in [2,3,5,7]:
    for v in [-2,-1,0,1]:
        r = QQ(p)^v
        D = Qp(p,4)
        # (sep = 3 with v < 0 differs from Sage: see the deviations file)
        for sep in [3,4] if v >= 0 else [4]:
            f = (x-r)*(x-r-r*p^sep)
            print(f.roots(D), f.roots(D,multiplicities=False))
