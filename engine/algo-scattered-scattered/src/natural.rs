//! Sibson's natural neighbour coordinates in the plane.
//!
//! The query q takes from the Voronoi cell of each natural neighbour u a polygon whose corners are centres of circles: of the triangles
//! whose circles contain q (the cavity), and of the new triangles (q, u, w) on the cavity's border. Its area is a sum of cross products
//! of consecutive corners, one per edge of the cavity (as in Liang and Hale 2010, equation 4). Everything is computed relative to q
//! twice if needed: in double-double with a running error bound, and, when that bound is too large, in exact rationals.

use crate::big::{integer, lowest, ratio, Big};
use crate::dd::Dw;
use crate::exp::apart;
use crate::mesh::{Mesh, INF};
use crate::space::Pt;
use crate::{Error, Meter, WIDE};

/// A value within e of v.
#[derive(Clone, Copy, Debug)]
struct B {
    v: Dw,
    e: f64,
}

/// The bounds of the operations in `dd.rs` are at most 9.8 2^-106 (sum 3 and a bit, product 5, quotient 9.8); 2^-100 leaves a factor 6 for
/// the rounding of the bounds themselves. TINY is more than underflow can add, also where that leaves a pair with a low part slightly too
/// large for the next operation (PROVENANCE.md, "Double-word arithmetic").
const R: f64 = 7.888609052210118e-31;
const TINY: f64 = 1e-300;
/// The certified error of each weight, relative to the sum.
const GOAL: f64 = 1e-15;

impl B {
    const ZERO: B = B { v: Dw::ZERO, e: 0.0 };
    fn diff(a: f64, b: f64) -> B {
        B { v: apart(a, b), e: 0.0 }
    }
    #[inline]
    fn add(self, o: B) -> B {
        let v = self.v.add(o.v);
        B { v, e: (self.e + o.e + v.hi.abs() * R) * (1.0 + 1e-15) }
    }
    fn neg(self) -> B {
        B { v: self.v.neg(), e: self.e }
    }
    fn sub(self, o: B) -> B {
        self.add(o.neg())
    }
    #[inline]
    fn mul(self, o: B) -> B {
        let v = self.v.mul(o.v);
        let e = self.e * (o.v.hi.abs() + o.e) + o.e * self.v.hi.abs();
        B { v, e: (e + v.hi.abs() * R) * (1.0 + 1e-14) + TINY }
    }
    #[inline]
    fn div(self, o: B) -> B {
        let v = self.v.div(o.v);
        let d = o.v.hi.abs() * (1.0 - 1e-15) - o.e;
        let e = if d > 0.0 { (self.e + v.hi.abs() * o.e) / d } else { f64::INFINITY };
        B { v, e: (e + v.hi.abs() * R) * (1.0 + 1e-14) + TINY }
    }
}

type V = [B; 2];

fn cross(a: V, b: V) -> B {
    a[0].mul(b[1]).sub(a[1].mul(b[0]))
}

fn norm(a: V) -> B {
    a[0].mul(a[0]).add(a[1].mul(a[1]))
}

/// The centre of the circle through 0, a, b.
fn centre(a: V, b: V) -> V {
    let (na, nb, d) = (norm(a), norm(b), cross(a, b));
    let d = d.add(d);
    [b[1].mul(na).sub(a[1].mul(nb)).div(d), a[0].mul(nb).sub(b[0].mul(na)).div(d)]
}

/// Room for one query after another.
pub struct Work {
    mark: Vec<u32>, // cells: stamp = outside, stamp + 1 = cavity
    slot: Vec<u32>, // cells of the cavity: their place in it; vertices follow
    stamp: u32,
    cavity: Vec<u32>,
    edges: Vec<[u32; 4]>, // place of the cell, u, w, place of the cell across (or NONE)
    old: Vec<V>,
    area: Vec<B>,
    ends: Vec<[V; 2]>,
}

/// Room for k more, or `Memory` (a cavity can have as many cells as there are points).
fn room<T>(v: &mut Vec<T>, k: usize) -> Result<(), Error> {
    v.try_reserve(k).map_err(|_| Error::Memory)
}

fn free<T>(v: Vec<T>, stop: &Meter) -> Result<(), Error> {
    v.into_iter().try_for_each(|_| stop.spend(WIDE / 8))
}

const NONE: u32 = u32::MAX;

impl Work {
    pub fn new(m: &Mesh<2, 3>) -> Work {
        Work { mark: vec![0; m.v.len()], slot: vec![NONE; m.v.len() + m.space.s.len()], stamp: 0, cavity: Vec::new(), edges: Vec::new(), old: Vec::new(), area: Vec::new(), ends: Vec::new() }
    }

    /// The natural neighbours of q and their coordinates. q must lie in the interior of the hull and not be a data point; c: a cell
    /// with q in it.
    pub fn weights(&mut self, m: &Mesh<2, 3>, c: usize, q: &Pt<2>, out: &mut Vec<(u32, f64)>, stop: &Meter) -> Result<(), Error> {
        if self.stamp > u32::MAX - 4 {
            self.mark.fill(0);
            self.stamp = 0;
        }
        self.stamp += 2;
        let (no, yes) = (self.stamp, self.stamp + 1);
        self.cavity.clear();
        self.edges.clear();
        out.clear();
        self.cavity.push(c as u32);
        self.mark[c] = yes;
        self.slot[c] = 0;
        let nc = m.v.len();
        let work = if q.wide { 8 * WIDE } else { 8 };
        let mut k = 0;
        while k < self.cavity.len() {
            stop.spend(work)?;
            let c = self.cavity[k] as usize;
            room(&mut self.cavity, 3)?;
            room(&mut self.edges, 3)?;
            room(out, 3)?;
            for i in 0..3 {
                let n = (m.nbr[c][i] >> 2) as usize;
                if self.mark[n] < no {
                    // strictly: a circle through q takes nothing
                    if !m.v[n].contains(&INF) && m.space.sphere(&m.v[n], q) > 0 {
                        self.mark[n] = yes;
                        self.slot[n] = self.cavity.len() as u32;
                        self.cavity.push(n as u32);
                    } else {
                        self.mark[n] = no;
                    }
                }
                let (u, w) = (m.v[c][(i + 1) % 3], m.v[c][(i + 2) % 3]);
                if self.mark[n] == no {
                    self.slot[nc + u as usize] = out.len() as u32;
                    out.push((u, 0.0));
                    self.edges.push([k as u32, u, w, NONE]);
                } else if n > c {
                    self.edges.push([k as u32, u, w, self.slot[n]]);
                }
            }
            k += 1;
        }
        stop.spend(self.cavity.len())?;
        self.old.clear();
        self.area.clear();
        self.ends.clear();
        room(&mut self.old, self.cavity.len())?;
        room(&mut self.area, out.len())?;
        room(&mut self.ends, out.len())?;
        let ok = !q.wide && self.fast(m, q, out, stop)?;
        if !ok {
            self.exact(m, q, out, stop)?;
        }
        Ok(())
    }

    fn place(&self, m: &Mesh<2, 3>, u: u32) -> usize {
        self.slot[m.v.len() + u as usize] as usize
    }

    fn fast(&mut self, m: &Mesh<2, 3>, q: &Pt<2>, out: &mut [(u32, f64)], stop: &Meter) -> Result<bool, Error> {
        let s = &m.space.s;
        let rel = |u: u32| -> V { std::array::from_fn(|x| B::diff(s[u as usize][x], q.s[x])) };
        let (mut old, mut area, mut ends) = (std::mem::take(&mut self.old), std::mem::take(&mut self.area), std::mem::take(&mut self.ends));
        old.clear();
        for &c in &self.cavity {
            stop.spend(16)?;
            let v = m.v[c as usize];
            let from = |i: usize| -> V { std::array::from_fn(|x| B::diff(s[v[i] as usize][x], s[v[0] as usize][x])) };
            let (o, a) = (centre(from(1), from(2)), rel(v[0]));
            old.push([o[0].add(a[0]), o[1].add(a[1])]);
        }
        area.clear();
        area.resize(out.len(), B::ZERO);
        stop.spend(out.len() / 4)?;
        // for each border vertex: the centres on the border edges that leave and enter it
        ends.clear();
        ends.resize(out.len(), [[B::ZERO; 2]; 2]);
        stop.spend(out.len())?;
        for &[t, u, w, o] in &self.edges {
            stop.spend(16)?;
            let (iu, iw) = (self.place(m, u), self.place(m, w));
            let a = if o == NONE {
                let p = centre(rel(u), rel(w));
                ends[iu][0] = p;
                ends[iw][1] = p;
                p
            } else {
                old[o as usize]
            };
            let x = cross(a, old[t as usize]);
            area[iu] = area[iu].add(x);
            area[iw] = area[iw].sub(x);
        }
        let mut t = B::ZERO;
        for (a, e) in area.iter_mut().zip(&ends) {
            stop.spend(4)?;
            *a = a.add(cross(e[1], e[0]));
            t = t.add(*a);
        }
        // |a/t - A/T| <= (e_a + a/t e_t) / T
        let bad = area.iter().fold(t.e, |x, a| if a.e > x { a.e } else { x });
        let ok = t.v.hi.is_finite() && 4.0 * bad <= GOAL * t.v.hi && area.iter().all(|a| a.v.hi.is_finite() && a.e.is_finite());
        if ok {
            for (o, a) in out.iter_mut().zip(&area) {
                stop.spend(1)?;
                o.1 = (a.v.hi / t.v.hi).max(0.0);
            }
        }
        (self.old, self.area, self.ends) = (old, area, ends);
        Ok(ok)
    }

    /// The same sums over the integers: centres are fractions, cross products are rounded down to multiples of 2^-p.
    fn exact(&self, m: &Mesh<2, 3>, q: &Pt<2>, out: &mut [(u32, f64)], stop: &Meter) -> Result<(), Error> {
        const FLAT: Error = Error::Internal("a query on the hull");
        type W = [Big; 2];
        let mut low = q.o.iter().fold(i32::MAX, |e, &x| lowest(e, x));
        for &(u, _) in out.iter() {
            stop.spend(1)?;
            low = m.space.o[u as usize].iter().fold(low, |e, &x| lowest(e, x));
        }
        let z = q.o.map(|x| integer(x, low));
        let mut rel: Vec<W> = Vec::with_capacity(out.len());
        for &(u, _) in out.iter() {
            stop.spend(WIDE)?;
            let p = m.space.o[u as usize];
            rel.push(std::array::from_fn(|x| integer(p[x], low).sub(&z[x])));
        }
        let sub = |a: &W, b: &W| -> W { [a[0].sub(&b[0]), a[1].sub(&b[1])] };
        let det = |a: &W, b: &W| a[0].mul(&b[1]).sub(&a[1].mul(&b[0]));
        // (x, y, d): the point (x/d, y/d), d > 0
        let centre = |a: &W, b: &W| -> [Big; 3] {
            let nn = |a: &W| a[0].mul(&a[0]).add(&a[1].mul(&a[1]));
            let (na, nb, d) = (nn(a), nn(b), det(a, b).shl(1));
            let r = [b[1].mul(&na).sub(&a[1].mul(&nb)), a[0].mul(&nb).sub(&b[0].mul(&na)), d];
            if r[2].sign() < 0 { r.map(|x| x.neg()) } else { r }
        };
        let mut old = Vec::with_capacity(self.cavity.len());
        for &c in &self.cavity {
            stop.spend(8 * WIDE)?;
            let v = m.v[c as usize].map(|u| &rel[self.place(m, u)]);
            let o = centre(&sub(v[1], v[0]), &sub(v[2], v[0]));
            if o[2].sign() == 0 {
                return Err(FLAT);
            }
            old.push([o[0].add(&v[0][0].mul(&o[2])), o[1].add(&v[0][1].mul(&o[2])), o[2].clone()]);
        }
        let mut new = Vec::with_capacity(out.len()); // (u, w, centre) of the border edges
        for &[_, u, w, o] in &self.edges {
            if o == NONE {
                stop.spend(8 * WIDE)?;
                let (iu, iw) = (self.place(m, u), self.place(m, w));
                let o = centre(&rel[iu], &rel[iw]);
                if o[2].sign() == 0 {
                    return Err(FLAT);
                }
                new.push((iu, iw, o));
            }
        }
        // the coordinates are integers, so q is at least 1 away from everything and the area is not small; still, double until it's enough
        let mut p = 128u32;
        loop {
            let part = |a: &[Big; 3], b: &[Big; 3]| -> Big { a[0].mul(&b[1]).sub(&a[1].mul(&b[0])).shl(p).div(&a[2].mul(&b[2])) };
            let mut area = vec![Big::zero(); out.len()];
            stop.spend(out.len())?;
            let mut ends = vec![[usize::MAX; 2]; out.len()];
            stop.spend(out.len())?;
            let mut k = 0;
            for &[t, u, w, o] in &self.edges {
                stop.spend(8 * WIDE)?;
                let (iu, iw) = (self.place(m, u), self.place(m, w));
                let a = if o == NONE {
                    ends[iu][0] = k;
                    ends[iw][1] = k;
                    k += 1;
                    &new[k - 1].2
                } else {
                    &old[o as usize]
                };
                let x = part(a, &old[t as usize]);
                area[iu] = area[iu].add(&x);
                area[iw] = area[iw].sub(&x);
            }
            let mut t = Big::zero();
            for (a, e) in area.iter_mut().zip(&ends) {
                stop.spend(8 * WIDE)?;
                let [Some(l), Some(r)] = e.map(|k| new.get(k)) else { return Err(Error::Internal("the border isn't closed")) };
                *a = a.add(&part(&r.2, &l.2));
                t = t.add(a);
            }
            // every sum has fewer than 2^32 terms, each wrong by less than 1
            if t.sign() > 0 && t.bits() > 100 {
                for (o, a) in out.iter_mut().zip(&area) {
                    stop.spend(WIDE)?;
                    o.1 = if a.sign() > 0 { ratio(a, &t) } else { 0.0 };
                }
                // (for 10^7 points, giving the memory back takes a second)
                free(rel, stop)?;
                free(old, stop)?;
                free(new, stop)?;
                return free(area, stop);
            }
            if p > 1 << 17 {
                return Err(Error::Internal("the area of a query's cell is 0"));
            }
            p *= 2;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::space::Space;

    #[test]
    fn the_exact_path_agrees_and_is_needed() {
        let go = &Meter::new(&|| false);
        let mut s = 9u64;
        let mut u = || {
            s = s.wrapping_mul(0x9e37_79b9_7f4a_7c15).wrapping_add(1);
            ((s ^ (s >> 31)) >> 11) as f64 / (1u64 << 53) as f64
        };
        let (mut both, mut failed) = (0, 0);
        for round in 0..300 {
            let mut p: Vec<[f64; 2]> = (0..20).map(|_| [u(), u()]).collect();
            if round % 3 == 1 {
                p = p.into_iter().map(|p| [(p[0] * 5.0).floor() * 0.1, (p[1] * 5.0).floor() * 0.1]).collect();
            }
            p.extend([[-1.0, 0.0], [2.0, 0.0], [0.5, 3.0]]);
            let mut q = [3.0 * u() - 1.0, if round % 2 == 0 { 0.2 * u() } else { 10f64.powi(-(round / 7)) }];
            if round % 4 == 3 {
                // turned by 45 degrees, close to the hull's edge x = y near the origin, where doubles are dense
                p = p.into_iter().map(|p| [p[0] - p[1], p[0] + p[1]]).collect();
                q = [1e-15 * q[0] - 1e-15 * q[1], 1e-15 * q[0] + 1e-15 * q[1]];
            }
            p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
            p.dedup();
            let m = Mesh::<2, 3>::new(Space::new::<3>(p.clone()), 1000, false, go).unwrap();
            let mut w = Work::new(&m);
            // from the hull's edge y = 0 at distances down to 1e-40
            let q = m.space.query(&q);
            let c = m.walk(0, &q, go).unwrap();
            if m.v[c].contains(&INF) || m.v[c].iter().any(|&v| m.space.o[v as usize] == q.o) {
                continue;
            }
            if (0..3).any(|i| m.nbr[c][i] >> 2 >= m.finite as u32 && m.space.orient(&m.v[c], i, &q) == 0) {
                continue; // on the hull
            }
            let mut a = Vec::new();
            w.weights(&m, c, &q, &mut a, go).unwrap();
            let mut b = a.clone();
            let mut f = a.clone();
            w.exact(&m, &q, &mut b, go).unwrap();
            if w.fast(&m, &q, &mut f, go).unwrap() { both += 1 } else { failed += 1 }
            let (mut t, mut x) = (0.0, [0.0; 2]);
            for (a, b) in a.iter().zip(&b) {
                assert!((a.1 - b.1).abs() <= GOAL + 1e-15, "{a:?} {b:?}");
                t += b.1;
                x = std::array::from_fn(|k| x[k] + b.1 * m.space.o[b.0 as usize][k]);
            }
            assert!((t - 1.0).abs() < 1e-14 && (x[0] - q.o[0]).abs() < 2e-14 && (x[1] - q.o[1]).abs() < 2e-14);
        }
        assert!(both > 200 && failed > 5, "{both} {failed}");
    }

    #[test]
    fn the_error_bounds_hold_near_the_ends_of_the_range() {
        // chains of sums, products and quotients, each result against the exact value (to 2^-4000), with exponents as in `Space`: results reach
        // down to where they underflow
        const P: u32 = 4000;
        let fx = |x: f64| integer(x, -(P as i32));
        let mut s = 3u64;
        let mut u = |n: u64| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((s ^ (s >> 33)) >> 11) % n
        };
        let (mut known, mut small, mut close) = (0, 0, 0.0f64);
        for _ in 0..4000 {
            let far = [3, 40, 450][u(3) as usize];
            let mut x: Vec<(B, Big)> = (0..4).map(|_| {
                let mut one = || (u(1 << 53) as f64) * 2f64.powi(u(far) as i32 - 264);
                let (a, b) = (one(), one());
                (B::diff(a, b), fx(a).sub(&fx(b)))
            }).collect();
            for _ in 0..12 {
                let (i, j) = (x.len() - 1 - u(3) as usize, u(x.len() as u64) as usize);
                let ((a, e), (b, f)) = (x[i].clone(), x[j].clone());
                let one = Big::new(1, P);
                let (v, w) = match u(4) {
                    0 => (a.add(b), e.add(&f)),
                    1 => (a.sub(b), e.sub(&f)),
                    2 => (a.mul(b), e.mul(&f).div(&one)),
                    _ if f.sign() == 0 => continue,
                    _ => (a.div(b), e.mul(&one).div(&f)),
                };
                if !(v.v.hi.is_finite() && v.e.is_finite()) {
                    continue; // (`fast` leaves these to `exact`)
                }
                let mut off = fx(v.v.hi).add(&fx(v.v.lo)).sub(&w);
                if off.sign() < 0 {
                    off = off.neg();
                }
                assert!(off.sub(&fx(v.e)).sub(&one.div(&Big::new(1, 3000))).sign() <= 0, "{a:?} {b:?} {v:?}");
                known += 1;
                small += (v.v.hi != 0.0 && v.v.hi.abs() < 1e-292) as i32;
                if v.v.hi.abs() > 1e-250 && v.e > 0.0 {
                    close = close.max(ratio(&off, &fx(v.e)));
                }
                x.push((v, w));
            }
        }
        // (the test is one: results near the end of the range occur, and bounds that are nearly reached)
        assert!(known > 20000 && small > 50 && close > 0.01, "{known} {small} {close}");
    }
}
