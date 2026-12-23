# Prime ideals above a rational prime

The following are additional comparison rows with `x = polygen(QQ)`.
A principal ideal and a two-generator ideal can be equal. To verify equality,
construct each displayed ideal with `K.ideal(...)` in Sage 10.10, substituting
`K.gen()` for the field generator. For each row the lists A and B satisfy
`sorted(B.index(I) for I in A) == list(range(len(B)))`. Only the sextic
row changes order, with indices 0, 2, 1. The generators and the order among
equal-degree primes are choices. The ramification indices, residue degrees
and norms agree.

| Input | Sage 10.10 (A) | Sagebrush (B) |
| --- | --- | --- |
| `NumberField(x**2-2,'a').primes_above(7)` | `[Fractional ideal (2*a - 1), Fractional ideal (2*a + 1)]` | `[Fractional ideal (7, a + 3), Fractional ideal (7, a + 4)]` |
| `NumberField(x**3-2,'a').primes_above(5)` | `[Fractional ideal (a^2 + 1), Fractional ideal (a^2 - 2*a - 1)]` | `[Fractional ideal (5, a + 2), Fractional ideal (5, a^2 - 2*a - 1)]` |
| `NumberField(x**4+1,'a').primes_above(3)` | `[Fractional ideal (-a^2 - a + 1), Fractional ideal (a^3 - a^2 - a)]` | `[Fractional ideal (3, a^2 + a - 1), Fractional ideal (3, a^2 - a - 1)]` |
| `NumberField(x**5-2,'a').primes_above(3)` | `[Fractional ideal (a + 1), Fractional ideal (a^4 - a^3 + a^2 - a + 1)]` | `[Fractional ideal (3, a + 1), Fractional ideal (3, a^4 - a^3 + a^2 - a + 1)]` |
| `NumberField(x**6-2,'a').primes_above(5)` | `[Fractional ideal (5, a^2 + 2), Fractional ideal (5, a^2 - a + 2), Fractional ideal (5, a^2 + a + 2)]` | `[Fractional ideal (5, a^2 + 2), Fractional ideal (5, a^2 + a + 2), Fractional ideal (5, a^2 - a + 2)]` |
| `NumberField(2*x**2-3,'a').primes_above(5)` | `[Fractional ideal (-2*a - 1), Fractional ideal (-2*a + 1)]` | `[Fractional ideal (5, 2*a + 1), Fractional ideal (5, 2*a - 1)]` |
| `CyclotomicField(5).primes_above(11)` | `[Fractional ideal (zeta5^3 + zeta5 - 1), Fractional ideal (zeta5^3 + zeta5 + 2), Fractional ideal (-zeta5^3 + zeta5^2 + zeta5), Fractional ideal (-zeta5^2 - zeta5 + 1)]` | `[Fractional ideal (11, zeta5 + 2), Fractional ideal (11, zeta5 - 5), Fractional ideal (11, zeta5 - 4), Fractional ideal (11, zeta5 - 3)]` |
