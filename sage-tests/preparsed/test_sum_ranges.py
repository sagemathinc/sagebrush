# Generated from ../test_sum_ranges.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_10 = Integer(10); _sage_const_1p5 = RealNumber('1.5'); _sage_const_3p5 = RealNumber('3.5'); _sage_const_80 = Integer(80); _sage_const_9 = Integer(9)# sum(f, k, a, b) over Sage's range a, a + 1, ..., up to b: empty when b - a < 0 (numeric or with symbolic ends),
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