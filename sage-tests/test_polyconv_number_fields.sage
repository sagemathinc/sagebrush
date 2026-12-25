# Expressions converted to polynomials over a number field: a number times one root is one number of the field
# (2*sqrt(-2) in QQ[sqrt(-2)]), a root the field doesn't have is refused, and so are two roots.
def s(n, f):
    try:
        v = f(); print(n, '|', v)
    except Exception as e: print(n, '|', type(e).__name__)
w = SR.var('w'); r = sqrt(-2)
fields = [('sqrt(-2)', QQ[sqrt(-2)]), ('sqrt(-3)', QuadraticField(-3, 'g')), ('sqrt(-6)', QuadraticField(-6, 'g')), ('sqrt(3)', QuadraticField(3, 'b')), ('I', QuadraticField(-1, 'j'))]
rows = [('w + 2*sqrt(-2)', w + 2*r), ('2*sqrt(-2)*w', 2*r*w), ('sqrt(-2)*w/3', r*w/3), ('(w + sqrt(-2))^3', (w + r)^3), ('(w - 3*sqrt(-2))*(w + 3*sqrt(-2))', (w - 3*r)*(w + 3*r)),
        ('(1 + 2*sqrt(-2))*w^2 + sqrt(-2)', (1 + 2*r)*w^2 + r), ('sqrt(-8)*w + 3*sqrt(-2)', sqrt(-8)*w + 3*r), ('w/(1 + sqrt(-2))', w/(1 + r)), ('sqrt(-2)^3*w', r^3*w), ('2*sqrt(-3)*w', 2*sqrt(-3)*w),
        ('(1 + sqrt(-3))*w/2', (1 + sqrt(-3))*w/2), ('w + 5*sqrt(-6)', w + 5*sqrt(-6)), ('4*sqrt(-6)*w - sqrt(-6)', 4*sqrt(-6)*w - sqrt(-6)), ('sqrt(-2)*sqrt(3)*w', r*sqrt(3)*w), ('sqrt(2)*sqrt(3)*w', sqrt(2)*sqrt(3)*w),
        ('2*sqrt(3)*w', 2*sqrt(3)*w), ('5*sqrt(3)*w^2 + sqrt(3)', 5*sqrt(3)*w^2 + sqrt(3)), ('3*sqrt(2)*w', 3*sqrt(2)*w), ('(w + sqrt(2))*(w - sqrt(2))', (w + sqrt(2))*(w - sqrt(2))), ('2*pi*w', 2*pi*w), ('I^2*w', I^2*w)]
for n, K in fields:
    for m, e in rows:
        s(n + ': ' + m, lambda: K['w'](e))
