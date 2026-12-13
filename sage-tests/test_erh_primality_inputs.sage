# is_prime and factor take exact integers only (Codex review of the ERH
# primality PR): a symbolic rational or a Decimal is a TypeError as in Sage,
# never truncated to an integer and then proven prime or factored.
from decimal import Decimal
def show(label, f):
    try:
        print(label, "|", repr(f()))
    except Exception as e:
        print(label, "|", type(e).__name__)

show("is_prime SR (2^90-1)/2 proof", lambda: is_prime(SR(QQ(2**90 - 1)/2), proof=True))
show("is_prime SR (2^90-1)/2", lambda: is_prime(SR(QQ(2**90 - 1)/2)))
show("is_prime SR 15/2", lambda: is_prime(SR(QQ(15)/2)))
show("is_prime SR 15/2 proof", lambda: is_prime(SR(QQ(15)/2), proof=True))
show("is_prime SR 7", lambda: is_prime(SR(7)))
show("is_prime Decimal 7", lambda: is_prime(Decimal('7')))
show("is_prime Decimal 7.5", lambda: is_prime(Decimal('7.5')))
show("is_prime Decimal big.5 proof", lambda: is_prime(Decimal('618970019642690137449562111.5'), proof=True))
show("factor Decimal big.5 proof", lambda: factor(Decimal('618970019642690137449562111.5'), proof=True))
show("factor Decimal 12.5", lambda: factor(Decimal('12.5')))
show("factor Decimal 12", lambda: factor(Decimal('12')))
n = 3 * (2**89 - 1) * (2**61 - 1)
F = factor(n, proof=True)
show("factor big proof", lambda: F)
show("factor big proof value", lambda: F.value() == n)
F = factor(QQ(2**89 - 1)/6, proof=True)
show("factor rational proof value", lambda: F.value() == QQ(2**89 - 1)/6)

# Elements of other rings are never converted to their integer
# representative: Sage's answer, or a TypeError refusal, never the
# representative's (the Codex review at f6ea6bf5).
def agree(label, f, sage_value):
    try:
        r = f()
    except TypeError:
        print(label, "| ok")
        return
    print(label, "|", "ok" if r == sage_value else "WRONG %r" % (r,))

Rx = QQ['x']; xx = Rx.gen()
agree("is_prime constant polynomial", lambda: is_prime((xx**2 + 3) % xx), False)
agree("is_prime Zp(5)(2)", lambda: is_prime(Zp(5)(2)), False)
agree("is_prime Zp(5)(10)", lambda: is_prime(Zp(5)(10)), True)
agree("factor Qp(5)(10) proof", lambda: list(factor(Qp(5)(10), proof=True)), [])
show("factor QQ(14)/2", lambda: factor(QQ(14)/2))
show("factor QQ(-12) proof", lambda: factor(QQ(-12), proof=True))
agree("is_prime GF(7)(3)", lambda: is_prime(GF(7)(3)), False)
agree("is_prime Zmod(10)(3)", lambda: is_prime(Zmod(10)(3)), False)
agree("factor RR(12) proof", lambda: list(factor(RR(12), proof=True)), [])
agree("factor RDF(12) proof", lambda: list(factor(RDF(12), proof=True)), [])
agree("factor CDF(12)", lambda: list(factor(CDF(12))), [])
agree("is_prime RDF(7)", lambda: is_prime(RDF(7)), False)
