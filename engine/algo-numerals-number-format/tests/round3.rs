//! Fixed numbers for the points of the second reviews and their neighbours. By hand from SPEC.md.
use tb_number_format::*;

fn us() -> Style {
    Style::grouped(",", ".")
}
fn with(symbols: &[&str]) -> ParseOptions {
    ParseOptions { currency_symbols: symbols.iter().map(|s| s.to_string()).collect(), ..ParseOptions::default() }
}

/// One symbol may begin or end another: the longest that fits is meant, whatever the order of the list.
#[test]
fn longest_currency_symbol() {
    let value = |t: &str, symbols: &[&str]| parse_number(t, &us(), &with(symbols)).map(|p| (p.value, p.currency));
    for symbols in [["Rs", "Rs."], ["Rs.", "Rs"]] {
        for (t, v) in [
            ("Rs.500", 500.0), ("Rs500", 500.0), ("Rs.1,500", 1500.0), ("Rs.500.00", 500.0), ("Rs. 500", 500.0), ("Rs .5", 0.5), ("Rs..5", 0.5),
            ("-Rs.500", -500.0), ("Rs.-500", -500.0), ("(Rs.500)", -500.0), ("500 Rs.", 500.0), ("500Rs", 500.0), ("-1.5 Rs.", -1.5),
        ] {
            assert_eq!(value(t, &symbols), Ok((v, true)), "{t} {symbols:?}");
        }
        assert_eq!(value("500", &symbols), Ok((500.0, false)));
        assert_eq!(value("Rs.", &symbols), Err(Error::BadNumeral));
        assert!(matches!(read_number("Rs.500", &[us()], &with(&symbols)), Ok(Reading::Unique(p, _)) if p.value == 500.0));
        let c = parse_column(&["Rs.500", "Rs.750", "Rs.125"], &[us()], &[], &with(&symbols)).unwrap();
        assert_eq!((c.verdict, c.values), (Verdict::Unique(0), Some(vec![Some(500.0), Some(750.0), Some(125.0)])));
        // What format_currency writes is read back.
        let c = Currency { symbol: "Rs.".into(), position: SymbolPosition::Before, gap: "".into(), minor_digits: 0, negative: NegativeForm::Parentheses };
        let t = format_currency(-500.0, &c, Rounding::default(), &us()).unwrap();
        assert_eq!((t.as_str(), value(&t, &symbols)), ("(Rs.500)", Ok((-500.0, true))));
    }
    for symbols in [["$", "US$"], ["US$", "$"]] {
        assert_eq!([value("5 US$", &symbols), value("US$5", &symbols), value("$5", &symbols), value("5$", &symbols)], [Ok((5.0, true)); 4]);
        assert_eq!(value("$5 US$", &symbols), Err(Error::BadNumeral));
    }
    // Empty symbols are passed over; without "Rs." in the list the point is a decimal mark, as in $.50.
    assert_eq!((value("5", &["", "$"]), value("Rs.500", &["Rs"]), value("$.50", &["$"])), (Ok((5.0, false)), Ok((0.5, true)), Ok((0.5, true))));
}

/// Reading trims the text, so a minus sign must not begin with a blank; one that ends with a blank is read back.
#[test]
fn minus_with_blanks() {
    for m in [" ~", "\u{a0}-", "\u{202f}\u{2212}"] {
        let s = Style { minus: m.into(), ..us() };
        assert_eq!((s.apply("-5"), parse_number("-5", &s, &with(&[]))), (Err(Error::BadStyle), Err(Error::BadStyle)), "{m:?}");
    }
    // An empty one, also where both separators are set.
    assert_eq!(Style { minus: "".into(), ..Style::si(" ", ".") }.apply("5"), Err(Error::BadStyle));
    let s = Style { minus: "~ ".into(), ..us() };
    assert_eq!((s.apply("-5e-3").unwrap().as_str(), parse_number("~ 5e~ 3", &s, &with(&[])).unwrap().value), ("~ 5e~ 3", -0.005));
}

/// Forms that SPEC.md names for reading.
#[test]
fn forms_read() {
    let value = |t: &str| parse_number(t, &us(), &with(&[])).map(|p| p.value);
    assert_eq!([".5", "5.", "007", "\u{2212}5", "-5"].map(value), [0.5, 5.0, 7.0, -5.0, -5.0].map(Ok));
    let s = Style { minus: "~".into(), ..us() };
    assert_eq!(["~5", "-5", "\u{2212}5"].map(|t| parse_number(t, &s, &with(&[])).unwrap().value), [-5.0; 3]);
    assert_eq!((value("1/2"), value("5%"), value("1/2%")), (Ok(0.5), Ok(0.05), Err(Error::BadNumeral)));
    // Both are 0 as doubles, but the decimals written differ.
    assert!(matches!(read_number("7.150e-2190", &[us(), Style::grouped(".", ",")], &with(&[])), Ok(Reading::Ambiguous(r)) if r.iter().all(|(_, p)| p.value == 0.0)));
}

#[test]
fn complex_details() {
    let o = ColumnOptions::r_style();
    // The present part of a cell with a missing part does not count for the common format.
    let [a, b] = format_complex_column(&[Some(1.23456), Some(1.0)], &[None, Some(2.0)], "i", &o).unwrap();
    assert_eq!((a.cells.join("|").as_str(), a.decimals, b.decimals, a.width), ("  NA|1+2i", 0, 0, 4));
    // The text for zeros has no sign, so it is joined by a plus.
    let one = |zero: Option<&str>| {
        let o = ColumnOptions {
            decimals: Decimals::Places { places: 1, trim: false }, zero: zero.map(String::from),
            rounding: Rounding { negative_zero: true, ..Rounding::default() }, ..o.clone()
        };
        format_complex_column(&[Some(1.0)], &[Some(-0.0)], "i", &o).unwrap()[0].cells[0].clone()
    };
    assert_eq!((one(None), one(Some("0"))), ("1.0-0.0i".into(), "1.0+0i".into()));
    // Align::Point pads each part on its own, before the unit.
    let p = ColumnOptions { align: Align::Point, decimals: Decimals::Places { places: 1, trim: false }, ..o };
    let [a, _] = format_complex_column(&[Some(1.0), Some(-10.0)], &[Some(f64::NAN), Some(2.5)], "i", &p).unwrap();
    assert_eq!(a.cells, ["  1.0+NaN  i", "-10.0+  2.5i"]);
}

/// Every error has its own message.
#[test]
fn messages() {
    use Error::*;
    let all = [
        NonFinite, BadDigits, BadStyle, BadNumeral, BadGrouping, ZeroDenominator, AmbiguousFraction, Overflow, BadUncertainty, BadProbability,
        LengthMismatch, TooLarge, Interrupted,
    ];
    let texts: std::collections::BTreeSet<String> = all.iter().map(|e| e.to_string()).collect();
    assert_eq!((texts.len(), BadNumeral.to_string()), (13, "not a number".into()));
}
