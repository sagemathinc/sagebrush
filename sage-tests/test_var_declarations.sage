# Sage 10.10. Failed declarations and indexed families leave bare i alone.
import sys
sys.tracebacklimit = int(0)
for f in [lambda: SR.var(['i'], 2), lambda: SR.var('i', None, 0),
          lambda: var('for', n=2), lambda: var('a b,c')]:
    try:
        print(f())
    except ValueError as e:
        print(type(e).__name__, str(e))
print(SR('2*i'))
print(SR.var('i', 'J', 2), 'i0' in globals())
print(latex(SR('i0 + i1')), SR('2i'))

# SR.var registers both names for parsing without injecting either.
print(SR.var('spare, i'), 'spare' in globals())
print(SR('2*i'), SR('2i').variables())
reset('i')
print(SR('2*i'), SR('2i').variables())
