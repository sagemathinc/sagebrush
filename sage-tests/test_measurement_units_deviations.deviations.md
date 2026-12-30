# test_measurement_units_deviations: deviations from Sage 10.10

Every line of `test_measurement_units_deviations.out` is Sagebrush's; Sage's is here.  The sizes are those of design/units.md, each with
its source in lib/_units/table.py; Sage's are values of 1998 to 2006, or decimals where a definition is exact.

| | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| amu | `(1.66053878200000e-27)*kilogram` | `(1.66053906892000e-27)*kilogram` | the CODATA 2022 value |
| solar_mass | `1.98892000000000e30*kilogram` | `1.98840987069805e30*kilogram` | the IAU's GM of 2015 over CODATA 2022's G |
| slug | `14593903/1000000*kilogram` | `8896443230521/609600000000*kilogram` | 1 lbf s^2/ft, exact |
| elementary_charge | `(1.60217646200000e-19)*ampere*second` | `801088317/5000000000000000000000000000*ampere*second` | exact since the SI of 2019 |
| faraday | `96485.3399000000*ampere*second` | `120606665154137523/1250000000000*ampere*second` | e times N_A, exact since 2019 |
| electron_volt | `(1.60217733000000e-19)*kilogram*meter^2/second^2` | `801088317/5000000000000000000000000000*kilogram*meter^2/second^2` | exact since 2019 |
| rydberg | `(2.17987200000000e-18)*kilogram*meter^2/second^2` | `(2.17987236110299e-18)*kilogram*meter^2/second^2` | R_inf h c, CODATA 2022 |
| elementary_entity | `(1.66053892103219e-24)*mole` | `1/602214076000000000000000*mole` | 1/N_A, exact since 2019 |
| bohr_magneton | `(9.27400915000000e-24)*ampere*meter^2` | `(9.27401006570000e-24)*ampere*meter^2` | CODATA 2022 |
| nuclear_magneton | `(5.05078324000000e-27)*ampere*meter^2` | `(5.05078373930000e-27)*ampere*meter^2` | CODATA 2022 |
| astronomical_unit | `149597870691*meter` | `149597870700*meter` | IAU 2012 Resolution B2, exact |
| parsec | `3.08570000000000e16*meter` | `96939420213600000*meter/pi` | 648000/pi au, exact (IAU 2015 Resolution B2) |
| x_unit | `(1.00210000000000e-13)*meter` | `(1.00209952000000e-13)*meter` | CODATA 2022 (molybdenum) |
| inch_mercury | `3386.38900000000*kilogram/(meter*second^2)` | `3386388640341/1000000000*kilogram/(meter*second^2)` | 13595.1 kg/m^3 times 9.80665 m/s^2, exact by convention |
| millimeter_mercury | `133.322400000000*kilogram/(meter*second^2)` | `26664477483/200000000*kilogram/(meter*second^2)` | the same |
| gravity | `9.80665000000000*meter/second^2` | `196133/20000*meter/second^2` | the same value, exact by definition |
| roentgen | `0.000258000000000000*ampere*second/kilogram` | `129/500000*ampere*second/kilogram` | the same value, exact by definition |
| hefnerkerze | `1019/1128*candle` | `0.903000000000000*candela` | a measured value, 0.903 cd; the lamp was never a fixed fraction of the candela |
| candle | `candle` | `candela` | the candela, as the SI names it |
| sidereal_year | `3.15581497632000e7*second` | `3.15581497635456e7*second` | the IERS value for J2000.0 |
| tropical_year | `3.15569251779840e7*second` | `3.15569252507328e7*second` | the mean tropical year for J2000.0 |
| sidereal_day | `TypeError: unable to convert second to an integer` | `17280000000000000000/200547581870159*second` | 1 mean solar day over 1.002737909350795 |
| sidereal_second | `TypeError: unable to convert second to an integer` | `200000000000000/200547581870159*second` | 1/86400 of it |
| drachma | `TypeError: unable to convert kilogram to an integer` | `0.00429234000000000*kilogram` | has a size; no standard, so a decimal |
| mina | `TypeError: unable to convert kilogram to an integer` | `0.429234000000000*kilogram` | 100 drachma |
| obol | `TypeError: unable to convert kilogram to an integer` | `0.000715390000000000*kilogram` | 1/6 drachma |
| talent | `TypeError: unable to convert kilogram to an integer` | `25.7540400000000*kilogram` | 60 mina |
| 0 C | `0` | `273.150000000000*kelvin` | 0 degrees celsius is a temperature: the product keeps its scale |
| 32 F in C in K | `KeyError: 1` | `273.150000000000*kelvin` | the same for a result that is 0 |
| 0 in F | `KeyError: 1` | `ValueError: cannot convert: 0 doesn't say of which temperature scale it is` | the number 0 says no scale: refused in words |
| J/K | `ValueError: cannot convert` | `kilogram*meter^2/(kelvin*second^2)` | kelvin and rankine have no zero of their own, so a compound of them is an ordinary unit |
| J/K in cal/R | `ValueError: cannot convert` | `12500/94203*(calorie/rankine)` | the same |
| K^2 in m | `kelvin^2` | `ValueError: Incompatible units` | a square is no temperature |
| C^2 | `(celsius + 273.150000000000)*kelvin` | `ValueError: cannot convert` | refused: Sage's answer is neither |
| x C | `ValueError: cannot convert (the manual says so)` | `kelvin*(x + 273.150000000000)` | a variable degrees are converted |
| K in foot | `ValueError: cannot convert` | `ValueError: Incompatible units` | the same refusal as for any two kinds |
| K in 2 R | `KeyError: '2*rankine'` | `9/10*(2*rankine)` | a multiple of a scale is a target too |
| sqrt(acre) | `12573/125*sqrt(2/5)*sqrt(meter^2)` | `12573/125*sqrt(2)*meter/sqrt(5)` | a multiple of the meter |
| sqrt(acre) in foot | `ValueError: Incompatible units` | `foot*(66*sqrt(10))` | the dimension is a length |
| m/ft in 1 | `1250/381*` | `1250/381` | a pure number |
| m/ft in 1, an integer | `AttributeError: 'sage.rings.integer.Integer' object has no attribute 'variables'` | `1250/381` | the same |
| 0 in foot | `0*foot` | `0` | 0 of any unit is 0 |
| a relation | `inch*((5000/127) == 12)` | `5000/127*inch == 12*inch` | a relation, side by side |
| an integer in foot | `AttributeError: 'sage.rings.integer.Integer' object has no attribute 'variables'` | `ValueError: Incompatible units` | 3 is no length |
| a string | `AttributeError: 'str' object has no attribute 'variables'` | `TypeError: the target must be a unit or an expression in units, such as units.length.foot, not 'foot'` | said in words |
| amu in dalton | `1.00000000000000*dalton` | `dalton` | two names of one unit: exactly 1 |
| lumen | `candle*steradian` | `candela*steradian` | candela, see candle |
| 3 (12 cos(1)) inch | `3*inch*(12*cos(1))` | `inch*(36*cos(1))` | a number times a converted quantity keeps its form |
| dalton/amu | `1.00000000000000` | `1` | two names of one unit cancel before a size becomes a decimal |
| dalton/amu - 1 + 1e-20 | `0.000000000000000` | `1/100000000000000000000` | the same |
| dalton^12/amu^12 | `1.00000000000000` | `1` | the same |
| solve | `[x == 3*meter/foot]` | `[x == 3*meter/foot, x == r1 if foot == 0 and meter == 0]` | as Sagebrush's solve answers a*x == 3*b: a unit is a variable like any other, and nothing is assumed about it |
| 0 C in K in C in K | `KeyError: 1` | `273.150000000000*kelvin` | a result that is 0 keeps its scale |
| 0 C, a rational 0 | `0` | `273.150000000000*kelvin` | every number that is 0 |
| k/2 C in F | `KeyError: 1` | `[311/10*fahrenheit, 32*fahrenheit, 329/10*fahrenheit]` | the same |
| 0 K in 2 R | `KeyError: 1` | `0` | the absolute zero |
| 0 K in m | `0*meter` | `ValueError: Incompatible units` | a temperature is no length |
| 0 C, a symbolic 0 | `0` | `273.150000000000*kelvin` | every number that is 0 |
| 0 C foot in K | `KeyError: 1` | `ValueError: cannot convert: 0 doesn't say of which temperature scale it is` | times a unit it is a plain 0: refused in words |
| 0 in K | `KeyError: 1` | `ValueError: cannot convert: 0 doesn't say of which temperature scale it is` | the same |
| sqrt((x + 1) acre) in foot | `ValueError: Incompatible units` | `foot*(66*sqrt(10)*sqrt(x + 1))` | the dimension is a length |
| 20 K in C^2/K | `KeyError: 'celsius^2/kelvin'` | `ValueError: cannot convert` | a compound of celsius |
| C (K + 1) - C K | `ValueError: cannot convert` | `ValueError: cannot convert` | two scales in one expression are refused |
| 20 C in 2 K | `KeyError: '2*kelvin'` | `146.575000000000*(2*kelvin)` | a multiple of a scale is a target too |
| foot in 0 | `ZeroDivisionError: symbolic division by zero` | `ValueError: cannot convert to 0` | refused in words |
| foot^x in (2 m)^x | `(2*meter)^x*((381/1250)^x/2^x)` | `(2*meter)^x*(2^(-x)*(381/1250)^x)` | the same value |
| (x + 1)^2 foot in inch | `(12*x^2 + 24*x + 12)*inch` | `inch*(12*x^2 + 24*x + 12)` | the order of the two factors is ours |
| dozen^x foot in inch | `(12*12^x)*inch` | `inch*(12*12^x)` | a dozen is 12; the order of the two factors is ours |
| dozen^foot m in foot | `ValueError: Incompatible units` | `ValueError: Incompatible units` | a length is no exponent |
| dalton^x in amu^x | `amu^x` | `amu^x` | two names of one unit |
| acre^x in (foot^2)^x | `(foot^2)^x*((316160658/78125)^x/(145161/1562500)^x)` | `43560^x*(foot^2)^x` | the same value: an acre is 43560 square feet |
| (dalton/amu + foot) s | `1/1250*(381*meter + 1250.00000000000)*second` | `(381/1250*meter + 1)*second` | the dalton cancels exactly, also inside a product |
| a copy of 0 C | `(0, 0)` | `(0, 273.150000000000*kelvin)` | a copy keeps the scale |
| a deep copy of [0 C, 20 C] | `[0, 293.150000000000*kelvin]` | `[273.150000000000*kelvin, 293.150000000000*kelvin]` | the same |
| 0 C out of a pickle | `0` | `273.150000000000*kelvin` | the same |
| a deep copy of 32 F in C | `0` | `273.150000000000*kelvin` | the same |
| 20 C - 20 C | `0` | `0` | a plain 0: the difference has no scale |
| (-3 foot)^x | `(1143/1250)^x*meter^x` | `meter^x*((381/1250)^x*(-3)^x)` | Sage loses the sign; the order of the two factors is ours |
| 2 (2 pi foot) | `2*(2*pi)*foot` | `foot*(4*pi)` | a number times a converted quantity keeps its form |
| 3 m^0.5 | `3*sqrt(meter)` | `3.00000000000000*meter^0.500000000000000` | a decimal exponent makes the whole answer a decimal |
| 1000 m^0.5 in m^0.5 | `1000*sqrt(meter)` | `1000.00000000000*meter^0.500000000000000` | the same |
| foot^2.0 | `0.0929030400000000*meter^2.00000000000000` | `0.0929030400000000*meter^2` | the same; a whole exponent is written whole |
| foot^0.5 in m^0.5 | `0.552086949673690*sqrt(meter)` | `0.552086949673690*meter^0.500000000000000` | a decimal exponent makes the whole answer a decimal |
| foot^x foot^0.5 | `(sqrt(meter)*meter^x)*(0.552086949673690*(381/1250)^x)` | `(381/1250)^(x + 0.500000000000000)*meter^(x + 0.500000000000000)` | the same value, one power |
| foot^0.5 + 3 minute | `180*second + 0.552086949673690*sqrt(meter)` | `180*second + 0.552086949673690*meter^0.500000000000000` | in a sum of different kinds each term is a quantity of its own: 3 minutes stay exact |
| foot^0.7567 inch^0.2433 | `0.166513774531764*meter^1.00000000000000` | `0.166513774531764*meter` | 0.7567 + 0.2433 is 1 |
| foot^0.7567 inch^0.2433/m | `0.166513774531764`, or `0.166513774531764*meter^(2.77555756156289e-17)`, depending on what ran before | `0.166513774531764` | the same: nothing is left of the meter |
| cal^(1/3) cal^0.5 in btu^(1/3) J^0.5 | `(btu^(1/3)*sqrt(joule))*((3.12578950464645e-7)*(52752792631/50)^(2/3))` | `0.323949038990156*(btu^(1/3)*joule^0.500000000000000)` | the same value: a decimal exponent makes the whole answer a decimal |
| foot^0.1 foot^0.2 in m^0.3 | `ValueError: Incompatible units` | `0.700171596200376*meter^0.300000000000000` | the exponents' sum is the double 0.30000000000000004: decimal exponents are equal to 1e-14 |
| foot^1.1/foot in m^0.1 | `ValueError: Incompatible units` | `0.887976548649697*meter^0.100000000000000` | the same |
| foot^(1/3) foot^0.5 + m^(5/6) | `ValueError: Incompatible units` | `1.37154589627915*meter^(5/6)` | the same |
| cal^0.8333 in btu^(1/3) J^0.5 | `ValueError: Incompatible units` | `ValueError: Incompatible units` | 0.8333 is not 5/6 |
| cal^(5/6) in J^0.8333333333333 | `ValueError: Incompatible units` | `ValueError: Incompatible units` | nor is that |
| foot s^(1/10^16) m^0.5 in m^1.5 | `ValueError: Incompatible units` | `ValueError: Incompatible units` | a small power of its own is no rounding |
| foot^(1/3 + 1/10^16) in m^(1/3) | `ValueError: Incompatible units` | `ValueError: Incompatible units` | exact exponents are compared exactly |
| dalton^20 | `(2.54085838700281e-536)*kilogram^20` | `NotImplementedError: 2.54086716757804e-536, an element of RR past the double range, has no symbolic form in sagebrush yet` | a number so small is refused, not rounded to 0 |
| sqrt(foot) in m^0.5 | `sqrt(meter)*(1/25*sqrt(381/2))` | `0.552086949673690*meter^0.500000000000000` | a decimal exponent makes the whole answer a decimal |
| foot^2 in foot^2.0 + inch^2.0 | `0.993103448275862*(foot^2.00000000000000 + inch^2.00000000000000)` | `0.993103448275862*(foot^2 + inch^2)` | a whole exponent is written whole |
| the meter's text, fahrenheit's text, the dyne's text | Sage's own, with their definitions in words | the unit's kind, size and source | our help texts are our own |
| no such unit | `AttributeError without a text` | `AttributeError: no unit metre in units.length; similar: meter` | names the unit, and similar ones |
| another kind's | `AttributeError without a text` | `AttributeError: no unit mole in units.length; there is units.amount_of_substance.mole` | names where it is |
| no such kind | `AttributeError:` | `AttributeError: no kind of units lenght in units; similar: length, talent` | names the kind, and similar ones |

Not here: `units.frequency` has no `"1/second"`, a name in Sage's list that is no variable and raises ValueError there.
