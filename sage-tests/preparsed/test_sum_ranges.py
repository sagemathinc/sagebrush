# Generated from ../test_sum_ranges.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_10 = Integer(10); _sage_const_1p5 = RealNumber('1.5'); _sage_const_3p5 = RealNumber('3.5'); _sage_const_80 = Integer(80); _sage_const_9 = Integer(9); _sage_const_2001 = Integer(2001); _sage_const_2002p0 = RealNumber('2002.0'); _sage_const_3000 = Integer(3000); _sage_const_5000 = Integer(5000); _sage_const_0p5 = RealNumber('0.5'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_0p25 = RealNumber('0.25'); _sage_const_2500 = Integer(2500); _sage_const_10000 = Integer(10000); _sage_const_5p0 = RealNumber('5.0'); _sage_const_5p5 = RealNumber('5.5'); _sage_const_3p0 = RealNumber('3.0'); _sage_const_1e20 = RealNumber('1e20'); _sage_const_10p0 = RealNumber('10.0'); _sage_const_1e3 = RealNumber('1e3'); _sage_const_62 = Integer(62); _sage_const_0p0 = RealNumber('0.0'); _sage_const_70 = Integer(70); _sage_const_2001p5 = RealNumber('2001.5'); _sage_const_2500p0 = RealNumber('2500.0'); _sage_const_1e6 = RealNumber('1e6'); _sage_const_3000p0 = RealNumber('3000.0'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2500p5 = RealNumber('2500.5'); _sage_const_60 = Integer(60); _sage_const_61 = Integer(61); _sage_const_1024 = Integer(1024); _sage_const_2048 = Integer(2048); _sage_const_1p0 = RealNumber('1.0')# sum(f, k, a, b) over Sage's range a, a + 1, ..., up to b: empty when b - a < 0 (numeric or with symbolic ends),
# from a itself for fractional ends, RDF for float ends; a grid of six summands over half-integer ends.
k, n, m = var("k n m")
cases = [(_sage_const_1 ,k,_sage_const_3 ,_sage_const_1 ), (k,k,_sage_const_3 ,_sage_const_1 ), (k,k,_sage_const_3 ,_sage_const_2 ), (k,k,_sage_const_3 ,_sage_const_3 ), (k**_sage_const_2 ,k,_sage_const_5 ,_sage_const_0 ), (_sage_const_2 **k,k,_sage_const_4 ,_sage_const_1 ), (binomial(_sage_const_5 ,k),k,_sage_const_6 ,_sage_const_2 ), (_sage_const_1 ,k,n+_sage_const_3 ,n), (k,k,n+_sage_const_3 ,n), (k,k,n,n-_sage_const_1 ), (k,k,n,n+_sage_const_2 ), (k**_sage_const_2 ,k,n+_sage_const_1 ,n), (_sage_const_2 **k,k,n+_sage_const_2 ,n),
         (k,k,_sage_const_1 /_sage_const_2 ,_sage_const_7 /_sage_const_2 ), (_sage_const_1 ,k,_sage_const_1 /_sage_const_2 ,_sage_const_7 /_sage_const_2 ), (k,k,_sage_const_1 /_sage_const_2 ,_sage_const_3 ), (k**_sage_const_2 ,k,_sage_const_1 /_sage_const_3 ,_sage_const_10 /_sage_const_3 ), (k,k,-_sage_const_1 /_sage_const_2 ,_sage_const_1 /_sage_const_2 ), (k,k,_sage_const_5 /_sage_const_2 ,_sage_const_1 /_sage_const_2 ), (k,k,n+_sage_const_1 /_sage_const_2 ,n+_sage_const_5 /_sage_const_2 ), (k,k,_sage_const_1p5 ,_sage_const_3p5 ), (k,k,_sage_const_0 ,_sage_const_5 /_sage_const_2 ), (_sage_const_2 **k,k,_sage_const_1 /_sage_const_2 ,_sage_const_5 /_sage_const_2 ),
         (_sage_const_1 ,k,_sage_const_1 ,n), (k,k,m,n), (_sage_const_1 ,k,n,m), (_sage_const_1 ,k,_sage_const_3 ,-_sage_const_5 ), (k,k,-_sage_const_3 ,-_sage_const_5 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_0 ), (k,k,_sage_const_1 ,_sage_const_10 **_sage_const_4 )]
for c in cases:
    try:
        print(c, '->', sum(*c))
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:_sage_const_80 ])
fs = [_sage_const_1 , k, k**_sage_const_2 , _sage_const_2 **k, binomial(_sage_const_5 , k), k**_sage_const_3  - k]
ends = [QQ(i) / _sage_const_2  for i in range(-_sage_const_4 , _sage_const_9 )]
out = []
for f in fs:
    row = []
    for a in ends:
        for b in ends:
            if f == binomial(_sage_const_5 , k) and (a not in ZZ or b not in ZZ):
                continue
            row.append(str(sum(f, k, a, b)))
    print(f, ' '.join(row))
for f in fs[:_sage_const_4 ]:
    print(f, [str(sum(f, k, n + i, n + j)) for i in range(-_sage_const_3 , _sage_const_4 ) for j in range(-_sage_const_3 , _sage_const_4 )])
for c in [(k,k,n,n+_sage_const_5 /_sage_const_2 ), (k**_sage_const_2 ,k,n,n+_sage_const_1 /_sage_const_2 ), (_sage_const_1 ,k,n,n+_sage_const_3 /_sage_const_2 ), (_sage_const_2 **k,k,n,n+_sage_const_3 /_sage_const_2 ), (k,k,n+_sage_const_1 /_sage_const_3 ,n+_sage_const_2 ), (k,k,n,n-_sage_const_1 /_sage_const_2 )]:
    print(c, '->', sum(*c))
for c in [(k,k,_sage_const_1 /_sage_const_2 ,_sage_const_2001 ), (k,k,_sage_const_1p5 ,_sage_const_2002p0 ), (k**_sage_const_2 ,k,_sage_const_1 /_sage_const_3 ,_sage_const_3000 ), (_sage_const_1 ,k,_sage_const_1 /_sage_const_2 ,_sage_const_5000 ), (k,k,_sage_const_0p5 ,_sage_const_2p5 ), (k,k,_sage_const_1p5 ,_sage_const_3p5 ), (k,k,_sage_const_2p5 ,_sage_const_10 **_sage_const_4 +_sage_const_0p25 ), (_sage_const_2 **k,k,_sage_const_1 /_sage_const_2 ,_sage_const_2500 ), (k,k,-_sage_const_1 /_sage_const_2 ,-_sage_const_3000 ), (k,k,n,n+_sage_const_2500 /_sage_const_3 )]:
    r = sum(*c); print(c, '->', r, r.subs(k=_sage_const_0 ))
for c in [(k,k,_sage_const_1 ,_sage_const_3 ), (k,k,_sage_const_1 ,_sage_const_10000 ), (_sage_const_1 ,k,_sage_const_1 ,_sage_const_5 ), (k,k,_sage_const_1 /_sage_const_2 ,_sage_const_7 /_sage_const_2 ), (k**_sage_const_2 ,k,n,n+_sage_const_2 ), (_sage_const_2 **k,k,_sage_const_0 ,_sage_const_3 ), (sqrt(k),k,_sage_const_1 ,_sage_const_3 ), (k,k,_sage_const_3 ,_sage_const_1 )]:
    r = sum(*c); print(c, r, r.subs(k=_sage_const_0 ))
for c in [(k,k,_sage_const_0 ,-oo), (_sage_const_1 ,k,_sage_const_0 ,-oo), (k**_sage_const_2 ,k,_sage_const_5 ,-oo), (k,k,_sage_const_3 ,_sage_const_5p0 ), (k,k,_sage_const_3 ,_sage_const_5p5 ), (k,k,_sage_const_1p5 ,_sage_const_3 ), (k,k,_sage_const_1p5 ,_sage_const_3p0 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_1e20 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_10p0 ), (_sage_const_1 ,k,_sage_const_0p5 ,_sage_const_10 ), (_sage_const_1 ,k,_sage_const_1 ,_sage_const_1e3 ), (k,k,_sage_const_1 /_sage_const_2 ,_sage_const_3000 ), (k,k,_sage_const_0 ,_sage_const_2 **_sage_const_62 +_sage_const_0p0 ), (_sage_const_2 **k,k,_sage_const_0 ,_sage_const_3p0 ), (k,k,_sage_const_1 ,-oo)]:
    try:
        r = sum(*c); print(c, '->', r, r.subs(k=_sage_const_0 ))
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:_sage_const_70 ])
for c in [(k,k,_sage_const_0 ,pi), (_sage_const_1 ,k,_sage_const_0 ,sqrt(_sage_const_2 )), (_sage_const_1 ,k,_sage_const_1 ,_sage_const_2001p5 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_1e20 ), (k,k,_sage_const_1p5 ,_sage_const_3 ), (k,k,_sage_const_3 ,_sage_const_1 ), (k,k,_sage_const_1 ,_sage_const_3 )]:
    r = sum(*c); print(c, r, r.subs(k=_sage_const_0 ))
for c in [(k,k,_sage_const_1 ,_sage_const_2500p0 ), (k,k,_sage_const_0 ,_sage_const_1e6 +_sage_const_0p0 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_1e6 +_sage_const_0p0 ), (_sage_const_1 ,k,_sage_const_1 ,_sage_const_3000p0 ), (k**_sage_const_2 ,k,_sage_const_0 ,_sage_const_1e6 +_sage_const_0p0 ), (k,k,n,n+_sage_const_2p0 ), (_sage_const_2 **k,k,n,n+_sage_const_2p0 ), (k,k,n,n+_sage_const_2500p0 ), (_sage_const_0 ,k,-oo,_sage_const_0 ), (_sage_const_1 ,k,-oo,-oo), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_2500p5 ), (_sage_const_1 ,k,_sage_const_0p5 ,_sage_const_2500 ), (k,k,_sage_const_0 ,_sage_const_2 **_sage_const_62 +_sage_const_0p0 ), (k**_sage_const_2 ,k,_sage_const_0 ,_sage_const_1e20 ), (_sage_const_1 ,k,-oo,_sage_const_5 )]:
    try:
        r = sum(*c); print(c, '->', r)
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:_sage_const_60 ])
# a float end summed exactly below 2^61 terms; from 2^61 terms on, Maxima's float closed form. One term at an infinity is
# the summand's value there; a float sum of 0 is the exact 0.
for c in [(_sage_const_1 ,k,_sage_const_0 ,_sage_const_2p0 **_sage_const_61 +_sage_const_1024 ), (k,k,_sage_const_0 ,_sage_const_2p0 **_sage_const_61 +_sage_const_1024 ), (_sage_const_1 ,k,_sage_const_0 ,_sage_const_2p0 **_sage_const_62 -_sage_const_2048 ), (_sage_const_1 ,k,_sage_const_1 ,_sage_const_2p0 **_sage_const_62 -_sage_const_1024 ),
          (k,k,-oo,-oo), (_sage_const_1 ,k,oo,oo), (k,k,oo,oo), (k**_sage_const_2 ,k,-oo,-oo), (k**_sage_const_3 ,k,-oo,-oo), (_sage_const_2 **k,k,-oo,-oo), (_sage_const_2 **k,k,oo,oo), (_sage_const_1 /k,k,oo,oo), (x,k,oo,oo), (_sage_const_0 ,k,oo,oo), (x*k,k,-oo,-oo), (k/x,k,oo,oo), (x+k,k,-oo,-oo),
          (k,k,-_sage_const_2p0 ,_sage_const_2 ), (k,k,-_sage_const_2p0 ,_sage_const_3 ), (k,k,-_sage_const_1p5 ,_sage_const_1p5 ), (k-_sage_const_2 ,k,_sage_const_1p0 ,_sage_const_3 ), (k**_sage_const_2 -_sage_const_4 ,k,-_sage_const_2p0 ,_sage_const_2 ), (k**_sage_const_3 ,k,-_sage_const_2p0 ,_sage_const_2 ), (_sage_const_1p0 *k,k,-_sage_const_2 ,_sage_const_2 ), (k*x,k,-_sage_const_2p0 ,_sage_const_2 ), (k-_sage_const_1p5 ,k,_sage_const_1 ,_sage_const_2 ), (k,k,-_sage_const_2p0 ,_sage_const_2p0 )]:
    try:
        r = sum(*c); print(c, '->', r)
    except Exception as e:
        print(c, '->', type(e).__name__, str(e)[:_sage_const_60 ])