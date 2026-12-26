//! Weighted quantiles, with every sum of weights exact.

use crate::big::{Big, Sum};
use crate::exact::{lerp, split, Den, Fraction, HALF};
use crate::quantile::fractions;
use crate::select::{key, sort, unkey};
use crate::{ask, filled, room, Cancel, Error, NanPolicy, Prob, Status, BLOCK};

#[derive(Debug, Clone, PartialEq)]
pub struct WeightedQuantiles {
    /// One per probability, in the order given.
    pub values: Vec<f64>,
    /// Rows used.
    pub n: usize,
    /// Rows of positive weight whose value was NaN.
    pub dropped_nan: usize,
    /// Rows of weight 0.
    pub dropped_zero: usize,
    pub status: Status,
}

/// The rows by value, then weight; weights are integers m 2^(e - unit).
struct Rows {
    rows: Vec<(i64, u64)>,
    unit: i64,
    total: Big,
    /// Whether the total stays below 2^126.
    short: bool,
    dropped_nan: usize,
    dropped_zero: usize,
}

impl Rows {
    fn new(x: &[f64], w: &[f64], nan: NanPolicy, cancel: Cancel) -> Result<Rows, Error> {
        if x.len() != w.len() {
            return Err(Error::LengthMismatch);
        }
        crate::check_len(x.len())?;
        ask(cancel)?;
        let mut rows = room(x.len())?;
        let (mut dropped_nan, mut dropped_zero) = (0, 0);
        let (mut unit, mut top) = (i64::MAX, i64::MIN);
        for (i, (&v, &c)) in x.iter().zip(w).enumerate() {
            if i % BLOCK == 0 {
                ask(cancel)?;
            }
            if !(c.is_finite() && c >= 0.0) {
                return Err(Error::BadWeight(i));
            }
            if c == 0.0 {
                dropped_zero += 1;
            } else if v.is_nan() {
                if nan == NanPolicy::Error {
                    return Err(Error::NanInData(i));
                }
                dropped_nan += 1;
            } else {
                let (m, e) = split(c);
                unit = unit.min(e);
                top = top.max(e + 64 - m.leading_zeros() as i64);
                rows.push((key(v), c.to_bits()));
            }
        }
        sort(&mut rows, cancel)?;
        let mut out = Rows { rows, unit, total: Big::ZERO, short: false, dropped_nan, dropped_zero };
        if out.rows.is_empty() {
            return Ok(out);
        }
        // every weight is below 2^(top - unit) units, and there are at most 2^47
        out.short = top - unit + 47 <= 126;
        out.total = if out.short { out.sum::<u128>(cancel)? } else { out.sum::<Big>(cancel)? };
        Ok(out)
    }

    fn sum<S: Sum>(&self, cancel: Cancel) -> Result<Big, Error> {
        let mut s = S::ZERO;
        for part in self.rows.chunks(BLOCK) {
            ask(cancel)?;
            for r in part {
                let (m, sh) = self.weight(r);
                s.add(m, sh);
            }
        }
        Ok(s.to_big())
    }

    /// The weight of a row as m 2^sh units.
    fn weight(&self, r: &(i64, u64)) -> (u64, u64) {
        let (m, e) = split(f64::from_bits(r.1));
        (m, (e - self.unit) as u64)
    }

    fn big_weight(&self, k: usize) -> Big {
        let (m, sh) = self.weight(&self.rows[k]);
        Big::from_u128(m as u128).shl(sh)
    }

    fn x(&self, k: usize) -> f64 {
        unkey(self.rows[k].0)
    }

    fn finish(self, values: Vec<f64>) -> WeightedQuantiles {
        let n = self.rows.len();
        let status = if n == 0 { Status::Empty } else { Status::Ok };
        WeightedQuantiles { values, n, dropped_nan: self.dropped_nan, dropped_zero: self.dropped_zero, status }
    }
}

/// floor(b / den), and whether that is exact.
fn over(b: &Big, den: Den) -> (Big, bool) {
    match den {
        Den::Pow2(s) => b.shr(s as u64),
        Den::Int(d) => b.div(d),
    }
}

fn times(b: &Big, den: Den) -> Big {
    match den {
        Den::Pow2(s) => b.shl(s as u64),
        Den::Int(d) => b.mul(d),
    }
}

/// A probability and its index in the caller's list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Asked {
    p: Fraction,
    at: usize,
}

impl Default for Asked {
    fn default() -> Self {
        Asked { p: Fraction { num: 0, den: Den::Int(1) }, at: 0 }
    }
}

/// The probabilities in increasing order.
fn in_order(p: &[Prob], cancel: Cancel) -> Result<Vec<Asked>, Error> {
    let ps = fractions(p, cancel)?;
    let mut out = room(ps.len())?;
    for (at, &p) in ps.iter().enumerate() {
        if at % BLOCK == 0 {
            ask(cancel)?;
        }
        out.push(Asked { p, at });
    }
    drop(ps);
    sort(&mut out, cancel)?;
    Ok(out)
}

/// One pass over the rows for increasing thresholds.
struct Walk<'a, S> {
    rows: &'a Rows,
    /// The current row, 0-based, and the sum of the weights up to it.
    k: usize,
    sum: S,
    /// Work since the last question to `cancel`, in rows.
    work: usize,
}

impl<'a, S: Sum> Walk<'a, S> {
    /// At the first row; there must be one.
    fn new(rows: &'a Rows) -> Self {
        let mut w = Walk { rows, k: 0, sum: S::ZERO, work: 0 };
        w.add(0);
        w
    }

    fn add(&mut self, k: usize) {
        let (m, sh) = self.rows.weight(&self.rows.rows[k]);
        self.sum.add(m, sh);
        self.k = k;
    }

    /// Counts work; one probability with its long integers counts as 64 rows.
    fn worked(&mut self, rows: usize, cancel: Cancel) -> Result<(), Error> {
        self.work += rows;
        if self.work >= BLOCK {
            self.work = 0;
            ask(cancel)?;
        }
        Ok(())
    }

    /// Goes on to the first row where the sum is at least t, or to the last
    /// row; returns the sum there.
    fn reach(&mut self, t: &Big, cancel: Cancel) -> Result<Big, Error> {
        self.worked(64, cancel)?;
        let t = S::from_big(t);
        while !self.sum.reaches(&t) && self.k + 1 < self.rows.rows.len() {
            self.add(self.k + 1);
            self.worked(1, cancel)?;
        }
        Ok(self.sum.to_big())
    }
}

/// Keeps, in the caller's order, the first probability that falls between -inf and inf.
fn note(bad: &mut Option<usize>, i: usize) -> f64 {
    *bad = Some(bad.map_or(i, |b| b.min(i)));
    f64::NAN
}

/// inf{x : F(x) >= p} for the weighted empirical distribution function F.
/// With `average`, the mean of x_k and the next larger value if F(x_k) = p.
pub fn weighted_inverse_cdf(
    x: &[f64],
    w: &[f64],
    p: &[Prob],
    average: bool,
    nan: NanPolicy,
    cancel: Cancel,
) -> Result<WeightedQuantiles, Error> {
    let asked = in_order(p, cancel)?;
    let rows = Rows::new(x, w, nan, cancel)?;
    let mut values = filled(p.len(), f64::NAN, cancel)?;
    if rows.rows.is_empty() {
        return Ok(rows.finish(values));
    }
    if rows.short {
        steps::<u128>(&rows, &asked, average, &mut values, cancel)?;
    } else {
        steps::<Big>(&rows, &asked, average, &mut values, cancel)?;
    }
    Ok(rows.finish(values))
}

fn steps<S: Sum>(rows: &Rows, asked: &[Asked], average: bool, values: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let last = rows.rows.len() - 1;
    let mut walk = Walk::<S>::new(rows);
    let mut bad = None;
    for &Asked { p, at } in asked {
        // C_k >= p W for integers C_k means C_k >= ceil(p W)
        let (mut t, exact) = over(&rows.total.mul(p.num), p.den);
        if !exact {
            t.add_one();
        }
        let c = walk.reach(&t, cancel)?;
        let (k, v) = (walk.k, rows.x(walk.k));
        values[at] = if average && exact && c == t && k < last {
            lerp(v, rows.x(k + 1), HALF).unwrap_or_else(|| note(&mut bad, at))
        } else {
            v
        };
    }
    bad.map_or(Ok(()), |i| Err(Error::OppositeInfinities(i)))
}

/// Linear interpolation between the points (P_k, x_k),
/// P_k = (C_k - a w_k) / (W + (1 - 2a) W/m).
pub fn weighted_interpolated(
    x: &[f64],
    w: &[f64],
    p: &[Prob],
    a: Prob,
    nan: NanPolicy,
    cancel: Cancel,
) -> Result<WeightedQuantiles, Error> {
    let asked = in_order(p, cancel)?;
    let a = Fraction::new(a).ok_or(Error::BadConstant)?;
    let rows = Rows::new(x, w, nan, cancel)?;
    let mut values = filled(p.len(), f64::NAN, cancel)?;
    if rows.rows.is_empty() {
        return Ok(rows.finish(values));
    }
    if rows.short {
        line::<u128>(&rows, &asked, a, &mut values, cancel)?;
    } else {
        line::<Big>(&rows, &asked, a, &mut values, cancel)?;
    }
    Ok(rows.finish(values))
}

fn line<S: Sum>(rows: &Rows, asked: &[Asked], a: Fraction, values: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let m = rows.rows.len();
    // With a = Ma/Da and p = M/N:  P_k <= p  iff  L_k m N <= M W K,
    // L_k = Da C_k - Ma w_k,  K = Da (m + 1) - 2 Ma.
    let wk = times(&rows.total.mul(m as u64 + 1), a.den).sub(&rows.total.mul(a.num).shl(1));
    let level = |k: usize, c: &Big| times(c, a.den).sub(&rows.big_weight(k).mul(a.num));
    let mut walk = Walk::<S>::new(rows);
    let mut bad = None;
    for &Asked { p, at } in asked {
        let right = wk.mul(p.num);
        // the first k with Da C_k > right/(m N); L_k <= Da C_k <= L_(k+1) then leaves two candidates
        let (t, _) = over(&right.div(m as u64).0, p.den);
        let (mut t, _) = over(&t, a.den);
        t.add_one();
        let c = walk.reach(&t, cancel)?;
        let k = walk.k;
        if c.cmp_to(&t).is_lt() {
            // even the last sum is not above the threshold
            values[at] = rows.x(m - 1);
            continue;
        }
        let scaled = |l: &Big| times(&l.mul(m as u64), p.den);
        let here = scaled(&level(k, &c));
        // (lower point, its level, upper point, its level)
        let (lo, l, hi, h) = if here.cmp_to(&right).is_le() {
            if k + 1 >= m {
                values[at] = rows.x(m - 1);
                continue;
            }
            let mut next = c.clone();
            let (f, sh) = rows.weight(&rows.rows[k + 1]);
            next.add_shifted(f, sh);
            (k, here, k + 1, scaled(&level(k + 1, &next)))
        } else {
            if k == 0 {
                values[at] = rows.x(0);
                continue;
            }
            let before = c.sub(&rows.big_weight(k));
            (k - 1, scaled(&level(k - 1, &before)), k, here)
        };
        let up = right.sub(&l);
        values[at] = if up.is_zero() {
            rows.x(lo)
        } else {
            lerp(rows.x(lo), rows.x(hi), up.over(&h.sub(&l))).unwrap_or_else(|| note(&mut bad, at))
        };
    }
    bad.map_or(Ok(()), |i| Err(Error::OppositeInfinities(i)))
}
