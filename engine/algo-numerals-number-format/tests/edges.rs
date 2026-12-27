//! Fixed numbers at the ends of ranges and limits: found by changing every constant and comparison in src/ in turn
//! (check/number_format_changes.py, `every`). By hand from SPEC.md; no published values here.
use tb_number_format::*;
use std::cmp::Ordering;

fn he() -> Rounding {
    Rounding::default()
}
fn show(xs: &[f64], o: &ColumnOptions) -> String {
    format_column(&xs.iter().map(|&x| Some(x)).collect::<Vec<_>>(), o).unwrap().cells.join("|")
}

#[test]
fn decimals_ends() {
    let small = Dec::from_f64(0.001, Basis::AsPrinted).unwrap();
    let zero = Dec::from_i128(0);
    assert_eq!((small.cmp_abs(&zero), zero.cmp_abs(&small), zero.is_negative()), (Ordering::Greater, Ordering::Less, false));
    assert_eq!((small.to_fixed(1_000_001, false).unwrap().len(), small.to_fixed(i32::MAX as usize - 2, false)), (1_000_003, Err(Error::TooLarge)));
    let ten_to = |k: i32| Dec::from_i128(1).round_places(-k, Mode::Up).to_fixed(0, false).map(|t| t.len());
    assert_eq!((ten_to(1_000_000), ten_to(i32::MAX - 2)), (Ok(1_000_001), Err(Error::TooLarge)));
    for r in [Rounding::exact(Mode::HalfEven), Rounding::as_printed(Mode::HalfEven)] {
        assert_eq!(round_decimals(-0.001, 2, r).unwrap().text, "0.00");
    }
}

#[test]
fn style_ends() {
    let s = Style { first_group: 2, next_groups: 3, ..Style::grouped(",", ".") };
    assert_eq!(s.apply("1234567").unwrap(), "12,345,67");
    assert_eq!(Style { first_group: 0, ..s.clone() }.apply("1"), Err(Error::BadStyle));
    assert_eq!((Style::grouped("________", ".").apply("1234").unwrap().len(), Style::grouped("_________", ".").apply("1")), (12, Err(Error::BadStyle)));
    let long = "1".repeat(2_000_001);
    assert_eq!(Style::grouped(",", ".").apply(&long).unwrap().len(), 2_666_667);
    let c = Currency { symbol: "$".into(), position: SymbolPosition::Before, gap: "".into(), minor_digits: 18, negative: NegativeForm::Minus };
    assert_eq!(format_currency_minor(-5, &c, &s).unwrap(), "-$0.000000000000000005");
    assert_eq!(format_currency(0.5, &c, he(), &s).unwrap(), "$0.500000000000000000");
    assert_eq!([101, 111, 113, 1011, -12].map(ordinal), ["101st", "111th", "113th", "1011th", "-12th"]);
}

#[test]
fn prefix_ends() {
    assert_eq!((format_bytes(1000, false, 3).unwrap(), format_bytes(1000, true, 3).unwrap()), ("1.00 kB".into(), "1000 B".into()));
    let s = engineering(1500.0, EngDigits::Significant(2), he()).unwrap();
    assert_eq!((s.e_notation(9), s.e_notation(12)), ("1.5e+000000003".into(), "1.5e+000000003".into()));
}

#[test]
fn column_ends() {
    let r = ColumnOptions::r_style();
    // 1200000 has 7 characters like 1.2e+06, 12000000 has one more than 1.2e+07.
    assert_eq!((show(&[1.2e6], &r), show(&[1.2e7], &r)), ("1200000".into(), "1.2e+07".into()));
    let o = |exponent_digits, penalty| ColumnOptions { exponent_digits, notation: Notation::Narrower { penalty }, ..r.clone() };
    // One digit in the exponent: 1e+9 has 4 characters against 10, 1e+10 has 5 against 11.
    assert_eq!([(1e9, 5), (1e9, 6), (1e10, 5), (1e10, 6)].map(|(x, p)| show(&[x], &o(1, p))), ["1e+9", "1000000000", "1e+10", "10000000000"]);
    assert_eq!(show(&[1e10], &o(9, 0)), "10000000000");
    assert_eq!(format_column(&[Some(1.0)], &o(10, 0)), Err(Error::BadDigits));
    // 9.9e99 without decimals is 1e+100, 6 characters; in fixed notation it has 100.
    let p = |penalty| ColumnOptions { decimals: Decimals::Places { places: 0, trim: false }, ..o(2, penalty) };
    assert_eq!((show(&[9.9e99], &p(93)).as_str(), show(&[9.9e99], &p(94)).len()), ("1e+100", 100));
    let w = |max_width| ColumnOptions { notation: Notation::Range { below: 0.0, above: 1e6, max_width }, ..p(0) };
    assert_eq!((show(&[1234567.0], &w(7)), show(&[1234567.0], &w(6))), ("1234567".into(), "1e+06".into()));
    // pandas 3.1.2 (black box): Series([-0.0, 1.5]).to_string() shows -0.0.
    assert_eq!(show(&[-0.0, 1.5], &ColumnOptions::pandas_style()), "-0.0| 1.5");
    for align in [Align::None, Align::Right, Align::Point] {
        let o = ColumnOptions { align, missing: "".into(), ..r.clone() };
        assert_eq!((format_column(&[], &o).unwrap().width, format_column(&[None], &o).unwrap().width), (0, 0));
        assert_eq!(show(&[1.0, 20.0], &o), if align == Align::None { "1|20" } else { " 1|20" });
    }
}

/// The widths count every mark, and padding to the point can make a cell longer than any was.
#[test]
fn widths_count_every_mark() {
    let mark = |c: char| c.to_string().repeat(8);
    let style = Style { minus: mark('~'), group_separator: mark('_'), fraction_separator: mark('^'), decimal_mark: mark(':'), first_group: 1, next_groups: 1, ..Style::plain() };
    let base = ColumnOptions { align: Align::None, rounding: Rounding::as_printed(Mode::HalfEven), style, ..ColumnOptions::r_style() };
    let fixed = ColumnOptions { notation: Notation::Fixed, ..base.clone() };
    let places = Decimals::Places { places: 1100, trim: false };
    let grouped_from = |min_grouped_digits| ColumnOptions { style: Style { min_grouped_digits, ..fixed.style.clone() }, ..fixed.clone() };
    for (x, bytes, o) in [
        // minus, 301 digits, 300 separators
        (-1e300, 8 + 301 + 2400, fixed.clone()),
        // minus, digit, mark, 1100 digits, 366 separators; the exponent e~~~~~~~~300
        (-1.5, 8 + 1 + 8 + 1100 + 2928, ColumnOptions { decimals: places, ..fixed.clone() }),
        (-1.5e-300, 8 + 1 + 8 + 1100 + 2928 + 1 + 8 + 3, ColumnOptions { decimals: places, notation: Notation::Scientific, ..base }),
        // grouped from as many digits on as there are
        (-1e300, 8 + 301 + 2400, grouped_from(301)),
        (-1.5, 8 + 1 + 8 + 1100 + 2928, ColumnOptions { decimals: places, ..grouped_from(1100) }),
    ] {
        assert_eq!(format_column(&[Some(x)], &o).unwrap().width, bytes);
    }
    let o = ColumnOptions { align: Align::Point, nan: "".into(), missing: "w".repeat(2000), min_decimals: 1100, notation: Notation::Fixed, ..ColumnOptions::r_style() };
    // The word ends where the integers end: 2000 + 1101 characters, though no cell is longer than 2000.
    let cells = [None, Some(1.5), Some(f64::NAN)];
    assert_eq!(format_column(&cells, &o).map(|c| c.width), Ok(3101));
    assert_eq!(format_column(&cells, &ColumnOptions { align: Align::None, ..o }).map(|c| c.width), Ok(2000));
}

/// More digits, decimals and exponents than a double has: zeros, or its exact digits.
#[test]
fn no_limit_below_the_arithmetic() {
    let tenth = "0.1000000000000000055511151231257827021181583404541015625";
    assert_eq!(round_significant(0.1, 55, he()).unwrap().text, tenth);
    assert_eq!(round_decimals(0.1, 3000, he()).unwrap().text, format!("{tenth:0<3002}"));
    let up = round_decimals(1.0, -1000, Rounding::exact(Mode::Up)).unwrap();
    assert_eq!((up.text.len(), up.value), (1001, f64::INFINITY));
    assert_eq!((round_decimals(1.0, MOST + 1, he()), round_decimals(1.0, -MOST - 1, he())), (Err(Error::BadDigits), Err(Error::BadDigits)));
    assert_eq!(round_decimals(1.0, -MOST, he()).unwrap().text, "0");
}

#[test]
fn uncertainty_ends() {
    // The average 0.3505 of 0.351 and 0.35, rounded up.
    let o = UncertaintyOptions { error_mode: Mode::Up, form: ErrorForm::PlusMinus, ..UncertaintyOptions::default() };
    assert_eq!(format_uncertainty_asymmetric(1.0, 0.351, 0.35, &o).unwrap().text, "1.00 ± 0.36");
    let fixed = |k| format_uncertainty(1.0, 0.25, &UncertaintyOptions { exponent: Exponent::Fixed(k), ..o.clone() }).map(|u| u.exponent);
    assert_eq!([-MOST - 1, -401, 401, MOST + 1].map(fixed), [Err(Error::BadDigits), Ok(-401), Ok(401), Err(Error::BadDigits)]);
    let p = |limit| format_p_value(0.5, &PValueOptions { limit, ..PValueOptions::default() });
    assert_eq!((p(1.0).unwrap().as_str(), p(0.0), p(-0.5), p(2.0), p(f64::NAN)), ("< 1", BAD, BAD, BAD, BAD));
}
const MOST: i32 = MAX_PLACES as i32;
const BAD: Result<String, Error> = Err(Error::BadProbability);

#[test]
fn reading_ends() {
    let (us, o) = (Style::grouped(",", "."), ParseOptions::default());
    let v = |t: &str| parse_number(t, &us, &o).map(|p| p.value);
    // The place of the last digit is an i32.
    assert_eq!((v("5e0"), v("5e+00"), v("0e2147483645"), v("0e2147483646")), (Ok(5.0), Ok(5.0), Ok(0.0), Err(Error::TooLarge)));
    assert_eq!((v("5e-2147483645"), v("5e-2147483649"), v("5e2147483645"), v("5e10000000000")), (Ok(0.0), Err(Error::TooLarge), Err(Error::Overflow), Err(Error::TooLarge)));
    assert_eq!((v(&format!("{:0>5000}", 5)), v(&format!("0.{:0>50000}e50000", 5))), (Ok(5.0), Ok(5.0)));
    // Fractions just above the middle of two doubles: 1 + 2^-53 and a little, 2^59 + 64 + 2.
    assert_eq!(v("900719925474099301/900719925474099200"), Ok(1.0000000000000002));
    assert_eq!(v("576460752303423554/1"), Ok(576460752303423616.0));
    for t in ["1/+5", "+1 +1/2", "x/2", "1/x", "x 1/2", "/2", "1/", "1 2/2"] {
        assert_eq!(v(t), Err(Error::BadNumeral), "{t}");
    }
    let (n18, n19) = ("1".repeat(18), "1".repeat(19));
    assert_eq!((v(&format!("{n18}/{n18}")), v(&format!("{n18} 0/{n18}"))), (Ok(1.0), Ok(111111111111111111.0)));
    for t in [format!("{n19}/2"), format!("2/{n19}"), format!("{n19} 1/2")] {
        assert_eq!(v(&t), Err(Error::TooLarge), "{t}");
    }
    let q = parse_number("1/2", &us, &o).unwrap();
    assert_eq!((q.grouped, q.percent, q.parentheses, q.scientific, q.currency, q.places), (false, false, false, false, false, 0));
    let si = |t: &str| parse_number(t, &Style::si(" ", "."), &o).map(|p| p.value);
    assert_eq!((si("3.141 5"), si("3.141 592"), si("3.141 5926")), (Ok(3.1415), Ok(3.141592), Err(Error::BadGrouping)));
    // The error of the first style.
    let de = Style::grouped(".", ",");
    let e = |s: [&Style; 2]| read_number("x1,2345", &s.map(Style::clone), &o).unwrap();
    assert_eq!((e([&us, &de]), e([&de, &us])), (Reading::Invalid(Error::BadGrouping), Reading::Invalid(Error::BadNumeral)));
    assert!(matches!(read_number("1", &vec![us.clone(); 100], &o), Ok(Reading::Unique(_, i)) if i.len() == 100));
    let c = parse_column(&["x"], &[us], &[], &o).unwrap();
    assert_eq!((c.verdict, c.counts, c.dominant, c.failures, c.values), (Verdict::Inconsistent, vec![0], vec![], vec![0], None));
}
