//! Fixed numbers. Published ones are marked with their source; the others follow by hand from SPEC.md
//! (exact expansions: Python's decimal).
use tb_number_format::*;

const E: Error = Error::BadDigits;
fn he() -> Rounding {
    Rounding::default()
}
fn some(xs: &[f64]) -> Vec<Option<f64>> {
    xs.iter().map(|&x| Some(x)).collect()
}
fn rd(x: f64, d: i32, r: Rounding) -> String {
    round_decimals(x, d, r).unwrap().text
}
fn rs(x: f64, s: usize) -> String {
    round_significant(x, s, he()).unwrap().text
}

#[test]
fn rounding() {
    assert_eq!([0.5, 1.5, 2.5].map(|x| rd(x, 0, he())), ["0", "2", "2"]);
    assert_eq!((rd(0.15, 1, he()), rd(0.25, 1, he())), ("0.1".into(), "0.2".into()));
    assert_eq!(rd(1e22, 0, he()), "10000000000000000000000");
    assert_eq!(rd(1e23, 0, he()), "99999999999999991611392");
    assert_eq!(rd(1e23, 0, Rounding::as_printed(Mode::HalfEven)), "100000000000000000000000");
    assert_eq!(rd(123456789012345680.0, 0, he()), "123456789012345680");
    assert_eq!(rd(2.675, 2, he()), "2.67");
    assert_eq!(rd(2.675, 2, Rounding::as_printed(Mode::HalfUp)), "2.68");
    assert_eq!(rs(5e-324, 1), format!("0.{}5", "0".repeat(323)));
    assert!(rd(5e-324, 1100, he()).contains("49406564584124654417656879286822137236505980"));
    let all = [Mode::HalfEven, Mode::HalfUp, Mode::Down, Mode::Up, Mode::Floor, Mode::Ceiling];
    assert_eq!(all.map(|m| rd(-2.5, 0, Rounding::exact(m))), ["-2", "-3", "-2", "-3", "-3", "-2"]);
    assert_eq!(all.map(|m| rd(1234.0, -2, Rounding::exact(m))), ["1200", "1200", "1200", "1300", "1200", "1300"]);
    assert_eq!(all.map(|m| rd(0.001, -2, Rounding::exact(m))), ["0", "0", "0", "100", "0", "100"]);
    assert_eq!((rs(9.9996, 4), rs(123456.0, 2), rs(0.0, 3)), ("10.00".into(), "120000".into(), "0.00".into()));
    let r = round_decimals(-0.001, 2, he()).unwrap();
    assert_eq!((r.text.as_str(), r.value.to_bits(), r.exact), ("0.00", (-0.0f64).to_bits(), false));
    assert_eq!(rd(-0.001, 2, Rounding { negative_zero: true, ..he() }), "-0.00");
    let r = round_decimals(0.5, 3, he()).unwrap();
    assert_eq!((r.text.as_str(), r.value, r.exact), ("0.500", 0.5, true));
    assert_eq!(round_significant(f64::MAX, 1, he()).unwrap().value, f64::INFINITY);
    // Two shortest decimals equally far from x: the even one (std's {} gives .3).
    assert_eq!(rs(999999999999999.2, 17), "999999999999999.25");
    assert_eq!(rd(999999999999999.2, 1, Rounding::as_printed(Mode::HalfEven)), "999999999999999.2");
    assert_eq!(round_decimals(f64::NAN, 2, he()), Err(Error::NonFinite));
    for bad in [round_significant(1.0, 0, he()), round_significant(1.0, MAX_PLACES + 1, he())] {
        assert_eq!(bad, Err(E));
    }
}

#[test]
fn decimals() {
    let d = Dec::from_f64(-1234.5, Basis::Exact).unwrap();
    assert_eq!((d.digits(), d.point(), d.exponent(), d.is_negative(), d.is_zero()), (&[1, 2, 3, 4, 5][..], 4, 3, true, false));
    assert_eq!((d.to_fixed(2, false).unwrap().as_str(), d.to_f64()), ("-1234.50", -1234.5));
    assert_eq!(d.round_places(0, Mode::HalfEven).to_f64(), -1234.0);
    assert_eq!(d.round_significant(2, Mode::HalfEven).to_f64(), -1200.0);
    assert_eq!(Dec::from_i128(-1200).digits(), [1, 2]);
    assert_eq!(Dec::from_i128(1200).cmp_abs(&d), std::cmp::Ordering::Less);
    assert_eq!(Dec::from_i128(0).cmp_abs(&d), std::cmp::Ordering::Less);
    assert_eq!(d.cmp_abs(&Dec::from_i128(0)), std::cmp::Ordering::Greater);
    assert_eq!(Dec::from_i128(1).round_places(-2000, Mode::Up).to_fixed(0, false).unwrap().len(), 2001);
    assert!(Dec::from_f64(-0.0, Basis::AsPrinted).unwrap().is_negative());
}

#[test]
fn columns() {
    let r = ColumnOptions::r_style();
    let c = format_column(&some(&[1.5, 2.25, 1000.0]), &r).unwrap();
    assert_eq!(c.cells, ["   1.50", "   2.25", "1000.00"]);
    assert_eq!((c.width, c.scientific, c.decimals, c.significant), (7, false, 2, 3));
    // R's documentation of options: fixed unless more than scipen wider; its example scipen = 3 for 1e5.
    let c = format_column(&some(&[1e5]), &r).unwrap();
    assert_eq!((c.cells[0].as_str(), c.scientific), ("1e+05", true));
    let c = format_column(&some(&[0.0]), &r).unwrap();
    assert_eq!((c.cells[0].as_str(), c.significant), ("0", 1));
    let pen = |penalty| ColumnOptions { notation: Notation::Narrower { penalty }, ..ColumnOptions::r_style() };
    assert_eq!(format_column(&some(&[1e5]), &pen(3)).unwrap().cells, ["100000"]);
    // (101 characters against 6)
    assert!(!format_column(&some(&[1e100]), &pen(95)).unwrap().scientific);
    assert!(format_column(&some(&[1e100]), &pen(94)).unwrap().scientific);
    assert_eq!(format_column(&some(&[1e4]), &r).unwrap().cells, ["10000"]);
    assert_eq!(format_column(&some(&[1e4]), &pen(-1)).unwrap().cells, ["1e+04"]);
    let mut cells = some(&[f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -0.0, 0.1234567891]);
    cells.push(None);
    assert_eq!(
        format_column(&cells, &r).unwrap().cells,
        ["      NaN", "      Inf", "     -Inf", "0.0000000", "0.1234568", "       NA"]
    );
    let o = ColumnOptions {
        missing: "?".into(), nan: "n".into(), inf: "oo".into(), zero: Some(".".into()), drop_trailing: true, align: Align::Point,
        decimals: Decimals::Places { places: 3, trim: false }, notation: Notation::Fixed, ..r.clone()
    };
    let c = format_column(&[Some(1.5), None, Some(-0.0), Some(f64::NAN), Some(f64::NEG_INFINITY), Some(12.125), Some(7.0)], &o).unwrap();
    assert_eq!(c.cells, ["  1.5  ", "  ?    ", "  .    ", "  n    ", "-oo    ", " 12.125", "  7    "]);
    assert_eq!((c.width, c.decimals, c.significant), (7, 3, 0));
    let o = ColumnOptions { min_decimals: 2, align: Align::None, notation: Notation::Fixed, style: Style::grouped(".", ","), ..r.clone() };
    assert_eq!(format_column(&some(&[1234567.0, -1.0]), &o).unwrap().cells, ["1.234.567,00", "-1,00"]);
    let o = ColumnOptions { exponent_digits: 3, notation: Notation::Scientific, ..r.clone() };
    assert_eq!(format_column(&some(&[1.25, -1e-300]), &o).unwrap().cells, [" 1.25e+000", "-1.00e-300"]);
    // Pandas 3.1.2 (black box and rule; see PROVENANCE.md).
    let p = ColumnOptions::pandas_style();
    let show = |xs: &[f64]| format_column(&some(xs), &p).unwrap().cells;
    assert_eq!(show(&[1.0, 2.5]), ["1.0", "2.5"]);
    assert_eq!(show(&[1234567890.0]), ["1.234568e+09"]);
    assert_eq!(show(&[1.0, 1e-7]), ["1.000000e+00", "1.000000e-07"]);
    assert_eq!(show(&[12345678.0, 1.0]), ["12345678.0", "       1.0"]);
    // (the ends of its rule: 11 characters, 1e6, 1e-6)
    assert_eq!(show(&[123456789.0]), ["123456789.0"]);
    assert_eq!(show(&[1e6, 0.123456]), ["1000000.000000", "      0.123456"]);
    assert_eq!(show(&[2e6, 0.123456]), ["2.000000e+06", "1.234560e-01"]);
    assert_eq!(show(&[1e-6, 1.0]), ["0.000001", "1.000000"]);
    assert_eq!(show(&[5e-6, 1.0]), ["0.000005", "1.000000"]);
    assert_eq!(format_column(&[None, Some(f64::INFINITY)], &p).unwrap().cells, ["NaN", "inf"]);
    for o in [
        ColumnOptions { decimals: Decimals::Significant(MAX_PLACES + 1), ..r.clone() },
        ColumnOptions { min_decimals: MAX_PLACES + 1, ..r.clone() },
        ColumnOptions { exponent_digits: 0, ..r.clone() },
    ] {
        assert_eq!(format_column(&cells, &o), Err(E));
    }
}

#[test]
fn complex_and_matrix() {
    let r = ColumnOptions::r_style();
    let [a, b] = format_complex_column(&[Some(1.0), Some(-10.5), None, Some(0.0)], &[Some(-1.0), Some(0.25), Some(1.0), Some(-0.0)], "i", &r).unwrap();
    assert_eq!(a.cells, ["  1.0-1.00i", "-10.5+0.25i", "         NA", "  0.0+0.00i"]);
    assert_eq!((a.width, a.decimals, b.decimals, b.significant), (11, 1, 2, 2));
    assert_eq!(format_complex_column(&[None], &[], "i", &r), Err(Error::LengthMismatch));
    // MathWorks, documentation of format, "Large Data Range Format".
    let o = MatrixOptions::matlab_short();
    let m = format_matrix(&some(&[25.0, 56.31156, 255.52675, 9876899999.0]), &o).unwrap();
    assert_eq!((m.cells.join(" ").as_str(), m.scale, m.width), ("0.0000 0.0000 0.0000 9.8769", 9, 6));
    // The same page: format short of pi; Display Format for Numeric Values: 4/3.
    assert_eq!(format_matrix(&some(&[std::f64::consts::PI, 4.0 / 3.0]), &o).unwrap().cells, ["3.1416", "1.3333"]);
    assert_eq!(format_matrix(&some(&[1.0, -200.0, 0.0]), &o).unwrap().cells, ["   1", "-200", "   0"]);
    assert_eq!(format_matrix(&some(&[1e9, 0.0]), &o).unwrap(), Matrix { cells: vec!["1.0000".into(), "     0".into()], width: 6, scale: 9 });
    assert_eq!(format_matrix(&some(&[12345.678]), &o).unwrap().cells, ["1.2346e+04"]);
    assert_eq!(format_matrix(&some(&[999.5, 0.5]), &o).unwrap().scale, 0);
    assert_eq!(format_matrix(&some(&[1000.5, 0.5]), &o).unwrap().scale, 3);
    assert_eq!(format_matrix(&some(&[0.001, 0.0005]), &o).unwrap(), Matrix { cells: vec!["1.0000".into(), "0.5000".into()], width: 6, scale: -3 });
    let o = MatrixOptions {
        places: 1, low: 0.5, high: 20.0, integer_limit: 5.0, zero: None, missing: "m".into(), nan: "n".into(), inf: "oo".into(),
        rounding: Rounding::exact(Mode::Up),
    };
    let m = format_matrix(&[Some(11.0), None, Some(f64::NAN), Some(f64::NEG_INFINITY), Some(0.0), Some(0.01)], &o).unwrap();
    assert_eq!((m.cells.join("|").as_str(), m.scale), ("11.0|   m|   n| -oo| 0.0| 0.1", 0));
    assert_eq!(format_matrix(&some(&[20.0, 1.0]), &o).unwrap().scale, 1);
    assert_eq!(format_matrix(&[], &MatrixOptions { places: MAX_PLACES + 1, ..o }), Err(E));
}

#[test]
fn prefixes() {
    let si = |x: f64, s| engineering(x, EngDigits::Significant(s), he()).unwrap().with_unit(" ", "m");
    assert_eq!([(999.96, 4), (999.5, 3), (999.95, 4), (999.4, 3), (1e24, 3)].map(|(x, s)| si(x, s)), ["1.000 km", "1.00 km", "1.000 km", "999 m", "1.00 Ym"]);
    // SI Brochure, 9th edition, table 7: all symbols.
    let symbols = ["q", "r", "y", "z", "a", "f", "p", "n", "µ", "m", "", "k", "M", "G", "T", "P", "E", "Z", "Y", "R", "Q"];
    for (i, p) in symbols.iter().enumerate() {
        let k = 3 * i as i32 - 30;
        let x: f64 = format!("2e{k}").parse().unwrap();
        let s = engineering(x, EngDigits::Significant(1), Rounding::as_printed(Mode::Down)).unwrap();
        assert_eq!((s.mantissa.as_str(), s.exponent, s.prefix, s.base), ("2", k, Some(*p), 10));
    }
    let s = engineering(1234e30, EngDigits::Significant(4), he()).unwrap();
    assert_eq!((s.prefix, s.with_unit(" ", "m"), s.with_unit(" ", "")), (None, "1.234e33 m".into(), "1.234e33".into()));
    assert_eq!(engineering(1500.0, EngDigits::Significant(2), he()).unwrap().with_unit(" ", ""), "1.5 k");
    // MathWorks, documentation of format, shortEng: 4 decimals, exponents of three digits.
    let eng = |x: f64| engineering(x, EngDigits::Places(4), he()).unwrap().e_notation(3);
    assert_eq!([5.123456789, 512.3456789, 5123.456789, 51234567.89].map(eng), ["5.1235e+000", "512.3457e+000", "5.1235e+003", "51.2346e+006"]);
    assert_eq!(eng(0.8147237), "814.7237e-003");
    // SI Brochure, section 3: Ki = 2^10 .. Qi = 2^100.
    for (i, p) in ["", "Ki", "Mi", "Gi", "Ti", "Pi", "Ei", "Zi", "Yi", "Ri", "Qi"].iter().enumerate() {
        let s = binary_prefix(1.5 * 1024f64.powi(i as i32), EngDigits::Significant(2), he()).unwrap();
        assert_eq!((s.mantissa.as_str(), s.exponent, s.prefix, s.base), ("1.5", 10 * i as i32, Some(*p), 2));
    }
    let bin = |x, s| binary_prefix(x, EngDigits::Significant(s), he()).unwrap();
    assert_eq!((bin(1023.0, 3).with_unit(" ", "B"), bin(-1023.99, 4).with_unit("", "B")), ("1023 B".into(), "-1.000KiB".into()));
    assert_eq!((bin(0.25, 2).with_unit(" ", "B"), bin(1536.0, 2).e_notation(2)), ("0.25 B".into(), "1.5*2^10".into()));
    assert_eq!(binary_prefix(1023.99, EngDigits::Places(1), he()).unwrap().mantissa, "1.0");
    assert_eq!([(0, true), (1023, true), (1024, true), (1048575, true), (999, false), (1023, false), (999_999, false)]
        .map(|(n, b)| format_bytes(n, b, 3).unwrap()), ["0 B", "1023 B", "1.00 KiB", "1.00 MiB", "999 B", "1.02 kB", "1.00 MB"]);
    assert_eq!(format_bytes(u64::MAX, true, 4).unwrap(), "16.00 EiB");
    assert_eq!(engineering(1.0, EngDigits::Significant(0), he()), Err(E));
    assert_eq!(binary_prefix(1.0, EngDigits::Places(MAX_PLACES + 1), he()), Err(E));
    assert_eq!(format_bytes(1, true, MAX_PLACES + 1), Err(E));
}

#[test]
fn styles() {
    let us = Style::grouped(",", ".");
    assert_eq!(format_number(1234567.891, 2, he(), &us).unwrap(), "1,234,567.89");
    assert_eq!(format_number(-1234567.891, 1, he(), &Style::indian(",", ".")).unwrap(), "-12,34,567.9");
    // SI Brochure 5.4.4: 43 279.168 29, and 3279.1683 without a blank.
    assert_eq!(Style::si(" ", ".").apply("43279.16829").unwrap(), "43 279.168 29");
    assert_eq!(Style::si(" ", ".").apply("3279.1683").unwrap(), "3279.1683");
    assert_eq!(Style { min_grouped_digits: 0, ..Style::si(" ", ".") }.apply("3279.1683").unwrap(), "3 279.168 3");
    let odd = Style { first_group: 4, next_groups: 1, minus: "\u{2212}".into(), ..us.clone() };
    assert_eq!(odd.apply("-1234567e-5").unwrap(), "\u{2212}1,2,3,4567e\u{2212}5");
    assert_eq!(format_percent(0.285, 0, he(), &us, "%").unwrap(), "28%");
    assert_eq!(format_percent(0.285, 0, Rounding::as_printed(Mode::HalfUp), &us, " %").unwrap(), "29 %");
    let mut c = Currency { symbol: "$".into(), position: SymbolPosition::Before, gap: "".into(), minor_digits: 2, negative: NegativeForm::Parentheses };
    assert_eq!(format_currency(-1234.5, &c, he(), &us).unwrap(), "($1,234.50)");
    assert_eq!(format_currency(-0.001, &c, he(), &us).unwrap(), "$0.00");
    assert_eq!(format_currency(-0.001, &c, Rounding { negative_zero: true, ..he() }, &us).unwrap(), "($0.00)");
    assert_eq!(format_currency_minor(-5, &c, &us).unwrap(), "($0.05)");
    c = Currency { symbol: "€".into(), position: SymbolPosition::After, gap: " ".into(), minor_digits: 3, negative: NegativeForm::Minus };
    assert_eq!(format_currency_minor(-1234567, &c, &Style::grouped(".", ",")).unwrap(), "-1.234,567 €");
    c.minor_digits = MAX_PLACES + 1;
    assert_eq!((format_currency_minor(1, &c, &us), format_currency(1.0, &c, he(), &us)), (Err(E), Err(E)));
    assert_eq!([1, 2, 3, 4, 11, 12, 13, 21, 112, 1002, -1, 0].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "112th", "1002nd", "-1st", "0th"]);
    for bad in ["1.2.3", "", "-", "1.", "x", "1e", ".5"] {
        assert_eq!(us.apply(bad), Err(Error::BadNumeral), "{bad}");
    }
    for s in [Style::grouped(",", ","), Style::grouped("1", "."), Style::grouped(",", ""), Style { next_groups: 0, ..us.clone() }, Style::grouped("..", ".")] {
        assert_eq!(s.apply("1"), Err(Error::BadStyle));
    }
}

#[test]
fn uncertainties() {
    let o = UncertaintyOptions::default();
    let pm = UncertaintyOptions { form: ErrorForm::PlusMinus, ..o.clone() };
    let t = |v, u, o: &UncertaintyOptions| format_uncertainty(v, u, o).unwrap().text;
    // Review of Particle Physics 2022, introduction, 5.3: both examples.
    assert_eq!((t(0.827, 0.119, &pm), t(0.827, 0.367, &pm)), ("0.83 ± 0.12".into(), "0.8 ± 0.4".into()));
    assert_eq!(t(0.827, 0.119, &o), "0.83(12)");
    // The ends of the rule: 354 | 355, 949 | 950.
    assert_eq!([0.354, 0.355, 0.949, 0.950, 0.0956].map(|u| t(1.0, u, &pm)), ["1.00 ± 0.35", "1.0 ± 0.4", "1.0 ± 0.9", "1.0 ± 1.0", "1.00 ± 0.10"]);
    let two = UncertaintyOptions { digits: ErrorDigits::Fixed(2), ..o.clone() };
    // JCGM 100:2008, 7.2.2: 100.021 47(35) and 100.021 47(0.000 35); 7.2.6: 10.058 with 0.027.
    assert_eq!(t(100.02147, 0.00035, &two), "100.02147(35)");
    assert_eq!(t(100.02147, 0.00035, &UncertaintyOptions { form: ErrorForm::ParenthesisFull, ..two.clone() }), "100.02147(0.00035)");
    assert_eq!(t(10.05762, 0.027, &two), "10.058(27)");
    // SI Brochure 5.4.5: 1.674 927 471 (21) x 10^-27.
    let auto = UncertaintyOptions { exponent: Exponent::Auto, exponent_mark: "×10^".into(), ..two.clone() };
    assert_eq!(t(1.674927471e-27, 0.000000021e-27, &auto), "1.674927471(21)×10^-27");
    assert_eq!((t(1.5e6, 25000.0, &auto), t(9e5, 11000.0, &auto)), ("1.500(25)×10^6".into(), "9.00(11)×10^5".into()));
    assert_eq!((t(6e-5, 2.5e-5, &auto), t(1.5e-4, 2.5e-5, &auto)), ("6.0(25)×10^-5".into(), "0.000150(25)".into()));
    assert_eq!((t(1234567.0, 1.2, &auto), t(234567.0, 1.2, &auto)), ("1.2345670(12)×10^6".into(), "234567.0(12)".into()));
    let u = format_uncertainty(123456.0, 367.0, &UncertaintyOptions { exponent: Exponent::Auto, ..pm.clone() }).unwrap();
    assert_eq!((u.value.as_str(), u.error.as_str(), u.error_minus, u.exponent, u.text.as_str()), ("1.235", "0.004", None, 5, "(1.235 ± 0.004)e5"));
    assert_eq!(t(1234.0, 367.0, &o), "1200(400)");
    assert_eq!(t(1234.0, 367.0, &UncertaintyOptions { exponent: Exponent::Fixed(2), ..o.clone() }), "12(4)e2");
    // JCGM 100:2008, 7.2.6: 10.47 may be rounded up to 11.
    assert_eq!(t(5.5, 10.47, &UncertaintyOptions { error_mode: Mode::Up, rounding: Rounding::as_printed(Mode::Down), ..two.clone() }), "5(11)");
    let a = |p, m, o: &UncertaintyOptions| format_uncertainty_asymmetric(0.827, p, m, o).unwrap();
    let u = a(0.119, 0.367, &pm);
    assert_eq!((u.error.as_str(), u.error_minus.as_deref(), u.text.as_str()), ("0.12", Some("0.37"), "0.83 +0.12 -0.37"));
    assert_eq!((a(0.367, 0.119, &o).text, a(0.12, 0.115, &pm).text), ("0.83(+37-12)".into(), "0.83 ± 0.12".into()));
    // A tenth of the average exactly is not less: 0.21 and 0.19 differ by 0.02 = 0.20/10.
    assert_eq!(a(0.21, 0.19, &pm).text, "0.83 +0.21 -0.19");
    for u in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(format_uncertainty(1.0, u, &o), Err(Error::BadUncertainty));
    }
    assert_eq!(format_uncertainty(1.0, 1.0, &UncertaintyOptions { exponent: Exponent::Fixed(MAX_PLACES as i32 + 1), ..o.clone() }), Err(E));
    assert_eq!(format_uncertainty(1.0, 1.0, &UncertaintyOptions { digits: ErrorDigits::Fixed(0), ..o }), Err(E));
}

#[test]
fn p_values() {
    let o = PValueOptions::default();
    let show = |ps: &[f64], o: &PValueOptions| ps.iter().map(|&p| format_p_value(p, o).unwrap()).collect::<Vec<_>>();
    assert_eq!(show(&[0.0, 0.0009999, 0.001, 0.0321, 0.9996, 1.0], &o), ["< 0.001", "< 0.001", "0.001", "0.032", "> 0.999", "1.000"]);
    let apa = PValueOptions { leading_zero: false, near_one: false, style: Style::grouped(".", ","), limit: 0.05, ..o.clone() };
    assert_eq!(show(&[0.0321, 0.0625, 0.9996], &apa), ["< ,05", ",062", "1,000"]);
    // The double 1e-6 is below 10^-6: not under the limit as printed, not allowed as a limit in the exact basis.
    let six = PValueOptions { places: 6, limit: 1e-6, ..o.clone() };
    assert_eq!(show(&[1e-6], &six), ["0.000001"]);
    assert_eq!(format_p_value(0.5, &PValueOptions { rounding: he(), ..six }), Err(Error::BadProbability));
    assert_eq!(format_p_value(1.5, &o), Err(Error::BadProbability));
    assert_eq!(format_p_value(0.5, &PValueOptions { places: 2, ..o }), Err(Error::BadProbability));
}

#[test]
fn reading() {
    let (us, de, o) = (Style::grouped(",", "."), Style::grouped(".", ","), ParseOptions { currency_symbols: vec!["$".into(), "€".into()], ..ParseOptions::default() });
    let p = |t: &str| parse_number(t, &us, &o);
    let v = |t: &str| p(t).unwrap().value;
    let q = p(" ($1,234.50) ").unwrap();
    assert_eq!((q.value, q.places, q.percent, q.parentheses, q.fraction, q.scientific, q.grouped, q.currency), (-1234.5, 2, false, true, false, false, true, true));
    assert_eq!(q.exact.unwrap().digits(), [1, 2, 3, 4, 5]);
    let q = p("28.5 %").unwrap();
    assert_eq!((q.value, q.percent, q.places), (0.285, true, 1));
    let q = p("1.5e-3").unwrap();
    assert_eq!((q.value, q.scientific), (0.0015, true));
    let q = p("-1 1/3").unwrap();
    assert_eq!((q.value, q.fraction, q.exact), (-4.0 / 3.0, true, None));
    assert_eq!((v("3/4"), v("-$5"), v("$-5"), v("5 €"), v("\u{2212}5"), v("+.5"), v("5.")), (0.75, -5.0, -5.0, 5.0, -5.0, 0.5, 5.0));
    assert_eq!((v("99999999999999999/100000000000000000"), v("1e-400")), (1.0, 0.0));
    // Ties to even: 2^53 + 1 and 2^53 + 3.
    assert_eq!((v("9007199254740993/1"), v("9007199254740995/1")), (9007199254740992.0, 9007199254740996.0));
    let e = |t: &str| p(t).unwrap_err();
    for t in ["1,2345", "12,34,567", "0,123", "1.234,567", "1,,234", ",123", "1234,567", "1,2345,678"] {
        assert_eq!(e(t), Error::BadGrouping, "{t}");
    }
    for t in ["", ".", "abc", "--5", "(-5)", "1.2.3", "1e", "1e5.5", "3/4%", "1 3/2", "- 5", "٣", "1/2/3", "nan", "inf", "(5", "5e+-3"] {
        assert_eq!(e(t), Error::BadNumeral, "{t}");
    }
    assert_eq!((e("1/0"), e("1e400"), e("1e10000000"), e(&"1".repeat(4097))), (Error::ZeroDenominator, Error::Overflow, Error::Overflow, Error::Overflow));
    assert_eq!(parse_number("1 234/567", &Style::grouped(" ", "."), &o), Err(Error::AmbiguousFraction));
    assert_eq!(parse_number("43 279.168 29", &Style::si(" ", "."), &o).unwrap().value, 43279.16829);
    assert_eq!(parse_number("1.16 82", &Style::si(" ", "."), &o), Err(Error::BadGrouping));
    let none = ParseOptions { percent: false, parentheses: false, fractions: false, scientific: false, currency_symbols: vec![] };
    for t in ["5%", "(5)", "1/2", "1e5", "$5"] {
        assert_eq!(parse_number(t, &us, &none), Err(Error::BadNumeral), "{t}");
    }
    let both = [us, de];
    match read_number("1,234", &both, &o).unwrap() {
        Reading::Ambiguous(r) => assert_eq!(r.iter().map(|(i, p)| (*i, p.value)).collect::<Vec<_>>(), [(0, 1234.0), (1, 1.234)]),
        r => panic!("{r:?}"),
    }
    assert!(matches!(read_number("1,234.5", &both, &o).unwrap(), Reading::Unique(p, i) if p.value == 1234.5 && i == [0]));
    assert!(matches!(read_number("12", &both, &o).unwrap(), Reading::Unique(p, i) if p.value == 12.0 && i == [0, 1]));
    assert_eq!(read_number("1,2345.6", &both, &o).unwrap(), Reading::Invalid(Error::BadGrouping));
    let col = |cells: &[&str]| parse_column(cells, &both, &["NA"], &o).unwrap();
    let c = col(&["1,234", "NA", "2,500", ""]);
    assert_eq!((c.verdict, c.values, c.counts, c.dominant), (Verdict::Ambiguous, None, vec![2, 2], vec![0, 1]));
    let c = col(&["1,234", "NA", "5.5"]);
    assert_eq!((c.verdict, c.values), (Verdict::Unique(0), Some(vec![Some(1234.0), None, Some(5.5)])));
    assert_eq!(c.counts, [2, 1]);
    assert_eq!((col(&["1", "2"]).verdict, col(&["1", "2"]).values.unwrap().len()), (Verdict::Equivalent, 2));
    let c = col(&["1.5", "x", "1,5", "2.5"]);
    assert_eq!((c.verdict, c.dominant, c.failures, c.values), (Verdict::Inconsistent, vec![0], vec![1, 2], None));
    assert_eq!(col(&["NA"]).verdict, Verdict::Empty);
    assert_eq!(read_number("1", &[], &o), Err(Error::BadStyle));
    assert_eq!(parse_column(&["1"], &vec![Style::plain(); 65], &[], &o).unwrap().counts, vec![1; 65]);
}

/// Any bits, any options: values or errors, never a panic; and what is shown reads back.
#[test]
fn any_input() {
    let mut s = 7u64;
    let mut next = move || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        s >> 7
    };
    let modes = [Mode::HalfEven, Mode::HalfUp, Mode::Down, Mode::Up, Mode::Floor, Mode::Ceiling];
    let ends = [0.0, -0.0, 5e-324, -5e-324, f64::MAX, f64::MIN, f64::MIN_POSITIVE, f64::NAN, f64::INFINITY, 1.0];
    for i in 0..4000 {
        let mut x = || if next() % 3 == 0 { ends[(next() % 10) as usize] } else { f64::from_bits(next() << 7 | next() % 128) };
        let (x, y, z) = (x(), x(), x());
        let r = Rounding { mode: modes[i % 6], basis: if i % 2 == 0 { Basis::Exact } else { Basis::AsPrinted }, negative_zero: i % 5 == 0 };
        if let Ok(q) = round_significant(x, i % 19, r) {
            assert_eq!(parse_number(&q.text, &Style::plain(), &ParseOptions::default()).map(|p| p.value.abs()).unwrap_or(f64::INFINITY), q.value.abs());
        }
        let _ = round_decimals(x, i as i32 - 2000, r);
        let _ = engineering(x, EngDigits::Places(i % 30), r);
        let _ = binary_prefix(x, EngDigits::Significant(i % 19), r);
        let _ = format_percent(x, i % 9, r, &Style::si(" ", "."), "%");
        let cells = [Some(x), Some(y), None, Some(z)];
        for o in [ColumnOptions::r_style(), ColumnOptions::pandas_style()] {
            let penalty = if i % 2 == 0 { i32::MIN } else { i32::MAX };
            let o = ColumnOptions { rounding: r, align: Align::Point, drop_trailing: i % 3 == 0, ..o };
            assert_eq!(format_column(&cells, &o).unwrap().cells.len(), 4);
            assert!(format_column(&cells, &ColumnOptions { notation: Notation::Narrower { penalty }, ..o }).is_ok());
        }
        assert!(format_matrix(&cells, &MatrixOptions::matlab_short()).is_ok());
        for exponent in [Exponent::Never, Exponent::Auto, Exponent::Fixed(i as i32 % 401)] {
            let o = UncertaintyOptions { exponent, rounding: r, ..UncertaintyOptions::default() };
            assert_eq!(format_uncertainty(x, y, &o).is_ok(), x.is_finite() && y.is_finite() && y > 0.0);
            let _ = format_uncertainty_asymmetric(x, y, z, &o);
        }
        for k in [i32::MIN, i32::MAX, 0] {
            if let Ok(d) = Dec::from_f64(x, r.basis) {
                let v = d.round_places(k, r.mode);
                let _ = (v.to_f64(), v.exponent(), v.to_fixed(3, true), v.round_significant(usize::MAX, r.mode));
            }
        }
        let text: String = (0..next() % 9).map(|_| b"01,.-() %/e$9"[(next() % 13) as usize] as char).collect();
        let _ = read_number(&text, &[Style::grouped(",", "."), Style::grouped(" ", ",")], &ParseOptions::default());
    }
}
