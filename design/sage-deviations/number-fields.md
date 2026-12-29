# Number fields, their elements and their maps: differences from Sage 10.10

**Numbers of an embedded field beside real and complex numbers**
- An element is rounded once, to the nearest number of the other parent, so the last digit can differ: with $a^2 = 2$, $a > 0$, `RR(a)` is 1.41421356237310 (Sage 1.41421356237309). In mixed arithmetic the element is rounded first and the operation is the other parent's: `a - RR(a)` is 0.
- Comparison uses that same rounded value. `a == RR(2).sqrt()` is True and `a < RR(2).sqrt()` is False; in Sage the other way round.
- `w + w^4` with a fifth root of unity `w` is real: `QQbar(w + w^4)` prints 0.618033988749895? without an imaginary rest, and `RR`, `RDF`, `float` and `AA` take it. Sage raises TypeError for some of these.
- A power with exponent 0.5, 0.1 and the like is rounded once from the exact root. A principal square root of a negative number has real part zero. So is one with a large exponent, whatever its size: `AA(2)^RDF(1000)` is 1.0715086071862673e+301 (Sage 1.0715086071861939e+301), and `QQbar(2)^CDF(1e9)` is `+infinity` (Sage: `+infinity + NaN*I`).
- Zero to a power with negative real part: a `ZeroDivisionError` for `RDF` and Python numbers where the base is real, `+infinity` in `RR`, as in Sage. In a complex field it is `+infinity + NaN*I`, and zero to a nonzero imaginary exponent `NaN + NaN*I`; Sage prints `NaN + NaN*I` over `CC` and 0.0 over `CDF`.
- A field without a chosen embedding has no numbers beside `RR`, `CC` and the like: refused in words.

**Conversions between fields**
- Conversion takes a rational number from any number field into any other: `CyclotomicField(8)(CyclotomicField(5)(3))` is 3 (Sage: TypeError). `in` is narrower: it is True between two cyclotomic fields (Sage: TypeError), and for a relative field `T` when the field below `T` contains the number, as with `CyclotomicField(8)(2) in T` for `T` over `QuadraticField(2)` (Sage: False). Between other unrelated fields it is False, as in Sage: `QuadraticField(7)(2) in T` is False although `T(QuadraticField(7)(2))` is 2.
- In a tower an element goes down again, at every depth, when its upper coordinates are constant: with `L = D.extension(...)`, `D(L(d) + 1)` is `d + 1` and `L(d) in D` is True. Sage does it for some equations only and otherwise raises ValueError, TypeError or NotImplementedError. A coordinate that isn't constant is a ValueError, and `in` is False.
- A fraction of power series beside a number of a relative field is computed over that field; Sage raises TypeError in some of these cases. A matrix with numbers and series as entries has the right entries, but its ring is printed as the Symbolic Ring.
- Residues are never lifted by arithmetic: `a^GF(5)(2)`, `divmod(a, GF(5)(2))`, `divmod(a, vector(GF(7), [2, 0]))` and `K['y'].gen() // GF(5)(2)` are TypeErrors.
- Over an embedded field that doesn't contain it, a symbolic number is a ValueError. With an embedding given as a symbolic expression, or for `x^2 + 1` without one, the kind of error can differ from Sage's, and nothing is guessed.

- A fraction in another variable is never evaluated at the generator of the field: `K(1/(z + 1))` is a TypeError (Sage puts the generator in for `z`). So over relative fields: `T((z^2 + 1)/2)` with `z` in `Frac(K['z'])`. A polynomial in `z` is converted, as in Sage.
- `in` is False for an expression with a variable the ring doesn't have (Sage: NotImplementedError).
- `None`, text, lists and tuples are operands of nothing: `K['x,y'](0) == None` is False also over a relative field.

**Relative fields**
- For nonmonic equations and for some steps above a relative field the absolute generator can be another one than Sage's. Its polynomial and both structure maps belong to the generator that is returned.
- The maps of a field into itself come in our own order: the identity first, then by coordinates.
- A map that contradicts the equation of the field is a ValueError, where Sage shows a map that fixes the lower generator.
- `maximal_order()` of a relative field answers whether an element is in it; it has no basis.

**Chosen places, maps and roots of unity**
- Sagebrush has no lazy fields: `gen_embedding()`, `coerce_embedding()` and `specified_complex_embedding()` go to `AA` or `QQbar`, with the exact number.
- `places(all_complex=True)` rounds the exact root: the roots of `x^2 - 2` print 1.41421356237310 (Sage 1.41421356237309). `CC.zeta(4)` has real part zero (Sage about 6.12e-17).
- Numbers of a cyclotomic field with a chosen place are ordered by real part, then imaginary part, so never both `f > w` and `w > f`, as Sage prints for `f` at $-i$ and `w` at $i$. Without a place there is no order: TypeError (Sage calls `u > 0` and `0 > u` both True).
- Decimals in strings are exact, for elements and for polynomials over the field: `K('1e23')` is $10^{23}$ (Sage: the nearest double), and `K(['0.5', '1'])` is read (Sage: TypeError).
- A real element of a cyclotomic field meets a real interval: with `w = CyclotomicField(8).gen()` and `r = w + w^7`, `RIF(r)` is 1.414213562373095? (Sage: TypeError) and `r*RIF(1)` is a real interval (Sage: a complex one).
- A conversion keeps the number: with `f` at $-i$, `f.parent()(w)` is `-f` (Sage: `f`), and with a fifth root `b` at exponent 2 and a fifteenth root `v` at exponent 7, `b.parent()(v^3)` is `b` (Sage: `b^2`). So the numerical Gauss sum over such a field agrees with the exact one; Sage's doesn't.
- For the equation `x - 1` the map of the generator goes to `QQ`, so that it takes fractions (Sage: `ZZ`).

**Composites and changed generators**
- With both maps asked for, the second map of two towers starts at the field that was given, and its images satisfy both equations (Sage's second map starts at another field, and applying it is a TypeError).
- `x^2 - 2` with an embedding `QQbar(2).sqrt()` or `sqrt(2)`, composed with `QuadraticField(3)`, keeps the exact image of the generator (Sage: None).
- A free symbolic variable is in no absolute number field: `in` is False (Sage: NotImplementedError).
- Towers with an embedding for each generator are fields of their own, as in Sage. An embedded generator needs an equation with rational coefficients (else TypeError); `NumberField(y^2 - 3, 'b', embedding=1.7)` over a number field is refused, and Sage returns the field.
- The maps in a homset of relative fields have our own order. Homsets from towers into `QQbar`, `CC` and `GF(p)` aren't there yet, nor are products, powers and inverses of such maps.

## Powers of algebraic numbers with rounded exponents

- A power past the doubles in `CDF` is `+infinity`: `QQbar(2)^RDF(1e5)`; Sage adds a wrong imaginary part (`+infinity + NaN*I`).
- A real power in `CC` has no imaginary part and right digits: `QQbar(-2)^CC(1e10)`; Sage's are wrong from the eighth digit.
- `QQbar(0)^RR(1/2)` is 0, in Sage `NaN + NaN*I`. `RDF(0)^QQbar(I)` is NaN, in Sage 0.0.
- A base past the doubles keeps its size: `(AA(10)^400)^RDF(-1/2)` is 1e-200 (Sage 0.0), `(AA(10)^-400)^float(-1)` an `OverflowError` (Sage `ZeroDivisionError`).
- `AA(-10)^float(308.3)` fits in a complex number and is given; Sage raises `OverflowError`.
- Last digits: the power of the exact number is rounded once.

## A real place that was given in the complex numbers

For `q` in `QuadraticField(2, embedding=CC(-1.4))` or `CyclotomicField(2)`, and numbers over a real field: `q + RR(1)`, vectors, matrices, power series and polynomials in several variables are computed, as the place is real. Sage refuses most of them. A polynomial in one variable, with `q` and a real field on the two sides, is refused here too, as in Sage: `p(q)`, `+`, `-`, `*`, `/`, `//`, `%`, `gcd`, `resultant` and powers with a modulus.
