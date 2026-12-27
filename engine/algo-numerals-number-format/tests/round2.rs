//! Fixed numbers for the faults the first reviews found, and their neighbours. By hand from SPEC.md.
use tb_number_format::*;

fn some(xs: &[f64]) -> Vec<Option<f64>> {
    xs.iter().map(|&x| Some(x)).collect()
}

/// `Range` measures the cells with the decimals that are shown, `min_decimals` included.
#[test]
fn range_with_min_decimals() {
    let o = |min_decimals, max_width, trim| ColumnOptions {
        decimals: Decimals::Places { places: 0, trim },
        min_decimals,
        notation: Notation::Range { below: 1e-6, above: 1e6, max_width },
        align: Align::None,
        ..ColumnOptions::r_style()
    };
    let show = |xs: &[f64], o: &ColumnOptions| {
        let c = format_column(&some(xs), o).unwrap();
        (c.cells.join(" "), c.scientific, c.decimals, c.width)
    };
    for trim in [false, true] {
        assert_eq!(show(&[9999999.99, 0.5], &o(2, 10, trim)), ("9999999.99 0.50".into(), false, 2, 10));
        assert_eq!(show(&[0.5, -9999999.99], &o(2, 10, trim)), ("0.50 -9999999.99".into(), false, 2, 11));
        assert_eq!(show(&[-9999999.99, 0.5], &o(3, 11, trim)), ("-9999999.990 0.500".into(), false, 3, 12));
        // One character less allowed, or a real carry to 10000000.00: scientific.
        assert_eq!(show(&[9999999.99, 0.5], &o(2, 9, trim)), ("1e+07 5e-01".into(), true, 0, 5));
        assert_eq!(show(&[9999999.999], &o(2, 10, trim)), ("1e+07".into(), true, 0, 5));
    }
}

/// The power of ten of a matrix after a carry: the largest cell is never shown as 10.
#[test]
fn matrix_carry() {
    let o = MatrixOptions::matlab_short();
    let show = |xs: &[f64], o: &MatrixOptions| {
        let m = format_matrix(&some(xs), o).unwrap();
        (m.cells.join("|"), m.scale)
    };
    // (the doubles 1e-6 and 1e23 lie below the powers of ten, 9999.99999 rounds up)
    assert_eq!(show(&[1e-6, 2e-7], &o), ("1.0000|0.2000".into(), -6));
    assert_eq!(show(&[1e23, 1.5], &o), ("1.0000|0.0000".into(), 23));
    assert_eq!(show(&[9999.99999, 1.0], &o), ("1.0000|0.0001".into(), 4));
    assert_eq!(show(&[9999.4, 1.0], &o), ("9.9994|0.0010".into(), 3));
    // Directed modes: only the cell that is rounded away from zero carries.
    let m = |mode| MatrixOptions { rounding: Rounding::exact(mode), ..o.clone() };
    assert_eq!(show(&[-9999.99999, 1.0], &m(Mode::Floor)), ("-1.0000| 0.0001".into(), 4));
    assert_eq!(show(&[9999.99999, 1.0], &m(Mode::Floor)), ("9.9999|0.0010".into(), 3));
    assert_eq!(show(&[9999.99999, -1.0], &m(Mode::Ceiling)), (" 1.0000|-0.0001".into(), 4));
    assert_eq!(show(&[-9999.99999, 1.0], &m(Mode::Ceiling)), ("-9.9999| 0.0010".into(), 3));
}

/// Imaginary parts are rounded with their sign: floor of -0.25 is -0.3, of 0.25 it is 0.2.
#[test]
fn complex_directed() {
    let show = |mode, notation| {
        let o = ColumnOptions {
            decimals: Decimals::Places { places: 1, trim: false }, notation, rounding: Rounding::exact(mode), ..ColumnOptions::r_style()
        };
        format_complex_column(&some(&[-0.25, 0.25]), &some(&[-0.25, 0.25]), "i", &o).unwrap()[0].cells.join(" ")
    };
    assert_eq!(show(Mode::Floor, Notation::Fixed), "-0.3-0.3i  0.2+0.2i");
    assert_eq!(show(Mode::Ceiling, Notation::Fixed), "-0.2-0.2i  0.3+0.3i");
    assert_eq!(show(Mode::Down, Notation::Fixed), "-0.2-0.2i  0.2+0.2i");
    assert_eq!(show(Mode::Up, Notation::Fixed), "-0.3-0.3i  0.3+0.3i");
    // The carry of -9.96 to one decimal happens for floor only and widens the field.
    let o = |mode| ColumnOptions {
        decimals: Decimals::Places { places: 1, trim: false }, notation: Notation::Fixed, rounding: Rounding::exact(mode), ..ColumnOptions::r_style()
    };
    let one = |mode| format_complex_column(&some(&[1.0]), &some(&[-9.96]), "i", &o(mode)).unwrap()[0].cells[0].clone();
    assert_eq!((one(Mode::Floor), one(Mode::Ceiling)), ("1.0-10.0i".into(), "1.0-9.9i".into()));
}

/// A text that one style understands in two ways, or beyond the range, is not settled by another style.
#[test]
fn nothing_settled_silently() {
    let (us, de, blank) = (Style::grouped(",", "."), Style::grouped(".", ","), Style::grouped(" ", ","));
    let o = ParseOptions::default();
    let read = |t: &str, s: &[Style]| read_number(t, s, &o).unwrap();
    let col = |cells: &[&str], s: &[Style]| {
        let c = parse_column(cells, s, &[], &o).unwrap();
        (c.verdict, c.counts, c.dominant, c.failures, c.values)
    };
    for s in [[us.clone(), blank.clone()], [blank.clone(), us.clone()]] {
        assert_eq!(read("1 234/567", &s), Reading::Invalid(Error::AmbiguousFraction));
        assert_eq!(col(&["1 234/567", "1 100/200"], &s).0, Verdict::Ambiguous);
    }
    let two = [us.clone(), blank.clone()];
    assert_eq!(col(&["1 234/567", "1 100/200"], &two), (Verdict::Ambiguous, vec![2, 0], vec![0], vec![], None));
    // Another cell excludes the blank style: 1.5 is no number there.
    assert_eq!(col(&["1 100/200", "1.5"], &two), (Verdict::Unique(0), vec![2, 0], vec![0], vec![], Some(vec![Some(1.5), Some(1.5)])));
    // No style reads the cell: the column has no reading at all.
    assert_eq!(col(&["1 234/567", "7"], &two[1..]), (Verdict::Inconsistent, vec![1], vec![0], vec![0], None));
    // Not a group: four digits before the blank, or a leading zero. Then there is one meaning.
    for (t, v) in [("1234 100/200", 1234.5), ("0 100/200", 0.5), ("1 10/20", 1.5)] {
        assert_eq!(parse_number(t, &blank, &o).unwrap().value, v, "{t}");
        assert!(matches!(read(t, &two), Reading::Unique(p, i) if p.value == v && i == [0, 1]), "{t}");
    }
    // 1234e306 is beyond the doubles, 1.234e306 is not.
    let both = [us, de];
    assert_eq!(read("1,234e306", &both), Reading::Invalid(Error::Overflow));
    assert_eq!(col(&["1,234e306"], &both), (Verdict::Ambiguous, vec![0, 1], vec![1], vec![], None));
    assert_eq!(col(&["1e400"], &both).0, Verdict::Inconsistent);
    assert!(matches!(read("1,234e305", &both), Reading::Ambiguous(r) if r.len() == 2));
}

/// The limit of a p-value is shown as it was written, in both bases.
#[test]
fn p_value_limits() {
    for basis in [Basis::Exact, Basis::AsPrinted] {
        let o = |limit, leading_zero| PValueOptions {
            places: 4, limit, leading_zero, rounding: Rounding { basis, ..Rounding::default() }, ..PValueOptions::default()
        };
        let show = |p, limit| format_p_value(p, &o(limit, true)).unwrap();
        assert_eq!([0.001, 0.01, 0.05, 0.1].map(|l| show(1e-5, l)), ["< 0.001", "< 0.01", "< 0.05", "< 0.1"]);
        assert_eq!(format_p_value(1e-5, &o(0.05, false)).unwrap(), "< .05");
        // The double below the limit is below it, the limit itself is not.
        assert_eq!((show(0.05f64.next_down(), 0.05), show(0.05, 0.05)), ("< 0.05".into(), "0.0500".into()));
    }
}

#[test]
fn marks() {
    for m in ["é", "д", "٣", "５", "½", "x", "7"] {
        assert_eq!(format_number(1234.5, 1, Rounding::default(), &Style::grouped(",", m)), Err(Error::BadStyle), "{m}");
        assert_eq!(Style::grouped(m, ".").apply("1"), Err(Error::BadStyle), "{m}");
        assert_eq!(Style { fraction_separator: m.into(), ..Style::plain() }.apply("1"), Err(Error::BadStyle), "{m}");
        assert_eq!(Style { minus: m.into(), ..Style::plain() }.apply("1"), Err(Error::BadStyle), "{m}");
    }
    // Arabic marks, the Swiss apostrophe and a narrow blank stay allowed.
    assert_eq!(Style::grouped("\u{66c}", "\u{66b}").apply("1234.5").unwrap(), "1\u{66c}234\u{66b}5");
    assert_eq!(Style::grouped("\u{2019}", ".").apply("1234.5").unwrap(), "1\u{2019}234.5");
    assert_eq!(Style::grouped("\u{202f}", ",").apply("1234.5").unwrap(), "1\u{202f}234,5");
    // A blank as minus sign would read back as plus.
    for m in ["", " ", "\u{a0}", "\u{202f}", " \u{a0}"] {
        assert_eq!(Style { minus: m.into(), ..Style::plain() }.apply("-52.16"), Err(Error::BadStyle), "{m:?}");
    }
}

#[test]
fn width_with_separators() {
    let wide = |group: &str| ColumnOptions {
        notation: Notation::Fixed, rounding: Rounding::as_printed(Mode::HalfEven), align: Align::None,
        style: Style { group_separator: group.into(), first_group: 1, next_groups: 1, ..Style::plain() },
        ..ColumnOptions::r_style()
    };
    // 301 digits and 300 separators of 8 bytes
    let c = format_column(&[Some(1e300)], &wide("________")).unwrap();
    assert_eq!((c.cells[0].len(), c.width), (2701, 2701));
}

/// `Narrower` compares before `min_decimals`: 99999.6 without decimals is 100000, wider than 1e+05.
#[test]
fn narrower_with_min_decimals() {
    let o = |penalty| ColumnOptions {
        decimals: Decimals::Places { places: 0, trim: false }, min_decimals: 2, notation: Notation::Narrower { penalty }, ..ColumnOptions::r_style()
    };
    assert_eq!(format_column(&[Some(99999.6)], &o(0)).unwrap().cells, ["1e+05"]);
    assert_eq!(format_column(&[Some(99999.6)], &o(1)).unwrap().cells, ["99999.60"]);
}

#[test]
fn currency_gap() {
    let c = Currency { symbol: "CHF".into(), position: SymbolPosition::Before, gap: " ".into(), minor_digits: 2, negative: NegativeForm::Minus };
    let s = Style::grouped("\u{2019}", ".");
    assert_eq!(format_currency(-1234.5, &c, Rounding::default(), &s).unwrap(), "-CHF 1\u{2019}234.50");
    assert_eq!(format_currency_minor(123450, &c, &s).unwrap(), "CHF 1\u{2019}234.50");
}
