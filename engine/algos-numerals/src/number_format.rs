//! Rounding, writing and reading numbers for tables (engine/algo-numerals-number-format), for
//! lib/_packs/numerals_number_format.py.
//!
//! Texts go in as one array of UTF-8 with the byte 0xFF, which UTF-8 never has, between them; they come out as one with
//! a separator that the Python side has chosen because none of its texts contains it.

use algohost::*;
use tb_number_format::*;

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Interrupted => STOPPED,
        LengthMismatch => HOST,
        NonFinite => own(0),
        BadDigits => own(1),
        BadStyle => own(2),
        BadNumeral => own(3),
        BadGrouping => own(4),
        ZeroDenominator => own(5),
        AmbiguousFraction => own(6),
        Overflow => own(7),
        BadUncertainty => own(8),
        BadProbability => own(9),
        TooLarge => own(10),
    }
}

/// `f` with the host's Stop in the pack's loops.
fn run<T>(f: impl FnOnce() -> Result<T, Error>) -> Result<T, i32> {
    with_stop(stop, f).map_err(code)
}

/// Every 256 steps of a loop here.
fn poll(i: usize) -> Result<(), i32> {
    if i & 255 == 0 && stop() { Err(STOPPED) } else { Ok(()) }
}

fn mode(m: f64) -> Result<Mode, i32> {
    use Mode::*;
    [HalfEven, HalfUp, Down, Up, Floor, Ceiling].get(m as usize).copied().ok_or(HOST)
}

fn rounding(m: f64, printed: f64, negative_zero: f64) -> Result<Rounding, i32> {
    let basis = if printed != 0.0 { Basis::AsPrinted } else { Basis::Exact };
    Ok(Rounding { mode: mode(m)?, basis, negative_zero: negative_zero != 0.0 })
}

fn text(b: &[u8]) -> Result<&str, i32> {
    std::str::from_utf8(b).map_err(|_| HOST)
}

fn texts<const N: usize>(b: &[u8]) -> Result<[String; N], i32> {
    let all: Vec<String> = b.split(|&c| c == 0xff).map(|t| text(t).map(String::from)).collect::<Result<_, _>>()?;
    all.try_into().map_err(|_| HOST)
}

/// From the texts decimal mark, group separator, fraction separator, minus and the numbers first group, next groups,
/// least number of digits grouped.
fn style(t: &[String], n: &[f64]) -> Result<Style, i32> {
    let ([decimal, group, fraction, minus], &[first, next, least]) = (t, n) else { return Err(HOST) };
    Ok(Style {
        decimal_mark: decimal.clone(),
        group_separator: group.clone(),
        first_group: first as usize,
        next_groups: next as usize,
        min_grouped_digits: least as usize,
        fraction_separator: fraction.clone(),
        minus: minus.clone(),
    })
}

fn mask(x: Vec<f64>, missing: Option<&[u8]>) -> Result<Vec<Option<f64>>, i32> {
    match missing {
        None => Ok(x.into_iter().map(Some).collect()),
        Some(m) if m.len() == x.len() => Ok(x.into_iter().zip(m).map(|(x, &m)| (m == 0).then_some(x)).collect()),
        _ => Err(HOST),
    }
}

/// The cells in one array.
fn joined(cells: Vec<String>, separator: &str) -> Result<Vec<u8>, i32> {
    let mut out = Vec::with_capacity(cells.iter().map(|c| c.len() + separator.len()).sum());
    for (i, c) in cells.into_iter().enumerate() {
        poll(i)?;
        if i > 0 {
            out.extend_from_slice(separator.as_bytes());
        }
        out.extend_from_slice(c.as_bytes());
    }
    Ok(out)
}

fn give_bytes(call: &mut Call, v: Vec<u8>) -> Result<(), i32> {
    let n = v.len();
    call.give(Array::U8(v), &[n])
}

/// The nearest doubles of rounded numbers.  Array: x.  Numbers: 1 for significant digits, digits, mode, basis.
/// Results: the values (a NaN or an infinity stays as it is), and the decimal exponents floor(log10|x|) before the
/// rounding, in the basis (0 for 0, NaN and the infinities).
pub const ROUND: Kernel = Kernel {
    name: "round",
    what: "Rounding to digits",
    // (the results; the digits of one number, 767 at most, and some room for the heap's own)
    need: |_, len| {
        let n = len.first().copied().unwrap_or(0.0);
        Need { work: 16.0 * n + 65536.0, largest: 8.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let [significant, digits, m, printed] = call.numbers()?;
        let r = rounding(m, printed, 0.0)?;
        if digits.abs() > MAX_PLACES as f64 || (significant != 0.0 && digits < 1.0) {
            return Err(code(Error::BadDigits));
        }
        let x = call.f64s(0)?;
        let (mut values, mut exponents) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
        for (i, &x) in x.iter().enumerate() {
            poll(i)?;
            let Ok(v) = Dec::from_f64(x, r.basis) else {
                values.push(x);
                exponents.push(0.0);
                continue;
            };
            let w = if significant != 0.0 { v.round_significant(digits as usize, r.mode) } else { v.round_places(digits as i32, r.mode) };
            values.push(w.to_f64());
            exponents.push(v.exponent() as f64);
        }
        call.give_f64s(values)?;
        call.give_f64s(exponents)
    },
};

/// A column in one format.  Arrays: the numbers, 1 where one is missing (or None), the imaginary parts (or None), the
/// texts: separator, missing, nan, inf, zero, unit, and a style's four.  Numbers: kind of digits (0 significant, 1 places,
/// 2 places without common zeros), digits, least decimals, notation (0 fixed, 1 scientific, 2 the narrower, 3 a range) and
/// its three parameters, mode, basis, negative zero, exponent digits, whether to drop zeros, alignment (0 none, 1 right,
/// 2 on the point), whether zero has a text, the style's three, and the most bytes of a cell (of a part, if complex) before
/// it is padded.  Results: the cells; width, scientific, decimals, significant digits, for each part.
pub const COLUMN: Kernel = Kernel {
    name: "column",
    what: "Formatting a column",
    // A part, with c bytes a cell at most: the numbers as options 16, a String 12, widths and signs 9.  Its text is made
    // plain and then styled, in a string that doubles: 2c + 24.  Padded it has w bytes, c or, on the point, 2c, in another
    // that doubles: 2w + 24; the unpadded ones are free by then, but in pieces that may be too small.  A complex column has
    // two such parts and both numbers as options once more, and joined cells of j = 2w + c bytes (c has the unit's and the minus sign's), made and
    // padded: 4j + 48 and widths 4.  At the end the cells in one array: a cell and a separator of 4 bytes at most.
    need: |x, len| {
        let (&[n, _, im, _], Some(&c)) = (len, x.last()) else { return Need::default() };
        let w = if x.get(12) == Some(&2.0) { 2.0 * c } else { c };
        let part = 37.0 + (2.0 * c + 24.0) + (2.0 * w + 24.0);
        let (cells, j) = if im > 0.0 { (2.0 * part + 32.0 + 4.0 * (2.0 * w + c) + 52.0, 2.0 * w + c) } else { (part, w) };
        // (the digits and texts in the making: a few cells)
        Need { work: n * (cells + j + 4.0) + 8.0 * (c + w + j), largest: (n * (j + 4.0)).max(16.0 * n).max(2.0 * j), results: n * (j + 4.0) }
    },
    run: |call| {
        let [kind, digits, min_decimals, notation, p, q, s, m, printed, negative_zero, exponent_digits, trailing, align, has_zero, first, next, least, _] = call.numbers()?;
        let t: [String; 10] = texts(&call.u8s(3)?)?;
        let [separator, missing, nan, inf, zero, unit, ..] = &t;
        let options = ColumnOptions {
            decimals: match kind as u32 {
                0 => Decimals::Significant(digits as usize),
                k => Decimals::Places { places: digits as usize, trim: k == 2 },
            },
            min_decimals: min_decimals as usize,
            notation: match notation as u32 {
                0 => Notation::Fixed,
                1 => Notation::Scientific,
                2 => Notation::Narrower { penalty: p as i32 },
                _ => Notation::Range { below: p, above: q, max_width: s as usize },
            },
            rounding: rounding(m, printed, negative_zero)?,
            exponent_digits: exponent_digits as usize,
            missing: missing.clone(),
            nan: nan.clone(),
            inf: inf.clone(),
            zero: (has_zero != 0.0).then(|| zero.clone()),
            drop_trailing: trailing != 0.0,
            align: match align as u32 {
                0 => Align::None,
                1 => Align::Right,
                _ => Align::Point,
            },
            style: style(&t[6..], &[first, next, least])?,
        };
        let gone = call.u8s_or_none(1)?;
        let re = mask(call.f64s(0)?, gone.as_deref())?;
        let about = |c: &Column| [c.width as f64, c.scientific as u8 as f64, c.decimals as f64, c.significant as f64];
        let (cells, numbers) = match call.f64s_or_none(2)? {
            None => {
                let c = run(|| format_column(&re, &options))?;
                let numbers = about(&c).to_vec();
                (c.cells, numbers)
            }
            Some(im) => {
                let im = mask(im, gone.as_deref())?;
                let [a, b] = run(|| format_complex_column(&re, &im, unit, &options))?;
                let numbers = [about(&a), about(&b)].concat();
                (a.cells, numbers)
            }
        };
        drop(re);
        give_bytes(call, joined(cells, separator)?)?;
        call.give_f64s(numbers)
    },
};

/// A matrix's cells (in any order) with one power of ten.  Arrays: the numbers, 1 where one is missing (or None), the
/// texts: separator, zero, missing, nan, inf.  Numbers: places, low, high, integer limit, mode, basis, negative zero,
/// whether zero has a text, the most bytes of a cell.  Results: the cells; width and the power.
pub const MATRIX: Kernel = Kernel {
    name: "matrix",
    what: "Formatting a matrix",
    // (as a part of a column, padded on the left, without a style)
    need: |x, len| {
        let (&[n, _, _], Some(&c)) = (len, x.last()) else { return Need::default() };
        Need { work: n * (37.0 + 2.0 * (2.0 * c + 24.0) + c + 4.0) + 16.0 * c, largest: (n * (c + 4.0)).max(16.0 * n).max(2.0 * c), results: n * (c + 4.0) }
    },
    run: |call| {
        let [places, low, high, integer_limit, m, printed, negative_zero, has_zero, _] = call.numbers()?;
        let [separator, zero, missing, nan, inf]: [String; 5] = texts(&call.u8s(2)?)?;
        let options = MatrixOptions {
            places: places as usize,
            low,
            high,
            integer_limit,
            rounding: rounding(m, printed, negative_zero)?,
            zero: (has_zero != 0.0).then_some(zero),
            missing,
            nan,
            inf,
        };
        let gone = call.u8s_or_none(1)?;
        let x = mask(call.f64s(0)?, gone.as_deref())?;
        let got = run(|| format_matrix(&x, &options))?;
        drop(x);
        give_bytes(call, joined(got.cells, &separator)?)?;
        call.give_f64s(vec![got.width as f64, got.scale as f64])
    },
};

/// Bytes of a piece of text.
const PIECE: usize = 1 << 15;

/// Numbers written one by one.  Arrays: x, y, z (or None), the texts: separator, a style's four, and three of the form's.
/// Numbers: the form, mode, basis, negative zero, the style's three, the form's five, the most bytes of a text.  Result: the
/// texts.  A whole number of 64 bits comes as x * 2^32 + y.
pub const TEXTS: Kernel = Kernel {
    name: "texts",
    what: "Writing numbers",
    // (the text in pieces and then in one array, the pieces' list and what stays free at their ends; a dozen texts in the
    // making)
    need: |x, len| {
        let (&[n, ..], Some(&c)) = (len, x.last()) else { return Need::default() };
        let all = n * (c + 4.0);
        Need { work: 2.0 * all + all / 256.0 + 2.0 * PIECE as f64 + 14.0 * c, largest: all.max(2.0 * c), results: all }
    },
    run: |call| {
        let [form, m, printed, negative_zero, first, next, least, a, b, c, d, e, _] = call.numbers()?;
        let t: [String; 8] = texts(&call.u8s(3)?)?;
        let (style, r) = (style(&t[1..5], &[first, next, least])?, rounding(m, printed, negative_zero)?);
        let (x, y, z) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s_or_none(2)?);
        let n = x.len();
        if [&y, &z].iter().any(|v| v.as_ref().is_some_and(|v| v.len() != n)) {
            return Err(HOST);
        }
        let digits = if a != 0.0 { EngDigits::Significant(b as usize) } else { EngDigits::Places(b as usize) };
        let scaled = |s: Scaled| if c < 0.0 { s.with_unit(&t[5], &t[6]) } else { s.e_notation(c as usize) };
        let currency = Currency {
            symbol: t[5].clone(),
            position: if b != 0.0 { SymbolPosition::After } else { SymbolPosition::Before },
            gap: t[6].clone(),
            minor_digits: a as usize,
            negative: if c != 0.0 { NegativeForm::Parentheses } else { NegativeForm::Minus },
        };
        let uncertainty = UncertaintyOptions {
            digits: if a == 0.0 { ErrorDigits::Pdg } else { ErrorDigits::Fixed(a as usize) },
            form: match b as u32 {
                0 => ErrorForm::Parenthesis,
                1 => ErrorForm::ParenthesisFull,
                _ => ErrorForm::PlusMinus,
            },
            exponent: match c as u32 {
                0 => Exponent::Never,
                1 => Exponent::Auto,
                _ => Exponent::Fixed(d as i32),
            },
            rounding: r,
            error_mode: mode(e)?,
            plus_minus: t[5].clone(),
            exponent_mark: t[6].clone(),
            style: style.clone(),
        };
        let p_value = PValueOptions { places: a as usize, limit: b, near_one: c != 0.0, leading_zero: d != 0.0, rounding: r, style: style.clone() };
        let one = |x: f64, y: f64, z: f64| -> Result<String, Error> {
            let whole = || x as i128 * (1 << 32) + y as i128;
            match form as u32 {
                0 => style.apply(&round_decimals(x, a as i32, r)?.text),
                1 => style.apply(&round_significant(x, a as usize, r)?.text),
                2 => format_percent(x, a as usize, r, &style, &t[5]),
                3 => engineering(x, digits, r).map(scaled),
                4 => binary_prefix(x, digits, r).map(scaled),
                5 => format_bytes(whole() as u64, a != 0.0, b as usize),
                6 => format_currency(x, &currency, r, &style),
                7 => format_currency_minor(whole() as i64, &currency, &style),
                8 => Ok(format_uncertainty(x, y, &uncertainty)?.text),
                9 => Ok(format_uncertainty_asymmetric(x, y, z, &uncertainty)?.text),
                _ => format_p_value(x, &p_value),
            }
        };
        let at = |v: &Option<Vec<f64>>, i: usize| v.as_ref().map_or(0.0, |v| v[i]);
        // (an array that doubles would need three times the text and more: what it leaves behind is in the way)
        let mut pieces: Vec<Vec<u8>> = Vec::new();
        for i in 0..n {
            poll(i)?;
            let text = one(x[i], at(&y, i), at(&z, i)).map_err(code)?;
            let more = text.len() + t[0].len();
            if pieces.last().is_none_or(|p| p.capacity() - p.len() < more) {
                pieces.push(Vec::with_capacity(PIECE.max(more)));
            }
            if let Some(p) = pieces.last_mut() {
                p.extend_from_slice(text.as_bytes());
                if i + 1 < n {
                    p.extend_from_slice(t[0].as_bytes());
                }
            }
        }
        drop((x, y, z));
        give_bytes(call, pieces.concat())
    },
};

/// The styles of an array of texts (four each) and one of numbers (three each), and the texts after them.
fn styles(t: &[u8], n: &[f64], count: usize) -> Result<(Vec<Style>, Vec<String>), i32> {
    let mut all: Vec<String> = t.split(|&c| c == 0xff).map(|t| text(t).map(String::from)).collect::<Result<_, _>>()?;
    if all.len() < 4 * count || n.len() != 3 * count {
        return Err(HOST);
    }
    let rest = all.split_off(4 * count);
    Ok((all.chunks(4).zip(n.chunks(3)).map(|(t, n)| style(t, n)).collect::<Result<_, _>>()?, rest))
}

/// A column of texts read under several styles.  Arrays: the texts, the styles' texts, the currency symbols and the words
/// for a missing number, the styles' numbers.  Numbers: percent, parentheses, fractions, scientific, how many styles, symbols
/// and texts, the bytes of the longest text.  Results: [verdict (0 unique, 1 equivalent, 2 ambiguous, 3 inconsistent, 4 empty)],
/// how many each style reads, the styles that read most, the texts the first of these can't read, the values (none unless
/// the verdict is 0 or 1), 1 where one is missing.
pub const READ: Kernel = Kernel {
    name: "read",
    what: "Reading a column of numbers",
    // A text: its place 8, its value 16 and 8, missing 1, failures 28 (a list that doubles, with what its smaller selves leave
    // behind, and the result).  A style: its strings, its counts.
    // One text in the making: its digits, joined and as a number, several times.
    need: |x, len| {
        let (&[_, _, _, _, styles, _, n, longest], &[_, marks, _]) = (x, len) else { return Need::default() };
        Need { work: 61.0 * n + 200.0 * styles + 48.0 * marks + 20.0 * longest, largest: (16.0 * n).max(8.0 * longest), results: 13.0 * n + 8.0 * styles }
    },
    run: |call| {
        let [percent, parentheses, fractions, scientific, count, symbols, n, _] = call.numbers()?;
        let (styles, mut symbol_texts) = styles(&call.u8s(1)?, &call.f64s(2)?, count as usize)?;
        if symbol_texts.len() < symbols as usize {
            return Err(HOST);
        }
        let words = symbol_texts.split_off(symbols as usize);
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        let options = ParseOptions {
            percent: percent != 0.0,
            parentheses: parentheses != 0.0,
            fractions: fractions != 0.0,
            scientific: scientific != 0.0,
            currency_symbols: symbol_texts,
        };
        let bytes = call.u8s(0)?;
        let mut cells = Vec::with_capacity(n as usize);
        if n > 0.0 {
            for (i, t) in bytes.split(|&c| c == 0xff).enumerate() {
                poll(i)?;
                cells.push(text(t)?);
            }
        }
        if cells.len() != n as usize {
            return Err(HOST);
        }
        let got = run(|| parse_column(&cells, &styles, &words, &options))?;
        let verdict = match got.verdict {
            Verdict::Unique(_) => 0,
            Verdict::Equivalent => 1,
            Verdict::Ambiguous => 2,
            Verdict::Inconsistent => 3,
            Verdict::Empty => 4,
        };
        call.give_u32s(vec![verdict])?;
        call.give_u32s(got.counts)?;
        call.give_u32s(got.dominant)?;
        call.give_u32s(got.failures)?;
        let values = got.values.unwrap_or_default();
        call.give_f64s(values.iter().map(|v| v.unwrap_or(f64::NAN)).collect())?;
        give_bytes(call, values.iter().map(|v| v.is_none() as u8).collect())
    },
};

/// One number read in one style.  Arrays: its text, the style's texts and the currency symbols, the style's numbers.
/// Numbers: percent, parentheses, fractions, scientific.  Result: the value, the decimals written, and whether it was a percentage, in
/// parentheses, a fraction, with an exponent, grouped, with a currency symbol.
pub const NUMERAL: Kernel = Kernel {
    name: "numeral",
    what: "Reading a number",
    need: |_, len| {
        let &[n, marks, _] = len else { return Need::default() };
        Need { work: 20.0 * n + 48.0 * marks, largest: 8.0 * n, results: 64.0 }
    },
    run: |call| {
        let [percent, parentheses, fractions, scientific] = call.numbers()?;
        let (styles, currency_symbols) = styles(&call.u8s(1)?, &call.f64s(2)?, 1)?;
        let options = ParseOptions {
            percent: percent != 0.0,
            parentheses: parentheses != 0.0,
            fractions: fractions != 0.0,
            scientific: scientific != 0.0,
            currency_symbols,
        };
        let bytes = call.u8s(0)?;
        let p = parse_number(text(&bytes)?, &styles[0], &options).map_err(code)?;
        let flags = [p.percent, p.parentheses, p.fraction, p.scientific, p.grouped, p.currency];
        call.give_f64s([p.value, p.places as f64].into_iter().chain(flags.map(|f| f as u8 as f64)).collect())
    },
};
