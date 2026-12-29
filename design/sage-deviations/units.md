# Units of measurement: differences from Sage 10.10

The manual's page (Symbolic Calculus, "Units of measurement") and the sizes of all 295 units; every line with both texts is in `sage-tests/test_measurement_units_deviations.deviations.md`.

- **Sizes.** Measured constants have their CODATA 2022 value, and what a definition fixes is exact: `units.charge.elementary_charge.convert()` is a fraction (Sage: 1.602176462e-19), `units.length.astronomical_unit` is 149597870700 m, `units.pressure.mmhg` and `units.acceleration.gravity` are fractions. The manual shows `unitdocs('amu')` with the value of 2006. design/units.md says where each comes from. The other 251 units have Sage's value.
- **Units Sage can't convert.** `drachma`, `mina`, `obol`, `talent`, `sidereal_day` and `sidereal_second` raise a TypeError in Sage and convert here.
- **The candela.** The base unit of luminous intensity is written `candela`, as in the SI (Sage: `candle`; that name is accepted).
- **Zero degrees.** A number that is 0 times a scale, and a conversion whose result is 0, print `0` as in Sage but keep their scale: `(0*units.temperature.celsius).convert()` is 273.15 kelvin (Sage: 0), also after a copy or a pickle. Any other operation gives a plain 0 (`20*C - 20*C`, `-(0*C)`), which says no scale and is refused where one is needed.
- **Help texts** are ours for every unit: its kind, definition, size in base units and source. The manual shows Sage's own for `meter` and `dyne`.
- **Two names of one measured unit** cancel exactly: `(units.mass.dalton/units.mass.amu).convert()` is 1 (Sage: 1.00000000000000).
- **Compounds of temperature.** `joule/kelvin` converts, also to `calorie/rankine` (Sage: "cannot convert"). A compound of celsius or fahrenheit is refused, as the manual says; so is `celsius^2`, for which Sage prints `(celsius + 273.150000000000)*kelvin`.
- **Variables in a temperature** are converted: `(x*units.temperature.celsius).convert()` (the manual: "not for temperature conversion").
- **Roots.** `sqrt(units.area.acre)` converts to feet (Sage: "Incompatible units").
- **solve** treats a unit as any other variable, so after `x == 3*meter/foot` the answer to `solve(foot*x == 3*meter, x)` names the case `foot == 0 and meter == 0`, as for `a*x == 3*b`. Nothing is assumed about a unit, before or after it was used.
- **A relation** is converted side by side: `(foot == 12*inch).convert(meter)` is a relation of two lengths (Sage: `meter*((381/1250) == (381/1250))`).
- **The order of the two factors** of a converted quantity is ours: a number first; the plain product if neither factor is a product or a sum; else the unit and then the other factor, each in parentheses only where it is itself a product or a sum: `inch*(12*pi)` (Sage: `(12*pi)*inch`), `(foot/second)*x^2`.
- **A number times a converted quantity** keeps its form, and so does the quantity divided by a number: `2*(inch*(12*pi))` is `inch*(24*pi)`. Every other operation, `operands()` too, gives the plain product.
- **A decimal exponent** makes the whole answer a decimal, as a decimal anywhere in an expression does: `(3*meter^0.5).convert()` is `3.00000000000000*meter^0.500000000000000` (Sage: `3*sqrt(meter)`). In such an answer exponents are equal if they differ by less than 1e-14 of the powers they are made of, since `foot^0.1*foot^0.2` is `foot^0.30000000000000004`: it converts to `meter^0.3` (Sage: "Incompatible units"). `foot^0.8333` is not `foot^(5/6)`, and exact exponents are compared exactly.
- **Temperatures.** A conversion between a scale with a zero of its own (celsius, fahrenheit) and kelvin or rankine adds 273.15 or 459.67, a decimal, so its answer is a decimal. Between kelvin and rankine there is only the exact factor 9/5; between celsius and fahrenheit 9/5 and 32 are exact.
- `units.frequency` lacks the entry `"1/second"`, which is no name and raises a ValueError in Sage.

As in Sage, a number of degrees celsius is a point on the scale, also after a subtraction: `(25*C - 20*C).convert()` is 278.15 kelvin. For a difference, convert both to kelvin first.
