//! Checked input, scaled if need be; centres; and the computed squared distance.
use crate::num::{copy, exponent, filled, scaled, Meter, Sum};
use crate::{Error, Points, Values, MAX_COLUMNS, MAX_ROWS};
use std::borrow::Cow;

pub const BLOCK: usize = 64;

/// The shape of the points, if it is one.
pub struct Shape {
    pub n: usize,
    pub d: usize,
}

pub fn shape(p: &Points, k: usize) -> Result<Shape, Error> {
    if k == 0 {
        return Err(Error::NoClusters);
    }
    let len = |v: &Values| match v {
        Values::F64(x) => x.len(),
        Values::F32(x) => x.len(),
    };
    let s = match p {
        Points::Dense { values, rows, columns } => {
            if rows.checked_mul(*columns) != Some(len(values)) {
                return Err(Error::Shape);
            }
            Shape { n: *rows, d: *columns }
        }
        Points::Csr { starts, indices, values, columns } => {
            let stored = len(values);
            if starts.first() != Some(&0) || starts.last() != Some(&stored) || indices.len() != stored {
                return Err(Error::Shape);
            }
            Shape { n: starts.len() - 1, d: *columns }
        }
    };
    if s.d == 0 {
        return Err(Error::Shape);
    }
    if k > s.n {
        return Err(Error::TooFewPoints);
    }
    Ok(s)
}

/// The largest |value|, or an error for a value that isn't finite.
fn largest(v: &[f64], meter: &mut Meter) -> Result<f64, Error> {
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

fn scale(v: &mut [f64], e: i32, meter: &mut Meter) -> Result<(), Error> {
    for part in v.chunks_mut(1 << 16) {
        for x in part.iter_mut() {
            *x = scaled(*x, e);
        }
        meter.add(4 * part.len())?;
    }
    Ok(())
}

pub struct Data<'a> {
    pub n: usize,
    pub d: usize,
    pub x: Cow<'a, [f64]>,
    /// For CSR: starts and column indices.
    pub sparse: Option<(&'a [usize], &'a [u32])>,
    /// Values were multiplied by 2^-shift.
    pub shift: i32,
    /// The column means taken off.
    pub offset: Option<Vec<f64>>,
}

impl<'a> Data<'a> {
    /// Checks and scales the values, and `init` with them.
    pub fn new(p: &Points<'a>, init: Option<&mut Vec<f64>>, center: bool, meter: &mut Meter) -> Result<Self, Error> {
        let (values, n, d, sparse) = match *p {
            Points::Dense { values, rows, columns } => (values, rows, columns, None),
            Points::Csr { starts, indices, values, columns } => {
                for w in starts.windows(2) {
                    let row = if w[0] <= w[1] { indices.get(w[0]..w[1]) } else { None };
                    let row = row.ok_or(Error::Shape)?;
                    if row.windows(2).any(|q| q[0] >= q[1]) || row.last().is_some_and(|&f| f as usize >= columns) {
                        return Err(Error::Shape);
                    }
                    meter.add(row.len() + 1)?;
                }
                (values, starts.len() - 1, columns, Some((starts, indices)))
            }
        };
        let mut x: Cow<'a, [f64]> = match values {
            Values::F64(v) => Cow::Borrowed(v),
            Values::F32(v) => {
                let mut w = filled(0f64, v.len(), meter)?;
                for (a, b) in w.chunks_mut(1 << 16).zip(v.chunks(1 << 16)) {
                    for (a, b) in a.iter_mut().zip(b) {
                        *a = *b as f64;
                    }
                    meter.add(a.len())?;
                }
                Cow::Owned(w)
            }
        };
        let mut top = largest(&x, meter)?;
        if let Some(c) = &init {
            top = top.max(largest(c, meter)?);
        }
        let shift = if top == 0.0 || (2f64.powi(-100)..=2f64.powi(400)).contains(&top) { 0 } else { exponent(top) };
        let center = center && sparse.is_none();
        if (shift != 0 || center) && matches!(x, Cow::Borrowed(_)) {
            let mut w = filled(0f64, x.len(), meter)?;
            copy(&mut w, &x, meter)?;
            x = Cow::Owned(w);
        }
        let mut data = Data { n, d, x, sparse, shift, offset: None };
        if shift != 0 {
            scale(data.x.to_mut(), -shift, meter)?;
        }
        let means = if center { Some(data.means(meter)?) } else { None };
        if let Some(m) = &means {
            for row in data.x.to_mut().chunks_exact_mut(d) {
                for (x, m) in row.iter_mut().zip(m) {
                    *x -= m;
                }
                meter.add(d)?;
            }
        }
        if let Some(c) = init {
            if shift != 0 {
                scale(c, -shift, meter)?;
            }
            if let Some(m) = &means {
                for row in c.chunks_exact_mut(d) {
                    for (x, m) in row.iter_mut().zip(m) {
                        *x -= m;
                    }
                    meter.add(d)?;
                }
            }
        }
        data.offset = means;
        Ok(data)
    }
    pub fn dense(&self, i: usize) -> &[f64] {
        &self.x[i * self.d..(i + 1) * self.d]
    }
    /// The stored entries of row i: columns and values.
    pub fn entries(&self, i: usize, (starts, indices): (&'a [usize], &'a [u32])) -> (&'a [u32], &[f64]) {
        (&indices[starts[i]..starts[i + 1]], &self.x[starts[i]..starts[i + 1]])
    }
    /// The number of stored values of row i.
    pub fn stored(&self, i: usize) -> usize {
        self.sparse.map_or(self.d, |(s, _)| s[i + 1] - s[i])
    }
    fn means(&self, meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let mut sums = filled(Sum::default(), self.d, meter)?;
        for i in 0..self.n {
            match self.sparse {
                None => sums.iter_mut().zip(self.dense(i)).for_each(|(s, x)| s.add(*x)),
                Some(at) => {
                    let (f, x) = self.entries(i, at);
                    f.iter().zip(x).for_each(|(f, x)| sums[*f as usize].add(*x));
                }
            }
            meter.add(self.stored(i) + 1)?;
        }
        let mut n = Sum::default();
        n.add(self.n as f64);
        let mut out = filled(0f64, self.d, meter)?;
        out.iter_mut().zip(&sums).for_each(|(o, s)| *o = s.over(n));
        Ok(out)
    }
    /// The mean over the columns of their population variances: for each column (1.7) of Chan, Golub and LeVeque, the corrected two-pass algorithm.
    /// Dense and CSR rows are added in the same order, the zeros of a column last.
    pub fn mean_variance(&self, meter: &mut Meter) -> Result<f64, Error> {
        let m = Centers::new(self.means(meter)?, self.d, self.sparse.is_some(), meter)?;
        let mut squares = Sum::default();
        // for each column the sum of x - m and the number of terms, both without the zeros
        let mut rest = filled(0f64, self.d, meter)?;
        let mut seen = filled(0u32, self.d, meter)?;
        for i in 0..self.n {
            squares.add(self.distance(i, &m, 0));
            let mut add = |f: usize, x: f64| {
                if x != 0.0 {
                    rest[f] += x - m.v[f];
                    seen[f] += 1;
                }
            };
            match self.sparse {
                None => self.dense(i).iter().enumerate().for_each(|(f, x)| add(f, *x)),
                Some(at) => {
                    let (f, x) = self.entries(i, at);
                    f.iter().zip(x).for_each(|(f, x)| add(*f as usize, *x));
                }
            }
            meter.add(self.distance_work(i))?;
        }
        let n = self.n as f64;
        let mut correction = Sum::default();
        for ((r, seen), m) in rest.iter().zip(&seen).zip(&m.v) {
            let r = r - (self.n - *seen as usize) as f64 * m;
            correction.add(r * r);
        }
        Ok(((squares.value() - correction.value() / n) / n / self.d as f64).max(0.0))
    }
    /// The work of one D for row i, at most (for CSR it goes block by block).
    pub fn distance_work(&self, i: usize) -> usize {
        self.d.min(self.stored(i).saturating_mul(64).saturating_add(self.d / 64)) + 1
    }
}

/// The sum of (x - c)^2 over one block (at most 64 features), in the order SPEC.md fixes.
#[inline(always)]
fn block(x: &[f64], c: &[f64]) -> f64 {
    let mut s = [0f64; 8];
    let (xs, cs) = (x.chunks_exact(8), c.chunks_exact(8));
    let (xr, cr) = (xs.remainder(), cs.remainder());
    for (x, c) in xs.zip(cs) {
        for q in 0..8 {
            let t = x[q] - c[q];
            s[q] += t * t;
        }
    }
    for (s, (x, c)) in s.iter_mut().zip(xr.iter().zip(cr)) {
        *s += (x - c) * (x - c);
    }
    tree(&s)
}

#[inline(always)]
fn tree(s: &[f64; 8]) -> f64 {
    ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]))
}

/// D(x, c).
pub fn distance(x: &[f64], c: &[f64]) -> f64 {
    distance_below(x, c, f64::INFINITY)
}

/// D(x, c), or (for more than one block) infinity once it is known to be at least `limit`: the partial sums never decrease.
#[inline]
pub fn distance_below(x: &[f64], c: &[f64], limit: f64) -> f64 {
    if x.len() <= BLOCK {
        return block(x, c);
    }
    let mut sum = 0.0;
    for (x, c) in x.chunks(BLOCK).zip(c.chunks(BLOCK)) {
        sum += block(x, c);
        if sum >= limit {
            return f64::INFINITY;
        }
    }
    sum
}

/// k points that distances are taken to, with what CSR rows need.
pub struct Centers {
    pub k: usize,
    pub d: usize,
    pub v: Vec<f64>,
    /// For each centre the sums of its squares over the blocks.
    blocks: Vec<f64>,
    /// D(0, c)
    pub norms: Vec<f64>,
    /// Column by column.
    pub turned: Vec<f64>,
}

impl Centers {
    pub fn new(v: Vec<f64>, d: usize, sparse: bool, meter: &mut Meter) -> Result<Self, Error> {
        let k = v.len() / d;
        let mut c = Centers { k, d, v, blocks: Vec::new(), norms: Vec::new(), turned: Vec::new() };
        if sparse {
            let per = d.div_ceil(BLOCK);
            c.blocks = filled(0f64, k * per, meter)?;
            c.norms = filled(0f64, k, meter)?;
            c.turned = filled(0f64, k * d, meter)?;
            for (j, row) in c.v.chunks_exact(d).enumerate() {
                for (b, part) in row.chunks(BLOCK).enumerate() {
                    c.blocks[j * per + b] = block(&[0f64; BLOCK][..part.len()], part);
                    c.norms[j] += c.blocks[j * per + b];
                }
                for (f, x) in row.iter().enumerate() {
                    c.turned[f * k + j] = *x;
                }
                meter.add(2 * d)?;
            }
        }
        Ok(c)
    }
    pub fn row(&self, j: usize) -> &[f64] {
        &self.v[j * self.d..(j + 1) * self.d]
    }
    /// D(x, c_j) for the sparse x with these entries: the same number as for the dense x.
    fn sparse_distance(&self, (at, x): (&[u32], &[f64]), j: usize) -> f64 {
        let per = self.d.div_ceil(BLOCK);
        let known = &self.blocks[j * per..(j + 1) * per];
        let c = self.row(j);
        let mut sum = 0.0;
        let (mut p, mut b) = (0, 0);
        while b < per {
            let next = at.get(p).map_or(per, |f| *f as usize / BLOCK);
            for s in &known[b..next] {
                sum += s;
            }
            if next == per {
                break;
            }
            let mut full = [0f64; BLOCK];
            while p < at.len() && at[p] as usize / BLOCK == next {
                full[at[p] as usize % BLOCK] = x[p];
                p += 1;
            }
            let c = &c[next * BLOCK..self.d.min((next + 1) * BLOCK)];
            sum += block(&full[..c.len()], c);
            b = next + 1;
        }
        sum
    }
}

/// Widening factor for a computed squared distance: g of SPEC.md, Section 7.
pub fn slack(d: usize) -> f64 {
    ((d / BLOCK + 32) as f64) * f64::EPSILON
}

impl Data<'_> {
    /// D(x_i, c_j)
    pub fn distance(&self, i: usize, c: &Centers, j: usize) -> f64 {
        match self.sparse {
            None => distance(self.dense(i), c.row(j)),
            Some(at) => c.sparse_distance(self.entries(i, at), j),
        }
    }
    /// The squared norm of a stored row, and the relative error allowed for `quick` on it.
    pub fn quick_terms(&self, i: usize, at: (&[usize], &[u32])) -> (f64, f64) {
        let x = &self.x[at.0[i]..at.0[i + 1]];
        (x.iter().map(|x| x * x).sum(), 4.0 * (slack(self.d) + x.len() as f64 * f64::EPSILON))
    }
    /// An interval that holds D(x_i, c_j), cheap for CSR; a single point if dense.
    pub fn between(&self, i: usize, c: &Centers, j: usize) -> (f64, f64) {
        match self.sparse {
            None => {
                let d = self.distance(i, c, j);
                (d, d)
            }
            Some(at) => {
                let (norm, e) = self.quick_terms(i, at);
                let (f, x) = self.entries(i, at);
                let row = c.row(j);
                let dot: f64 = f.iter().zip(x).map(|(f, x)| x * row[*f as usize]).sum();
                around(norm, c.norms[j], dot, e)
            }
        }
    }
}

/// The interval of SPEC.md, Section 7, from the two squared norms and the inner product.
#[inline(always)]
pub fn around(xx: f64, cc: f64, xc: f64, e: f64) -> (f64, f64) {
    let q = (xx + cc) - 2.0 * xc;
    let r = e * (xx + cc) + TINY_SQUARE;
    ((q - r).max(0.0), q + r)
}
const TINY_SQUARE: f64 = f64::from_bits((1023 - 900) << 52); // 2^-900

pub fn weights(w: Option<&[f64]>, n: usize, meter: &mut Meter) -> Result<Weights, Error> {
    let Some(w) = w else { return Ok(Weights { w: None, shift: 0, unit: 1.0 }) };
    let (mut least, mut most) = (f64::INFINITY, 0f64);
    let mut zero = false;
    for part in w.chunks(1 << 16) {
        for &x in part {
            if !(x >= 0.0 && x.is_finite()) {
                return Err(Error::BadWeight);
            }
            most = most.max(x);
            if x > 0.0 {
                least = least.min(x);
            } else {
                zero = true;
            }
        }
        meter.add(part.len())?;
    }
    if most == 0.0 {
        return Err(Error::ZeroWeight);
    }
    if exponent(most) - exponent(least) > 500 {
        return Err(Error::WeightRange);
    }
    if least == most && !zero {
        // all equal: as good as no weights, up to a factor of the inertia
        let shift = exponent(most);
        return Ok(Weights { w: None, shift, unit: scaled(most, -shift) });
    }
    let mut v = filled(0f64, n, meter)?;
    copy(&mut v, w, meter)?;
    scale(&mut v, -exponent(most), meter)?;
    Ok(Weights { w: Some(v), shift: exponent(most), unit: 1.0 })
}

/// True weights are w (1 if `None`) times unit times 2^shift.
pub struct Weights {
    pub w: Option<Vec<f64>>,
    pub shift: i32,
    pub unit: f64,
}

impl Weights {
    #[inline(always)]
    pub fn at(&self, i: usize) -> f64 {
        self.w.as_ref().map_or(1.0, |w| w[i])
    }
    /// The weight as it was given, but for a power of two: equal weights are not taken as 1, so running sums are rounded as SPEC.md, Section 4, says.
    #[inline(always)]
    pub fn given(&self, i: usize) -> f64 {
        self.w.as_ref().map_or(self.unit, |w| w[i])
    }
}

pub fn check_size(s: &Shape) -> Result<(), Error> {
    if s.n > MAX_ROWS || s.d > MAX_COLUMNS { Err(Error::TooLarge) } else { Ok(()) }
}

#[test]
fn most_rows() {
    let size = |n, d| check_size(&Shape { n, d });
    assert_eq!((size(1 << 31, 1 << 31), size((1 << 31) + 1, 1), size(1, (1 << 31) + 1)), (Ok(()), Err(Error::TooLarge), Err(Error::TooLarge)));
}
