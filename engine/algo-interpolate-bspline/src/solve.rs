//! Band LU with partial pivoting and band Cholesky, column-major LAPACK band storage.
//!
//! Adapted from LAPACK 3.12.0 (modified BSD, LICENSE-LAPACK.txt): `Band::factor` from dgbtf2.f, `BandLu::solve` from dgbtrs.f,
//! `SymBand::cholesky` from dpbtf2.f, `BandChol::solve` from dpbtrs.f; the triangular loops of the last two solves from dtbsv.f.
//! The scaling of the rows before the elimination is not in those files; SPEC.md, "Method", says why it is here.

use crate::{cells, finite, not_finite, zeros, Cancel, Error, Ticker};

/// A general band matrix: A(i,j) = ab[(kl+ku+i-j) + j*(2kl+ku+1)]; the first kl entries of a column are room for the fill.
#[derive(Clone, Debug, PartialEq)]
pub struct Band {
    n: usize,
    kl: usize,
    ku: usize,
    ab: Vec<f64>,
}

/// P D A = L U of a `Band`, D diagonal.
#[derive(Clone, Debug)]
pub struct BandLu {
    a: Band,
    /// The diagonal of D, powers of 2.
    scale: Vec<f64>,
    /// Row j was exchanged with row j + swap[j].
    swap: Vec<usize>,
}

/// A symmetric band matrix: A(i,j) = ab[(i-j) + j*(kd+1)] for i >= j.
#[derive(Clone, Debug, PartialEq)]
pub struct SymBand {
    n: usize,
    kd: usize,
    ab: Vec<f64>,
}

/// The factor L of A = L L^T.
#[derive(Clone, Debug)]
pub struct BandChol(SymBand);

/// For a row whose largest entry is m: the power of 2 that brings m into [1, 2). It is kept in 2^-1022..=2^1023, so that it is a normal
/// double; then an m of 2^1023 or more goes to [2, 4), and one below 2^-1022 stays below 2. For m = 0 the value is not used.
fn row_scale(m: f64) -> f64 {
    // the exponent field e of m stands for 2^(e-1023), the field 2046-e for 2^(1023-e)
    f64::from_bits((2046 - (m.to_bits() >> 52)).max(1) << 52)
}

fn check_input(v: &[f64]) -> Result<(), Error> {
    match v.iter().position(|v| !v.is_finite()) {
        Some(i) => Err(Error::NotFinite(i)),
        None => Ok(()),
    }
}

fn copy_rhs<'a>(b: &[f64], n: usize, nrhs: usize, cancel: Cancel<'a>) -> Result<(Vec<f64>, Ticker<'a>), Error> {
    if b.len() != cells(n, nrhs)? {
        return Err(Error::Length);
    }
    let mut ticker = Ticker::new(cancel)?;
    if let Some(i) = not_finite(b, &mut ticker)? {
        return Err(Error::NotFinite(i));
    }
    let mut x = zeros(b.len())?;
    x.copy_from_slice(b);
    Ok((x, ticker))
}

impl Band {
    pub(crate) fn raw(n: usize, kl: usize, ku: usize, ab: Vec<f64>) -> Band {
        Band { n, kl, ku, ab }
    }

    /// Needs n >= 1, kl < n, ku < n and (2kl+ku+1)*n finite entries.
    pub fn new(n: usize, kl: usize, ku: usize, ab: Vec<f64>) -> Result<Band, Error> {
        if kl >= n || ku >= n {
            return Err(Error::Length);
        }
        let ld = kl.checked_mul(2).and_then(|v| v.checked_add(ku)).and_then(|v| v.checked_add(1)).ok_or(Error::TooLarge)?;
        if ab.len() != cells(n, ld)? {
            return Err(Error::Length);
        }
        check_input(&ab)?;
        Ok(Band { n, kl, ku, ab })
    }

    pub fn size(&self) -> usize {
        self.n
    }

    /// (kl, ku)
    pub fn bands(&self) -> (usize, usize) {
        (self.kl, self.ku)
    }

    pub fn storage(&self) -> &[f64] {
        &self.ab
    }

    pub fn factor(mut self, cancel: Cancel) -> Result<BandLu, Error> {
        let (n, kl, kv) = (self.n, self.kl, self.kl + self.ku);
        let ld = kv + kl + 1;
        let ab = &mut self.ab;
        let mut ticker = Ticker::new(cancel)?;
        let mut scale = zeros(n)?;
        for (j, col) in ab.chunks_exact_mut(ld).enumerate() {
            col[..kl].fill(0.0);
            let rows = j.saturating_sub(self.ku)..(j + kl + 1).min(n);
            ticker.tick(rows.len())?;
            for (m, v) in scale[rows.clone()].iter_mut().zip(&col[kv + rows.start - j..]) {
                *m = m.max(v.abs());
            }
        }
        for m in &mut scale {
            *m = row_scale(*m);
        }
        for (j, col) in ab.chunks_exact_mut(ld).enumerate() {
            let rows = j.saturating_sub(self.ku)..(j + kl + 1).min(n);
            ticker.tick(rows.len())?;
            for (v, f) in col[kv + rows.start - j..].iter_mut().zip(&scale[rows]) {
                *v *= f;
            }
        }
        let mut swap = Vec::new();
        swap.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
        swap.resize(n, 0usize);
        let mut last = 0;
        for j in 0..n {
            let km = kl.min(n - 1 - j);
            let d = j * ld + kv;
            let mut p = 0;
            for i in 1..=km {
                if ab[d + i].abs() > ab[d + p].abs() {
                    p = i;
                }
            }
            let pivot = ab[d + p];
            if !pivot.is_finite() {
                return Err(Error::Overflow(j));
            }
            if pivot == 0.0 {
                return Err(Error::Singular(j));
            }
            swap[j] = p;
            last = last.max((j + self.ku + p).min(n - 1));
            ticker.tick(km + last - j + 1)?;
            if p > 0 {
                for c in j..=last {
                    let e = c * ld + kv + j - c;
                    ab.swap(e, e + p);
                }
            }
            for i in 1..=km {
                ab[d + i] /= pivot;
            }
            let (head, tail) = ab.split_at_mut((j + 1) * ld);
            let l = &head[d + 1..d + 1 + km];
            for c in j + 1..=last {
                let e = (c - j - 1) * ld + kv + j - c;
                let u = tail[e];
                if u != 0.0 {
                    ticker.tick(km)?;
                    for (v, &f) in tail[e + 1..e + 1 + km].iter_mut().zip(l) {
                        *v -= f * u;
                    }
                }
            }
        }
        Ok(BandLu { a: self, scale, swap })
    }
}

impl BandLu {
    /// Solve A X = B for `nrhs` right-hand sides, column-major.
    pub fn solve(&self, b: &[f64], nrhs: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let (n, kl, kv) = (self.a.n, self.a.kl, self.a.kl + self.a.ku);
        let ld = kv + kl + 1;
        let ab = &self.a.ab;
        let (mut out, mut ticker) = copy_rhs(b, n, nrhs, cancel)?;
        for x in out.chunks_exact_mut(n) {
            for (v, f) in x.iter_mut().zip(&self.scale) {
                *v *= f;
            }
            for j in 0..n {
                x.swap(j, j + self.swap[j]);
                let km = kl.min(n - 1 - j);
                ticker.tick(km + 1)?;
                let v = x[j];
                let d = j * ld + kv;
                for i in 1..=km {
                    x[j + i] -= ab[d + i] * v;
                }
            }
            for j in (0..n).rev() {
                let d = j * ld + kv;
                let up = kv.min(j);
                ticker.tick(up + 1)?;
                x[j] /= ab[d];
                let v = x[j];
                for i in 1..=up {
                    x[j - i] -= ab[d - i] * v;
                }
            }
        }
        finite(&out, &mut ticker)?;
        Ok(out)
    }
}

impl SymBand {
    pub(crate) fn raw(n: usize, kd: usize, ab: Vec<f64>) -> SymBand {
        SymBand { n, kd, ab }
    }

    /// Needs n >= 1, kd < n and (kd+1)*n finite entries.
    pub fn new(n: usize, kd: usize, ab: Vec<f64>) -> Result<SymBand, Error> {
        if kd >= n || ab.len() != cells(n, kd + 1)? {
            return Err(Error::Length);
        }
        check_input(&ab)?;
        Ok(SymBand { n, kd, ab })
    }

    pub fn size(&self) -> usize {
        self.n
    }

    pub fn band(&self) -> usize {
        self.kd
    }

    pub fn storage(&self) -> &[f64] {
        &self.ab
    }

    pub fn cholesky(mut self, cancel: Cancel) -> Result<BandChol, Error> {
        let (n, kd) = (self.n, self.kd);
        let ld = kd + 1;
        let ab = &mut self.ab;
        let mut ticker = Ticker::new(cancel)?;
        for j in 0..n {
            let km = kd.min(n - 1 - j);
            let (head, tail) = ab.split_at_mut((j + 1) * ld);
            let col = &mut head[j * ld..];
            let d = col[0];
            if !d.is_finite() {
                return Err(Error::Overflow(j));
            }
            if d <= 0.0 {
                return Err(Error::NotPositiveDefinite(j));
            }
            let root = d.sqrt();
            col[0] = root;
            for v in &mut col[1..=km] {
                *v /= root;
            }
            ticker.tick(km + 1)?;
            for c in 1..=km {
                ticker.tick(km + 1 - c)?;
                let f = col[c];
                let e = (c - 1) * ld;
                for (v, &g) in tail[e..e + km + 1 - c].iter_mut().zip(&col[c..=km]) {
                    *v -= g * f;
                }
            }
        }
        Ok(BandChol(self))
    }
}

impl BandChol {
    /// Solve A X = B for `nrhs` right-hand sides, column-major.
    pub fn solve(&self, b: &[f64], nrhs: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let (n, kd, ab) = (self.0.n, self.0.kd, &self.0.ab);
        let ld = kd + 1;
        let (mut out, mut ticker) = copy_rhs(b, n, nrhs, cancel)?;
        for x in out.chunks_exact_mut(n) {
            for j in 0..n {
                let km = kd.min(n - 1 - j);
                ticker.tick(km + 1)?;
                x[j] /= ab[j * ld];
                let v = x[j];
                for i in 1..=km {
                    x[j + i] -= ab[j * ld + i] * v;
                }
            }
            for j in (0..n).rev() {
                let km = kd.min(n - 1 - j);
                ticker.tick(km + 1)?;
                let mut v = x[j];
                for i in 1..=km {
                    v -= ab[j * ld + i] * x[j + i];
                }
                x[j] = v / ab[j * ld];
            }
        }
        finite(&out, &mut ticker)?;
        Ok(out)
    }
}
