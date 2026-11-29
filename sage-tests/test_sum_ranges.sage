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
