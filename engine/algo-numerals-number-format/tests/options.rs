//! Every option of every public function where it changes the answer, and the open remarks of the last reviews.
//! By hand from SPEC.md on exact ties (0.125, 1.25, 12.5 are doubles) and on 2.675 = 2.67499999999999982236431605997495353221893310546875
//! (Python's decimal); no published values here.
use tb_number_format::*;

const MODES: [Mode; 6] = [Mode::HalfEven, Mode::HalfUp, Mode::Down, Mode::Up, Mode::Floor, Mode::Ceiling];
fn exact(mode: Mode) -> Rounding {
    Rounding::exact(mode)
}
fn printed() -> Rounding {
    Rounding::as_printed(Mode::HalfEven)
}
fn signed_zero() -> Rounding {
    Rounding { negative_zero: true, ..Rounding::default() }
}
fn some(xs: &[f64]) -> Vec<Option<f64>> {
    xs.iter().map(|&x| Some(x)).collect()
}

#[test]
fn rounding_percent_currency() {
    let s = Style::plain();
    let num = |x, r| format_number(x, 2, r, &s).unwrap();
    assert_eq!(MODES.map(|m| num(-0.125, exact(m))), ["-0.12", "-0.13", "-0.12", "-0.13", "-0.13", "-0.12"]);
    assert_eq!((num(2.675, exact(Mode::HalfEven)), num(2.675, printed()), num(-0.001, signed_zero())), ("2.67".into(), "2.68".into(), "-0.00".into()));
    let pct = |x, r| format_percent(x, 0, r, &s, "%").unwrap();
    assert_eq!(MODES.map(|m| pct(-0.125, exact(m))), ["-12%", "-13%", "-12%", "-13%", "-13%", "-12%"]);
    // The doubles 0.145 and 0.155 lie below these decimals (Python's decimal): 14.499.. and 14.5, 15.499.. and 15.5.
    assert_eq!((pct(0.155, exact(Mode::HalfEven)), pct(0.155, printed()), pct(0.145, exact(Mode::HalfUp)), pct(0.145, Rounding::as_printed(Mode::HalfUp))), ("15%".into(), "16%".into(), "14%".into(), "15%".into()));
    assert_eq!((pct(-0.001, signed_zero()), pct(-0.001, Rounding::default())), ("-0%".into(), "0%".into()));
    // Significant digits: only a zero can be shown as zero.
    let sig = |r| round_significant(-0.0, 3, r).unwrap().text;
    assert_eq!((sig(signed_zero()), sig(Rounding::default())), ("-0.00".into(), "0.00".into()));
    let c = Currency { symbol: "$".into(), position: SymbolPosition::Before, gap: "".into(), minor_digits: 2, negative: NegativeForm::Minus };
    let cur = |x, r| format_currency(x, &c, r, &s).unwrap();
    assert_eq!(MODES.map(|m| cur(-0.125, exact(m))), ["-$0.12", "-$0.13", "-$0.12", "-$0.13", "-$0.13", "-$0.12"]);
    assert_eq!((cur(2.675, exact(Mode::HalfEven)), cur(2.675, printed()), cur(-0.001, signed_zero())), ("$2.67".into(), "$2.68".into(), "-$0.00".into()));
}

#[test]
fn prefixes() {
    let two = EngDigits::Significant(2);
    let eng = |x, d, r| engineering(x, d, r).unwrap().mantissa;
    assert_eq!(MODES.map(|m| eng(-1250.0, two, exact(m))), ["-1.2", "-1.3", "-1.2", "-1.3", "-1.3", "-1.2"]);
    assert_eq!(MODES.map(|m| eng(-1250.0, EngDigits::Places(1), exact(m))), ["-1.2", "-1.3", "-1.2", "-1.3", "-1.3", "-1.2"]);
    let three = EngDigits::Significant(3);
    assert_eq!((eng(2.675, three, exact(Mode::HalfEven)), eng(2.675, three, printed())), ("2.67".into(), "2.68".into()));
    assert_eq!((eng(-0.0, two, signed_zero()), eng(-0.0, two, Rounding::default())), ("-0.0".into(), "0.0".into()));
    let bin = |x, d, r| binary_prefix(x, d, r).unwrap();
    assert_eq!(MODES.map(|m| bin(-1280.0, two, exact(m)).mantissa), ["-1.2", "-1.3", "-1.2", "-1.3", "-1.3", "-1.2"]);
    // The basis is ignored: 2.675 is taken as the double it is.
    assert_eq!(bin(2.675, three, printed()).mantissa, "2.67");
    let one = EngDigits::Places(1);
    assert_eq!((bin(-0.04, one, signed_zero()).mantissa, bin(-0.04, one, Rounding::default()).mantissa), ("-0.0".into(), "0.0".into()));
    let s = bin(-1023.99, one, Rounding::default());
    assert_eq!((s.mantissa.as_str(), s.exponent, s.prefix, s.base), ("-1.0", 10, Some("Ki"), 2));
    // Bytes: ties to even, 1.25 and 1.75 KiB, 1.25 and 1.35 kB.
    assert_eq!([1280, 1792].map(|n| format_bytes(n, true, 2).unwrap()), ["1.2 KiB", "1.8 KiB"]);
    assert_eq!([1250, 1350].map(|n| format_bytes(n, false, 2).unwrap()), ["1.2 kB", "1.4 kB"]);
}

#[test]
fn columns_and_matrices() {
    let o = |rounding, trim| ColumnOptions { decimals: Decimals::Places { places: 2, trim }, notation: Notation::Fixed, rounding, ..ColumnOptions::r_style() };
    let col = |xs: &[f64], o: &ColumnOptions| {
        let c = format_column(&some(xs), o).unwrap();
        (c.cells.join("|"), c.decimals)
    };
    assert_eq!(MODES.map(|m| col(&[-0.125], &o(exact(m), false)).0), ["-0.12", "-0.13", "-0.12", "-0.13", "-0.13", "-0.12"]);
    assert_eq!((col(&[2.675], &o(exact(Mode::HalfEven), false)).0, col(&[2.675], &o(printed(), false)).0), ("2.67".into(), "2.68".into()));
    // Trimming looks at the rounded cells: 0.299 is 0.3 to the nearest, 0.29 cut off.
    assert_eq!((col(&[0.299], &o(exact(Mode::HalfEven), true)), col(&[0.299], &o(exact(Mode::Down), true))), (("0.3".into(), 1), ("0.29".into(), 2)));
    let m = |rounding| MatrixOptions { places: 2, rounding, ..MatrixOptions::matlab_short() };
    let mat = |xs: &[f64], o: &MatrixOptions| {
        let m = format_matrix(&some(xs), o).unwrap();
        (m.cells.join("|"), m.scale)
    };
    assert_eq!(MODES.map(|r| mat(&[-0.125], &m(exact(r))).0), ["-0.12", "-0.13", "-0.12", "-0.13", "-0.13", "-0.12"]);
    // A single cell outside the limits: 1.125e5.
    assert_eq!(MODES.map(|r| mat(&[-112500.5], &m(exact(r))).0), ["-1.13e+05", "-1.13e+05", "-1.12e+05", "-1.13e+05", "-1.13e+05", "-1.12e+05"]);
    assert_eq!((mat(&[2.675, 0.5], &m(exact(Mode::HalfEven))).0, mat(&[2.675, 0.5], &m(printed())).0), ("2.67|0.50".into(), "2.68|0.50".into()));
    assert_eq!((mat(&[-0.001, 0.5], &m(signed_zero())).0, mat(&[-0.001, 0.5], &m(Rounding::default())).0), ("-0.00| 0.50".into(), "0.00|0.50".into()));
    // The double 1e23 is below 10^23: cut off, its power is 22 in the exact basis and 23 as printed.
    let down = |basis| m(Rounding { basis, ..exact(Mode::Down) });
    assert_eq!((mat(&[1e23, 1.5], &down(Basis::Exact)), mat(&[1e23, 1.5], &down(Basis::AsPrinted))), (("9.99|0.00".into(), 22), ("1.00|0.00".into(), 23)));
    let words = format_matrix(&[None, Some(f64::NAN), Some(f64::INFINITY), Some(f64::NEG_INFINITY), Some(1.5)], &MatrixOptions::matlab_short()).unwrap();
    assert_eq!((words.cells.join("|").as_str(), words.width), ("   NaN|   NaN|   Inf|  -Inf|1.5000", 6));
}

#[test]
fn complex_columns() {
    let (re, im) = ([Some(1.5), Some(-10.0), Some(100.25)], [Some(0.25), Some(-2.0), None]);
    let o = ColumnOptions::r_style();
    let [a, b] = format_complex_column(&re, &im, "i", &o).unwrap();
    assert_eq!((a.cells.join("|").as_str(), a.width, a.scientific, a.decimals, a.significant), ("  1.5+0.25i|-10.0-2.00i|         NA", 11, false, 1, 2));
    // The second column: the magnitudes; empty where a part is missing.
    assert_eq!((b.cells.join("|").as_str(), b.width, b.scientific, b.decimals, b.significant), ("0.25|2.00|    ", 4, false, 2, 2));
    let [a, _] = format_complex_column(&re, &im, "*I", &ColumnOptions { align: Align::None, ..o.clone() }).unwrap();
    assert_eq!((a.cells.join("|").as_str(), a.width), ("1.5+0.25*I|-10.0-2.00*I|NA", 12));
    // A cell without a real part: its imaginary part 0.125 does not count for the decimals.
    let [_, b] = format_complex_column(&[Some(1.0), None], &[Some(1.0), Some(0.125)], "i", &o).unwrap();
    assert_eq!((b.cells.join("|").as_str(), b.decimals), ("1| ", 0));
}

#[test]
fn uncertainties_and_p_values() {
    let o = UncertaintyOptions { form: ErrorForm::PlusMinus, digits: ErrorDigits::Fixed(2), rounding: exact(Mode::HalfEven), ..UncertaintyOptions::default() };
    let t = |v, u, o: &UncertaintyOptions| format_uncertainty(v, u, o).unwrap().text;
    assert_eq!(MODES.map(|m| t(-0.125, 0.25, &UncertaintyOptions { rounding: exact(m), ..o.clone() })), ["-0.12 ± 0.25", "-0.13 ± 0.25", "-0.12 ± 0.25", "-0.13 ± 0.25", "-0.13 ± 0.25", "-0.12 ± 0.25"]);
    assert_eq!(MODES.map(|m| t(1.0, 0.125, &UncertaintyOptions { error_mode: m, ..o.clone() })), ["1.00 ± 0.12", "1.00 ± 0.13", "1.00 ± 0.12", "1.00 ± 0.13", "1.00 ± 0.12", "1.00 ± 0.13"]);
    let p = UncertaintyOptions { rounding: printed(), ..o.clone() };
    assert_eq!((t(2.675, 0.25, &o), t(2.675, 0.25, &p)), ("2.67 ± 0.25".into(), "2.68 ± 0.25".into()));
    // The double 0.145 lies below 0.145.
    let up = |rounding| UncertaintyOptions { rounding, error_mode: Mode::HalfUp, ..o.clone() };
    assert_eq!((t(1.0, 0.145, &up(exact(Mode::HalfEven))), t(1.0, 0.145, &up(printed()))), ("1.00 ± 0.14".into(), "1.00 ± 0.15".into()));
    assert_eq!((t(-0.001, 0.25, &UncertaintyOptions { rounding: signed_zero(), ..o.clone() }), t(-0.001, 0.25, &o)), ("-0.00 ± 0.25".into(), "0.00 ± 0.25".into()));
    let a = |plus, minus, o: &UncertaintyOptions| format_uncertainty_asymmetric(1.0, plus, minus, o).unwrap().text;
    // The wider error is rounded by `error_mode`, in the chosen basis, on either side.
    assert_eq!((a(0.125, 0.375, &o), a(0.375, 0.125, &UncertaintyOptions { error_mode: Mode::Down, ..o.clone() })), ("1.00 +0.12 -0.38".into(), "1.00 +0.37 -0.12".into()));
    assert_eq!((a(0.145, 0.555, &up(exact(Mode::HalfEven))), a(0.145, 0.555, &up(printed()))), ("1.00 +0.14 -0.56".into(), "1.00 +0.15 -0.56".into()));
    assert_eq!((a(0.555, 0.145, &up(exact(Mode::HalfEven))), a(0.555, 0.145, &up(printed()))), ("1.00 +0.56 -0.14".into(), "1.00 +0.56 -0.15".into()));
    // Errors that nearly agree are averaged under `Pdg` only.
    assert_eq!((a(0.25, 0.24, &o), a(0.25, 0.24, &UncertaintyOptions { digits: ErrorDigits::Pdg, ..o.clone() })), ("1.00 +0.25 -0.24".into(), "1.00 ± 0.24".into()));
    let p = |x, rounding| format_p_value(x, &PValueOptions { places: 2, limit: 0.01, rounding, ..PValueOptions::default() }).unwrap();
    assert_eq!(MODES.map(|m| p(0.125, exact(m))), ["0.12", "0.13", "0.12", "0.13", "0.12", "0.13"]);
    assert_eq!((p(0.145, exact(Mode::HalfUp)), p(0.145, Rounding::as_printed(Mode::HalfUp))), ("0.14".into(), "0.15".into()));
}

#[test]
fn flags_and_signs_read() {
    let (us, o) = (Style::grouped(",", "."), ParseOptions::default());
    let flags = |t: &str| {
        let p = parse_number(t, &us, &o).unwrap();
        (p.value, p.places, [p.percent, p.parentheses, p.fraction, p.scientific, p.grouped, p.currency])
    };
    assert_eq!(flags("-12.50"), (-12.5, 2, [false; 6]));
    assert_eq!(flags("(12.5%)"), (-0.125, 1, [true, true, false, false, false, false]));
    assert_eq!(flags("\u{2212}3/4"), (-0.75, 0, [false, false, true, false, false, false]));
    assert_eq!(flags("1,250.5e-1"), (125.05, 1, [false, false, false, true, true, false]));
}

/// Remark of a check review: blanks after a sign and more than one blank in a mixed fraction are errors.
#[test]
fn blanks_that_are_refused() {
    let (us, blank, o) = (Style::grouped(",", "."), Style::grouped(" ", "."), ParseOptions { currency_symbols: vec!["$".into()], ..ParseOptions::default() });
    for t in ["- 5", "+ 5", "\u{2212} 5", "$- 5", "- 1/2", "1  1/2", "1 / 2", "1/ 2"] {
        assert_eq!(parse_number(t, &us, &o), Err(Error::BadNumeral), "{t}");
    }
    // Where a blank groups digits, the one after a sign is a separator in a wrong place.
    assert_eq!((parse_number("- 5", &blank, &o), parse_number("1  1/2", &blank, &o)), (Err(Error::BadGrouping), Err(Error::BadNumeral)));
    assert_eq!(["1 1/2", "( 5 )", "$ 5"].map(|t| parse_number(t, &us, &o).unwrap().value), [1.5, -5.0, 5.0]);
}

/// Remark of a hostile review: only a fraction with one blank is `AmbiguousFraction`; with two it is no number in any style.
#[test]
fn fractions_with_several_blanks() {
    let o = ParseOptions::default();
    let styles = [Style::si(" ", "."), Style::grouped(" ", ","), Style::grouped(",", "."), Style::plain()];
    for t in ["1 234 567/890", "12 345 678/901"] {
        for s in &styles {
            assert_eq!(parse_number(t, s, &o), Err(Error::BadNumeral), "{t}");
        }
        assert_eq!(read_number(t, &styles, &o), Ok(Reading::Invalid(Error::BadNumeral)));
    }
    assert_eq!(styles.clone().map(|s| parse_number("1 234/567", &s, &o).map(|p| p.value)), [Err(Error::AmbiguousFraction), Err(Error::AmbiguousFraction), Ok(801.0 / 567.0), Ok(801.0 / 567.0)]);
}

/// Remarks of a hostile review: the least `places` of `round_places`, and `to_fixed` on a value that needs more places.
#[test]
fn dec_ends() {
    let up = |k: i32| Dec::from_i128(1).round_places(k, Mode::Up);
    assert_eq!([-2_147_483_646, -2_147_483_645].map(|k| (up(k).exponent(), up(k).digits().to_vec())), [(2_147_483_646, vec![1]), (2_147_483_645, vec![1])]);
    let d = Dec::from_f64(-0.001, Basis::Exact).unwrap();
    // Cut off without rounding, the sign stays; rounded first, the zero has none.
    assert_eq!((d.to_fixed(2, false).unwrap().as_str(), d.round_places(2, Mode::HalfEven).to_fixed(2, false).unwrap().as_str()), ("-0.00", "0.00"));
    assert_eq!(Dec::from_i128(0).exponent(), 0);
    assert!(Dec::from_i128(0).is_zero() && Dec::from_i128(-7).is_negative());
}
