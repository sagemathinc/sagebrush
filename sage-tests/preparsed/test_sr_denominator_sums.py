# Generated from ../test_sr_denominator_sums.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0)# matrix(SR).denominator() of sums that factor() leaves uncombined, such as 1/x - 1.
var('x y')
for s in [_sage_const_1 /x, -_sage_const_1 /x, _sage_const_2 /x, _sage_const_1 /(_sage_const_2 *x), _sage_const_1 /(x+_sage_const_1 ), -_sage_const_1 /(x+_sage_const_1 ), _sage_const_1 /(x*y), _sage_const_1 /(x**_sage_const_2 -_sage_const_1 ), _sage_const_1 /(x-_sage_const_1 ), y/x, _sage_const_1 /x**_sage_const_2 , _sage_const_1 /(x+y), _sage_const_1 /(y+_sage_const_1 ), _sage_const_1 /sin(x)]:
    d = matrix(SR, [[s - _sage_const_1 ]]).denominator()
    print(s - _sage_const_1 , '|', d, '|', bool((d*(s - _sage_const_1 )).expand().simplify_full() == (d*s - d).simplify_full()))
# The same sums inside a power or product.
for e in [_sage_const_1 /(_sage_const_1 /x - _sage_const_1 ), _sage_const_1 /(y/x - _sage_const_1 ), -_sage_const_1 /(_sage_const_1 /x + _sage_const_1 ), y/(_sage_const_1 /x - _sage_const_1 ), _sage_const_1 /(_sage_const_1 /x - _sage_const_1 )**_sage_const_2 , x/(_sage_const_1 /(x + _sage_const_1 ) - _sage_const_1 ), _sage_const_1 /(x*(_sage_const_1 /y - _sage_const_1 )), _sage_const_1 /(_sage_const_1 /x - _sage_const_1 ) + _sage_const_1 , _sage_const_1 /(_sage_const_1 /sin(x) - _sage_const_1 )]:
    print(e, '|', matrix(SR, [[e]]).denominator())
print(matrix(SR, [[_sage_const_1 /x - _sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]]).inverse().denominator())