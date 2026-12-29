# Units of measurement: differences from Sage 10.10

The manual's page (Symbolic Calculus, "Units of measurement") and the sizes of all 295 units; every line with both texts is in `sage-tests/test_measurement_units_deviations.deviations.md`.

- **Sizes.** Measured constants have their CODATA 2022 value, and what a definition fixes is exact: `units.charge.elementary_charge.convert()` is a fraction (Sage: 1.602176462e-19), `units.length.astronomical_unit` is 149597870700 m, `units.pressure.mmhg` and `units.acceleration.gravity` are fractions. The manual shows `unitdocs('amu')` with the value of 2006. design/units.md says where each comes from. The other 251 units have Sage's value.
- **Units Sage can't convert.** `drachma`, `mina`, `obol`, `talent`, `sidereal_day` and `sidereal_second` raise a TypeError in Sage and convert here.
- **The candela.** The base unit of luminous intensity is written `candela`, as in the SI (Sage: `candle`; that name is accepted).
- **Zero degrees.** `0*units.temperature.celsius`, and a conversion whose result is 0, print `0` as in Sage but keep their scale: `(0*units.temperature.celsius).convert()` is 273.15 kelvin (Sage: 0). A plain 0 is refused where a scale is needed.
- **Compounds of temperature.** `joule/kelvin` converts, also to `calorie/rankine` (Sage: "cannot convert"). A compound of celsius or fahrenheit is refused, as the manual says; so is `celsius^2`, for which Sage prints `(celsius + 273.150000000000)*kelvin`.
- **Variables in a temperature** are converted: `(x*units.temperature.celsius).convert()` (the manual: "not for temperature conversion").
- **Roots.** `sqrt(units.area.acre)` converts to feet (Sage: "Incompatible units").
- **solve** takes the units from `units` as nonzero, so `solve(foot*x == 3*meter, x)` has the one solution that Sage gives.
- **A converted quantity** `c*(target)` keeps its parentheses when a number multiplies it. Any other operation, `operands()` too, sees the plain product.
- `units.frequency` lacks the entry `"1/second"`, which is no name and raises a ValueError in Sage.

As in Sage, a number of degrees celsius is a point on the scale, also after a subtraction: `(25*C - 20*C).convert()` is 278.15 kelvin. For a difference, convert both to kelvin first.
