//! Volume, centroid and pulling triangulation of a full-dimensional polytope (SPEC.md, "Triangulation and volume").

use std::collections::HashMap;
use std::rc::Rc;

use num_traits::{One, Signed, Zero};
use sagebrush_bigint::BigInt;

use crate::bits::{count, full, ones, subset, BitMat};
use crate::meter::Meter;
use crate::{Error, Limits, Polyhedron, Q};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Volume {
    pub volume: Q,
    /// None if the volume is 0.
    pub centroid: Option<Vec<Q>>,
}

/// w[0]/den = m(F), w[i]/den = s(F)_i.
struct Part {
    den: BigInt,
    w: Vec<BigInt>,
}

/// An equation of a face: a pivot column and an integer row.
type Eqs = Vec<(usize, Vec<BigInt>)>;

struct Work<'a> {
    p: &'a Polyhedron,
    /// Vertices as (denominator, numerators).
    v: Vec<Vec<BigInt>>,
    tight: BitMat,
    lim: &'a Limits,
    m: Meter<'a>,
    memo: HashMap<Vec<u64>, Rc<Part>>,
    /// Estimated size of `memo`.
    bytes: usize,
}

/// r reduced to zero in the pivot columns, up to a positive factor.
fn reduce(eqs: &Eqs, r: &[BigInt], m: &Meter) -> Result<Vec<BigInt>, Error> {
    let mut r = m.copies(r)?;
    for (c, e) in eqs {
        if r[*c].is_zero() {
            continue;
        }
        let (mut a, mut b) = (m.copy(&e[*c])?, m.copy(&r[*c])?);
        if a.is_negative() {
            a = -a;
            b = -b;
        }
        for (x, y) in r.iter_mut().zip(e) {
            *x = m.mul(x, &a)? - m.mul(&b, y)?;
        }
        let g = m.content(&r)?;
        if g > BigInt::one() {
            for x in &mut r {
                *x = m.div(x, &g)?;
            }
        }
    }
    Ok(r)
}

/// |det| by fraction-free elimination.
fn det(mut a: Vec<Vec<BigInt>>, m: &Meter) -> Result<BigInt, Error> {
    let n = a.len();
    let mut prev = BigInt::one();
    for k in 0..n {
        let Some(p) = (k..n).find(|&i| !a[i][k].is_zero()) else { return Ok(BigInt::zero()) };
        a.swap(k, p);
        let (top, rest) = a.split_at_mut(k + 1);
        let t = &top[k];
        for r in rest {
            for j in k + 1..n {
                r[j] = m.div(&(m.mul(&r[j], &t[k])? - m.mul(&r[k], &t[j])?), &prev)?;
            }
        }
        prev = m.copy(&a[k][k])?;
    }
    Ok(prev.abs())
}

impl Work<'_> {
    /// The facets of a face, as (vertex set, a facet of P that cuts it out).
    fn facets(&self, face: &[u64], k: usize) -> Result<Vec<(Vec<u64>, usize)>, Error> {
        if count(face) == self.v.len() {
            // P itself: its facets are known
            self.m.tick(self.tight.rows().saturating_mul(self.tight.stride() + 8))?;
            return Ok((0..self.tight.rows()).map(|j| (self.tight.row(j).to_vec(), j)).collect());
        }
        let mut c: Vec<(usize, Vec<u64>, usize)> = vec![];
        for j in 0..self.tight.rows() {
            self.m.tick(2 * face.len() + 8)?;
            let x: Vec<u64> = face.iter().zip(self.tight.row(j)).map(|(a, b)| a & b).collect();
            let s = count(&x);
            if s >= k && x != face {
                c.push((s, x, j));
            }
        }
        c.sort_by(|a, b| b.0.cmp(&a.0).then(a.2.cmp(&b.2)));
        let mut out: Vec<(Vec<u64>, usize)> = vec![];
        for (_, x, j) in c {
            self.m.tick(out.len().saturating_mul(2))?;
            if out.iter().all(|(o, _)| !subset(&x, o)) {
                out.push((x, j));
            }
        }
        Ok(out)
    }

    fn part(&mut self, face: Vec<u64>, k: usize, eqs: &mut Eqs) -> Result<Rc<Part>, Error> {
        if let Some(p) = self.memo.get(&face) {
            return Ok(p.clone());
        }
        self.m.ask()?;
        let n = self.p.ambient + 1;
        let vs: Vec<usize> = ones(&face).collect();
        let mut den = BigInt::one();
        let mut w = vec![BigInt::zero(); n];
        if vs.len() == k + 1 {
            let cols: Vec<usize> = (0..n).filter(|c| eqs.iter().all(|e| e.0 != *c)).collect();
            let row = |&i: &usize| cols.iter().map(|&c| self.m.copy(&self.v[i][c])).collect::<Result<Vec<_>, Error>>();
            let m = det(vs.iter().map(row).collect::<Result<_, Error>>()?, &self.m)?;
            // m = |det| / product of the denominators, s = m times the sum of the vertices
            let mut l = BigInt::one();
            for &i in &vs {
                l = self.m.lcm(&l, &self.v[i][0])?;
            }
            for &i in &vs {
                den = self.m.mul(&den, &self.v[i][0])?;
                let f = self.m.div(&l, &self.v[i][0])?;
                for c in 1..n {
                    w[c] += self.m.mul(&self.v[i][c], &f)?;
                }
            }
            for x in &mut w[1..] {
                *x = self.m.mul(x, &m)?;
            }
            w[0] = self.m.mul(&m, &l)?;
            den = self.m.mul(&den, &l)?;
        } else {
            let apex = vs[0];
            for (g, j) in self.facets(&face, k)? {
                if g[apex / 64] >> (apex % 64) & 1 == 1 {
                    continue;
                }
                let h = reduce(eqs, &self.p.inequalities[j], &self.m)?;
                let Some(c) = (1..n).find(|&c| !h[c].is_zero()) else { continue };
                let v = self.m.copies(&self.v[apex])?;
                let mut t = BigInt::zero();
                for (x, y) in h.iter().zip(&v) {
                    t += self.m.mul(x, y)?;
                }
                let piv = self.m.copy(&h[c])?.abs();
                eqs.push((c, h));
                let q = self.part(g, k - 1, eqs);
                eqs.pop();
                let q = q?;
                let mut td = self.m.mul(&self.m.mul(&self.m.mul(&q.den, &v[0])?, &v[0])?, &piv)?;
                let r = self.m.gcd(&t, &td)?;
                if !r.is_one() {
                    t = self.m.div(&t, &r)?;
                    td = self.m.div(&td, &r)?;
                }
                let l = self.m.lcm(&den, &td)?;
                let up = self.m.div(&l, &den)?;
                if !up.is_one() {
                    for x in &mut w {
                        *x = self.m.mul(x, &up)?;
                    }
                }
                t = self.m.mul(&t, &self.m.div(&l, &td)?)?;
                den = l;
                let tm = self.m.mul(&t, &q.w[0])?;
                let ts = self.m.mul(&t, &v[0])?;
                w[0] += self.m.mul(&tm, &v[0])?;
                for i in 1..n {
                    w[i] += self.m.mul(&ts, &q.w[i])? + self.m.mul(&tm, &v[i])?;
                }
            }
        }
        let g = self.m.gcd(&self.m.content(&w)?, &den)?;
        if g > BigInt::one() {
            den = self.m.div(&den, &g)?;
            for x in &mut w {
                *x = self.m.div(x, &g)?;
            }
        }
        if self.memo.len() >= self.lim.max_faces {
            return Err(Error::TooManyFaces { count: self.memo.len() + 1 });
        }
        self.bytes += 8 * face.len() + 128 + w.iter().chain([&den]).map(|x| 32 + x.bits() as usize / 8).sum::<usize>();
        if self.bytes > self.lim.max_bytes {
            return Err(Error::TooMuchMemory { bytes: self.bytes });
        }
        let r = Rc::new(Part { den, w });
        self.memo.insert(face, r.clone());
        Ok(r)
    }

    fn pull(&self, face: &[u64], k: usize, chain: &mut Vec<usize>, out: &mut Vec<Vec<usize>>) -> Result<(), Error> {
        self.m.ask()?;
        if count(face) == k + 1 {
            if out.len() >= self.lim.max_simplices {
                return Err(Error::TooManySimplices { count: out.len() + 1 });
            }
            out.push(chain.iter().copied().chain(ones(face)).collect());
            return Ok(());
        }
        let Some(apex) = ones(face).next() else { return Ok(()) };
        chain.push(apex);
        for (g, _) in self.facets(face, k)? {
            if g[apex / 64] >> (apex % 64) & 1 == 0 {
                self.pull(&g, k - 1, chain, out)?;
            }
        }
        chain.pop();
        Ok(())
    }
}

impl Polyhedron {
    fn work<'a>(&'a self, lim: &'a Limits, cancel: &'a dyn Fn() -> bool) -> Result<Work<'a>, Error> {
        let m = Meter::new(cancel);
        m.ask()?;
        let v = self.points.iter().map(|p| m.integral(Some(1), p)).collect::<Result<_, Error>>()?;
        let tight = self.inc.transpose(&m)?;
        Ok(Work { p: self, v, tight, lim, m, memo: HashMap::new(), bytes: 0 })
    }

    /// Lebesgue measure and centroid; 0 and None below full dimension.
    pub fn volume(&self, lim: &Limits, cancel: &dyn Fn() -> bool) -> Result<Volume, Error> {
        let d = self.ambient;
        if self.dim() < d as isize {
            return Ok(Volume { volume: Q::zero(), centroid: None });
        }
        if !self.is_bounded() {
            return Err(Error::Unbounded);
        }
        let mut w = self.work(lim, cancel)?;
        let r = w.part(full(self.points.len()), d, &mut vec![])?;
        let fact = (1..=d as u64).fold(BigInt::one(), |f, i| f * BigInt::from(i));
        let c = &r.w[0] * BigInt::from(d as u64 + 1);
        Ok(Volume {
            volume: w.m.ratio(&r.w[0], &(&r.den * fact))?,
            centroid: Some(r.w[1..].iter().map(|x| w.m.ratio(x, &c)).collect::<Result<_, Error>>()?),
        })
    }

    /// Simplices (d + 1 indices of points each) that triangulate a full-dimensional polytope.
    pub fn triangulation(&self, lim: &Limits, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<usize>>, Error> {
        let d = self.ambient;
        if self.dim() < d as isize {
            return Err(Error::NotFullDimensional { dim: self.dim() });
        }
        if !self.is_bounded() {
            return Err(Error::Unbounded);
        }
        let mut out = vec![];
        self.work(lim, cancel)?.pull(&full(self.points.len()), d, &mut vec![], &mut out)?;
        Ok(out)
    }
}
