# Generated from ../test_assume_implied.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4)# bool() of a relation follows from the assumptions: a bound implies the weaker ones (assume(x > 1) gives x > 0),
# on either side, through a positive multiple and a constant offset; and gradient([]) asks for no derivatives.

x, y = var('x y')

# gradient: only None means all the variables
g = (x**_sage_const_2  + y**_sage_const_3 ).gradient([])
print(g, g.parent(), len(g))
print((x**_sage_const_2  + y**_sage_const_3 ).gradient(()), (x**_sage_const_2  + y**_sage_const_3 ).gradient([y]), (x**_sage_const_2  + y**_sage_const_3 ).gradient(None), (x**_sage_const_2  + y**_sage_const_3 ).gradient())
print(SR(_sage_const_5 ).gradient(), SR(_sage_const_5 ).gradient([]).parent())

def q(tag, assumptions, queries):
    forget()
    for a in assumptions:
        assume(a)
    print(tag, [bool(e) for e in queries])

Q = lambda x: [x > _sage_const_0 , x >= _sage_const_0 , x > _sage_const_1 , x >= _sage_const_1 , x > _sage_const_2 , x < _sage_const_0 , x <= _sage_const_1 , x < _sage_const_1 , x != _sage_const_0 , x == _sage_const_0 , x > -_sage_const_5 , _sage_const_0  < x, _sage_const_1  <= x,
               _sage_const_2 *x > _sage_const_1 , -x < _sage_const_0 , x + _sage_const_1  > _sage_const_2 , x - _sage_const_1  >= _sage_const_0 , _sage_const_3 *x > _sage_const_3 , x/_sage_const_2  > _sage_const_0 , x > pi/_sage_const_4 , x > sqrt(_sage_const_2 ) - _sage_const_1 ]
q("x>1", [x > _sage_const_1 ], Q(x))
q("x>=1", [x >= _sage_const_1 ], Q(x))
q("x>0", [x > _sage_const_0 ], Q(x))
q("x<-1", [x < -_sage_const_1 ], [x < _sage_const_0 , x <= -_sage_const_1 , x < -_sage_const_1 , x < -_sage_const_2 , x > _sage_const_0 , x <= _sage_const_0 , -x > _sage_const_0 , x + _sage_const_1  < _sage_const_0 , x < _sage_const_5 , _sage_const_2 *x < -_sage_const_1 ])
q("x<=0", [x <= _sage_const_0 ], [x < _sage_const_0 , x <= _sage_const_0 , x <= _sage_const_1 , x < _sage_const_1 , -x >= _sage_const_0 ])
q("1<x", [_sage_const_1  < x], [x > _sage_const_0 , x > _sage_const_1 ])
q("0<x<1", [x > _sage_const_0 , x < _sage_const_1 ], [x > _sage_const_0 , x < _sage_const_1 , x < _sage_const_2 , x > -_sage_const_1 , x <= _sage_const_1 , x >= _sage_const_0 , x > _sage_const_1 /_sage_const_2 , _sage_const_1  - x > _sage_const_0 ])
q("2x>1", [_sage_const_2 *x > _sage_const_1 ], [x > _sage_const_0 , x > _sage_const_1 /_sage_const_2 , x >= _sage_const_1 /_sage_const_2 , x > _sage_const_1 ])
q("-x>1", [-x > _sage_const_1 ], [x < _sage_const_0 , x < -_sage_const_1 , x > _sage_const_0 , _sage_const_1  - x > _sage_const_2 ])
q("x>pi", [x > pi], [x > _sage_const_3 , x > _sage_const_4 , x > _sage_const_0 , x > e])
q("x>1 y", [x > _sage_const_1 ], [y > _sage_const_0 , x + y > _sage_const_0 , x*y > _sage_const_0 , x > y])
q("x>y", [x > y], [x > y, x - y > _sage_const_0 , y < x, x >= y, x > y + _sage_const_1 , _sage_const_2 *x > _sage_const_2 *y])
q("x>1 x<3", [x > _sage_const_1 , x < _sage_const_3 ], [x > _sage_const_0 , x < _sage_const_4 , x > _sage_const_2 , x < _sage_const_3 , x <= _sage_const_3 ])
q("x>1 complex", [x > _sage_const_1 ], [I*x > _sage_const_0 ])
forget()
print(bool(x > _sage_const_0 ), bool(x >= _sage_const_1 ), bool(x != _sage_const_0 ), assumptions())
assume(x > _sage_const_1 ); forget(x > _sage_const_1 )
print(bool(x > _sage_const_0 ), assumptions())