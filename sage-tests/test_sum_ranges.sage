# sum(f, k, a, b) over Sage's range a, a + 1, ..., up to b: empty when b - a < 0 (numeric or with symbolic ends),
# from a itself for fractional ends, RDF for float ends; a grid of six summands over half-integer ends.
k, n, m = var("k n m")
cases = [(1,k,3,1), (k,k,3,1), (k,k,3,2), (k,k,3,3), (k^2,k,5,0), (2^k,k,4,1), (binomial(5,k),k,6,2), (1,k,n+3,n), (k,k,n+3,n), (k,k,n,n-1), (k,k,n,n+2), (k^2,k,n+1,n), (2^k,k,n+2,n),
         (k,k,1/2,7/2), (1,k,1/2,7/2), (k,k,1/2,3), (k^2,k,1/3,10/3), (k,k,-1/2,1/2), (k,k,5/2,1/2), (k,k,n+1/2,n+5/2), (k,k,1.5,3.5), (k,k,0,5/2), (2^k,k,1/2,5/2),
         (1,k,1,n), (k,k,m,n), (1,k,n,m), (1,k,3,-5), (k,k,-3,-5), (1,k,0,0), (k,k,1,10^4)]
for c in cases:
    try:
        print(c, '->', sum(*c))
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:80])
fs = [1, k, k^2, 2^k, binomial(5, k), k^3 - k]
ends = [QQ(i) / 2 for i in range(-4, 9)]
out = []
for f in fs:
    row = []
    for a in ends:
        for b in ends:
            if f == binomial(5, k) and (a not in ZZ or b not in ZZ):
                continue
            row.append(str(sum(f, k, a, b)))
    print(f, ' '.join(row))
for f in fs[:4]:
    print(f, [str(sum(f, k, n + i, n + j)) for i in range(-3, 4) for j in range(-3, 4)])
for c in [(k,k,n,n+5/2), (k^2,k,n,n+1/2), (1,k,n,n+3/2), (2^k,k,n,n+3/2), (k,k,n+1/3,n+2), (k,k,n,n-1/2)]:
    print(c, '->', sum(*c))
for c in [(k,k,1/2,2001), (k,k,1.5,2002.0), (k^2,k,1/3,3000), (1,k,1/2,5000), (k,k,0.5,2.5), (k,k,1.5,3.5), (k,k,2.5,10^4+0.25), (2^k,k,1/2,2500), (k,k,-1/2,-3000), (k,k,n,n+2500/3)]:
    r = sum(*c); print(c, '->', r, r.subs(k=0))
for c in [(k,k,1,3), (k,k,1,10000), (1,k,1,5), (k,k,1/2,7/2), (k^2,k,n,n+2), (2^k,k,0,3), (sqrt(k),k,1,3), (k,k,3,1)]:
    r = sum(*c); print(c, r, r.subs(k=0))
for c in [(k,k,0,-oo), (1,k,0,-oo), (k^2,k,5,-oo), (k,k,3,5.0), (k,k,3,5.5), (k,k,1.5,3), (k,k,1.5,3.0), (1,k,0,1e20), (1,k,0,10.0), (1,k,0.5,10), (1,k,1,1e3), (k,k,1/2,3000), (k,k,0,2^62+0.0), (2^k,k,0,3.0), (k,k,1,-oo)]:
    try:
        r = sum(*c); print(c, '->', r, r.subs(k=0))
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:70])
for c in [(k,k,0,pi), (1,k,0,sqrt(2)), (1,k,1,2001.5), (1,k,0,1e20), (k,k,1.5,3), (k,k,3,1), (k,k,1,3)]:
    r = sum(*c); print(c, r, r.subs(k=0))
for c in [(k,k,1,2500.0), (k,k,0,1e6+0.0), (1,k,0,1e6+0.0), (1,k,1,3000.0), (k^2,k,0,1e6+0.0), (k,k,n,n+2.0), (2^k,k,n,n+2.0), (k,k,n,n+2500.0), (0,k,-oo,0), (1,k,-oo,-oo), (1,k,0,2500.5), (1,k,0.5,2500), (k,k,0,2^62+0.0), (k^2,k,0,1e20), (1,k,-oo,5)]:
    try:
        r = sum(*c); print(c, '->', r)
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:60])
# a float end summed exactly below 2^61 terms; from 2^61 terms on, Maxima's float closed form. One term at an infinity is
# the summand's value there; a float sum of 0 is the exact 0.
for c in [(1,k,0,2.0^61+1024), (k,k,0,2.0^61+1024), (1,k,0,2.0^62-2048), (1,k,1,2.0^62-1024),
          (k,k,-oo,-oo), (1,k,oo,oo), (k,k,oo,oo), (k^2,k,-oo,-oo), (k^3,k,-oo,-oo), (2^k,k,-oo,-oo), (2^k,k,oo,oo), (1/k,k,oo,oo), (x,k,oo,oo), (0,k,oo,oo), (x*k,k,-oo,-oo), (k/x,k,oo,oo), (x+k,k,-oo,-oo),
          (k,k,-2.0,2), (k,k,-2.0,3), (k,k,-1.5,1.5), (k-2,k,1.0,3), (k^2-4,k,-2.0,2), (k^3,k,-2.0,2), (1.0*k,k,-2,2), (k*x,k,-2.0,2), (k-1.5,k,1,2), (k,k,-2.0,2.0)]:
    try:
        r = sum(*c); print(c, '->', r)
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:60])
