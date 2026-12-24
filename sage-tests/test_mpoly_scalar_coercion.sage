# A polynomial and a number meet by coercion, never by the conversion R(c):
# x + 1/2 over GF(7) was x - 3, and R(4) == 1/2 was True.
import operator
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, v.parent()) if hasattr(v, 'parent') and v is not True and v is not False else str(v)
    except Exception as e:
        return type(e).__name__
K = QuadraticField(2, 's')
bases = [ZZ, QQ, GF(7), GF(49, 'a'), GF(5), Zmod(14), Zmod(6), K]
numbers = [3, 0, 14, QQ(3), 1/2, 1/7, GF(7)(3), GF(7)(0), GF(49, 'a').gen(), GF(49, 'a')(3), GF(5)(3), Zmod(6)(5), Zmod(14)(3), Zmod(49)(10),
           GF(343, 'b').gen(), K.gen(), K(3), QuadraticField(-1, 'i').gen(), QQbar(2).sqrt(), AA(2)]
def zero_divisor(B, c):
    # (over QQ Sage answers (x^2 + 3)*c and (x^2 + 3)/c for c in GF(p), over GF(p), and refuses c/(x^2 + 3) and (x^2 + 3) + c)
    return B in (QQ, K) and c.parent().characteristic()
for B in bases:
    R = B['x', 'y']; x, y = R.gens(); f = x^2 + 10*y - 3
    for c in numbers:
        if B is K and c.parent() in (QQbar, AA):
            continue
        print(B, "&", c, c.parent())
        for op in [operator.add, operator.sub, operator.eq, operator.ne]:
            print("   ", op.__name__, show(lambda: op(f, c)), ";", show(lambda: op(c, f)), ";", show(lambda: op(R(3), c)))
        if not zero_divisor(B, c):
            print("    mul", show(lambda: f*c), ";", show(lambda: c*f))
            if B.is_field() and c.parent().is_field():
                print("    div", show(lambda: f/c), ";", show(lambda: c/f), ";", show(lambda: f//c), ";", show(lambda: f % c))
        print("    in", c in R, *([show(lambda: R.coerce(c))] if B is not K else []))

# every method that takes a number
for B in bases[1:4]:
    R = B['x', 'y']; x, y = R.gens(); f = x^2 + 10*y - 3
    for c in numbers[:12]:
        print(B, c, c.parent(), show(lambda: f.quo_rem(c)), show(lambda: f.gcd(c)), show(lambda: f.resultant(c)), show(lambda: f.divides(c)), show(lambda: c*x < f))

# the messages
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
R.<x,y> = GF(7)[]; S = QQ['x', 'y']
message(lambda: x + 1/2)
message(lambda: 1/2 - x)
message(lambda: x*GF(5)(2))
message(lambda: x // (1/2))
message(lambda: x % S.gen())
message(lambda: S.gen() + x)
message(lambda: x.gcd(1/2))
message(lambda: S.gen().quo_rem(GF(7)(2)))
message(lambda: x / S.gen())
message(lambda: R(1/7))
message(lambda: x / 7)
message(lambda: x / GF(7)(0))
message(lambda: Zmod(6)['x', 'y'].gen() / 3)
message(lambda: 5 / Zmod(6)['x', 'y'](2))

# polynomials with a constant term are in the ring they equal an element of
for B in bases:
    R = B['x', 'y']
    print(B, [1/2 in R, 3 in R, GF(7)(3) in R, Zmod(6)(5) in R, QQ['x'].gen() in R, GF(7)['x', 'y'].gen() + 3 in R, ZZ['x', 'y'].gen() in R, ZZ['z'].gen() in R])

# vectors over QQ, reduced as Sage reduces them (and no list is read as a number)
R.<x,y> = GF(7)[]; v = vector(QQ, [1, 2/3])
print(x*v, v*x, v/x, v/R(3))
message(lambda: x*vector(QQ, [1/7, 1]))
print([show(lambda: B['x', 'y'].gen() / vector(QQ, [1, 2])) for B in bases])
