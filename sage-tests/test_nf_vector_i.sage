# The built-in I beside a vector or matrix over a number field: the field's own square root of -1 where it has one
def go(label, f):
    try:
        r = f(); print(label, "|", r, "|", r.base_ring())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
x = polygen(QQ)
fields = [QuadraticField(-1, 'j'), QuadraticField(-4, 'j'), QuadraticField(-9, 'j'), CyclotomicField(4), CyclotomicField(12), CyclotomicField(20),
          NumberField(x^2 + 2*x + 2, 'c', embedding=CC(-1, -1)), NumberField(x^2 + 2*x + 5, 'c', embedding=CC(-1, 2))]
for K in fields + [NumberField(x^2 + 1, 'c')]:
    v = vector(K, [1, K.gen()]); A = matrix(K, 2, [1, K.gen(), 0, 1])
    go("v*I", lambda: v*I); go("I*v", lambda: I*v); go("v/I", lambda: v/I); go("A*I", lambda: A*I); go("I*A", lambda: I*A); go("A/I", lambda: A/I)
j = QuadraticField(-1, 'j').gen(); Y = polygen(j.parent(), 'Y'); L.<l> = j.parent().extension(Y^2 - 3)
go("relative", lambda: vector([l, 1])*I); go("relative, matrix", lambda: I*matrix(L, 1, [l]))
for K in fields + [NumberField(x^2 + 1, 'c'), QuadraticField(3, 'c')]:
    g = K.gen()
    print(K.degree(), [bool(b) for b in (g == I, I == g, g != I, I != g, -g == I, I == K(1), K(3) == I)], type(g == I).__name__, type(I == g).__name__)
print(CyclotomicField(8).gen()^2 == I, I == CyclotomicField(12).gen()^3, I == -CyclotomicField(12).gen()^3, I == I.parent().gen())
