# Intervals with an infinite end beside real constants: the comparisons that both ends decide, and refusals of the others.
import operator as o
def t(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
for n, i in [('oo', RIF(oo)), ('inf', RIF('inf')), ('RR', RIF(RR(oo))), ('-oo', RIF(-oo)), ('1..oo', RIF(1, oo)), ('-oo..1', RIF(-oo, 1)), ('4..oo', RIF(4, oo)), ('all', RIF(-oo, oo)), ('nan', RIF(float('nan')))]:
    for m, s in [('pi', pi), ('sqrt2', sqrt(2)), ('-pi', -pi), ('sin1', sin(1)), ('log', log(8)/log(3))]:
        print(n, m, *[t(lambda: bool(f(i, s))) for f in (o.lt, o.le, o.gt, o.ge, o.eq, o.ne)], '|', *[t(lambda: bool(f(s, i))) for f in (o.lt, o.le, o.gt, o.ge, o.eq, o.ne)])
for s in [SR(1), SR(3)]:
    print(*[t(lambda: bool(f(i, s))) for i in (RIF(oo), RIF(-oo), RIF(4, oo), RIF(-oo, 1/2)) for f in (o.lt, o.le, o.gt, o.ge, o.eq, o.ne)])
print(*[t(lambda: bool(f(i, s))) for i, s in ((RIF(oo), SR(-oo)), (RIF(-oo), SR(oo))) for f in (o.lt, o.le, o.gt, o.ge, o.eq, o.ne)])
print(sorted([RIF(oo), pi])[0], sorted([RIF(-oo), pi])[1], bool(RIF(oo) == I), bool(RIF(oo) != pi + I))
