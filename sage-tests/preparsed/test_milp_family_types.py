# Generated from ../test_milp_family_types.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_9 = Integer(9); _sage_const_0 = Integer(0)# Sage 10.10, GLPK: check types and bounds on columns made before and after a change.
def state(p, x):
    return (p.is_binary(x), p.is_integer(x), p.is_real(x), p.get_min(x), p.get_max(x))

p = MixedIntegerLinearProgram(solver='GLPK')
b = p.new_variable()
p.set_binary(b)
print('empty to binary', p.number_of_variables(), repr(b), state(p, b['first']))
p.add_constraint(b['first'] == _sage_const_1 /_sage_const_2 )
try:
    print('fractional binary', p.solve())
except Exception as e:
    print('fractional binary', type(e).__name__, str(e))

p = MixedIntegerLinearProgram(solver='GLPK')
b = p.new_variable(nonnegative=True)
old = b['old']
p.set_max(old, _sage_const_5 )
p.set_binary(b)
print('to binary', state(p, old), state(p, b['binary']))
p.set_integer(b)
print('to integer', state(p, old), state(p, b['integer']))
p.set_min(b['integer'], -_sage_const_3 )
p.set_max(b['integer'], _sage_const_9 )
p.set_real(b)
print('to real', state(p, old), state(p, b['integer']), state(p, b['real']))

p = MixedIntegerLinearProgram(solver='GLPK')
b = p.new_variable(binary=True)
p.set_integer(b)
print('initial binary bounds', repr(b), state(p, b['integer']))

p = MixedIntegerLinearProgram(solver='GLPK')
b = p.new_variable(integer=True)
p.set_real(b)
p.set_objective(b[_sage_const_0 ])
p.add_constraint(b[_sage_const_0 ] == _sage_const_1 /_sage_const_2 )
print('fractional real', p.solve(), p.get_values(b[_sage_const_0 ]))

q = MixedIntegerLinearProgram(solver='GLPK')
qv = q.new_variable()[_sage_const_0 ]
try:
    q.set_binary(b)
except KeyError:
    print('foreign family', 'KeyError', state(q, qv), state(p, b[_sage_const_1 ]))