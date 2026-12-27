# What converts into a polynomial ring doesn't thereby take part in its
# arithmetic: None, strings, lists, residues and p-adic numbers.
import operator
def _r(s, f):
    try: v = repr(f())
    except Exception as e: v = type(e).__name__
    print(s + '  =>  ' + v)
K.<a> = NumberField(polygen(QQ)^2 + 5); R = K['s']; s = R.gen(); w = QQ['s'].quotient(QQ['s'].gen()^2 + 1, 'w').gen()
Os = {'None': None, '"1"': '1', 'range': range(2), 'dict': {0: 1}, 'GF(5)(3)': GF(5)(3), 'Zmod(6)(5)': Zmod(6)(5), 'Zp(5)(7)': Zp(5)(7), 'Qp(5)(1/5)': Qp(5)(1/5)}
for n, o in Os.items():
    for g, G in (('s', s), ('1/s', 1/s)):
        for k in ('add', 'sub', 'mul', 'truediv'):
            if g == 's' and k in ('mul', 'truediv') and n in ('GF(5)(3)', 'Zp(5)(7)', 'Qp(5)(1/5)'): continue  # (in the deviations file)
            op = getattr(operator, k); _r(g + ' ' + k + ' ' + n, lambda: op(G, o)); _r(n + ' ' + k + ' ' + g, lambda: op(o, G))
for n in ('None', '"1"', 'range', 'dict'):
    for k in ('add', 'sub', 'mul'): _r('w ' + k + ' ' + n, lambda: getattr(operator, k)(w, Os[n]))
_r('w + RR[s]', lambda: w + RR['s']([1, 2]))
