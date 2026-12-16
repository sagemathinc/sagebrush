# Generated from ../test_cc_merge_followup.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_1 = Integer(1); _sage_const_30 = Integer(30); _sage_const_5 = Integer(5); _sage_const_100 = Integer(100); _sage_const_8 = Integer(8); _sage_const_53 = Integer(53); _sage_const_0 = Integer(0); _sage_const_2p5 = RealNumber('2.5')# CC and ComplexField(p) after #2249's merge with master's B77 work (#3124):
# a power to an exponent of another field takes log z in CC first; a
# symbolic constant log base is its value; an RR base past the doubles is
# not its float; a number past the doubles meets CC in CC's 53-bit field;
# a string is no exponent.
def show(label, f):
    try:
        v = f()
        print(label, v, v.parent())
    except Exception as e:
        print(label, "ERR", type(e).__name__)
show("1 pow C7", lambda: CC(_sage_const_2 /_sage_const_3 , -_sage_const_7 /_sage_const_6 )**ComplexField(_sage_const_7 )(_sage_const_1 , _sage_const_2 ))
show("1 pow C30", lambda: CC(_sage_const_2 /_sage_const_3 , -_sage_const_7 /_sage_const_6 )**ComplexField(_sage_const_30 )(_sage_const_1 , _sage_const_2 ))
show("1 pow R7", lambda: CC(_sage_const_2 /_sage_const_3 , -_sage_const_7 /_sage_const_6 )**RealField(_sage_const_7 )(_sage_const_5 /_sage_const_3 ))
show("1 pow C100", lambda: CC(_sage_const_2 /_sage_const_3 , -_sage_const_7 /_sage_const_6 )**ComplexField(_sage_const_100 )(_sage_const_1 , _sage_const_2 ))
show("2 log SR base", lambda: RealField(_sage_const_7 )(-_sage_const_2 ).log(SR(_sage_const_2 )))
show("2 log SR base fn", lambda: log(RealField(_sage_const_7 )(-_sage_const_2 ), SR(_sage_const_2 )))
show("2 log SR base 30", lambda: RealField(_sage_const_30 )(-_sage_const_3 ).log(SR(_sage_const_5 )))
show("3 log big base", lambda: RR(-_sage_const_8 ).log(RR("1e400")))
show("3 log tiny base", lambda: RR(-_sage_const_8 ).log(RR("1e-400")))
show("4 mul", lambda: ComplexField(_sage_const_100 )("1e400") * CC("1e-200"))
show("4 div", lambda: ComplexField(_sage_const_100 )("1e400") / CC("1e200"))
show("4 rmul", lambda: CC("1e-200") * ComplexField(_sage_const_100 )("1e400"))
show("4 RR mul", lambda: ComplexField(_sage_const_100 )("1e400") * RR("1e-300"))
show("5 str pow", lambda: CC(_sage_const_2 )**"2")
show("5 str pow 2", lambda: CC(_sage_const_2 , _sage_const_1 )**"1/2")
show("2 log pi base", lambda: RealField(_sage_const_7 )(-_sage_const_2 ).log(pi))
show("2 log half base", lambda: RealField(_sage_const_100 )(-_sage_const_2 ).log(SR(_sage_const_1 /_sage_const_2 )))
show("2 log SR3 base 53 fn", lambda: log(RealField(_sage_const_53 )(-_sage_const_2 ), SR(_sage_const_3 )))
show("2 log SR3 base 100 fn", lambda: log(RealField(_sage_const_100 )(-_sage_const_2 ), SR(_sage_const_3 )))
show("3 log RF100 base", lambda: RR(-_sage_const_8 ).log(RealField(_sage_const_100 )("1e400")))
show("3 log RF30 base", lambda: RR(-_sage_const_8 ).log(RealField(_sage_const_30 )(_sage_const_3 )))
show("2 log SR0 base", lambda: RealField(_sage_const_7 )(-_sage_const_2 ).log(SR(_sage_const_0 )))
show("2 log SR0 base fn", lambda: log(RealField(_sage_const_7 )(-_sage_const_2 ), SR(_sage_const_0 )))
show("2 log SR(RR(2)) base", lambda: RealField(_sage_const_7 )(-_sage_const_2 ).log(SR(RR(_sage_const_2 ))))
show("2 log SR(RR(2)) base fn", lambda: log(RealField(_sage_const_7 )(-_sage_const_2 ), SR(RR(_sage_const_2 ))))
show("2 log SR(RR(2.5)) base 100", lambda: RealField(_sage_const_100 )(-_sage_const_2 ).log(SR(RR(_sage_const_2p5 ))))
show("2 log SR(CC(2, 0)) base", lambda: RealField(_sage_const_30 )(-_sage_const_2 ).log(SR(CC(_sage_const_2 , _sage_const_0 ))))
show("2 log SR(-2) base", lambda: RealField(_sage_const_7 )(-_sage_const_2 ).log(SR(-_sage_const_2 )))
show("2 log SR(1/2) base 53 fn", lambda: log(RealField(_sage_const_53 )(-_sage_const_2 ), SR(_sage_const_1 /_sage_const_2 )))