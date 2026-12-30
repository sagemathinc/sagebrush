# Units of measurement

*December 29, 2026.* Sage's `units`, MATLAB's `symunit` and R's `units` package
stand on one table and one small core, so that they can never disagree about a
factor.

- **lib/_units/table.py**: the table. 426 units, the 24 SI prefixes, 37 measured
  constants, and the source of each definition.
- **lib/_units/__init__.py**: the core. Products, quotients and rational powers
  of units, whether two are convertible, the exact factor between them, reading
  and writing of unit expressions, temperature scales, a user's own units.
- **lib/_sage_units.py**: Sage's `units` on it: Sage's 295 names, `.convert()`,
  the functions of `sage.symbolic.units` (differences:
  design/sage-deviations/units.md).
- **test/units/**: the common cases, which every front end runs.

## Why one core in Python

Every one of the four languages runs on the same Python runtime: Sage and Python
as they are, MATLAB and R by translation onto lib/_matlab*.py and lib/_rill. A
front end imports `_units` directly. A core in Rust would have to be bound and
called across a boundary for a few products of small fractions, and a second
reader of the table would have to be kept equal to the first. The package is
loaded at the first use of a unit and is in no mode's start; it reads the table
in a few milliseconds.

## The table

    # length: L
    foot | ft | feet | | 12 inch | C2
    dalton | Da u | atomic_mass_unit amu | p | @m_u kg | SI8 CODATA22

A section's heading names a quantity and its dimension, which a test holds
every unit under it to. A row is `name | symbols | other names | p | definition |
source`; `p`: it takes the SI prefixes; `@ 273.15` after a definition is the
scale's zero. A definition is exact. What nobody defines exactly is written with
a **constant** (`@m_u`), a decimal with its standard uncertainty, and stays a
name in the factors: dalton/dalton is exactly 1, and a factor knows whether it
is exact and how uncertain it is. pi stays a name too.

Dimensions are the seven base quantities and, as kinds of their own, angle,
solid angle, information, count, turns and currency (the euro and the
currencies whose rates to it are fixed by law). A front end says which of them
are plain numbers in its language (`equate`).

Two units that share a name in the world have two names here (`mil` is a
length; `calorie_th`, `calorie_it`, `calorie_15` are three
sizes). The electromagnetic CGS units keep the exact factors that SP 811 gives.

## The core

    from _units import Units, UnitError, UnknownUnit, Incompatible, OffsetError
    U = Units()
    U.parse("mi/h").factor(U.parse("km/h"))      # 25146/15625 (1.609344), a Factor
    f.rational, f.exact, f.approx(bits), float(f), f.uncertainty(), f.q, f.n, f.constants, f.powers()
    u.convertible(v); u.dimension; u.dimension_text(); u.base(); u * v; u / v; u ** Fraction(1, 2)
    u == v                                       # the same units: m is not cm, N m is not J
    u.same_size(v)                               # N m and J
    u.text(); u.text("exponents"); u.text(symbols=True)     # kg*m^2/s^2, kg.m2.s-2
    U.express(u, [cm, g, s])                     # in a system of units
    U.define("smoot", "67 inch"); U.define("widget", "base"); U.remove("smoot")
    U.source("foot"); U.note("barrel")           # definition and source; what the name doesn't say; for a help text

A factor is kept as powers of whole numbers, so that nothing large is computed
before somebody asks for it: ft^0.7567 is (381/1250)^(7567/10000), and
`1e999999999 m` is a unit like any other. `float(f)`, products, powers, `==` and
the text never write the number out; `f.q` and `f.rational` do, and refuse only
what is longer than a whole number can be in a browser or Node (2^30 binary
digits, 134 MB). f is
q^(1/n) times its constants; a negative one has q < 0 and is -(-q)^(1/n).
`f.powers()` gives the powers, for a front end that writes them.

`u.items` are `(as written, key, exponent)`; the key names the unit whatever
word was used, which is what simplification (km/m) goes by.

Every text is read back as the same unit, in both styles, with names and with
symbols: where a prefix and a symbol would be read as another one (m°C, Gb), or
a language gives a symbol another meaning, a name is written; a power keeps its
`^` after a sign (`°^2`, since `°2` is 2 degrees); a measured constant in a
number is `@m_u`. In a language without the table's symbols (`plain=False`)
`text(symbols=True)` writes them all the same, and the language can refuse to
read one, but never reads it as something else. A user's name or
symbol that already means something is refused, and so is one that couldn't be
read ("per", "2x"). A unit defined from another one keeps the size it was given,
also when that one is removed or defined anew. Two `Units` may each have a unit
`pace`: `==` compares what they mean, and a product of two different ones is
refused; so is one with a prefix that the first `Units` lacks.

A language makes a `Units` of its own, once:

    Units({"ha_US": "10000 survey_foot^2", "year": "year_365"}, plain=False,
          prefixes=True, prefixable={"m", "g"}, equate={"A": {}, "S": {}})

`names`: the language's name -> a unit of the table, by any of its names, or an
expression in the table's units. `plain=False`: only those names. `prefixes`: True (names with
names, symbols with symbols), "all" (UDUNITS: on every unit, either form with
either), False, or a dict of the language's own. `equate`: `{"A": {}}` makes
radians numbers, `{"S": {"A": 2}}` a steradian a square radian.

**Temperatures.** `u.conversion(v, absolute)` is `(f, s)`: x of u are f*x + s of
v. `absolute=True`: points on a scale; `False`: differences; `None`: refused
with an OffsetError where the two would differ. A scale with a zero of its own
inside a product (degC/m) converts as a difference only, and only when told so.
A new unit that is a multiple of such a scale is refused: `2 degC` leaves its
zero open, `2 K @ 10` says it.

Every refusal is a `UnitError` (a ValueError) that names what it is about; an
`Incompatible` has `.source` and `.target`, an `UnknownUnit` has `.name`.

## What it leaves out

Logarithmic units (dB, dBZ, pH): the core doesn't know them (dB is no tenth of a
byte), and a front end refuses them in words. Currencies
other than at fixed rates. Units whose size the sources disagree on, or that have
none (MATLAB's `mach`), are left out rather than guessed; so is the `hyl`, a name
for two masses, on the kilogram-force and on the gram-force. Where no published
definition of one of Sage's units was found, its size is the one Sage prints, and
its source says so (`SAGE`).

## Tests

test/units/core.py runs in Sagebrush and in CPython (test/units.test.ts):
`cases.txt`, pairs with their exact factor, every unit at least once; `sp811.txt`,
424 factors as NIST prints them; the constants against scipy.constants; random
products, roots and signs against the exponents of the primes; every unit
under each of its names and symbols, with every prefix, to eight powers, in every
format, written and read back (all of it in CPython, a quarter in Sagebrush, which
is slower). `sage.sage` runs the
cases through Sage's `.convert()`, and every unit of Sage there and back; `sage_before_after.sage` holds that no
answer of solve() or assume() changes once the units were used;
engine/py/test_units.py does both in the CPython package. A front end adds a test that runs `cases.txt` through its own conversion, by the names
its language has. Adding a unit: a row with its source, and a line in cases.txt.
