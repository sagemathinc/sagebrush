# Generated from ../test_i_global.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10)# Sage 10.10: i is a session binding, including after a loop or var().
print(i, i is I, i in QQ, i**_sage_const_2 )
print([i**_sage_const_2  for i in range(_sage_const_4 )], i is I)
def square(i):
    return i*i
print(square(_sage_const_5 ), i is I)
for i in range(_sage_const_6 ):
    pass
print(i, I)
print(reset('i'), i is I)
i = CC(i)
print(i == CC.gen(0), i is I)
print(_sage_const_5 /_sage_const_3  + _sage_const_2 /_sage_const_3 *i)
restore('i')
print(i is I)
var('i')
print(i, i**_sage_const_2 , i is I)
reset('i')
print(i is I)

# A named reset uses the original value even when I is shadowed.
i, I, extra = (_sage_const_3 , _sage_const_4 , _sage_const_5 )
reset('i')
print(i, I, extra)
restore('i,I')
print(i is I, extra)
del i
reset('i')
print(i is I)
del Graph
restore('Graph')
print(Graph(_sage_const_3 ).order())
i = 'shadow'
restore(['i', 'extra'])
print(i is I, 'extra' in globals())
i, extra = (_sage_const_9 , _sage_const_10 )
restore()
print(i is I, extra)
for i in range(_sage_const_3 ):
    pass
_private = 'kept'
reset()
print(i is I, 'extra' in globals(), _private)