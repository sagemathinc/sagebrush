//! Decides whether a claimed rolling result is right, bit for bit, from the definitions in SPEC.md alone.
//! Each window is collected by testing every row and sorted anew: slow on purpose. Interpolated values are
//! compared with the exact rational number in integers of units 2^-1074. Shares no code with the pack.

use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

/// (open or closed at the left end, at the right end)
pub type Ends = (bool, bool);

/// Rows of a window of `size` rows for row i, by asking every row.
pub fn fixed(rows: usize, size: usize, center: bool, ends: Ends, i: usize) -> Vec<usize> {
    // The half-open interval (last - size, last]; its open ends are the rows last - size and last.
    // 128 bits: size may be anything up to usize::MAX.
    let (i, size) = (i as i128, size as i128);
    let last = if size == 0 { i - 1 } else if center { i + (size - 1) / 2 } else { i };
    let first = last - size;
    (0..rows).filter(|&j| {
        let j = j as i128;
        // left of the right end and right of the left end; a row on both ends needs both closed
        (j > first || (j == first && ends.0)) && (j < last || (j == last && ends.1))
    }).collect()
}

/// Rows of a time window for row i. Twice every distance, for half widths.
pub fn time(t: &[i64], width: i64, center: bool, ends: Ends, i: usize) -> Vec<usize> {
    (0..t.len()).filter(|&j| {
        let d = 2 * (t[j] as i128 - t[i] as i128);
        let w = width as i128;
        let (a, b) = if center { (-w, w) } else { (-2 * w, 0) };
        let left = d > a || (ends.0 && d == a);
        let right = d < b || (ends.1 && d == b && (center || j <= i));
        left && right
    }).collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tie { Average, Min, Max }

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Rule { Linear, Lower, Higher, Midpoint, Nearest }

#[derive(Clone, Copy, Debug)]
pub enum What {
    Min,
    Max,
    Median,
    Quantile(f64, Rule),
    /// `row`: rank the result's own row, else the window's last row
    Rank { tie: Tie, ascending: bool, pct: bool, row: bool },
}

pub struct Case<'a> {
    pub x: &'a [f64],
    /// (rows of the window in increasing order, the row the result belongs to)
    pub windows: &'a [(Vec<usize>, usize)],
    pub what: What,
    pub min_periods: usize,
    pub nan_spreads: bool,
    pub infinite_is_missing: bool,
}

fn order(a: &f64, b: &f64) -> Ordering {
    a.partial_cmp(b).unwrap_or(Ordering::Equal).then(b.is_sign_negative().cmp(&a.is_sign_negative()))
}

pub fn check(c: &Case, out: &[f64]) -> Result<(), String> {
    if out.len() != c.windows.len() {
        return Err(format!("{} results for {} windows", out.len(), c.windows.len()));
    }
    for (r, ((rows, own), &got)) in c.windows.iter().zip(out).enumerate() {
        one(c, rows, *own, got).map_err(|m| format!("result {r} = {got:e}: {m}"))?;
    }
    Ok(())
}

fn one(c: &Case, rows: &[usize], own: usize, got: f64) -> Result<(), String> {
    let there = |v: f64| !(v.is_nan() || c.infinite_is_missing && v.is_infinite());
    let mut v: Vec<f64> = rows.iter().map(|&i| c.x[i]).filter(|&v| there(v)).collect();
    let m = v.len();
    let nothing = |why: &str| if got.is_nan() { Ok(()) } else { Err(format!("should be missing: {why}")) };
    if m == 0 || m < c.min_periods {
        return nothing("too few observations");
    }
    if c.nan_spreads && m < rows.len() {
        return nothing("a missing value in the window");
    }
    v.sort_by(order);
    let is = |want: f64| if got.to_bits() == want.to_bits() { Ok(()) } else { Err(format!("should be {want:e}")) };
    match c.what {
        What::Min => is(v[0]),
        What::Max => is(v[m - 1]),
        What::Median => between(v[(m - 1) / 2], v[m / 2], 0.5, got),
        What::Quantile(q, rule) => {
            if !(0.0..=1.0).contains(&q) {
                return Err("q outside [0, 1] has no result".into());
            }
            let h = q * (m - 1) as f64;
            let below = (0..m).rev().find(|&i| i as f64 <= h).ok_or("no position")?;
            let f = h - below as f64;
            if f == 0.0 {
                return is(v[below]);
            }
            match rule {
                Rule::Lower => is(v[below]),
                Rule::Higher => is(v[below + 1]),
                Rule::Nearest => is(v[if f < 0.5 { below } else if f > 0.5 { below + 1 } else { below + below % 2 }]),
                Rule::Midpoint => between(v[below], v[below + 1], 0.5, got),
                Rule::Linear => between(v[below], v[below + 1], f, got),
            }
        }
        What::Rank { tie, ascending, pct, row } => {
            let target = if row { own } else { rows[rows.len() - 1] };
            if !rows.contains(&target) || !there(c.x[target]) {
                return nothing("the ranked row is missing or not in the window");
            }
            let t = c.x[target];
            let ahead = v.iter().filter(|&&y| if ascending { y < t } else { y > t }).count();
            let equal = v.iter().filter(|&&y| y == t).count();
            let twice = match tie {
                Tie::Min => 2 * (ahead + 1),
                Tie::Max => 2 * (ahead + equal),
                Tie::Average => 2 * ahead + equal + 1,
            };
            // twice and 2m are exact doubles, so the one division rounds once
            is(twice as f64 / if pct { 2 * m } else { 2 } as f64)
        }
    }
}

/// An integer number of units 2^-1074.
fn units(x: f64) -> BigInt {
    let b = x.to_bits();
    let e = (b >> 52) & 0x7ff;
    let m = b & ((1 << 52) - 1);
    let n = if e == 0 { BigInt::from(m) } else { BigInt::from(m | 1 << 52) << (e as usize - 1) };
    if x < 0.0 { -n } else { n }
}

/// Is `got` the double nearest to a + (b - a) f, ties to even? 0 < f < 1, a <= b.
fn between(a: f64, b: f64, f: f64, got: f64) -> Result<(), String> {
    if a.to_bits() == b.to_bits() {
        return if got.to_bits() == a.to_bits() { Ok(()) } else { Err(format!("both neighbours are {a:e}")) };
    }
    if a.is_infinite() || b.is_infinite() {
        let ok = match (a.is_infinite(), b.is_infinite()) {
            (true, true) => got.is_nan(),
            (true, false) => got == a,
            _ => got == b,
        };
        return if ok { Ok(()) } else { Err(format!("between {a:e} and {b:e}")) };
    }
    if !got.is_finite() {
        return Err(format!("not finite between {a:e} and {b:e}"));
    }
    // f = n / 2^1074, so v = exact value * 2^1074 (in units) is an integer
    let v = (units(a) << 1074usize) + (units(b) - units(a)) * units(f);
    let zero = BigInt::from(0);
    if got == 0.0 && got.is_sign_negative() != (v < zero) {
        return Err("sign of zero".into());
    }
    let even = got.to_bits() & 1 == 0;
    for (side, near) in [(Ordering::Less, got.next_down()), (Ordering::Greater, got.next_up())] {
        if near.is_infinite() {
            continue;
        }
        // twice the value against the midpoint of got and its neighbour
        let c = (&v * BigInt::from(2)).cmp(&((units(got) + units(near)) << 1074usize));
        if c == side || (c == Ordering::Equal && !even) {
            return Err(format!("{near:e} is nearer to the point {f:e} of the way from {a:e} to {b:e}"));
        }
    }
    Ok(())
}
