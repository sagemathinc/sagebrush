//! The full alpha complex: intervals of the simplices of all dimensions (SPEC 5).
use crate::cloud::{Cloud, Scalar};
use crate::delaunay::{filled, reserve, sort_asking, Ticker, NONE, PIECE};
use crate::num::Frac;
use crate::rank::rank;
use crate::ring::*;
use crate::{Error, Filtration};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Absent,
    Singular,
    Regular,
    Interior,
}

/// The simplices of one dimension. All thresholds are indices in `AlphaComplex::thresholds`.
#[derive(Clone, Debug, Default)]
pub struct Faces {
    pub dim: usize,
    /// dim+1 input indices per simplex.
    pub vertices: Vec<u32>,
    pub attached: Vec<bool>,
    /// Always false for full-dimensional simplices.
    pub on_hull: Vec<bool>,
    /// The filtration value.
    pub value: Vec<u32>,
    /// The least value of the simplices properly containing this one; for full-dimensional simplices the same as `value`.
    pub mu_lo: Vec<u32>,
    /// The largest radius of the full-dimensional simplices containing this one, itself included.
    pub mu_hi: Vec<u32>,
}

impl Faces {
    pub fn len(&self) -> usize {
        self.value.len()
    }
    pub fn is_empty(&self) -> bool {
        self.value.is_empty()
    }
    /// The state of simplex i when exactly the thresholds 0..=t are <= alpha; None if there is no simplex i.
    pub fn status(&self, i: usize, t: u32) -> Option<Status> {
        let (value, lo, hi) = (*self.value.get(i)?, *self.mu_lo.get(i)?, *self.mu_hi.get(i)?);
        Some(if t < value {
            Status::Absent
        } else if t < lo {
            Status::Singular
        } else if t < hi || *self.on_hull.get(i)? {
            Status::Regular
        } else {
            Status::Interior
        })
    }
}

/// All simplices of the triangulation with their intervals.
pub struct AlphaComplex<'a, S, const D: usize> {
    f: &'a Filtration<S, D>,
    /// Entry k holds the k-dimensional simplices, k = 0..=D.
    pub faces: Vec<Faces>,
    /// Ascending, distinct as exact numbers; each is the smallest f64 >= the exact alpha. Number 0 is alpha = 0.
    pub thresholds: Vec<f64>,
    /// for each threshold a simplex with this radius and its dimension
    origin: Vec<(u8, [u32; 4])>,
}

impl<S: Scalar, const D: usize> AlphaComplex<'_, S, D> {
    /// The square of threshold t, exactly.
    pub fn threshold_squared(&self, t: usize) -> Result<Frac, Error> {
        let (k, v) = self.origin.get(t).ok_or(Error::BadIndex)?;
        Ok(if *k == 0 { Frac::zero() } else { self.f.unscale(exact(&self.f.cloud, *k as usize, v)) })
    }
    /// The index of the last threshold <= alpha (exact comparison).
    pub fn threshold_index(&self, alpha: f64) -> Result<u32, Error> {
        if alpha.is_nan() || alpha < 0.0 {
            return Err(Error::BadAlpha);
        }
        let n = self.origin.len();
        if alpha == f64::INFINITY {
            return Ok(n.saturating_sub(1) as u32);
        }
        let a = Frac::square_of(alpha);
        let (mut lo, mut hi) = (1, n); // number 0 is always <= alpha
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if self.threshold_squared(mid)?.compare(&a) == Ordering::Greater {
                hi = mid;
            } else {
                lo = mid + 1;
            }
        }
        Ok(lo as u32 - 1)
    }
}

struct Level {
    /// sorted internal vertex numbers, padded with NONE
    v: Vec<[u32; 4]>,
    /// (simplex, opposite vertex) of the next level, grouped by simplex of this one
    up: Vec<(u32, u32)>,
    start: Vec<u32>,
}

/// All faces with one vertex less.
fn below(v: &[[u32; 4]], k: usize, tick: &mut Ticker) -> Result<Level, Error> {
    let n = v.len().checked_mul(k + 1).filter(|&n| n < NONE as usize).ok_or(Error::TooManySimplices)?;
    let mut a: Vec<([u32; 3], u32, u32)> = Vec::new();
    reserve(&mut a, n)?;
    for (t, s) in v.iter().enumerate() {
        tick.tick()?;
        for i in 0..=k {
            let mut key = [NONE; 3];
            let mut m = 0;
            for (j, &x) in s[..=k].iter().enumerate() {
                if j != i {
                    key[m] = x;
                    m += 1;
                }
            }
            a.push((key, t as u32, s[i]));
        }
    }
    sort_asking(&mut a, PIECE, tick, &Ord::cmp)?; // no two entries are equal
    let mut l = Level { v: Vec::new(), up: Vec::new(), start: Vec::new() };
    reserve(&mut l.up, n)?;
    for (i, x) in a.iter().enumerate() {
        tick.tick()?;
        if i == 0 || a[i - 1].0 != x.0 {
            reserve(&mut l.v, 1)?;
            reserve(&mut l.start, 2)?;
            l.v.push([x.0[0], x.0[1], x.0[2], NONE]);
            l.start.push(i as u32);
        }
        l.up.push((x.1, x.2));
    }
    l.start.push(n as u32);
    Ok(l)
}

fn interval<S: Scalar>(c: &Cloud<S>, k: usize, v: &[u32; 4]) -> Option<(f64, f64)> {
    match k {
        1 => c.radius_interval::<RadiusEdge>(&v[..2]),
        2 => c.radius_interval::<RadiusTriangle>(&v[..3]),
        _ => c.radius_interval::<RadiusTetrahedron>(&v[..]),
    }
}
pub fn exact<S: Scalar>(c: &Cloud<S>, k: usize, v: &[u32; 4]) -> Frac {
    match k {
        1 => c.radius_exact::<RadiusEdge>(&v[..2]),
        2 => c.radius_exact::<RadiusTriangle>(&v[..3]),
        _ => c.radius_exact::<RadiusTetrahedron>(&v[..]),
    }
}
pub fn radius_up<S: Scalar>(c: &Cloud<S>, k: usize, v: &[u32; 4]) -> f64 {
    match k {
        1 => c.radius_up::<RadiusEdge>(&v[..2]),
        2 => c.radius_up::<RadiusTriangle>(&v[..3]),
        _ => c.radius_up::<RadiusTetrahedron>(&v[..]),
    }
}
/// An interval for the radius (in scaled units) in every case. Not for its square: with a distant point the squares of all
/// ordinary radii are below the smallest f64, and all of them would be compared as fractions.
pub fn enclose<S: Scalar>(c: &Cloud<S>, k: usize, v: &[u32; 4]) -> (f64, f64) {
    match interval(c, k, v) {
        // positive and far from underflow; one step outward for the rounding of the root
        Some((l, h)) => (l.sqrt().next_down(), h.sqrt().next_up()),
        None => exact(c, k, v).sqrt_interval(),
    }
}

pub fn build<'a, S: Scalar, const D: usize>(f: &'a Filtration<S, D>, tick: &mut Ticker) -> Result<AlphaComplex<'a, S, D>, Error> {
    if f.is_degenerate() {
        return Err(Error::Degenerate);
    }
    let c = &f.cloud;
    let mut top: Vec<[u32; 4]> = Vec::new();
    reserve(&mut top, f.mesh.v.len())?;
    top.extend(f.mesh.v.iter().map(|s| {
        let mut s = *s;
        s.sort_unstable(); // NONE stays last
        s
    }));
    let nt = top.len();
    let mut levels = vec![Level { v: top, up: Vec::new(), start: filled(0, nt + 1)? }];
    for k in (1..=D).rev() {
        let l = below(&levels[levels.len() - 1].v, k, tick)?;
        levels.push(l);
    }
    levels.reverse(); // now levels[k] has dimension k

    let mut attached: Vec<Vec<bool>> = Vec::new();
    let mut items: Vec<(u8, u32)> = Vec::new();
    for (k, l) in levels.iter().enumerate() {
        let mut a = filled(false, l.v.len())?;
        for i in 0..l.v.len() {
            tick.tick()?;
            let v = &l.v[i];
            if k > 0 && k < D {
                a[i] = l.up[l.start[i] as usize..l.start[i + 1] as usize].iter().any(|&(_, w)| {
                    let s = if k == 1 {
                        c.sign::<AttachEdge>(&[v[0], v[1], w])
                    } else {
                        c.sign::<AttachTriangle>(&[v[0], v[1], v[2], w])
                    };
                    s == Ordering::Greater
                });
            }
            if k > 0 && !a[i] {
                reserve(&mut items, 1)?;
                items.push((k as u8, i as u32));
            }
        }
        attached.push(a);
    }
    if items.len() >= NONE as usize {
        return Err(Error::TooManySimplices);
    }
    let at = |i: u32| {
        let (k, j) = items[i as usize];
        (k as usize, &levels[k as usize].v[j as usize])
    };
    let r = rank(
        items.len(),
        |i| {
            let (k, v) = at(i);
            enclose(c, k, v)
        },
        |i| {
            let (k, v) = at(i);
            exact(c, k, v)
        },
        usize::MAX,
        tick,
    )?;
    let mut out = AlphaComplex { f, faces: Vec::new(), thresholds: vec![0.0], origin: vec![(0, [NONE; 4])] };
    reserve(&mut out.thresholds, r.item.len())?;
    reserve(&mut out.origin, r.item.len())?;
    for &i in &r.item {
        tick.tick()?;
        let (k, v) = at(i);
        out.thresholds.push(radius_up(c, k, v));
        out.origin.push((k as u8, *v));
    }
    let mut own: Vec<Vec<u32>> = Vec::new();
    for l in &levels {
        own.push(filled(0, l.v.len())?);
    }
    for (&(k, j), &x) in items.iter().zip(&r.rank) {
        own[k as usize][j as usize] = x + 1;
    }
    drop(r);
    let mut faces: Vec<Faces> = Vec::new();
    for k in (0..=D).rev() {
        let l = &levels[k];
        let mut g = Faces { dim: k, attached: std::mem::take(&mut attached[k]), ..Faces::default() };
        reserve(&mut g.vertices, l.v.len() * (k + 1))?;
        for x in [&mut g.value, &mut g.mu_lo, &mut g.mu_hi] {
            reserve(x, l.v.len())?;
        }
        reserve(&mut g.on_hull, l.v.len())?;
        for i in 0..l.v.len() {
            tick.tick()?;
            g.vertices.extend(l.v[i][..=k].iter().map(|&x| f.name[x as usize]));
            let rho = own[k][i];
            let up = &l.up[l.start[i] as usize..l.start[i + 1] as usize];
            let (mut lo, mut hi, mut hull) = (rho, rho, false);
            if let (true, Some(h)) = (k < D, faces.last()) {
                (lo, hi) = (NONE, 0);
                hull = k + 1 == D && up.len() == 1;
                for &(t, _) in up {
                    let t = t as usize;
                    lo = lo.min(h.value[t]);
                    hi = hi.max(h.mu_hi[t]);
                    hull |= h.on_hull[t];
                }
            }
            g.value.push(if g.attached[i] { lo } else { rho });
            g.mu_lo.push(lo);
            g.mu_hi.push(hi);
            g.on_hull.push(hull);
        }
        faces.push(g);
    }
    faces.reverse();
    out.faces = faces;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The intervals of ordinary radii stay narrow and right whatever else is in the set.
    #[test]
    fn a_distant_point_does_not_widen_the_intervals() {
        for far in [1.0, 1e100, 1e160, 1e200, 1e300, f64::MAX] {
            let c = Cloud::new(vec![[0.0; 3], [0.1, 0.7, 0.2], [0.9, 0.3, 0.4], [0.5, 0.6, 1.0], [far; 3]]);
            for (k, v) in [(1, [0, 1, NONE, NONE]), (2, [0, 1, 2, NONE]), (3, [0, 1, 2, 3])] {
                let (l, h) = enclose(&c, k, &v);
                assert!(l > 0.0 && h - l < 2f64.powi(-28) * h, "{far:e} {k}: {l:e} {h:e}");
                let r = exact(&c, k, &v);
                assert!(Frac::square_of(l).compare(&r) == Ordering::Less && Frac::square_of(h).compare(&r) == Ordering::Greater);
            }
        }
    }
}
