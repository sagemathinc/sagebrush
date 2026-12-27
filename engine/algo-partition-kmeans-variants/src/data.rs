//! Checked and scaled input, the computed squared distance, and the search for the nearest centre. Mostly from the author's pack al.l-kmeans.
use crate::num::{by_piece, copy, exponent, filled, scaled, Meter, Sum, PIECE};
use crate::{Error, Points, MAX_ROWS, MAX_SQUARES};
use std::borrow::Cow;

pub const BLOCK: usize = 64;

/// Shape errors in the order of SPEC.md: no clusters, shapes, too few points.
pub fn shape(p: &Points, k: usize) -> Result<(), Error> {
    if k == 0 {
        return Err(Error::NoClusters);
    }
    if p.columns == 0 || p.rows.checked_mul(p.columns) != Some(p.values.len()) {
        return Err(Error::Shape);
    }
    if k > p.rows { Err(Error::TooFewPoints) } else { Ok(()) }
}

/// Points within the range of the row numbers and of the sums. With k <= n the centres are no larger than the points.
pub fn size(p: &Points) -> Result<(), Error> {
    if p.rows as u64 > MAX_ROWS || p.values.len() as u128 > MAX_SQUARES { Err(Error::TooLarge) } else { Ok(()) }
}

/// The largest |value|, or an error for a value that isn't finite.
pub fn largest(v: &[f64], meter: &mut Meter) -> Result<f64, Error> {
    let mut top = 0f64;
    for part in v.chunks(1 << 16) {
        let (mut m, mut bad) = (0f64, false);
        for x in part {
            bad |= !x.is_finite();
            m = m.max(x.abs());
        }
        if bad {
            return Err(Error::NotFinite);
        }
        top = top.max(m);
        meter.add(part.len())?;
    }
    Ok(top)
}

/// The power of two taken out of values whose largest size is `top`. Large values come down only to 2^400, where no sum of squares overflows:
/// each further power would let more of the small ones underflow.
pub fn shift_for(top: f64) -> i32 {
    match exponent(top) {
        _ if top == 0.0 => 0,
        e if e > 400 => e - 400,
        e if e < -100 => e,
        _ => 0,
    }
}

/// v * 2^e, a copy only where one is needed.
pub fn times<'a>(v: &'a [f64], e: i32, meter: &mut Meter) -> Result<Cow<'a, [f64]>, Error> {
    if e == 0 {
        return Ok(Cow::Borrowed(v));
    }
    let mut out = filled(0f64, v.len(), meter)?;
    for (a, b) in out.chunks_mut(1 << 16).zip(v.chunks(1 << 16)) {
        a.iter_mut().zip(b).for_each(|(a, b)| *a = scaled(*b, e));
        meter.add(4 * a.len())?;
    }
    Ok(Cow::Owned(out))
}

/// Centres in the caller's scale. A mean is never beyond the largest value, though rounding may take it to 2^1024.
pub fn restore(v: &mut [f64], shift: i32, meter: &mut Meter) -> Result<(), Error> {
    if shift != 0 {
        for part in v.chunks_mut(1 << 16) {
            part.iter_mut().for_each(|x| *x = scaled(*x, shift).clamp(-f64::MAX, f64::MAX));
            meter.add(4 * part.len())?;
        }
    }
    Ok(())
}

/// The mean over the columns of their population variances, without weights: for each column sum (x - m)^2 - (sum (x - m))^2 / n, which is n times the
/// variance for every m (the corrected two-pass algorithm), since a mean m far from 0 can be rounded by as much as the values spread.
pub fn mean_variance(x: &[f64], d: usize, meter: &mut Meter) -> Result<f64, Error> {
    let n = x.len() / d;
    let mut sums = filled(Sum::default(), d, meter)?;
    for row in x.chunks_exact(d) {
        by_piece(d, meter, |r| sums[r.clone()].iter_mut().zip(&row[r]).for_each(|(s, x)| s.add(*x)))?;
        meter.add(d)?;
    }
    let mut count = Sum::default();
    count.add(n as f64);
    let mut m = filled(0f64, d, meter)?;
    by_piece(d, meter, |r| m[r.clone()].iter_mut().zip(&sums[r]).for_each(|(o, s)| *o = s.over(count)))?;
    let mut squares = Sum::default();
    let mut rest = filled(0f64, d, meter)?;
    for row in x.chunks_exact(d) {
        squares.add(distance(row, &m, meter)?);
        by_piece(d, meter, |r| rest[r.clone()].iter_mut().zip(row[r.clone()].iter().zip(&m[r])).for_each(|(r, (x, m))| *r += x - m))?;
        meter.add(2 * d)?;
    }
    let mut correction = Sum::default();
    by_piece(d, meter, |r| rest[r].iter().for_each(|r| correction.add(r * r)))?;
    Ok(((squares.value() - correction.value() / n as f64) / n as f64 / d as f64).max(0.0))
}

/// The sum of f(x, c) over one block (at most 64 features), in the order SPEC.md fixes.
#[inline(always)]
fn block(x: &[f64], c: &[f64], f: impl Fn(f64, f64) -> f64) -> f64 {
    let mut s = [0f64; 8];
    let (xs, cs) = (x.chunks_exact(8), c.chunks_exact(8));
    let (xr, cr) = (xs.remainder(), cs.remainder());
    for (x, c) in xs.zip(cs) {
        for q in 0..8 {
            s[q] += f(x[q], c[q]);
        }
    }
    for (s, (x, c)) in s.iter_mut().zip(xr.iter().zip(cr)) {
        *s += f(*x, *c);
    }
    ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]))
}

/// D(x, c). It polls inside a row of more than `PIECE` columns only.
#[inline]
pub fn distance(x: &[f64], c: &[f64], meter: &mut Meter) -> Result<f64, Error> {
    distance_below(x, c, f64::INFINITY, meter)
}

/// D(x, c) of a row of at most `PIECE` columns.
#[inline]
pub fn distance_short(x: &[f64], c: &[f64]) -> f64 {
    if x.len() <= BLOCK { block(x, c, |x, c| (x - c) * (x - c)) } else { distance_on(0.0, x, c, f64::INFINITY) }
}

/// D(x, c), or (for more than one block) infinity once it is known to be at least `limit`: the partial sums never decrease.
#[inline]
fn distance_below(x: &[f64], c: &[f64], limit: f64, meter: &mut Meter) -> Result<f64, Error> {
    if x.len() <= BLOCK {
        return Ok(block(x, c, |x, c| (x - c) * (x - c)));
    }
    if x.len() > PIECE {
        return distance_long(x, c, limit, meter);
    }
    Ok(distance_on(0.0, x, c, limit))
}

/// `sum` and the further blocks' sums added to it, up to `limit`.
#[inline]
fn distance_on(mut sum: f64, x: &[f64], c: &[f64], limit: f64) -> f64 {
    for (x, c) in x.chunks(BLOCK).zip(c.chunks(BLOCK)) {
        sum += block(x, c, |x, c| (x - c) * (x - c));
        if sum >= limit {
            return f64::INFINITY;
        }
    }
    sum
}

/// The same with polls (a piece is a whole number of blocks). Kept out of the way of the short rows, which it would slow down.
#[cold]
#[inline(never)]
fn distance_long(x: &[f64], c: &[f64], limit: f64, meter: &mut Meter) -> Result<f64, Error> {
    let mut sum = 0.0;
    for (x, c) in x.chunks(PIECE).zip(c.chunks(PIECE)) {
        sum = distance_on(sum, x, c, limit);
        if sum == f64::INFINITY {
            break;
        }
        meter.add(x.len())?;
    }
    Ok(sum)
}

/// P(x, c), the computed inner product.
#[inline]
pub fn product(x: &[f64], c: &[f64], meter: &mut Meter) -> Result<f64, Error> {
    if x.len() > PIECE { product_long(x, c, meter) } else { Ok(product_short(x, c)) }
}

/// P(x, c) of a row of at most `PIECE` columns.
#[inline]
pub fn product_short(x: &[f64], c: &[f64]) -> f64 {
    product_on(0.0, x, c)
}

#[inline]
fn product_on(sum: f64, x: &[f64], c: &[f64]) -> f64 {
    x.chunks(BLOCK).zip(c.chunks(BLOCK)).map(|(x, c)| block(x, c, |x, c| x * c)).fold(sum, |s, t| s + t)
}

#[cold]
#[inline(never)]
fn product_long(x: &[f64], c: &[f64], meter: &mut Meter) -> Result<f64, Error> {
    let mut sum = 0.0;
    for (x, c) in x.chunks(PIECE).zip(c.chunks(PIECE)) {
        sum = product_on(sum, x, c);
        meter.add(x.len())?;
    }
    Ok(sum)
}

const LANES: usize = 8;

/// Centres ready for the search: for few columns also in groups of eight, column by column, filled up with infinities (which are never nearest).
pub struct Finder<'a> {
    c: Cow<'a, [f64]>,
    d: usize,
    groups: Vec<[f64; LANES]>,
}

impl<'a> Finder<'a> {
    pub fn new(c: impl Into<Cow<'a, [f64]>>, d: usize, meter: &mut Meter) -> Result<Self, Error> {
        let c = c.into();
        let k = c.len() / d;
        let mut groups = Vec::new();
        if d < LANES {
            groups = filled([f64::INFINITY; LANES], k.div_ceil(LANES) * d, meter)?;
            for (j, row) in c.chunks_exact(d).enumerate() {
                for (f, x) in row.iter().enumerate() {
                    groups[j / LANES * d + f][j % LANES] = *x;
                }
                meter.add(d)?;
            }
        }
        Ok(Finder { c, d, groups })
    }
    /// The smallest index with the least D, and that D.
    pub fn nearest(&self, x: &[f64], meter: &mut Meter) -> Result<(u32, f64), Error> {
        match self.d {
            1 => self.few::<1>(x, meter),
            2 => self.few::<2>(x, meter),
            3 => self.few::<3>(x, meter),
            4 => self.few::<4>(x, meter),
            5 => self.few::<5>(x, meter),
            6 => self.few::<6>(x, meter),
            7 => self.few::<7>(x, meter),
            d => {
                let (mut best, mut least) = (0, f64::INFINITY);
                for (j, c) in self.c.chunks_exact(d).enumerate() {
                    let t = distance_below(x, c, least, meter)?;
                    if t < least {
                        (best, least) = (j, t);
                    }
                    meter.add(d)?;
                }
                Ok((best as u32, least))
            }
        }
    }
    /// Eight centres at a time. The same numbers as `distance`, since each of its eight sums has one term at most.
    #[inline(always)]
    fn few<const D: usize>(&self, x: &[f64], meter: &mut Meter) -> Result<(u32, f64), Error> {
        let (mut best, mut least) = (0, f64::INFINITY);
        for (at, groups) in self.groups.chunks(D << 10).enumerate() {
            for (g, group) in groups.chunks_exact(D).enumerate() {
                let mut s = [[0f64; LANES]; 8];
                for f in 0..D {
                    for q in 0..LANES {
                        let t = x[f] - group[f][q];
                        s[f][q] = t * t;
                    }
                }
                let add = |a: &[f64; LANES], b: &[f64; LANES]| -> [f64; LANES] { std::array::from_fn(|q| a[q] + b[q]) };
                let d = add(&add(&add(&s[0], &s[1]), &add(&s[2], &s[3])), &add(&add(&s[4], &s[5]), &add(&s[6], &s[7])));
                let m = d.iter().fold(f64::INFINITY, |m, t| if *t < m { *t } else { m });
                if m < least {
                    least = m;
                    best = ((at << 10) + g) * LANES + d.iter().position(|t| *t == m).unwrap_or(0);
                }
            }
            meter.add(groups.len() * LANES)?;
        }
        Ok((best as u32, least))
    }
}

/// Labels of all points, and the sum of w D.
pub fn label_all(x: &[f64], d: usize, w: &Weights, c: &[f64], meter: &mut Meter) -> Result<(Vec<u32>, f64), Error> {
    let find = Finder::new(c, d, meter)?;
    let mut labels = filled(0u32, x.len() / d, meter)?;
    let mut sum = Sum::default();
    for (i, (x, label)) in x.chunks_exact(d).zip(&mut labels).enumerate() {
        let (j, t) = find.nearest(x, meter)?;
        *label = j;
        sum.add(w.for_square(i) * t);
    }
    Ok((labels, sum.value()))
}

/// True weights are w (`one` if `None`) times 2^shift. The largest is in [2^500, 2^501), so none is below 1, and a product with one loses nothing by underflow.
pub struct Weights {
    w: Option<Vec<f64>>,
    one: f64,
    pub shift: i32,
    /// Products with squared distances take the weights times 2^down, `down` <= 0.
    down: i32,
    factor: f64,
}

impl Weights {
    #[inline(always)]
    pub fn at(&self, i: usize) -> f64 {
        self.w.as_ref().map_or(self.one, |w| w[i])
    }
    /// The weight for a product with D.
    #[inline(always)]
    pub fn for_square(&self, i: usize) -> f64 {
        self.at(i) * self.factor
    }
    /// A sum of such products in the caller's unit, where the values were divided by 2^shift.
    pub fn inertia(&self, sum: f64, shift: i32) -> f64 {
        scaled(sum, 2 * shift + self.shift - self.down)
    }
    /// `w` has been found to be of the right length. With `more`, further numbers in the unit of the weights are held to the same limits, and scaled along.
    /// `top`: the largest |value| of the points and centres on their scale, at most 2^401.
    pub fn new(w: Option<&[f64]>, more: Option<&mut Vec<f64>>, top: f64, meter: &mut Meter) -> Result<Weights, Error> {
        let (mut least, mut most, mut heaviest) = if w.is_none() { (1f64, 1f64, 1f64) } else { (f64::INFINITY, 0.0, 0.0) };
        let extra: &[f64] = more.as_ref().map_or(&[], |m| m);
        for (weights, v) in [(true, w.unwrap_or(&[])), (false, extra)] {
            for part in v.chunks(1 << 16) {
                for &x in part {
                    if !(x >= 0.0 && x.is_finite()) {
                        return Err(Error::BadWeight);
                    }
                    most = most.max(x);
                    if x > 0.0 {
                        least = least.min(x);
                    }
                }
                meter.add(part.len())?;
            }
            if weights {
                heaviest = most;
            }
        }
        if heaviest == 0.0 {
            return Err(Error::ZeroWeight);
        }
        if exponent(most) - exponent(least) > 500 {
            return Err(Error::WeightRange);
        }
        // Only a power of two is taken out, so that every comparison stays as it is.
        let shift = exponent(most) - 500;
        // With |values| < 2^(e + 1) a square is below 2^(2 e + 4); at most 2^48 of them (MAX_SQUARES) times weights below 2^(501 + down) stay below 2^1023.
        let down = if top == 0.0 { 0 } else { (470 - 2 * exponent(top)).min(0) };
        if let Some(m) = more {
            for part in m.chunks_mut(1 << 16) {
                part.iter_mut().for_each(|x| *x = scaled(*x, -shift));
                meter.add(4 * part.len())?;
            }
        }
        let w = match w {
            Some(w) => Some(match times(w, -shift, meter)? {
                Cow::Owned(v) => v,
                Cow::Borrowed(v) => {
                    let mut o = filled(0f64, v.len(), meter)?;
                    copy(&mut o, v, meter)?;
                    o
                }
            }),
            None => None,
        };
        Ok(Weights { w, one: scaled(1.0, -shift), shift, down, factor: scaled(1.0, down) })
    }
}
