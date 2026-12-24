# Sage 10.10. At the discriminant precision boundary, retain the
# relative digits of the linear factor after removing the exact zero.
for p in [2,3,5,7]:
    for mode in ['series','terse','bars','digits','val-unit']:
        R = Qp(p,3,print_mode=mode)
        t = R['t'].gen()
        for k in [1,2,3,6]:
            roots = (t*(t+p^k)).roots()
            print(roots,[z==0 for z,m in roots])
    try:
        print((t-1/p).roots(Zp(p,3)))
    except Exception as e:
        print(type(e).__name__)
