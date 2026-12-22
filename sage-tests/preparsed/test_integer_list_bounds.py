# Generated from ../test_integer_list_bounds.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0)# Function and infinite bounds of integer lists, and the truth value of power sums.
def r(n,f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__)
import warnings; warnings.simplefilter('ignore')
r('a',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,ceiling=[oo,_sage_const_1 ]).list())
r('b',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=lambda i:i).list())
r('c',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=lambda i:i).cardinality())
r('d',lambda:IntegerListsLex(_sage_const_5 ,length=_sage_const_3 ,ceiling=lambda i:_sage_const_3 -i).list())
r('f',lambda:IntegerListsLex(_sage_const_4 ,length=_sage_const_3 ,floor=[_sage_const_2 ,_sage_const_2 ,_sage_const_2 ]).cardinality())
r('g',lambda:IntegerListsLex(_sage_const_4 ,length=_sage_const_3 ,floor=[_sage_const_2 ,_sage_const_2 ,_sage_const_2 ]).list())
r('h',lambda:IntegerListsLex(_sage_const_4 ,max_length=_sage_const_3 ,min_part=_sage_const_1 ,ceiling=lambda i:_sage_const_2 ).list())
r('i',lambda:([_sage_const_1 ,_sage_const_2 ] in IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=lambda i:i),[_sage_const_3 ,_sage_const_0 ] in IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=lambda i:i)))
r('j',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=[oo]).list())
r('k',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,ceiling=[-oo]).list())
p=SymmetricFunctions(QQ).powersum(); r('m',lambda:(bool(p.sum_of_terms([])),bool(p.sum_of_terms([(Partition([_sage_const_1 ]),_sage_const_1 )])),bool(p.sum_of_terms([(Partition([]),_sage_const_1 )]))))
f=lambda i:i
def e(n,mk):
    L,M=mk(),mk(); print(n,L==M,L!=M,L==L,L.first()==M.first(),L.rank(L.first()),L.rank(M.first()),len(set(L.list()+M.list())))
e('n',lambda:IntegerVectors(_sage_const_3 ,_sage_const_2 ,floor=f)); e('o',lambda:IntegerVectors(_sage_const_3 ,_sage_const_2 ,floor=lambda i:i))
for c in [[oo,_sage_const_1 ],[_sage_const_1 ,oo],[_sage_const_2 ,_sage_const_1 ],[oo]]: e('p',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,ceiling=c))
e('q',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=f)); e('r',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,floor=[_sage_const_1 ]))
e('s',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,max_part=oo)); e('t',lambda:IntegerListsLex(_sage_const_3 ,length=_sage_const_2 ,max_slope=_sage_const_0 ))