//! One format for a column, one power of ten for a matrix.
use crate::round::{check_digits, check_places};
use crate::{poll, Dec, Error, Rounding, Style};
use std::cmp::Ordering;

/// How many digits a column shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decimals {
    /// The fewest decimals that show every cell to this many significant digits (1..=MAX_PLACES), trailing zeros aside.
    Significant(usize),
    /// This many decimals (0..=MAX_PLACES); with `trim`, without the zeros that end all cells.
    Places { places: usize, trim: bool },
}

/// Fixed or scientific.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Notation {
    Fixed,
    Scientific,
    /// Fixed unless it is wider than scientific by more than the penalty.
    Narrower { penalty: i32 },
    /// Scientific if some 0 < |x| < below, or some |x| > above while a cell (as shown, without its sign) is longer than max_width.
    Range { below: f64, above: f64, max_width: usize },
}

/// Padding of the cells.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    None,
    /// Blanks on the left up to a common width.
    Right,
    /// Decimal marks in one place, blanks on both sides.
    Point,
}

/// The parameters of a column.
#[derive(Debug, Clone, PartialEq)]
pub struct ColumnOptions {
    pub decimals: Decimals,
    pub min_decimals: usize,
    pub notation: Notation,
    pub rounding: Rounding,
    /// Least number of digits in an exponent, 1..=9.
    pub exponent_digits: usize,
    pub missing: String,
    pub nan: String,
    pub inf: String,
    /// The text of a cell that is exactly zero.
    pub zero: Option<String>,
    /// Cut the trailing zeros of each cell.
    pub drop_trailing: bool,
    pub align: Align,
    pub style: Style,
}

impl ColumnOptions {
    /// As R's documentation describes print and format: 7 significant digits, the narrower notation.
    pub fn r_style() -> ColumnOptions {
        ColumnOptions {
            decimals: Decimals::Significant(7),
            min_decimals: 0,
            notation: Notation::Narrower { penalty: 0 },
            rounding: Rounding::default(),
            exponent_digits: 2,
            missing: "NA".into(),
            nan: "NaN".into(),
            inf: "Inf".into(),
            zero: None,
            drop_trailing: false,
            align: Align::Right,
            style: Style::plain(),
        }
    }

    /// As pandas shows floats: 6 decimals, common zeros trimmed down to one.
    pub fn pandas_style() -> ColumnOptions {
        ColumnOptions {
            decimals: Decimals::Places { places: 6, trim: true },
            min_decimals: 1,
            notation: Notation::Range { below: 1e-6, above: 1e6, max_width: 11 },
            rounding: Rounding { negative_zero: true, ..Rounding::default() },
            missing: "NaN".into(),
            inf: "inf".into(),
            ..ColumnOptions::r_style()
        }
    }
}

/// A formatted column.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Column {
    pub cells: Vec<String>,
    /// The common width in characters (the widest cell with `Align::None`).
    pub width: usize,
    pub scientific: bool,
    /// Decimals of each cell (of its mantissa if scientific).
    pub decimals: usize,
    /// Significant digits that show every cell; 0 for `Decimals::Places`.
    pub significant: usize,
}

struct Layout {
    scientific: bool,
    decimals: usize,
    significant: usize,
}

fn exponent_width(e: i32, least: usize) -> usize {
    let e = e.unsigned_abs();
    least.max(if e >= 100 { 3 } else if e >= 10 { 2 } else { 1 })
}

fn with_point(integer: usize, decimals: usize) -> usize {
    integer + if decimals > 0 { decimals + 1 } else { 0 }
}

fn layout(cells: &[Option<f64>], o: &ColumnOptions, unsigned: bool) -> Result<Layout, Error> {
    match o.decimals {
        Decimals::Significant(m) => check_digits(m)?,
        Decimals::Places { places, .. } => check_places(places)?,
    }
    check_places(o.min_decimals)?;
    if !(1..=9).contains(&o.exponent_digits) {
        return Err(Error::BadDigits);
    }
    let r = o.rounding;
    let shows_minus = |v: &Dec| !unsigned && v.is_negative() && (!v.is_zero() || r.negative_zero);
    let mut significant = 0usize;
    let mut decimals = match o.decimals {
        Decimals::Places { places, trim: false } => places,
        _ => 0,
    };
    let (mut minus, mut exp_width) = (false, o.exponent_digits);
    let (mut small, mut large) = (false, false);
    let mut ends: Option<(f64, f64)> = None;
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        if let (Some(x), Notation::Range { above, .. }) = (cell, o.notation) {
            large |= x.abs() > above;
        }
        let Some(x) = cell.filter(|x| x.is_finite()) else { continue };
        ends = Some(match ends {
            None => (x, x),
            Some((lo, hi)) => (
                if x.total_cmp(&lo) == Ordering::Less { x } else { lo },
                if x.total_cmp(&hi) == Ordering::Greater { x } else { hi },
            ),
        });
        if let Notation::Range { below, .. } = o.notation {
            small |= x != 0.0 && x.abs() < below;
        }
        let full = Dec::from_f64(x, r.basis)?;
        let v = match o.decimals {
            Decimals::Significant(m) => {
                let v = full.round_significant(m, r.mode);
                significant = significant.max(v.digits().len().max(1));
                decimals = decimals.max(v.places() as usize);
                v
            }
            Decimals::Places { places, trim } => {
                if trim {
                    decimals = decimals.max(full.round_places(places as i32, r.mode).places() as usize);
                }
                full.round_significant(places + 1, r.mode)
            }
        };
        minus |= shows_minus(&v);
        exp_width = exp_width.max(exponent_width(v.exponent(), o.exponent_digits));
    }
    // The widest cell with `places` decimals is that of the least or the largest number.
    // Its width without decimals, without and with its sign:
    let widest = |places: usize| -> Result<(usize, usize), Error> {
        let (mut bare, mut signed) = (0usize, 0usize);
        if let Some((lo, hi)) = ends {
            for x in [lo, hi] {
                let v = Dec::from_f64(x, r.basis)?.round_places(places as i32, r.mode);
                bare = bare.max(v.integer_width());
                signed = signed.max(v.integer_width() + shows_minus(&v) as usize);
            }
        }
        Ok((bare, signed))
    };
    let mantissa = match o.decimals {
        Decimals::Significant(_) => significant.saturating_sub(1),
        Decimals::Places { places, .. } => places,
    };
    let scientific_width = minus as usize + with_point(1, mantissa) + 2 + exp_width;
    // The cells are rounded once, to the decimals shown: 9999999.99 with 2 decimals has 7 digits before the mark, with 0 it has 8.
    let shown = decimals.max(o.min_decimals);
    let scientific = ends.is_some()
        && match o.notation {
            Notation::Fixed => false,
            Notation::Scientific => true,
            Notation::Narrower { penalty } => {
                with_point(widest(decimals)?.1, decimals) as i64 > scientific_width as i64 + penalty as i64
            }
            Notation::Range { max_width, .. } => small || (large && with_point(widest(shown)?.0, shown) > max_width),
        };
    Ok(if scientific {
        Layout { scientific, decimals: mantissa, significant }
    } else {
        Layout { scientific, decimals: shown, significant }
    })
}

/// Cuts the zeros that end the decimals of a plain numeral.
fn drop_zeros(t: &str) -> String {
    let (mant, exp) = t.split_at(t.find('e').unwrap_or(t.len()));
    let mant = if mant.contains('.') { mant.trim_end_matches('0').trim_end_matches('.') } else { mant };
    format!("{mant}{exp}")
}

fn chars(s: &str) -> usize {
    s.chars().count()
}

fn blanks(n: usize) -> String {
    " ".repeat(n)
}

/// Pads the cells; `left[i]` is the number of characters before the decimal mark.
fn pad(cells: &mut [String], left: &[usize], align: Align) -> Result<usize, Error> {
    let (mut width, mut lmax, mut rmax) = (0, 0, 0);
    for (i, (c, &l)) in cells.iter().zip(left).enumerate() {
        poll(i)?;
        let n = chars(c);
        width = width.max(n);
        lmax = lmax.max(l);
        rmax = rmax.max(n - l.min(n));
    }
    if align == Align::Point {
        width = lmax + rmax;
    }
    for (i, (c, &l)) in cells.iter_mut().zip(left).enumerate() {
        poll(i)?;
        let n = chars(c);
        match align {
            Align::None => {}
            Align::Right => {
                if n < width {
                    *c = blanks(width - n) + c;
                }
            }
            Align::Point => {
                let front = lmax - l;
                *c = format!("{}{}{}", blanks(front), c, blanks(width - front - n));
            }
        }
    }
    Ok(width)
}

/// The column, and which cells carry a minus sign that `unsigned` left out.
fn build(cells: &[Option<f64>], o: &ColumnOptions, unsigned: bool) -> Result<(Column, Vec<bool>), Error> {
    o.style.check()?;
    let plan = layout(cells, o, unsigned)?;
    let r = o.rounding;
    let plain = o.style == Style::plain();
    let mut out = Vec::with_capacity(cells.len());
    let mut left = Vec::with_capacity(cells.len());
    let mut minus = Vec::with_capacity(if unsigned { cells.len() } else { 0 });
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        let mut neg = false;
        let (text, before) = match *cell {
            None => (o.missing.clone(), None),
            Some(x) if x.is_nan() => (o.nan.clone(), None),
            Some(x) if x.is_infinite() => {
                neg = x < 0.0;
                (if neg && !unsigned { format!("{}{}", o.style.minus, o.inf) } else { o.inf.clone() }, None)
            }
            Some(x) => match &o.zero {
                Some(z) if x == 0.0 => (z.clone(), None),
                _ => {
                    let full = Dec::from_f64(x, r.basis)?;
                    let v = if plan.scientific {
                        full.round_significant(plan.decimals + 1, r.mode)
                    } else {
                        full.round_places(plan.decimals as i32, r.mode)
                    };
                    neg = v.is_negative() && (!v.is_zero() || r.negative_zero);
                    let v = if unsigned { v.abs() } else { v };
                    let mut t = if plan.scientific {
                        v.to_scientific(plan.decimals, o.exponent_digits, r.negative_zero)?
                    } else {
                        v.to_fixed(plan.decimals, r.negative_zero)?
                    };
                    if o.drop_trailing {
                        t = drop_zeros(&t);
                    }
                    let head = t.find(['.', 'e']).unwrap_or(t.len());
                    if plain {
                        (t, Some(head))
                    } else {
                        let before = if o.align == Align::Point { chars(&o.style.apply(&t[..head])?) } else { 0 };
                        (o.style.apply(&t)?, Some(before))
                    }
                }
            },
        };
        left.push(before.unwrap_or_else(|| chars(&text)));
        out.push(text);
        if unsigned {
            minus.push(neg);
        }
    }
    let width = pad(&mut out, &left, o.align)?;
    let column = Column {
        cells: out,
        width,
        scientific: plan.scientific,
        decimals: plan.decimals,
        significant: plan.significant,
    };
    Ok((column, minus))
}

/// All cells in one format.
pub fn format_column(cells: &[Option<f64>], options: &ColumnOptions) -> Result<Column, Error> {
    Ok(build(cells, options, false)?.0)
}

/// Complex numbers: one format for the real parts, one for the magnitudes of the imaginary parts.
/// `width` is that of the whole cell; `scientific`, `decimals` and `significant` are returned for both parts.
pub fn format_complex_column(
    re: &[Option<f64>],
    im: &[Option<f64>],
    unit: &str,
    options: &ColumnOptions,
) -> Result<[Column; 2], Error> {
    if re.len() != im.len() {
        return Err(Error::LengthMismatch);
    }
    let both = |a: &[Option<f64>], b: &[Option<f64>]| -> Vec<Option<f64>> {
        a.iter().zip(b).map(|(x, y)| if y.is_some() { *x } else { None }).collect()
    };
    let inner = ColumnOptions { missing: String::new(), ..options.clone() };
    let (mut a, _) = build(&both(re, im), &inner, false)?;
    let (b, minus) = build(&both(im, re), &inner, true)?;
    for (i, cell) in a.cells.iter_mut().enumerate() {
        poll(i)?;
        if re[i].is_none() || im[i].is_none() {
            *cell = options.missing.clone();
        } else {
            let sign = if minus[i] { options.style.minus.as_str() } else { "+" };
            *cell = format!("{cell}{sign}{}{unit}", b.cells[i]);
        }
    }
    let ends: Vec<usize> = a.cells.iter().map(|c| chars(c)).collect();
    let align = if options.align == Align::None { Align::None } else { Align::Right };
    a.width = pad(&mut a.cells, &ends, align)?;
    Ok([a, b])
}

/// The parameters of a matrix with a common power of ten.
#[derive(Debug, Clone, PartialEq)]
pub struct MatrixOptions {
    pub places: usize,
    /// No scaling while low < max|x| < high.
    pub low: f64,
    pub high: f64,
    /// Matrices of integers below this limit are shown without decimals.
    pub integer_limit: f64,
    pub rounding: Rounding,
    pub zero: Option<String>,
    pub missing: String,
    pub nan: String,
    pub inf: String,
}

impl MatrixOptions {
    /// As MATLAB's documentation shows format short.
    pub fn matlab_short() -> MatrixOptions {
        MatrixOptions {
            places: 4,
            low: 1e-3,
            high: 1e3,
            integer_limit: 1e9,
            rounding: Rounding::default(),
            zero: Some("0".into()),
            missing: "NaN".into(),
            nan: "NaN".into(),
            inf: "Inf".into(),
        }
    }
}

/// Cells to be read as cell * 10^scale.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Matrix {
    pub cells: Vec<String>,
    pub width: usize,
    pub scale: i32,
}

/// All cells (in any order) with one power of ten.
pub fn format_matrix(cells: &[Option<f64>], o: &MatrixOptions) -> Result<Matrix, Error> {
    check_places(o.places)?;
    let (mut low, mut high, mut integers) = (0.0f64, 0.0f64, true);
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        if let Some(x) = cell.filter(|x| x.is_finite()) {
            low = low.min(x);
            high = high.max(x);
            integers &= x.fract() == 0.0;
        }
    }
    let r = o.rounding;
    let top = high.max(-low);
    let top_dec = Dec::from_f64(top, r.basis)?;
    let integers = integers && top < o.integer_limit;
    let inside = top == 0.0 || (o.low < top && top < o.high);
    let places = if integers { 0 } else { o.places };
    let single = !integers && !inside && cells.len() == 1;
    let mut scale = 0;
    if !(integers || inside || single) {
        scale = top_dec.exponent();
        // A carry: what would be shown as 10 is 1 with the next power.
        for x in [low, high] {
            let v = Dec::from_f64(x, r.basis)?.shift(-top_dec.exponent()).round_places(places as i32, r.mode);
            if v.exponent() >= 1 {
                scale = top_dec.exponent() + 1;
            }
        }
    }
    let mut out = Vec::with_capacity(cells.len());
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        out.push(match *cell {
            None => o.missing.clone(),
            Some(x) if x.is_nan() => o.nan.clone(),
            Some(x) if x.is_infinite() => format!("{}{}", if x < 0.0 { "-" } else { "" }, o.inf),
            Some(x) => match &o.zero {
                Some(z) if x == 0.0 => z.clone(),
                _ => {
                    let v = Dec::from_f64(x, r.basis)?;
                    if single {
                        v.round_significant(places + 1, r.mode).to_scientific(places, 2, r.negative_zero)?
                    } else {
                        v.shift(-scale).round_places(places as i32, r.mode).to_fixed(places, r.negative_zero)?
                    }
                }
            },
        });
    }
    let ends: Vec<usize> = out.iter().map(|c| chars(c)).collect();
    let width = pad(&mut out, &ends, Align::Right)?;
    Ok(Matrix { cells: out, width, scale })
}
