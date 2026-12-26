# Number fields, their elements and their maps: differences from Sage 10.10

**Numbers of an embedded field beside real and complex numbers**
- An element is rounded once, to the nearest number of the other parent, so the last digit can differ: with $a^2 = 2$, $a > 0$, `RR(a)` is 1.41421356237310 (Sage 1.41421356237309).
- Comparison uses that same rounded value. `a == RR(2).sqrt()` is True and `a < RR(2).sqrt()` is False; in Sage the other way round.
- `w + w^4` with a fifth root of unity `w` is real: `QQbar(w + w^4)` prints 0.618033988749895? without an imaginary rest, and `RR`, `RDF`, `float` and `AA` take it. Sage raises TypeError for some of these.
- A power with exponent 0.5, 0.1 and the like is rounded once from the exact root. A principal square root of a negative number has real part zero.
- Zero to a negative real exponent is a ZeroDivisionError, zero to a nonzero imaginary exponent a ValueError, for the complex doubles too. Sage gives 0.
- A field without a chosen embedding has no numbers beside `RR`, `CC` and the like: refused in words.

**Conversions between fields**
- A rational number lies in every number field: `CyclotomicField(8)(CyclotomicField(5)(3))` is 3 (Sage: TypeError), and `in` agrees.
- In a tower an element goes down again, at every depth, when its upper coordinates are constant: with `L = D.extension(...)`, `D(L(d) + 1)` is `d + 1` and `L(d) in D` is True. Sage does it for some equations only and otherwise raises ValueError, TypeError or NotImplementedError. A coordinate that isn't constant is a ValueError, and `in` is False.
- Residues are never lifted by arithmetic: `a^GF(5)(2)`, `divmod(a, GF(5)(2))` and `K['y'].gen() // GF(5)(2)` are TypeErrors.
- Over an embedded field that doesn't contain it, a symbolic number is a ValueError. With an embedding given as a symbolic expression, or for `x^2 + 1` without one, the kind of error can differ from Sage's, and nothing is guessed.

- A fraction in another variable is never evaluated at the generator of the field: `K(1/(z + 1))` is a TypeError (Sage puts the generator in for `z`).
- `in` is False for an expression with a variable the ring doesn't have (Sage: NotImplementedError).
- `None`, text, lists and tuples are operands of nothing: `K['x,y'](0) == None` is False also over a relative field.

**Relative fields**
- For nonmonic equations and for some steps above a relative field the absolute generator can be another one than Sage's. Its polynomial and both structure maps belong to the generator that is returned.
- The maps of a field into itself come in our own order: the identity first, then by coordinates.
- A map that contradicts the equation of the field is a ValueError, where Sage shows a map that fixes the lower generator.
- `maximal_order()` of a relative field answers whether an element is in it; it has no basis.
