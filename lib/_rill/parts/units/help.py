"""What ?set_units prints once library(units) is attached: our own words, no text of R or of the package.

A topic is `== names of the topic`, the ways to call it, a blank line, what it does, a blank line, and examples, each after
"> ".  test/units/r_help.py runs the examples.
"""

TEXTS = """
== units-package
library(units): numbers with units of measurement

A number, a vector or a matrix carries its units, 9.81 [m/s^2]. Values in
units that go together are converted when they are added, compared or
combined, to the units of the first; products and quotients get units of their
own; what can't be, such as metres and seconds added, is an error that names
both. Units are read under the names and symbols of UDUNITS-2, with SI
prefixes: km, kilometer, mmHg, degree_Celsius.

  set_units(x, m/s)       gives a number units, or converts it to them
  units(x), units(x) <-   the units; to give, change or remove (NULL) them
  drop_units(x)           the numbers alone
  as_units("kg m-3")      a unit from text
  install_unit("euro")    a unit of your own; remove_unit("euro")
  units_options()         how units are printed and simplified
  valid_udunits()         a table of all the units

Not here: decibels and other logarithmic units, and vectors whose elements
have different units (mixed_units).

> speed <- set_units(90, km/h)
> set_units(speed, m/s)
> speed * set_units(20, min)
> data.frame(run = 1:2, time = set_units(c(12.1, 11.8), s))

== set_units units<-
set_units(x, value, ..., mode = units_options("set_units_mode"))
units(x) <- value

Gives the numbers x units, or converts x, if it has some, to them. set_units()
reads the units as they are written, m/s^2; with mode = "standard" value is
evaluated: a string, make_units(m/s) or units(y). In the short form, "m s-2",
a number after a symbol is its power. Without value, or with 1, x is a pure
number, [1]; NULL takes the units away. Reserved words of R go between
backquotes.

Temperatures are points on a scale: 20 degC is 293.15 K. In a product, degC/m,
a degree is a difference. A difference of two temperatures isn't converted
between scales with different zeros, since it would be read as a temperature,
and neither is what comes out of a product, a quotient, a power or a root, nor
-x: calculate in the unit you want. If such a value is a temperature, say so:
set_units(drop_units(x), K). A number without units times a temperature is one,
and so is a temperature with degrees added to it.

> set_units(1:3, m/s^2)
> set_units(set_units(5, `in`), cm)
> set_units(set_units(20, degC), degF)
> u <- "km/h"
> set_units(set_units(10, m/s), u, mode = "standard")
> x <- 1:3
> units(x) <- "kg m-3"
> x

== units
units(x)

The units of x, to be given to other numbers; units compare with == to each
other and to a string. For a time difference, units() is R's own: "days".

> x <- set_units(3, km/h)
> units(x)
> set_units(1:2, units(x), mode = "standard")
> units(x) == "km/h"

== as_units make_units
as_units(x, value, ...)
make_units(bare_expression, check_is_valid = TRUE)

as_units() makes a value with units of a string, a quoted expression, a time
difference, a Date (days since 1970-01-01) or a number and its units.
make_units(m/s) is 1 [m/s]. With check_is_valid = FALSE a name that is no unit
stands for itself.

> as_units("W m-2 K-1")
> as_units(5, "km")
> 9.81 * make_units(m/s^2)
> as_units(as.Date("2024-03-01") - as.Date("2024-02-01"))

== drop_units
drop_units(x)

The numbers of x, without units; of a data frame, the frame with every column
so. An error for a value without units.

> drop_units(set_units(c(a = 1, b = 2), kg))

== deparse_unit
deparse_unit(x)

The units of x as text in product form, "kg m-2 s-1", which as_units() reads.

> deparse_unit(set_units(1, kg/m^2/s))

== as_difftime
as_difftime(x)

A time in s, min, h, d or weeks as R's time difference; any other time in
seconds.

> as_difftime(set_units(90, min))

== convert_to_base
convert_to_base(x, simplify = TRUE, keep_fraction = TRUE)

x in SI units: what is above and what is below the line each under the SI's
name, J/kg; with keep_fraction = FALSE the whole of it, Gy. simplify = FALSE
gives base units alone, kg, m, s, A, K, mol, cd, and keeps one that is above
and below the line.

> convert_to_base(set_units(1, kW*h))

== install_unit remove_unit
install_unit(symbol = character(0), def = character(0), name = character(0),
             override = FALSE)
remove_unit(symbol = character(0), name = character(0))

Defines a unit under symbols and names: a new kind without def, a pure number
with "unitless", else by others, "2 week", or a scale, "K @ 273.15". Another
symbol for a unit that has one is for input: the unit prints its own. A name
that is a unit already is refused, unless override = TRUE sets its meaning
aside until remove_unit().

> install_unit("euro")
> price <- set_units(2.5, euro/kg)
> price * set_units(800, g)
> install_unit("cent", "0.01 euro")
> set_units(price, cent/kg)

== units_options
units_options(..., sep, group, negative_power, parse, set_units_mode,
              strict_tokenizer, auto_convert_names_to_symbols, simplify,
              allow_mixed, unitless_symbol, define_bel)

Named arguments set options, and their old values are returned; a name in
quotes gives an option. group: what stands around units, c("[", "]");
negative_power: m*s^-1 for m/s; simplify: units are simplified in arithmetic
(NA), also in set_units() (TRUE) or nowhere (FALSE); unitless_symbol: "1";
sep: the space before the units in a plot's label.

> units_options(group = c("(", ")"))
> set_units(3, m/s)
> units_options("negative_power")

== valid_udunits valid_udunits_prefixes
valid_udunits(quiet = FALSE)
valid_udunits_prefixes(quiet = FALSE)

Data frames of the units and of the prefixes: symbols, names, plurals, the
size in base units and where it is from.

> units <- valid_udunits(quiet = TRUE)
> units[units$symbol == "psi", c("symbol", "name_plural", "def")]

== ud_convert ud_are_convertible
ud_convert(x, from, to)
ud_are_convertible(from, to, ...)

Numbers converted from one unit to another, both given as text, and whether
they can be.

> ud_convert(c(32, 212), "degF", "degC")
> ud_are_convertible("km/h", c("m/s", "m"))

== keep_units
keep_units(FUN, x, ..., unit = units(x))

FUN(x, ...) with the units of x, or unit, put on the result, for a function
that drops them.

> keep_units(sd, set_units(c(1, 2, 4), m))

== make_unit_label
make_unit_label(lab, u, sep = units_options("sep"),
                group = units_options("group"), parse = units_options("parse"))

The label that plot() gives an axis, as text: "speed [m/s]". The expression
for a formula in the label, parse = TRUE, isn't implemented.

> make_unit_label("speed", set_units(1, m/s), parse = FALSE)

== unitless
unitless

The units of a pure number, printed [1].

> set_units(3, unitless, mode = "standard")

== mixed_units load_units_xml
mixed_units(x, values, ...)
load_units_xml(path)

Not implemented: each stops with a message. Keep values of different units in
a list or in columns of their own; define units with install_unit().
"""


def topic(name):
    """The help of a topic, or None."""
    for text in TEXTS.split("\n== ")[1:]:
        names, _, rest = text.partition("\n")
        if name in names.split():
            return "%s {units}\n\n%s" % (names.split()[0], rest.rstrip("\n") + "\n")
    return None
