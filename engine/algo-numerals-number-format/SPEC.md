# tb.number-format: printing, rounding and reading numbers for tables

Crate `tb-number-format` (Rust, std and the frozen crate `sagebrush-interrupt` only).

## What we already have
Nothing of this exists in Rust in `engine/`. `lib/_rill/fmt.py` (the R-like column layout), `lib/_matlab.py`
(`_NumFmt`, `_eng`) and pandas' formatter hold parts of (2) and (3) in Python, on `%`-formatting. There is no shared kernel, and
no uncertainty notation or ambiguity-reporting reader. This pack is that kernel.

## 0. Numbers
A finite f64 x is the rational m*2^e. `Dec` holds a sign, digits d1..dn (d1, dn nonzero) and `point`, and means
+-0.d1d2..dn * 10^point; zero has no digits but keeps its sign. `Dec::round_places(places, mode)` takes places >= -2147483646 (below that the point would leave i32 and the result is wrong; no other
public function gets there). `Dec::to_fixed` does not round: digits beyond its `places` are cut off and the sign stays (-0.001 with 2 is `-0.00`), so round first, as all functions here do. Two bases (`Basis`):
* `Exact`: the full decimal expansion of x (at most 767 digits): the digits of m*5^-e (e<0) or m*2^e, by integer arithmetic.
* `AsPrinted`: the shortest decimal that reads back as x, the closest to x among those, and of two equally close ones the one with the even last digit
  (as Python prints: 999999999999999.2 for ...9.25). The digits come from Rust's own `{:e}`, the tie is decided here: a tie means that x has one digit more, at most 18,
  so only |x|<10^41 with 2^25*x whole can tie.
No floating-point arithmetic produces digits (the exact product 2^25*x only tells where no tie can be). Decimals go back to f64 by Rust's correctly rounded `str::parse`; fractions p/q by integer division to at
least 56 bits with a last bit for the remainder, then one rounding, ties to even.

## 1. Rounding
`round_decimals(x, d, r)`, |d|<=10^9: the multiple of 10^-d chosen by the mode. `round_significant(x, s, r)`, 1<=s<=10^9: the same
with d = s-1-floor(log10|x|). Modes: `HalfEven`, `HalfUp` (ties away from zero), `Down` (toward zero), `Up` (away from
zero), `Floor`, `Ceiling`. The mode looks at the decimal of the chosen basis: 2.675 to 2 decimals is 2.67 exact, 2.68 as printed.
Result `Rounded`:
* `text`: plain positional notation, max(d,0) decimals. By significant digits: exactly s of them, also after a carry (9.9996 to 4
  is `10.00`); a zero has s-1 decimals; left of the units, zeros fill up (123456 to 2 is `120000`).
* `value`: the f64 nearest to the rounded decimal; infinite if that overflows (f64::MAX to 1 digit). It keeps the sign of x, so -0.001 to 2 decimals has value -0.0.
* `exact`: whether nothing was rounded off the decimal of the basis.
A zero is shown without a minus sign unless `Rounding::negative_zero` is set. NaN and infinities: `Error::NonFinite`.

## 2. Columns
`format_column(cells, options)`; a cell is `Option<f64>`, `None` is missing. All rules look at finite cells only, except as said for `Range`.
* `Decimals::Significant(m)`, 1<=m<=10^9: round every cell to m significant digits; let s_i be its digits without trailing zeros and
  e_i its decimal exponent. Fixed notation gets D = max(0, max_i(s_i-1-e_i)) decimals, scientific notation S-1 mantissa
  decimals, S = max s_i. So D is the least number of decimals that shows every cell to its m digits, trailing zeros aside.
* `Decimals::Places{places, trim}`: that many decimals; with `trim`, zeros that end all cells are dropped (fixed notation only).
* `min_decimals` is applied to the fixed notation afterwards.
* `Notation::Fixed`, `Scientific`; `Narrower{penalty}`: fixed iff width_fixed <= width_scientific + penalty, width_fixed being that of the
  widest finite cell, width_scientific a field with a sign place if any cell shows a minus and room for the longest exponent; both in plain style, before
  `min_decimals`, `zero`, `drop_trailing` and grouping;
  `Range{below, above, max_width}`: scientific iff some 0<|x|<below, or some |x|>above (an infinity counts, as in pandas) while the widest finite cell in fixed notation, rounded
  to the decimals shown (`min_decimals` included), in plain style, without its sign and before `zero` and `drop_trailing`, has more than `max_width` characters.
* Scientific exponents have a sign and at least `exponent_digits` digits (1 to 9).
* `zero`: a text for cells that are exactly 0; `drop_trailing`: cut the trailing zeros of each cell; `missing`, `nan`, `inf`: words.
* `Align::Right`: one width; `Align::Point`: decimal marks in one place, blanks on both sides (words end where integers end); `Align::None`.
  Width is counted in Unicode scalar values.
* `Column` reports `cells`, `width`, `scientific`, `decimals`, `significant` (S; 0 for `Places`). Without a finite cell `scientific` is false, whatever the notation, and `significant` is 0.
Presets: `r_style` (7 digits, `Narrower{0}`), `pandas_style` (6 places, trimmed, at least 1, `Range{1e-6,1e6,11}`).
`format_complex_column(re, im, unit, options)`: real parts are one column, magnitudes of the imaginary parts another; joined by the sign.
A cell with a missing part is the `missing` word, and its other part does not count for the common format. An imaginary part shown as zero has `+` unless `negative_zero`; the
`zero` text has no sign, so before it there is always `+`. `Align::Point` pads each of the two parts by itself, so blanks can stand before the unit: `1.0+NaN  i` above `-10.0+  2.5i`; the joined cells are then
padded on the left.
`format_matrix(cells, options)`: one power of ten for all. Let M = max|x|. If all finite cells are integers and M<`integer_limit`:
no decimals. Else if M=0 or `low`<M<`high`: `places` decimals. Else a single cell is scientific, and more cells are shown as x/10^k,
k = floor(log10 M), with `places` decimals and `scale = k`; if a cell would then be shown as 10 or -10, k is one more ([9999.99999, 1]: 1.0000 and 0.0001, scale 4). Preset `matlab_short`: 4 places, 1e-3, 1e3, 1e9, exact zeros as `0`.
What is shown is x/10^k rounded once; x and M are the decimals of the chosen basis (the limits are compared with the doubles).

### Where the presets differ from their models
* R: only its documentation was used, R was not run. The documentation leaves the field width open; ours is the width of the text shown. Our `lib/_rill/fmt.py` measures the integer
  part after rounding to m digits, so the two can choose different notations at a carry: 999999.9999 beside -6.184200497426838 and -19.068 is fixed here, scientific there. RESULTS.md has the count.
* pandas: the model is `Series.to_string` with its index; digits, notation and trimming agreed on all vectors tried (RESULTS.md). With `index=False` pandas can choose fixed where we
  choose scientific (1333188031.0). Padding is ours, and complex cells do not follow pandas.
* MATLAB: documentation only; that a carry raises the common power of ten is our own rule, not taken from there. The limits 1e-3 and 1e3 are the parameters `low` and `high`; field widths are not reproduced.

## 3. Engineering, SI and binary prefixes
`engineering(x, digits, r)`: x = mantissa*10^exponent, exponent a multiple of 3, 1<=|mantissa|<1000 after rounding: if rounding reaches 1000 the
exponent goes up by 3 (999.96 to 4 digits: 1.000 and 3). `EngDigits::Significant(s)` 1..10^9 or `Places(d)` 0..10^9. Zero has exponent 0.
`prefix` is the SI symbol for exponents -30..30 (q r y z a f p n µ m, none, k M G T P E Z Y R Q), else `None`; `Scaled::with_unit` then writes the exponent.
`binary_prefix`: x = mantissa*2^exponent, exponent 0,10,..,100 (Ki .. Qi); 1<=|mantissa|<1024 after rounding when 1<=|x|<1023*2^100. Below 1 there is no
prefix; above Qi the mantissa grows. The basis is ignored: x/2^k is formed exactly from x. `Significant(s)` never rounds integer digits here (1023 to 3 digits stays 1023).
`format_bytes(n, binary, s)`: the same for a byte count; without a prefix, no decimals.

## 4. Style
`Style`: decimal mark, group separator (empty: none), size of the first group and of the others (3,3 or Indian 3,2), least number of digits
that is grouped (it holds for the integer digits and, separately, for the decimals; reading ignores it), separator for groups of three in the decimals (empty: none), minus sign. `Style::apply` restyles a plain numeral. Marks are given by the caller: up to 8 bytes, no letters or digits of any script, none of `()%/+`;
the decimal mark and a separator, or the decimal mark and the minus sign, must not contain each other; the minus sign is not empty, does not begin with a blank (reading trims the text) and differs from the separators.
`format_number`, `format_percent` (x*100 exactly, then rounded once), `format_currency` (minor digits 0..10^9, symbol before or after, minus sign or parentheses),
`format_currency_minor` (from an integer count of minor units), `ordinal` (English: 1st, 2nd, 3rd, 11th).

## 5. Uncertainties and p-values
`format_uncertainty(v, u, options)`, u finite and > 0. `ErrorDigits::Fixed(n)`: u to n significant digits. `Pdg`: with t the three leading digits of u
(cut off, not rounded), t<=354: two digits; t<=949: one; else u becomes the next power of ten, two digits. v is rounded to the last place of the rounded u.
"The three highest order digits" is read as cutting off; the source does not say so expressly. The basis defaults to `AsPrinted`, because the rule speaks of the digits a person wrote: the f64 0.355 is below 0.355 and would count as 354 in `Exact`.
Forms: `Parenthesis` 0.83(12), the digits of u in units of the last place of v; `ParenthesisFull` 0.83(0.12); `PlusMinus` 0.83 ± 0.12.
`Exponent::Never`, `Fixed(k)`, `Auto`: k = the larger decimal exponent of the rounded v and u, used if k<-4, k>=6 or the last place is left of the units.
`format_uncertainty_asymmetric(v, plus, minus, options)`: under `Pdg`, errors that differ by less than a tenth of their average are replaced by it; otherwise
the narrower error fixes the last place for all three numbers.
`format_p_value(p, options)`, 0<=p<=1: `< L` if p<L; `> 1-10^-d` if p<1 would be shown as 1 (option); else d decimals. L must be at least 10^-d, so
a p-value is never shown as 0 (with `Down`, `Floor` too). Leading zero optional. Comparisons are in the chosen basis (default `AsPrinted`; in `Exact` the f64 1e-6 is
below 10^-6, and so refused as a limit for 6 decimals). L is written as its shortest decimal in both bases. That is true in `Exact` too: the shortest decimal reads back as L, so each double below L is below it.

## 6. Reading
`parse_number(text, style, options)`: blanks around; a sign, a currency symbol from the caller, digits with complete correct grouping or none, a decimal part, an
exponent, a percent sign (blanks before it, not after a fraction: `1/2%` is an error); parentheses for negatives; fractions `3/4` and `1 1/2` (each part at most 18 digits; after a whole number the fraction must be below 1: `3 5/2` is an error). Value: the nearest f64 to the exact value written; `exact` holds
the decimal (none for fractions); `places` the decimals written. Separators in wrong places are errors, and so is a grouped number that starts with 0 (`0,123`). A blank after a sign is an error (`- 5`: `BadNumeral`, or `BadGrouping` where a blank groups digits), and so is any blank
in a fraction but the one after the whole number (`1  1/2`, `1 / 2`: `BadNumeral`). With a blank as group separator, a fraction with exactly one blank, which may
group digits, is `AmbiguousFraction`: `1 234/567`, but not `1234 567/890` or `0 234/567`. With two blanks or more (`1 234 567/890`) it is `BadNumeral` in every style. `.5`, `5.` and `007` are read; `-` and U+2212 count as minus signs in every style.
A currency symbol stands at either end, blanks between it and the digits; the sign before the symbol or, if the symbol comes first, after it. Of the symbols given, the longest that fits is taken, in any
order of the list: with `Rs` and `Rs.`, `Rs.500` is 500. With `Rs` alone it is 0.5, as `$.50` is: the caller must list the symbols in all the forms the data have. Symbols are not checked: a digit or a
mark given as a symbol is cut off too. A numeral may be of any length;
the place of its last digit must be an i32 (`TooLarge` otherwise); a value beyond the f64 range is `Overflow`, one below it reads as 0 while `exact` keeps it.
`read_number(text, styles, options)` tries all styles: `Unique`, `Ambiguous` (readings that differ in the double or in the decimal written: `1,234`, but also `7.150e-2190`, 0 as a double in both styles) or `Invalid`. If the text is a number in some style but has no
single double there (`AmbiguousFraction`, or `Overflow`: `1,234e306` as 1234e306), the result is `Invalid` with that error, also when another style gives a value.
`parse_column(cells, styles, missing, options)`: for each style the number of cells it reads; the verdict is `Unique(i)` (one style reads all), `Equivalent` (several do, with
the same doubles and decimals), `Ambiguous` (several do, and these differ; or one does, and another style takes every cell for a number, some of them without a single
double as above), `Inconsistent` (none does), `Empty` (no cell with a number). Blank cells and the words in `missing` are missing. `values` is present only for the first two.
`dominant`: the styles that read the most cells; `failures`: the cells the first of these cannot read (of the first style, if no style reads any). Percent and plain cells may be mixed
in a column (`5%`, `5` are 0.05 and 5); this is not flagged.

## Errors, limits, cost
Every failure is an `Error` value. Digits, decimals and exponents go to `MAX_PLACES` = 10^9 (`BadDigits`): the sum of two and a double's exponent is then an i32. A number written
out by `Dec::to_fixed` has at most 2^31 - 3 characters, the longest string of a 32-bit machine (`TooLarge`). Fractions are read by 128-bit arithmetic: at most 18 digits in each part (`TooLarge`).
Nothing else is limited: columns, texts, numerals and styles may be as many and as long as memory holds; the crate does not ask how much there is, its caller does (engine/algos-numerals/src/number_format.rs).
Beside the text, a list of strings takes 24 bytes a cell (12 on 32-bit machines), a list of widths 8 (4) while the cells are built, and the allocator
its share: 4000000 cells of one character took 64 bytes a cell beside the input. A complex column holds both parts and the joined cells at the same time. The loops over the
cells that round, format, pad and join ask for a stop every 256 cells, `parse_column` at every cell (`Error::Interrupted`): the engine's own flag, and the function given to `with_stop`.
Exact digits cost O(k^2) word operations for a k-digit expansion (k<=767), otherwise linear in cells and output.

## What is proved
1. *Digits.* x = m*2^e with e<0 equals m*5^-e/10^-e; so the integer's digits are x's digits. Rounding a finite digit string by comparing the rest with
   5000.. and adding one unit is the definition of each mode. Hence (1) is exact for the `Exact` basis; `AsPrinted` rests on std's shortest digits.
2. *D is least.* Rounding to m digits gives v_i with s_i digits. A cell with s_i-1-e_i = D has a nonzero digit in place D, so fewer decimals lose it. At D decimals (D at least the
   place where v_i ends) cells show v_i or a rounding of x_i in a finer place.
3. *Rounding to S instead of m digits gives the same v_i.* v_i is a multiple of the coarser unit, and |x_i-v_i| is at most half the finer unit, so less than half the
   coarser one if S<m; for the directed modes no multiple of the coarser unit lies strictly between x_i and v_i, as it would be a multiple of the finer unit too.
4. *Width from two cells.* For one number of decimals every mode is monotone in x. So the widest fixed cell, all rounded to the same decimals, is that of the largest or the smallest finite cell.
5. *Carry in section 3.* If |x|/B^k rounds to at least B (B = 1000, 1024), the result is B exactly, as B is a multiple of every rounding unit used; it is shown as 1 with exponent k+1.
   In a matrix M < 10^(k+1), so with scale k+1 each cell is below 1 in size and shown as at most 1: there is no second carry.
Not proved: that std's `{:e}` and `parse` are correct (tested against Python), and that the presets equal R and MATLAB beyond what their documentation says.
