# Generated from ../test_permgroup_small.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_30 = Integer(30); _sage_const_5 = Integer(5); _sage_const_1p5 = RealNumber('1.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_100001 = Integer(100001); _sage_const_20000 = Integer(20000); _sage_const_4 = Integer(4)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S2 = SymmetricGroup(_sage_const_2 ); r = SymmetricGroup(_sage_const_3 )('(1,2,3)')

row('integer exponents', lambda: (r ** ZZ(_sage_const_2 ), r ** (-_sage_const_1 ), r ** _sage_const_0 , r ** int(_sage_const_2 ), r ** True, r ** ZZ(_sage_const_10 )**_sage_const_30 ))
row('a residue as an exponent', lambda: (r ** GF(_sage_const_5 )(_sage_const_2 ), r ** Mod(_sage_const_2 ,_sage_const_3 )))
row('the rational 2 as an exponent', lambda: r ** QQ(_sage_const_2 ))
row('1/2 as an exponent', lambda: r ** QQ(_sage_const_1 /_sage_const_2 ))
row('1.5 as an exponent', lambda: r ** _sage_const_1p5 )
row('2.0 as an exponent', lambda: r ** _sage_const_2p0 )
row('text as an exponent', lambda: r ** '2')
row('a p-adic exponent', lambda: r ** Qp(_sage_const_3 )(_sage_const_2 ))
row('a symbolic exponent', lambda: r ** SR(_sage_const_2 ))
row('a fixed point outside the domain', lambda: PermutationGroup([(_sage_const_3 ,)], domain=[_sage_const_1 ,_sage_const_2 ]).degree())
row('the same in a list of cycles', lambda: list(PermutationGroup([[(_sage_const_1 ,_sage_const_2 ),(_sage_const_3 ,)]], domain=[_sage_const_1 ,_sage_const_2 ]).gens()))
row('a fixed point that is also moved', lambda: list(PermutationGroup([[(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,)]], domain=[_sage_const_1 ,_sage_const_2 ]).gens()))
row('a fixed point as text', lambda: PermutationGroup(['(3)'], domain=[_sage_const_1 ,_sage_const_2 ]))
row('a point moved outside the domain', lambda: PermutationGroup([(_sage_const_1 ,_sage_const_3 )], domain=[_sage_const_1 ,_sage_const_2 ]))
row('a fixed point extends an implied domain', lambda: PermutationGroup([(_sage_const_3 ,)]).degree())
row('100000 points', lambda: PermutationGroup([tuple(range(_sage_const_1 , _sage_const_100001 ))]).degree())
row('20000 generators', lambda: PermutationGroup([(_sage_const_1 , _sage_const_2 , _sage_const_3 )] * _sage_const_20000 , domain=range(_sage_const_1 , _sage_const_4 )).degree())

