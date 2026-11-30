# Generated from ../test_b101.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_9 = Integer(9); _sage_const_2187 = Integer(2187); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_512 = Integer(512); _sage_const_4 = Integer(4); _sage_const_20 = Integer(20); _sage_const_12 = Integer(12)# Sage 10.10 reference rows for modular arithmetic and Dirichlet characters.
import sys
sys.tracebacklimit = _sage_const_0

def show(label, case):
    try:
        print(label, case())
    except Exception as error:
        print(label, type(error).__name__ + ":", str(error))

show("1 singular square", lambda: Mod(_sage_const_9 , _sage_const_2187 ).is_square())
show("1 singular roots", lambda: Mod(_sage_const_9 , _sage_const_2187 ).sqrt(all=True))
show("1 odd valuation", lambda: Mod(_sage_const_3 , _sage_const_2187 ).is_square())
show("2 rational argument", lambda: DirichletGroup(_sage_const_3 ).gen()(QQ(_sage_const_1 )/_sage_const_2 ))
show("2 nonunit denominator", lambda: DirichletGroup(_sage_const_3 ).gen()(QQ(_sage_const_1 )/_sage_const_3 ))
show("2 incompatible residue", lambda: DirichletGroup(_sage_const_3 ).gen()(Mod(_sage_const_2 , _sage_const_5 )))
show("3 inverse value", lambda: ~DirichletGroup(_sage_const_3 ).gen()(_sage_const_2 ))
show("3 zero parent", lambda: DirichletGroup(_sage_const_3 ).gen()(_sage_const_0 ).parent())
show("3 one parent", lambda: DirichletGroup(_sage_const_5 ).gen()(_sage_const_1 ).parent())
show("18 dyadic zero", lambda: Mod(_sage_const_0 , _sage_const_2 **_sage_const_512 ).is_square())
show("18 dyadic singular roots", lambda: Mod(_sage_const_4 , _sage_const_2 **_sage_const_20 ).sqrt(all=True))
show("18 dyadic nonsquare", lambda: Mod(_sage_const_12 , _sage_const_2 **_sage_const_20 ).is_square())