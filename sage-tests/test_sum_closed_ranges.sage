# The range of a symbolic sum: a, a + 1, ... up to b (lib/_sage_sumrange.py). The answers are Sage 10.10's;
# where Sagebrush differs on purpose, the rows are in test/sage-sum-range.test.ts.
var('k n m x'); g = function('g')
def show(*c):
    try:
        r = sum(*c); print(c, '->', r)
    except Exception as e:
        print(c, '-> error')
for c in [(5,k,1,3), (5,k,1,n), (1/2,k,1,3), (2.5,k,1,3), (0,k,1,n), (0,k,1,oo), (n,k,1,m), (k*n,k,1,3), (k,k,1,0), (k,k,5,1), (k,k,-3,3), (k^2,k,-3,-1),
          (1/k,k,5,1), (sin(k),k,5,1), (1/k,k,1,10), (sqrt(k),k,1,4), (g(k),k,3,1), (binomial(5,k),k,-2,7), (floor(k/2),k,1,5), (abs(k),k,-3,3), (k*1.5,k,1,3), (1/k*1.0,k,1,3)]: show(*c)
for c in [(k,k,1/2,5/2), (1/k,k,1/2,5/2), (k,k,1,5/2), (k,k,1/2,1/2), (k,k,1,1/2), (k,k,0.5,2.5), (k,k,1,2.5), (1/k,k,1,2.5), (k,k,1.0,3), (k,k,1,3.0), (k,k,1/3,10/3), (k,k,-1/2,5),
          (k,k,1,sqrt(2)), (k,k,1,pi), (1/k,k,1,pi), (k,k,sqrt(2),sqrt(2)+2), (k,k,pi,2*pi), (k,k,I,3+I), (2^k,k,1/2,5/2), (k,k,1,sin(1)^2+cos(1)^2), (k,k,1,I), (0.5*k,k,-2,2)]: show(*c)
for c in [(k,k,n,n), (k,k,n,n-5), (k,k,n,n+3), (k^2,k,n,n), (k^2,k,n,n+2), (2^k,k,n,n+1/2), (2^k,k,n,n-4), (k,k,n+1/2,n+5/2), (k,k,n,n+3/2), (1,k,m,n), (k,k,1,n), (k,k,m,n)]: show(*c)
assume(n < 0); show(k,k,1,n); show(2^k,k,1,n); forget()
for c in [(1/k,k,-3,3), (1/k,k,0,0), (1/(k-2),k,1,3), (log(k),k,0,2)]: show(*c)
for c in [(1/k^2,k,1,-oo), (1/k^2,k,oo,1), (1/k^2,k,oo,-oo), (1/k^2,k,1,oo), ((1/3)^k,k,0,oo), (n,k,1,oo), (I,k,1,oo)]: show(*c)
assume(n > 0); show(n,k,1,oo); forget()
for c in [(1,k,1,10^100), (2,k,10^100,1), (2^k,k,1,200)]: show(*c)
fs = [1, k, k^2, 2^k, k^3 - k]; ends = [QQ(i)/2 for i in range(-5, 8)]
for f in fs:
    print(f, ' '.join(str(sum(f, k, a, b)) for a in ends for b in ends))
    print(f, [str(sum(f, k, n + i, n + j)) for i in range(-2, 3) for j in range(-2, 4)])
