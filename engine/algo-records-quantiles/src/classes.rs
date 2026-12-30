//! Edges, classes and labels.

use crate::exact::{lerp, ratio};
use crate::quantile::{quantiles, Options};
use crate::{ask, filled, room, Cancel, Error, NanPolicy, Prob, Status, BLOCK};
use std::fmt::Write;

/// The most classes, 2^31 - 2: a class's number is an `i32`.
pub const MAX_CLASSES: usize = (1 << 31) - 2;

/// Which end of a class belongs to it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Closed {
    /// (a, b]
    Right,
    /// [a, b)
    Left,
}

/// What to do with equal neighbouring edges.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Duplicates {
    Error,
    Drop,
}

/// Strictly increasing edges, at least two.
#[derive(Debug, Clone, PartialEq)]
pub struct Edges {
    values: Vec<f64>,
    dropped: usize,
}

impl Edges {
    pub fn values(&self) -> &[f64] {
        &self.values
    }

    /// Duplicates removed.
    pub fn dropped(&self) -> usize {
        self.dropped
    }

    pub fn classes(&self) -> usize {
        self.values.len() - 1
    }
}

fn check_count(k: usize) -> Result<(), Error> {
    if k == 0 || k > MAX_CLASSES {
        Err(Error::BadClassCount)
    } else {
        Ok(())
    }
}

/// The given edges, checked.
pub fn given_edges(edges: &[f64], duplicates: Duplicates, cancel: Cancel) -> Result<Edges, Error> {
    ask(cancel)?;
    if edges.len() > MAX_CLASSES + 1 {
        return Err(Error::BadClassCount);
    }
    let mut values: Vec<f64> = room(edges.len())?;
    for (i, &e) in edges.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        if e.is_nan() {
            return Err(Error::NanEdge(i));
        }
        match values.last() {
            Some(&l) if e < l => return Err(Error::EdgesNotIncreasing(i)),
            Some(&l) if e == l => {
                if duplicates == Duplicates::Error {
                    return Err(Error::DuplicateEdges(i));
                }
            }
            _ => values.push(e + 0.0),
        }
    }
    if values.len() < 2 {
        return Err(Error::TooFewEdges);
    }
    let dropped = edges.len() - values.len();
    Ok(Edges { values, dropped })
}

/// Edges at the quantiles i/k, i = 0..=k.
pub fn equal_count_edges(x: &[f64], k: usize, options: &Options, duplicates: Duplicates, cancel: Cancel) -> Result<Edges, Error> {
    check_count(k)?;
    ask(cancel)?;
    let mut p = room(k + 1)?;
    for i in 0..=k {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        p.push(Prob::Ratio(i as u64, k as u64));
    }
    let q = quantiles(x, &p, options, cancel)?;
    if q.status == Status::Empty {
        return Err(Error::Empty);
    }
    given_edges(&q.values, duplicates, cancel)
}

/// k classes of equal width from lo to hi.
pub fn equal_width_edges(lo: f64, hi: f64, k: usize, cancel: Cancel) -> Result<Edges, Error> {
    check_count(k)?;
    if !(lo.is_finite() && hi.is_finite() && lo < hi) {
        return Err(Error::BadRange);
    }
    ask(cancel)?;
    let mut e = room(k + 1)?;
    e.push(lo);
    for i in 1..k {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        e.push(lerp(lo, hi, ratio(i as u128, 0, k as u128, 0)).ok_or(Error::BadRange)?);
    }
    e.push(hi);
    given_edges(&e, Duplicates::Error, cancel)
}

/// k classes of equal width from the least to the greatest value of x.
pub fn equal_width_edges_of(x: &[f64], k: usize, nan: NanPolicy, cancel: Cancel) -> Result<Edges, Error> {
    check_count(k)?;
    crate::check_len(x.len())?;
    ask(cancel)?;
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    let mut any = false;
    for (i, &v) in x.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        if v.is_nan() {
            if nan == NanPolicy::Error {
                return Err(Error::NanInData(i));
            }
            continue;
        }
        any = true;
        lo = lo.min(v);
        hi = hi.max(v);
    }
    if !any {
        return Err(Error::Empty);
    }
    equal_width_edges(lo, hi, k, cancel)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Classes {
    /// For each value its class, or -1.
    pub codes: Vec<i32>,
    /// For each class its number of values.
    pub counts: Vec<u64>,
    /// Values (not NaN) in no class.
    pub outside: u64,
    pub nan: u64,
}

/// The class of each value of x.
pub fn classify(
    x: &[f64],
    edges: &Edges,
    closed: Closed,
    include_lowest: bool,
    nan: NanPolicy,
    cancel: Cancel,
) -> Result<Classes, Error> {
    crate::check_len(x.len())?;
    ask(cancel)?;
    let e = &edges.values[..];
    let k = edges.classes();
    let (first, last) = (e[0], e[k]);
    let mut codes = room(x.len())?;
    let mut counts = filled(k, 0u64, cancel)?;
    let (mut outside, mut nans) = (0, 0);
    for (i, &v) in x.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        if v.is_nan() {
            if nan == NanPolicy::Error {
                return Err(Error::NanInData(i));
            }
            nans += 1;
            codes.push(-1);
            continue;
        }
        // the number of edges below v (or not above v), less one
        let c = match closed {
            Closed::Right if include_lowest && v == first => Some(0),
            Closed::Left if include_lowest && v == last => Some(k - 1),
            Closed::Right => e.partition_point(|&b| b < v).checked_sub(1),
            Closed::Left => e.partition_point(|&b| b <= v).checked_sub(1),
        };
        match c {
            Some(c) if c < k => {
                counts[c] += 1;
                codes.push(c as i32);
            }
            _ => {
                outside += 1;
                codes.push(-1);
            }
        }
    }
    Ok(Classes { codes, counts, outside, nan: nans })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Labels {
    /// Significant digits used, 3 to 17.
    pub digits: usize,
    pub edges: Vec<String>,
    /// One interval per class.
    pub classes: Vec<String>,
}

/// A short text on the stack.  The longest written is 24 bytes, -1.7976931348623157e+308.
#[derive(Clone, Copy)]
struct Text {
    bytes: [u8; 32],
    len: usize,
}

impl Text {
    const EMPTY: Text = Text { bytes: [0; 32], len: 0 };

    fn as_str(&self) -> &str {
        std::str::from_utf8(&self.bytes[..self.len]).unwrap_or("")
    }
}

impl Write for Text {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        let to = self.bytes.get_mut(self.len..self.len + s.len()).ok_or(std::fmt::Error)?;
        to.copy_from_slice(s.as_bytes());
        self.len += s.len();
        Ok(())
    }
}

/// v with d significant digits, 1 <= d <= 17, in the layout of C's %g.
fn general(v: f64, d: usize) -> Result<Text, std::fmt::Error> {
    let mut out = Text::EMPTY;
    if v < 0.0 {
        out.write_str("-")?;
    }
    if v.is_infinite() || v == 0.0 {
        out.write_str(if v == 0.0 { "0" } else { "inf" })?;
        return Ok(out);
    }
    let mut s = Text::EMPTY;
    write!(s, "{:.*e}", d - 1, v.abs())?;
    let (mantissa, exponent) = s.as_str().split_once('e').unwrap_or(("0", "0"));
    let ex: i32 = exponent.parse().unwrap_or(0);
    let mut all = Text::EMPTY;
    all.write_str(&mantissa[..1])?;
    all.write_str(mantissa.get(2..).unwrap_or(""))?;
    let digits = all.as_str().trim_end_matches('0');
    if ex < -4 || ex >= d as i32 {
        decimal(&mut out, digits, 1)?;
        write!(out, "e{}{:02}", if ex < 0 { '-' } else { '+' }, ex.abs())?;
    } else if ex < 0 {
        write!(out, "0.{}{digits}", &"000"[..(-ex - 1) as usize])?;
    } else {
        decimal(&mut out, digits, ex as usize + 1)?;
    }
    Ok(out)
}

/// The digits with the point after the first `whole`, zeros where digits are missing.
fn decimal(out: &mut Text, digits: &str, whole: usize) -> std::fmt::Result {
    if digits.len() <= whole {
        write!(out, "{digits:0<whole$}")
    } else {
        write!(out, "{}.{}", &digits[..whole], &digits[whole..])
    }
}

/// The parts in one new string.
fn joined(parts: &[&str]) -> Result<String, Error> {
    let mut s = String::new();
    s.try_reserve_exact(parts.iter().map(|p| p.len()).sum()).map_err(|_| Error::OutOfMemory)?;
    parts.iter().for_each(|p| s.push_str(p));
    Ok(s)
}

/// (32 bytes hold every text, so there is no error to pass on)
fn text(v: f64, digits: usize) -> Text {
    general(v, digits).unwrap_or(Text::EMPTY)
}

/// Whether the edges, which increase, all look different with this many digits.
fn differ(e: &[f64], digits: usize, cancel: Cancel) -> Result<bool, Error> {
    let mut last = Text::EMPTY;
    for part in e.chunks(BLOCK) {
        ask(cancel)?;
        for &v in part {
            let t = text(v, digits);
            if t.as_str() == last.as_str() {
                return Ok(false);
            }
            last = t;
        }
    }
    Ok(true)
}

/// The edges with the fewest digits that keep them different, and the intervals.
pub fn labels(edges: &Edges, closed: Closed, include_lowest: bool, cancel: Cancel) -> Result<Labels, Error> {
    let e = &edges.values;
    let mut digits = 3;
    while digits < 17 && !differ(e, digits, cancel)? {
        digits += 1;
    }
    let mut texts: Vec<String> = room(e.len())?;
    for part in e.chunks(BLOCK) {
        ask(cancel)?;
        for &v in part {
            texts.push(joined(&[text(v, digits).as_str()])?);
        }
    }
    let k = edges.classes();
    let mut classes = room(k)?;
    for (i, w) in texts.windows(2).enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        let open = if closed == Closed::Left || (include_lowest && i == 0) { "[" } else { "(" };
        let close = if closed == Closed::Right || (include_lowest && i + 1 == k) { "]" } else { ")" };
        classes.push(joined(&[open, &w[0], ",", &w[1], close])?);
    }
    Ok(Labels { digits, edges: texts, classes })
}
