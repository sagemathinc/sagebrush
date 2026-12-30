//! Reading numbers back; what is ambiguous is reported.
use crate::{poll, Dec, Error, Style};

/// What besides plain numbers is allowed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseOptions {
    pub percent: bool,
    /// (5) is -5.
    pub parentheses: bool,
    pub fractions: bool,
    pub scientific: bool,
    /// In any order: the longest one that fits is taken.
    pub currency_symbols: Vec<String>,
}

impl Default for ParseOptions {
    fn default() -> Self {
        ParseOptions { percent: true, parentheses: true, fractions: true, scientific: true, currency_symbols: Vec::new() }
    }
}

/// A number that was read, and how it was written.
#[derive(Debug, Clone, PartialEq)]
pub struct Parsed {
    /// The nearest double.
    pub value: f64,
    /// The decimal written; `None` for a fraction.
    pub exact: Option<Dec>,
    /// Decimals written (of the mantissa).
    pub places: usize,
    pub percent: bool,
    pub parentheses: bool,
    pub fraction: bool,
    pub scientific: bool,
    pub grouped: bool,
    pub currency: bool,
}

fn all_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

/// Strips one sign.
fn sign<'a>(t: &'a str, style: &Style) -> (Option<bool>, &'a str) {
    for (mark, neg) in [(style.minus.as_str(), true), ("-", true), ("\u{2212}", true), ("+", false)] {
        if let Some(rest) = t.strip_prefix(mark) {
            return (Some(neg), rest);
        }
    }
    (None, t)
}

/// The nearest double to p/q, p < 2^126, 0 < q < 2^63.
fn ratio(p: u128, q: u128) -> f64 {
    if p == 0 {
        return 0.0;
    }
    let (mut n, mut r, mut e) = (p / q, p % q, 0i32);
    while n < 1 << 55 {
        r *= 2;
        n = 2 * n + r / q;
        r %= q;
        e -= 1;
    }
    // At least 56 bits, and a last bit that says whether something follows, round correctly in one step.
    let extra = 128 - n.leading_zeros() - 56;
    let sticky = r != 0 || n & ((1u128 << extra) - 1) != 0;
    let m = (n >> extra) as u64 | sticky as u64;
    // (m < 2^56 to 53 bits, ties to even; the power of two is far inside the range)
    let (mut top, low) = (m >> 3, m & 7);
    if low > 4 || (low == 4 && top & 1 == 1) {
        top += 1;
    }
    top as f64 * f64::powi(2.0, e + extra as i32 + 3)
}

fn fraction(t: &str, style: &Style) -> Result<f64, Error> {
    let (head, den) = t.split_once('/').ok_or(Error::BadNumeral)?;
    let (whole, num) = match head.split_once(' ') {
        Some((w, n)) => (Some(w), n),
        None => (None, head),
    };
    if !all_digits(num) || !all_digits(den) || !whole.is_none_or(all_digits) {
        return Err(Error::BadNumeral);
    }
    if num.len() > 18 || den.len() > 18 || whole.is_some_and(|w| w.len() > 18) {
        return Err(Error::TooLarge);
    }
    let int = |s: &str| s.parse::<u128>().map_err(|_| Error::BadNumeral);
    let (n, d) = (int(num)?, int(den)?);
    if d == 0 {
        return Err(Error::ZeroDenominator);
    }
    let Some(w) = whole else { return Ok(ratio(n, d)) };
    // 1 234/567 is 1 + 234/567 or 1234/567; 1234 567/890 and 0 234/567 have no second meaning.
    if integer_digits(head, style).is_ok_and(|(_, grouped)| grouped) {
        return Err(Error::AmbiguousFraction);
    }
    if n >= d {
        return Err(Error::BadNumeral);
    }
    Ok(ratio(int(w)? * d + n, d))
}

/// The digits of an integer part, and whether it was grouped.
fn integer_digits(t: &str, style: &Style) -> Result<(String, bool), Error> {
    let sep = style.group_separator.as_str();
    if sep.is_empty() || !t.contains(sep) {
        return Ok((t.to_string(), false));
    }
    let groups: Vec<&str> = t.split(sep).collect();
    let last = groups.len() - 1;
    for (i, g) in groups.iter().enumerate() {
        let fits = if i == last {
            g.len() == style.first_group
        } else if i == 0 {
            (1..=style.next_groups).contains(&g.len()) && !g.starts_with('0')
        } else {
            g.len() == style.next_groups
        };
        if !fits || !all_digits(g) {
            return Err(Error::BadGrouping);
        }
    }
    Ok((groups.concat(), true))
}

fn fraction_digits(t: &str, style: &Style) -> Result<String, Error> {
    let sep = style.fraction_separator.as_str();
    if !sep.is_empty() && t.contains(sep) {
        let groups: Vec<&str> = t.split(sep).collect();
        let last = groups.len() - 1;
        for (i, g) in groups.iter().enumerate() {
            if !all_digits(g) || !(if i == last { (1..=3).contains(&g.len()) } else { g.len() == 3 }) {
                return Err(Error::BadGrouping);
            }
        }
        return Ok(groups.concat());
    }
    if !style.group_separator.is_empty() && t.contains(&style.group_separator) {
        return Err(Error::BadGrouping);
    }
    Ok(t.to_string())
}

/// Reads one number written in the given style.
pub fn parse_number(text: &str, style: &Style, options: &ParseOptions) -> Result<Parsed, Error> {
    style.check()?;
    let mut t = text.trim();
    let mut out = Parsed {
        value: 0.0,
        exact: None,
        places: 0,
        percent: false,
        parentheses: false,
        fraction: false,
        scientific: false,
        grouped: false,
        currency: false,
    };
    if options.parentheses {
        if let Some(inner) = t.strip_prefix('(').and_then(|s| s.strip_suffix(')')) {
            out.parentheses = true;
            t = inner.trim();
        }
    }
    let (mut neg, rest) = sign(t, style);
    t = rest;
    // The longest symbol that fits at either end: in "Rs.500" it is "Rs.", not "Rs" with a decimal point after it.
    let fits = |s: &&str| !s.is_empty() && (t.starts_with(s) || t.ends_with(s));
    if let Some(symbol) = options.currency_symbols.iter().map(String::as_str).filter(fits).max_by_key(|s| s.len()) {
        out.currency = true;
        if let Some(rest) = t.strip_prefix(symbol) {
            t = rest.trim_start();
            if neg.is_none() {
                (neg, t) = sign(t, style);
            }
        } else if let Some(rest) = t.strip_suffix(symbol) {
            t = rest.trim_end();
        }
    }
    if out.parentheses && neg.is_some() {
        return Err(Error::BadNumeral);
    }
    let negative = out.parentheses || neg == Some(true);
    if options.percent {
        if let Some(rest) = t.strip_suffix('%') {
            t = rest.trim_end();
            out.percent = true;
        }
    }
    if options.fractions && t.contains('/') {
        if out.percent {
            return Err(Error::BadNumeral);
        }
        let v = fraction(t, style)?;
        out.value = if negative { -v } else { v };
        out.fraction = true;
        return Ok(out);
    }
    let (mant, exp) = match t.find(['e', 'E']) {
        Some(i) if options.scientific => (&t[..i], Some(&t[i + 1..])),
        _ => (t, None),
    };
    let exp = match exp {
        None => 0i64,
        Some(e) => {
            out.scientific = true;
            let (s, digits) = sign(e, style);
            if !all_digits(digits) {
                return Err(Error::BadNumeral);
            }
            let digits = digits.trim_start_matches('0');
            if digits.len() > 10 {
                return Err(Error::TooLarge);
            }
            let e: i64 = if digits.is_empty() { 0 } else { digits.parse().map_err(|_| Error::BadNumeral)? };
            if s == Some(true) { -e } else { e }
        }
    };
    let (int, frac) = mant.split_once(style.decimal_mark.as_str()).unwrap_or((mant, ""));
    let (int, grouped) = integer_digits(int, style)?;
    let frac = fraction_digits(frac, style)?;
    if !all_digits(&format!("{int}{frac}")) {
        return Err(Error::BadNumeral);
    }
    out.grouped = grouped;
    out.places = frac.len();
    let digits: Vec<u8> = int.bytes().chain(frac.bytes()).map(|b| b - b'0').collect();
    let point = int.len() as i64 + exp - if out.percent { 2 } else { 0 };
    // (the point and the exponent of the last digit are an i32, also without the zeros around the digits)
    if point.abs() + digits.len() as i64 > i32::MAX as i64 {
        return Err(Error::TooLarge);
    }
    let exact = Dec::new(negative, digits, point as i32);
    out.value = exact.to_f64();
    if !out.value.is_finite() {
        return Err(Error::Overflow);
    }
    out.exact = Some(exact);
    Ok(out)
}

/// What a text means under several styles (named by their index).
#[derive(Debug, Clone, PartialEq)]
pub enum Reading {
    /// One value; the styles that give it.
    Unique(Parsed, Vec<usize>),
    /// Styles give different values.
    Ambiguous(Vec<(usize, Parsed)>),
    /// No style reads it (the error of the first one), or a style takes it for a number without one double as its value:
    /// `AmbiguousFraction`, `Overflow`. Another style's value would be a guess then.
    Invalid(Error),
}

fn same(a: &Parsed, b: &Parsed) -> bool {
    a.value.to_bits() == b.value.to_bits() && a.exact == b.exact
}

/// Errors that say: a number in this style, but not one value. Such a style still competes with the others.
fn is_number(e: &Error) -> bool {
    matches!(e, Error::AmbiguousFraction | Error::Overflow)
}

fn check_styles(styles: &[Style]) -> Result<(), Error> {
    if styles.is_empty() {
        return Err(Error::BadStyle);
    }
    styles.iter().try_for_each(Style::check)
}

/// Reads one number under every style.
pub fn read_number(text: &str, styles: &[Style], options: &ParseOptions) -> Result<Reading, Error> {
    check_styles(styles)?;
    let mut first = Error::BadNumeral;
    let mut found: Vec<(usize, Parsed)> = Vec::new();
    for (i, s) in styles.iter().enumerate() {
        match parse_number(text, s, options) {
            Ok(p) => found.push((i, p)),
            Err(e) if is_number(&e) => return Ok(Reading::Invalid(e)),
            Err(e) if i == 0 => first = e,
            Err(_) => {}
        }
    }
    let Some((_, p)) = found.first() else { return Ok(Reading::Invalid(first)) };
    if found.iter().all(|(_, q)| same(p, q)) {
        return Ok(Reading::Unique(p.clone(), found.iter().map(|(i, _)| *i).collect()));
    }
    Ok(Reading::Ambiguous(found))
}

/// What a column says about its style.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    /// Exactly this style reads every cell.
    Unique(usize),
    /// Several styles read every cell, with the same values.
    Equivalent,
    /// Several styles read every cell, with different values; or one does, and another takes every cell for a number,
    /// but some of them for one with two meanings or beyond the doubles.
    Ambiguous,
    /// No style reads every cell.
    Inconsistent,
    /// No cell holds a number.
    Empty,
}

/// A column read under several styles.
#[derive(Debug, Clone, PartialEq)]
pub struct ColumnReading {
    pub verdict: Verdict,
    /// The cells each style reads.
    pub counts: Vec<usize>,
    /// The styles that read the most cells.
    pub dominant: Vec<usize>,
    /// The cells the first dominant style cannot read.
    pub failures: Vec<usize>,
    /// `None` for a missing cell; only for `Unique` and `Equivalent`.
    pub values: Option<Vec<Option<f64>>>,
}

/// Reads a column; a style is never chosen silently.
pub fn parse_column(
    cells: &[&str],
    styles: &[Style],
    missing: &[&str],
    options: &ParseOptions,
) -> Result<ColumnReading, Error> {
    check_styles(styles)?;
    let is_missing = |c: &str| c.trim().is_empty() || missing.contains(&c.trim());
    let mut counts = vec![0usize; styles.len()];
    // Cells that are numbers in a style, but without one value.
    let mut open = vec![0usize; styles.len()];
    let mut numbers = 0usize;
    for c in cells {
        poll(0)?; // (every cell: it may be long, and the styles many)
        if is_missing(c) {
            continue;
        }
        numbers += 1;
        for (j, s) in styles.iter().enumerate() {
            match parse_number(c, s, options) {
                Ok(_) => counts[j] += 1,
                Err(e) => open[j] += is_number(&e) as usize,
            }
        }
    }
    if numbers == 0 {
        let values = None;
        return Ok(ColumnReading { verdict: Verdict::Empty, counts, dominant: vec![], failures: vec![], values });
    }
    let best = counts.iter().copied().max().unwrap_or(0);
    let dominant: Vec<usize> = if best == 0 { vec![] } else { (0..counts.len()).filter(|&i| counts[i] == best).collect() };
    let main = &styles[dominant.first().copied().unwrap_or(0)];
    let mut failures = Vec::new();
    // A style that takes every cell for a number, some without a value, contradicts those that read all.
    let mut agree = !counts.iter().zip(&open).any(|(&n, &k)| k > 0 && n + k == numbers);
    let mut values = Vec::with_capacity(cells.len());
    for (i, c) in cells.iter().enumerate() {
        poll(0)?; // (every cell: it may be long, and the styles many)
        if is_missing(c) {
            values.push(None);
            continue;
        }
        let Ok(p) = parse_number(c, main, options) else {
            failures.push(i);
            continue;
        };
        if best == numbers && agree {
            agree = dominant.iter().skip(1).all(|&j| parse_number(c, &styles[j], options).is_ok_and(|q| same(&p, &q)));
        }
        values.push(Some(p.value));
    }
    let verdict = match (best == numbers, dominant.as_slice(), agree) {
        (false, _, _) => Verdict::Inconsistent,
        (true, [only], true) => Verdict::Unique(*only),
        (true, _, true) => Verdict::Equivalent,
        (true, _, false) => Verdict::Ambiguous,
    };
    let values = matches!(verdict, Verdict::Unique(_) | Verdict::Equivalent).then_some(values);
    Ok(ColumnReading { verdict, counts, dominant, failures, values })
}
