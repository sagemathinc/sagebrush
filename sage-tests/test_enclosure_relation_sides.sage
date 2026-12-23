# A comparison of a number with a symbolic enclosure, the number on the left or on the right: its truth value and
# its sides as typed (values from Sage 10.10)
import operator
x = var('x')
ops = [('==', operator.eq), ('!=', operator.ne), ('<', operator.lt), ('<=', operator.le), ('>', operator.gt), ('>=', operator.ge)]
def truth(r):
    try:
        return bool(r)
    except TypeError:
        return 'TypeError'
print(bool(2 == SR(RIF(2))), bool(0 < (x + RIF(1,2)).subs(x=2)), 2 in [SR(RIF(2))], SR(RIF(2)) in [2])
for F in (RIF, RBF, CIF, CBF):
    for e in (SR(F(2)), (x + F(RIF(1, 2))).subs(x=2)):
        for n in (0, 1, 2, 3, 5/2, RR(2), SR(pi)) + ((sqrt(2),) if F is not CBF else ()):
            for name, op in ops:
                print(op(n, e), '|', op(e, n), '|', truth(op(n, e)), truth(op(e, n)))
r = 2 < SR(RIF(3)); print(r.lhs(), r.rhs(), r.operator() is operator.lt)
r = 2 < (x + RIF(3)); print(r.lhs(), r.rhs(), bool(r.subs(x=1)), bool(r.subs(x=-2)))
