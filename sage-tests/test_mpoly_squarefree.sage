import sys
sys.tracebacklimit = 0

try:
    import sage_all
    singular_function = None
except ImportError:
    from sage.libs.singular.function import singular_function

def oracle_decomposition(f):
    # Sage 10.10 has no multivariate method. Use its squarefree factors, then
    # group by multiplicity and normalize by the last-variable-first order.
    # For ZZ, lift to QQ and take the primitive integer layers.
    R = f.parent()
    S = R.change_ring(QQ) if R.base_ring() is ZZ else R
    polys, powers = singular_function("sqrfree")(S(f))
    parts = {}
    for h, m in zip(list(polys)[1:], list(powers)[1:]):
        parts[m] = parts.get(m, S(1)) * h
    unit = R(f).constant_coefficient() if f.is_constant() else f.lc()
    items = []
    for m, h in sorted(parts.items()):
        lead = h.dict()[max(h.dict(), key=lambda e: tuple(e)[::-1])]
        if S.base_ring() is QQ:
            content = gcd(list(h.coefficients()))
            h = h * (1 / content if lead > 0 else -1 / content)
        else:
            h = h * (1 / lead)
        unit /= h.lc()**m
        items.append((R(h), m))
    return R(unit), items

def show_predicate(label, f):
    try:
        print(label, f.is_squarefree())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def show_layers(label, f):
    try:
        if singular_function:
            unit, items = oracle_decomposition(f)
            # Frobenius avoids large intermediate binomial expansions here.
            R = f.parent()
            p = R.characteristic()
            value = R(unit)
            for h, m in items:
                while p and m % p == 0:
                    h = R({tuple(p*k for k in e): c for e,c in h.dict().items()})
                    m //= p
                value *= h**m
        else:
            result = f.squarefree_decomposition()
            unit, items, value = result.unit(), list(result), result.value()
        print(label, unit, items, value == f, unit.parent() is f.parent())
    except Exception as e:
        print(label, type(e).__name__, str(e))

for base, label in [(ZZ, "ZZ"), (QQ, "QQ")]:
    R = PolynomialRing(base, ("x", "y", "z"), order="lex")
    x, y, z = R.gens()
    show_predicate(label + " zero", R(0))
    show_predicate(label + " unit", R(-1))
    show_predicate(label + " constant 12", R(12))
    show_predicate(label + " constant 6", R(6))
    show_predicate(label + " content 4", 4*(2*x + y + 1))
    show_predicate(label + " content 6", 6*(2*x + y + 1))
    show_predicate(label + " separate variables", (x + 1)*(y + z)**2)
    show_predicate(label + " coprime partials", (x + 1)*(y + z))
    show_layers(label + " zero", R(0))
    show_layers(label + " constant", R(-12))
    show_layers(label + " primitive normalization", -6*(2*x - y)*(3*x + y + 1)**2*(y + z)**3)
    show_layers(label + " group factors", (x*y*(z + 1))**2*(x + y + 1)**4)
    show_layers(label + " monomial layer", 6*x**2*y**2*z**3)
    show_layers(label + " leading term", (2*x - 3*y**2 + 1)**3*(x + y**2 + 1)**2)
    if base is QQ:
        show_predicate("QQ nonintegral constant", R(2)/3)
        show_predicate("QQ fractional content", (2*x + y)/4)
        show_layers("QQ fractional unit", (-5/7)*(2*x - y + 1)**2*(z + 1))

for p in [2, 3, 7, 65537]:
    label = "GF(%s)" % p
    R = PolynomialRing(GF(p), ("x", "y", "z"))
    x, y, z = R.gens()
    show_predicate(label + " zero", R(0))
    show_predicate(label + " constant", R(p - 1))
    show_predicate(label + " first partial vanishes", x**p + y + 1)
    show_predicate(label + " repeated with vanishing partial", (y + z)**2)
    show_predicate(label + " all partials vanish", x**p + y**p)
    show_layers(label + " zero", R(0))
    show_layers(label + " constant", R(p - 1))
    power = (x + y)**p if p < 10 else x**p + y**p
    show_layers(label + " Frobenius", power)
    show_layers(label + " sparse Frobenius", x**p*y**(2*p) + 1)
    show_layers(label + " mixed derivatives", (x**p + y**p)*(y + z + 1))
    if p < 10:
        show_layers(label + " nested Frobenius", (x**(p*p) + y**(p*p))*(z + 1)**(p + 1))
    if p == 7:
        show_layers(label + " coefficient normalization", 3*(3*x + 2*y + 1)**2*(z + 1)**3)
        show_layers(label + " Frobenius coefficients", 3*x**p + 6*y**p)

R = PolynomialRing(QQ, ("x", "y"))
x, y = R.gens()
f = (x + y + 1)**2 * (x - y + 1)
if singular_function:
    show_predicate("predicate without polynomial factoring", f)
else:
    def forbid_factor(*args, **kwds):
        raise AssertionError("called polynomial factor()")

    cls = type(f)
    factor = cls.factor
    try:
        cls.factor = forbid_factor
        show_predicate("predicate without polynomial factoring", f)
    finally:
        cls.factor = factor

# A local term order, and variables that do not occur
R = PolynomialRing(GF(3), 9, "x", order="neglex")
x0, x1 = R.gen(0), R.gen(1)
show_predicate("GF(3) neglex", (x0 + x1 + 1)**2)
show_layers("GF(3) neglex", (x0 + x1 + 1)**2)
R = PolynomialRing(GF(65521), ("x", "y", "z", "w"))
x, y, z, w = R.gens()
show_layers("GF(65521) unused variable", (x**65521 + y**65521)*(y + z + 1))
show_predicate("GF(65521) unused variable", (x**65521 + y**65521)*(y + z + 1))
