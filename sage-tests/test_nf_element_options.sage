# Sage 10.10. The second argument selects the algorithm, not a base field.
def err(f):
    try: return f()
    except Exception as e: return type(e).__name__
x = polygen(QQ,'x')
K = NumberField(x^3-2,'a')
a = K.gen()
print(a.charpoly('t',K), err(lambda: a.minpoly('t',K)))
print(a.charpoly('t','sage'), a.minpoly('t',algorithm='pari'))
print(a.charpoly('t','matrix'), err(lambda: a.minpoly('t','matrix')))
r = QuadraticField(2).gen()
print(r.charpoly('t',K), r.minpoly('s','matrix'))
print(K('a+1'), K('(a^2-1)/2'), K('a^-1'), err(lambda: K('other')))
print(a == 'a', K(3) == '3', err(lambda: a+'a'))
print(CyclotomicField(8).zeta(-4,all=True))
