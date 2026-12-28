//! Coordinates and exact predicates. Every sign returned here is the sign of the exact determinant of the given doubles.
//!
//! Three stages: (A) plain f64 with a proved bound; (B) expansions, exact while no product under- or overflows; (C) integers, always
//! exact. `Space::new` looks at the exponents once: when all coordinates (times a power of two) lie in a window where (B) can't
//! under- or overflow, (C) is never used; otherwise (B) is never used, and (A) carries an absolute term for underflow.

use crate::big::{decompose, integers, ratio, Big};
use crate::dd::Dw;
use crate::exp::{apart, diff, estimate, mul, sum};

/// 2^-53
const U: f64 = 1.110_223_024_625_156_5e-16;

/// A query or data point: `s` in scaled coordinates, `o` as given; `wide`: outside the window of stage B.
#[derive(Clone, Copy, Debug)]
pub struct Pt<const D: usize> {
    pub s: [f64; D],
    pub o: [f64; D],
    pub wide: bool,
    /// absolute error bound of stage A when a product can underflow (0 when none can)
    pub abs: f64,
}

/// The determinants of one dimension. K = D + 1. Points are translated by the last argument.
pub trait Geometry<const D: usize, const K: usize> {
    /// Coefficients c of the bounds |computed - exact| <= c 2^-53 permanent
    const ORIENT_C: f64;
    const SPHERE_C: f64;
    /// lowest bit and highest exponent allowed for stage B
    const LOW: i32;
    const HIGH: i32;
    /// det of the rows p_i - p_D (i < D), and the permanent; positive = counterclockwise (D = 2), and the matching sense for D = 3
    fn orient(p: &[[f64; D]; K]) -> (f64, f64);
    fn orient_exp(p: &[[f64; D]; K]) -> f64;
    /// positive: q inside the sphere through p, when orient(p) > 0
    fn sphere(p: &[[f64; D]; K], q: &[f64; D]) -> (f64, f64);
    fn sphere_exp(p: &[[f64; D]; K], q: &[f64; D]) -> f64;
    fn orient_big(p: &[Vec<Big>]) -> Big;
}

pub struct Geo;

// Rounding, counted as factors (1 + d), |d| <= U, on each product of the expanded determinant (the permanent is computed with at most as
// many, which the last units of each coefficient absorb):
// 2-D orient: two differences, a product, a sum: 4 -> 5.
// 2-D sphere: lift 2 + 1 + 1 = 4, minor 4, product 1, sums 2: 11 -> 13.
// 3-D orient: 2x2 minor 4, difference 1, product 1, sums 2: 8 -> 10.
// 3-D sphere: 3x3 minor 8, lift 2 + 1 + 2 = 5, product 1, sums 3: 17 -> 20.

impl Geometry<2, 3> for Geo {
    const ORIENT_C: f64 = 5.0;
    const SPHERE_C: f64 = 13.0;
    const LOW: i32 = -264;
    const HIGH: i32 = 240;

    #[inline(always)]
    fn orient(p: &[[f64; 2]; 3]) -> (f64, f64) {
        let l = (p[0][0] - p[2][0]) * (p[1][1] - p[2][1]);
        let r = (p[0][1] - p[2][1]) * (p[1][0] - p[2][0]);
        (l - r, l.abs() + r.abs())
    }

    fn orient_exp(p: &[[f64; 2]; 3]) -> f64 {
        let mut t = [0.0; 12];
        let (mut l, mut r, mut h) = ([0.0; 8], [0.0; 8], [0.0; 16]);
        let d = Diffs::<2, 3>::new(p, &p[2]);
        let a = mul(d.get(0, 0), d.get(1, 1), &mut l, &mut t);
        let b = mul(d.get(0, 1), d.get(1, 0), &mut r, &mut t);
        let n = sum(&l[..a], &r[..b], -1.0, &mut h);
        estimate(&h[..n])
    }

    #[inline(always)]
    fn sphere(p: &[[f64; 2]; 3], q: &[f64; 2]) -> (f64, f64) {
        let d = [[p[0][0] - q[0], p[0][1] - q[1]], [p[1][0] - q[0], p[1][1] - q[1]], [p[2][0] - q[0], p[2][1] - q[1]]];
        let (mut det, mut per) = (0.0, 0.0);
        for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
            let (l, r) = (d[j][0] * d[k][1], d[j][1] * d[k][0]);
            let w = d[i][0] * d[i][0] + d[i][1] * d[i][1];
            det += w * (l - r);
            per += w * (l.abs() + r.abs());
        }
        (det, per)
    }

    fn sphere_exp(p: &[[f64; 2]; 3], q: &[f64; 2]) -> f64 {
        let d = Diffs::<2, 3>::new(p, q);
        let mut t = [0.0; 1100];
        let mut acc = [0.0; 1536];
        let mut acc2 = [0.0; 1536];
        let mut n = 0;
        for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
            let (mut l, mut r) = ([0.0; 8], [0.0; 8]);
            let (mut m, mut w, mut h) = ([0.0; 16], [0.0; 16], [0.0; 512]);
            let a = mul(d.get(j, 0), d.get(k, 1), &mut l, &mut t);
            let b = mul(d.get(j, 1), d.get(k, 0), &mut r, &mut t);
            let nm = sum(&l[..a], &r[..b], -1.0, &mut m);
            let a = mul(d.get(i, 0), d.get(i, 0), &mut l, &mut t);
            let b = mul(d.get(i, 1), d.get(i, 1), &mut r, &mut t);
            let nw = sum(&l[..a], &r[..b], 1.0, &mut w);
            let nh = mul(&m[..nm], &w[..nw], &mut h, &mut t);
            let k = sum(&acc[..n], &h[..nh], 1.0, &mut acc2);
            acc[..k].copy_from_slice(&acc2[..k]);
            n = k;
        }
        estimate(&acc[..n])
    }

    fn orient_big(p: &[Vec<Big>]) -> Big {
        det2(p, 0, 1, 2)
    }
}

/// det [p_i - p_k, p_j - p_k] of the first two coordinates
fn det2(p: &[Vec<Big>], i: usize, j: usize, k: usize) -> Big {
    let d = |a: usize, x: usize| p[a][x].sub(&p[k][x]);
    d(i, 0).mul(&d(j, 1)).sub(&d(i, 1).mul(&d(j, 0)))
}

/// The six 2x2 minors of the first two columns of four rows: (a, b, computed as d[a][0] d[b][1] - d[a][1] d[b][0])
const MINORS: [(usize, usize); 6] = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)];
/// det of rows i < j < k of an n x 3 matrix, by its third column: z_i m_jk - z_j m_ik + z_k m_ij, as (row, minor, sign);
/// the row left out, and the sign of its cofactor in the 4x4 determinant with the lifts in the last column
const TRIPLES: [(usize, [(usize, usize, f64); 3], f64); 4] = [
    (0, [(1, 5, 1.0), (2, 4, -1.0), (3, 3, 1.0)], -1.0),
    (1, [(0, 5, 1.0), (2, 2, -1.0), (3, 1, 1.0)], 1.0),
    (2, [(0, 4, 1.0), (1, 2, -1.0), (3, 0, 1.0)], -1.0),
    (3, [(0, 3, 1.0), (1, 1, -1.0), (2, 0, 1.0)], 1.0),
];

impl Geometry<3, 4> for Geo {
    const ORIENT_C: f64 = 10.0;
    const SPHERE_C: f64 = 20.0;
    const LOW: i32 = -210;
    const HIGH: i32 = 185;

    #[inline(always)]
    fn orient(p: &[[f64; 3]; 4]) -> (f64, f64) {
        let d = |i: usize, x: usize| p[i][x] - p[3][x];
        let (mut det, mut per) = (0.0, 0.0);
        for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
            let (l, r, z) = (d(j, 0) * d(k, 1), d(j, 1) * d(k, 0), d(i, 2));
            det += z * (l - r);
            per += z.abs() * (l.abs() + r.abs());
        }
        (det, per)
    }

    fn orient_exp(p: &[[f64; 3]; 4]) -> f64 {
        let d = Diffs::<3, 4>::new(p, &p[3]);
        let mut t = [0.0; 160];
        let (mut acc, mut acc2, mut n) = ([0.0; 192], [0.0; 192], 0);
        for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
            let (mut l, mut r, mut m, mut h) = ([0.0; 8], [0.0; 8], [0.0; 16], [0.0; 64]);
            let a = mul(d.get(j, 0), d.get(k, 1), &mut l, &mut t);
            let b = mul(d.get(j, 1), d.get(k, 0), &mut r, &mut t);
            let nm = sum(&l[..a], &r[..b], -1.0, &mut m);
            let nh = mul(&m[..nm], d.get(i, 2), &mut h, &mut t);
            let k = sum(&acc[..n], &h[..nh], 1.0, &mut acc2);
            acc[..k].copy_from_slice(&acc2[..k]);
            n = k;
        }
        estimate(&acc[..n])
    }

    #[inline(always)]
    fn sphere(p: &[[f64; 3]; 4], q: &[f64; 3]) -> (f64, f64) {
        let mut d = [[0.0; 3]; 4];
        let mut w = [0.0; 4];
        for i in 0..4 {
            for x in 0..3 {
                d[i][x] = p[i][x] - q[x];
            }
            w[i] = d[i][0] * d[i][0] + d[i][1] * d[i][1] + d[i][2] * d[i][2];
        }
        let mut m = [(0.0, 0.0); 6];
        for (k, &(a, b)) in MINORS.iter().enumerate() {
            let (l, r) = (d[a][0] * d[b][1], d[a][1] * d[b][0]);
            m[k] = (l - r, l.abs() + r.abs());
        }
        let (mut det, mut per) = (0.0, 0.0);
        for &(o, ref tr, s) in &TRIPLES {
            let (mut a, mut b) = (0.0, 0.0);
            for &(row, k, sg) in tr {
                a += sg * d[row][2] * m[k].0;
                b += d[row][2].abs() * m[k].1;
            }
            det += s * w[o] * a;
            per += w[o] * b;
        }
        (det, per)
    }

    fn sphere_exp(p: &[[f64; 3]; 4], q: &[f64; 3]) -> f64 {
        let d = Diffs::<3, 4>::new(p, q);
        let mut t = [0.0; 160];
        let mut m = [[0.0; 16]; 6];
        let mut nm = [0; 6];
        for (k, &(a, b)) in MINORS.iter().enumerate() {
            let (mut l, mut r) = ([0.0; 8], [0.0; 8]);
            let x = mul(d.get(a, 0), d.get(b, 1), &mut l, &mut t);
            let y = mul(d.get(a, 1), d.get(b, 0), &mut r, &mut t);
            nm[k] = sum(&l[..x], &r[..y], -1.0, &mut m[k]);
        }
        let mut acc: Vec<f64> = Vec::new();
        for &(o, ref tr, s) in &TRIPLES {
            let (mut c, mut c2, mut n) = ([0.0; 192], [0.0; 192], 0);
            for &(row, k, sg) in tr {
                let mut h = [0.0; 64];
                let nh = mul(&m[k][..nm[k]], d.get(row, 2), &mut h, &mut t);
                let k = sum(&c[..n], &h[..nh], sg, &mut c2);
                c[..k].copy_from_slice(&c2[..k]);
                n = k;
            }
            let (mut w, mut w2, mut nw) = ([0.0; 24], [0.0; 24], 0);
            for x in 0..3 {
                let mut h = [0.0; 8];
                let nh = mul(d.get(o, x), d.get(o, x), &mut h, &mut t);
                let k = sum(&w[..nw], &h[..nh], 1.0, &mut w2);
                w[..k].copy_from_slice(&w2[..k]);
                nw = k;
            }
            let mut h = vec![0.0; 2 * n * nw];
            let mut tmp = vec![0.0; 2 * n * nw + 2 * n.max(nw)];
            let nh = mul(&c[..n], &w[..nw], &mut h, &mut tmp);
            let mut r = vec![0.0; acc.len() + nh];
            let k = sum(&acc, &h[..nh], s, &mut r);
            r.truncate(k);
            acc = r;
        }
        estimate(&acc)
    }

    fn orient_big(p: &[Vec<Big>]) -> Big {
        let mut s = Big::zero();
        for (i, j, k) in [(0, 1, 2), (1, 2, 0), (2, 0, 1)] {
            s = s.add(&p[i][2].sub(&p[3][2]).mul(&det2(p, j, k, 3)));
        }
        s
    }
}

/// p_i - q, exactly
struct Diffs<const D: usize, const K: usize> {
    v: [[[f64; 2]; D]; K],
    n: [[usize; D]; K],
}

impl<const D: usize, const K: usize> Diffs<D, K> {
    fn new(p: &[[f64; D]; K], q: &[f64; D]) -> Self {
        let mut r = Diffs { v: [[[0.0; 2]; D]; K], n: [[0; D]; K] };
        for i in 0..K {
            for x in 0..D {
                r.n[i][x] = diff(p[i][x], q[x], &mut r.v[i][x]);
            }
        }
        r
    }
    #[inline(always)]
    fn get(&self, i: usize, x: usize) -> &[f64] {
        &self.v[i][x][..self.n[i][x]]
    }
}

type V<const D: usize> = [Dw; D];

fn from<const D: usize>(a: &[f64; D], b: &[f64; D]) -> V<D> {
    std::array::from_fn(|x| apart(b[x], a[x]))
}

fn dot<const D: usize>(a: &V<D>, b: &V<D>) -> Dw {
    (0..D).fold(Dw::ZERO, |s, x| s.add(a[x].mul(b[x])))
}

/// a - (a.e / e.e) e
fn across<const D: usize>(a: &V<D>, e: &V<D>) -> V<D> {
    let t = dot(a, e).div(dot(e, e)).neg();
    std::array::from_fn(|x| a[x].add(t.mul(e[x])))
}

/// The distance from q to the segment a b.
fn to_side<const D: usize>(a: &[f64; D], b: &[f64; D], q: &[f64; D]) -> f64 {
    let (e, d) = (from(a, b), from(a, q));
    let (t, l) = (dot(&d, &e), dot(&e, &e));
    if t.hi <= 0.0 {
        return dot(&d, &d).sqrt().hi;
    }
    if t.hi >= l.hi {
        let d = from(b, q);
        return dot(&d, &d).sqrt().hi;
    }
    // |d x e| / |e|: no cancellation when d is nearly along e
    let mut n = Dw::ZERO;
    for x in 0..D {
        for y in 0..x {
            let c = d[x].mul(e[y]).add(d[y].mul(e[x]).neg());
            n = n.add(c.mul(c));
        }
    }
    n.div(l).sqrt().hi
}

/// The distance from q to the plane of a triangle if its foot is inside; infinite otherwise, and for a triangle so thin that its sides do.
fn to_facet<const D: usize>(f: &[[f64; D]; 3], q: &[f64; D]) -> f64 {
    let mut long = (0.0, 0.0);
    for k in 0..3 {
        let (a, b, c) = (&f[k], &f[(k + 1) % 3], &f[(k + 2) % 3]);
        let e = from(a, b);
        let l = dot(&e, &e).hi;
        if l <= 0.0 {
            return f64::INFINITY;
        }
        let (h, d) = (across(&from(a, c), &e), across(&from(a, q), &e));
        let hd = dot(&h, &d);
        if hd.hi < 0.0 {
            return f64::INFINITY;
        }
        if l > long.0 {
            let hh = dot(&h, &h);
            if hh.hi <= 1e-48 * l {
                return f64::INFINITY;
            }
            let r = across(&d, &h);
            long = (l, dot(&r, &r).sqrt().hi);
        }
    }
    long.1
}

/// Distinct points in lexicographic order, with what the predicates need to know about their size.
#[derive(Clone, Debug)]
pub struct Space<const D: usize> {
    pub s: Vec<[f64; D]>,
    pub o: Vec<[f64; D]>,
    pub shift: i32,
    pub wide: bool,
    abs: f64,
    /// the coordinates s are below 2^top
    top: i32,
    low: i32,
    high: i32,
}

/// x 2^k, rounded once
pub fn scale2(x: f64, k: i32) -> f64 {
    if k == 0 {
        return x;
    }
    // (|m| >= 1, so only the last factor can round, or the result is 0)
    let (m, e) = decompose(x);
    if m == 0 || !x.is_finite() {
        return x;
    }
    let mut y = m as f64;
    let mut k = k as i64 + e as i64;
    while k > 0 && y.is_finite() {
        let t = k.min(900);
        y *= 2f64.powi(t as i32);
        k -= t;
    }
    while k < 0 && y != 0.0 {
        let t = (-k).min(900);
        y *= 2f64.powi(-(t as i32));
        k += t;
    }
    y
}

/// A bound for what underflow costs: each product has at most D + 2 factors below 2^(top + 2), there are fewer than 2^14 products,
/// and each rounding loses at most 2^-1074.
fn lost<const D: usize>(top: i32) -> f64 {
    scale2(1.0, (top.max(0).saturating_add(2)).saturating_mul(D as i32 + 2).saturating_sub(1040))
}

fn extent<const D: usize>(p: &[f64; D], low: &mut i32, high: &mut i32) {
    for &x in p {
        let (m, e) = decompose(x);
        if m != 0 {
            *low = (*low).min(e);
            *high = (*high).max(e + 64 - m.unsigned_abs().leading_zeros() as i32);
        }
    }
}

impl<const D: usize> Space<D> {
    pub fn new<const K: usize>(o: Vec<[f64; D]>) -> Space<D>
    where
        Geo: Geometry<D, K>,
    {
        let (mut lo, mut hi) = (i32::MAX, i32::MIN);
        for p in &o {
            extent(p, &mut lo, &mut hi);
        }
        let (low, high) = (<Geo as Geometry<D, K>>::LOW, <Geo as Geometry<D, K>>::HIGH);
        let (shift, wide) = if lo > hi || (lo >= low && hi <= high) {
            (0, false)
        } else if hi - lo <= high - low {
            (low - lo, false)
        } else {
            (-hi, true)
        };
        let s = o.iter().map(|p| p.map(|x| scale2(x, shift))).collect();
        let abs = if wide { lost::<D>(hi + shift) } else { 0.0 };
        Space { s, o, shift, wide, abs, top: if lo > hi { 0 } else { hi + shift }, low, high }
    }

    pub fn point(&self, i: u32) -> Pt<D> {
        Pt { s: self.s[i as usize], o: self.o[i as usize], wide: self.wide, abs: self.abs }
    }

    /// q must be finite.
    pub fn query(&self, q: &[f64; D]) -> Pt<D> {
        let (mut lo, mut hi) = (i32::MAX, i32::MIN);
        extent(q, &mut lo, &mut hi);
        let fits = lo > hi || (lo as i64 + self.shift as i64 >= self.low as i64 && hi as i64 + self.shift as i64 <= self.high as i64);
        let abs = if self.wide || !fits { lost::<D>(self.top.max(if lo > hi { 0 } else { hi.saturating_add(self.shift) })) } else { 0.0 };
        Pt { s: q.map(|x| scale2(x, self.shift)), o: *q, wide: self.wide || !fits, abs }
    }

    /// Sign of the determinant of the cell with vertex i replaced by q (its own vertices for i >= K).
    #[inline]
    pub fn orient<const K: usize>(&self, v: &[u32; K], i: usize, q: &Pt<D>) -> i32
    where
        Geo: Geometry<D, K>,
    {
        let p: [[f64; D]; K] = std::array::from_fn(|k| if k == i { q.s } else { self.s[v[k] as usize] });
        let (det, per) = <Geo as Geometry<D, K>>::orient(&p);
        let b = <Geo as Geometry<D, K>>::ORIENT_C * U * per + q.abs;
        if det > b {
            return 1;
        }
        if -det > b {
            return -1;
        }
        if q.wide {
            let mut r = self.rows(v, q);
            let p = r.pop();
            if let (Some(x), Some(p)) = (r.get_mut(i), p) {
                *x = p;
            }
            <Geo as Geometry<D, K>>::orient_big(&r).sign()
        } else {
            sgn(<Geo as Geometry<D, K>>::orient_exp(&p))
        }
    }

    /// The vertices of v, then q, as integers over a common power of two (q in place of the vertex at infinity).
    fn rows<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> Vec<Vec<Big>> {
        let mut c: Vec<f64> = v.iter().flat_map(|&k| self.o.get(k as usize).copied().unwrap_or(q.o)).collect();
        c.extend(q.o);
        integers(&c).0.chunks(D).map(|r| r.to_vec()).collect()
    }

    /// Sign of the insphere determinant: 1 = q strictly inside the sphere of the (positive) cell v.
    #[inline]
    pub fn sphere<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> i32
    where
        Geo: Geometry<D, K>,
    {
        let p: [[f64; D]; K] = std::array::from_fn(|k| self.s[v[k] as usize]);
        let (det, per) = <Geo as Geometry<D, K>>::sphere(&p, &q.s);
        let b = <Geo as Geometry<D, K>>::SPHERE_C * U * per + q.abs;
        if det > b {
            return 1;
        }
        if -det > b {
            return -1;
        }
        if !q.wide {
            return sgn(<Geo as Geometry<D, K>>::sphere_exp(&p, &q.s));
        }
        // the lifted determinant expanded along the lifts, translated to q: the sum over i of |p_i - q|^2 times the orientation of the
        // cell with p_i replaced by q
        let rows = self.rows(v, q);
        let mut s = Big::zero();
        for i in 0..K {
            let mut w = Big::zero();
            for x in 0..D {
                let d = rows[i][x].sub(&rows[K][x]);
                w = w.add(&d.mul(&d));
            }
            let mut r = rows[..K].to_vec();
            r[i] = rows[K].clone();
            s = s.add(&w.mul(&<Geo as Geometry<D, K>>::orient_big(&r)));
        }
        s.sign()
    }

    /// Are all barycentric coordinates of q in the cell v at least -tol? Decided exactly; the coordinates are those of `sharp`.
    pub fn admits<const K: usize>(&self, v: &[u32; K], q: &Pt<D>, tol: f64) -> Option<[f64; K]>
    where
        Geo: Geometry<D, K>,
    {
        let w = self.sharp(v, q);
        if w.iter().any(|x| *x < -tol * (1.0 + 1e-14)) {
            return None;
        }
        if w.iter().any(|x| *x < -tol * (1.0 - 1e-14)) {
            let (d, t) = self.dets(v, q);
            let (z, _) = integers(&[tol, 1.0]);
            if d.iter().any(|d| d.mul(&z[1]).add(&t.mul(&z[0])).sign() < 0) {
                return None;
            }
        }
        Some(w)
    }

    /// The distance from q, outside the cell v or on it, to the cell, in scaled coordinates. Computed in double-double from exact
    /// differences; no bound of the error is proved (SPEC.md, section 2, says what depends on it).
    pub fn distance<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> f64 {
        let s = |i: u32| self.s[i as usize];
        let mut best = f64::INFINITY;
        for i in 0..K {
            for j in 0..i {
                best = best.min(to_side(&s(v[i]), &s(v[j]), &q.s));
            }
        }
        if D == 3 {
            for i in 0..K {
                let f: [[f64; D]; 3] = std::array::from_fn(|k| s(v[(i + 1 + k) % K]));
                best = best.min(to_facet(&f, &q.s));
            }
        }
        best
    }

    /// The barycentric coordinates of q in the cell v. Each is within 3e-14 of the exact one, relative to max(1, the largest).
    #[inline]
    pub fn weights<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> [f64; K]
    where
        Geo: Geometry<D, K>,
    {
        let mut p: [[f64; D]; K] = std::array::from_fn(|k| self.s[v[k] as usize]);
        let mut w = [0.0; K];
        let (mut t, mut big) = (0.0, 0.0f64);
        for i in 0..K {
            let old = p[i];
            p[i] = q.s;
            let (det, per) = <Geo as Geometry<D, K>>::orient(&p);
            p[i] = old;
            w[i] = det;
            t += det;
            big = big.max(per);
        }
        // (the sum of the K errors, and the one of w[i], stay below 256 2^-53)
        if <Geo as Geometry<D, K>>::ORIENT_C * (K + 1) as f64 * big <= 200.0 * t && q.abs <= 1e-17 * t {
            return w.map(|x| x / t);
        }
        self.sharp(v, q)
    }

    /// The determinants of the cell with each vertex in turn replaced by q, over one common power of two, and their sum.
    fn dets<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> (Vec<Big>, Big)
    where
        Geo: Geometry<D, K>,
    {
        let rows = self.rows(v, q);
        let d: Vec<Big> = (0..K).map(|i| {
            let mut r = rows[..K].to_vec();
            r[i] = rows[K].clone();
            <Geo as Geometry<D, K>>::orient_big(&r)
        }).collect();
        let t = d.iter().fold(Big::zero(), |a, b| a.add(b));
        (d, t)
    }

    /// (2 w_b + w_a) / (3 (w_k - 1)), a = k + 1, b = k + 2, for coordinates w that overflow.
    pub fn lean<const K: usize>(&self, v: &[u32; K], q: &Pt<D>, k: usize) -> f64
    where
        Geo: Geometry<D, K>,
    {
        let (d, t) = self.dets(v, q);
        let (a, b) = (&d[(k + 1) % K], &d[(k + 2) % K]);
        let low = d[k].sub(&t);
        let low = low.shl(1).add(&low);
        if low.sign() == 0 { 0.0 } else { ratio(&b.shl(1).add(a), &low) }
    }

    /// The barycentric coordinates, each with a relative error below 1e-15: exact determinants, rounded, divided.
    pub fn sharp<const K: usize>(&self, v: &[u32; K], q: &Pt<D>) -> [f64; K]
    where
        Geo: Geometry<D, K>,
    {
        let mut p: [[f64; D]; K] = std::array::from_fn(|k| self.s[v[k] as usize]);
        let mut w = [0.0; K];
        if q.wide {
            let (d, t) = self.dets(v, q);
            return std::array::from_fn(|i| if t.sign() == 0 { 0.0 } else { ratio(&d[i], &t) });
        }
        let t = <Geo as Geometry<D, K>>::orient_exp(&p);
        for i in 0..K {
            let old = p[i];
            p[i] = q.s;
            w[i] = <Geo as Geometry<D, K>>::orient_exp(&p) / t;
            p[i] = old;
        }
        w
    }

    /// Compares |q - a|^2 with |q - b|^2, exactly.
    pub fn nearer(&self, q: &Pt<D>, a: u32, b: u32) -> std::cmp::Ordering {
        let (pa, pb) = (&self.s[a as usize], &self.s[b as usize]);
        let (mut da, mut db) = (0.0, 0.0);
        for x in 0..D {
            da += (q.s[x] - pa[x]) * (q.s[x] - pa[x]);
            db += (q.s[x] - pb[x]) * (q.s[x] - pb[x]);
        }
        // (6 roundings each at most)
        let e = 8.0 * U * (da + db) + q.abs;
        if (da - db).abs() > e {
            return da.total_cmp(&db);
        }
        if q.wide {
            let mut c = q.o.to_vec();
            c.extend(self.o[a as usize]);
            c.extend(self.o[b as usize]);
            let (v, _) = integers(&c);
            let mut s = Big::zero();
            for x in 0..D {
                let (u, w) = (v[x].sub(&v[D + x]), v[x].sub(&v[2 * D + x]));
                s = s.add(&u.mul(&u)).sub(&w.mul(&w));
            }
            return s.sign().cmp(&0);
        }
        let (mut acc, mut acc2, mut n) = ([0.0; 48], [0.0; 48], 0);
        let mut t = [0.0; 12];
        for (p, s) in [(pa, 1.0), (pb, -1.0)] {
            for x in 0..D.min(3) {
                let (mut d, mut h) = ([0.0; 2], [0.0; 8]);
                let k = diff(q.s[x], p[x], &mut d);
                let m = mul(&d[..k], &d[..k], &mut h, &mut t);
                let k = sum(&acc[..n], &h[..m], s, &mut acc2);
                acc[..k].copy_from_slice(&acc2[..k]);
                n = k;
            }
        }
        sgn(estimate(&acc[..n])).cmp(&0)
    }
}

fn sgn(x: f64) -> i32 {
    if x > 0.0 {
        1
    } else if x < 0.0 {
        -1
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_mul(0x9e37_79b9_7f4a_7c15).wrapping_add(1);
            self.0 ^ (self.0 >> 31)
        }
        fn below(&mut self, n: u64) -> u64 {
            (self.next() >> 20) % n
        }
    }

    /// Points chosen so that the determinants vanish, or nearly: small integers, or points of a circle or sphere, moved by a few ulps,
    /// shifted and scaled.
    fn sample<const D: usize>(r: &mut Rng, n: usize) -> Vec<[f64; D]> {
        let (kind, scale, shift) = (r.below(4), [1.0, 0.1, 1e-60, 1e50][r.below(4) as usize], [0.0, 0.0, 1.0, 1e6][r.below(4) as usize]);
        (0..n).map(|_| {
            let mut p: [f64; D] = std::array::from_fn(|_| r.below(5) as f64);
            if kind == 1 {
                let c = [[3.0, 4.0, 0.0], [5.0, 0.0, 0.0], [0.0, -5.0, 0.0], [-4.0, 3.0, 0.0], [0.0, 3.0, 4.0], [0.0, 0.0, 5.0], [-3.0, 0.0, 4.0]];
                p = std::array::from_fn({ let k = r.below(if D == 2 { 4 } else { 7 }) as usize; move |x| c[k][x] });
            } else if kind == 2 {
                p = [p[0]; D];
            }
            p.map(|x| {
                let y = (x + shift) * scale;
                match r.below(6) { 0 if y != 0.0 => y.next_up(), 1 if y != 0.0 => y.next_down(), _ => y }
            })
        }).collect()
    }

    /// The expansions, the integers and the filtered predicates agree, and so do the weights.
    fn agree<const D: usize, const K: usize>(seed: u64) -> [usize; 3]
    where
        Geo: Geometry<D, K>,
    {
        let mut r = Rng(seed);
        let mut seen = [0; 3];
        for _ in 0..20_000 {
            let p = sample::<D>(&mut r, K + 1);
            let mut sp = Space::<D>::new::<K>(p.clone());
            assert!(!sp.wide);
            let v: [u32; K] = std::array::from_fn(|i| i as u32);
            let q = sp.query(&p[K]);
            assert!(!q.wide);
            let c: [[f64; D]; K] = std::array::from_fn(|i| sp.s[i]);
            let (o, s) = (sp.orient(&v, K, &q), sp.sphere(&v, &q));
            assert_eq!(o, sgn(<Geo as Geometry<D, K>>::orient_exp(&c)));
            assert_eq!(s, sgn(<Geo as Geometry<D, K>>::sphere_exp(&c, &q.s)));
            let n = sp.nearer(&q, 0, 1);
            let w = if o > 0 { sp.weights(&v, &q) } else { [0.0; K] };
            // the same by integers: declare everything out of the window
            sp.wide = true;
            let mut big = q;
            (big.wide, big.abs) = (true, f64::INFINITY);
            assert_eq!(o, sp.orient(&v, K, &big));
            assert_eq!(s, sp.sphere(&v, &big));
            assert_eq!(n, sp.nearer(&big, 0, 1));
            if o > 0 {
                let e = sp.weights(&v, &big);
                let m = e.iter().fold(1.0f64, |a, b| a.max(b.abs()));
                for (a, b) in w.iter().zip(&e) {
                    assert!((a - b).abs() <= 3e-14 * m, "{w:?} {e:?}");
                }
            }
            seen[(s + 1) as usize] += 1;
        }
        seen
    }

    #[test]
    fn three_ways_one_sign() {
        // (all three signs of the insphere test must be common in the sample)
        for s in [agree::<2, 3>(1), agree::<3, 4>(2)] {
            assert!(s.iter().all(|&n| n > 1000), "{s:?}");
        }
    }

    #[test]
    fn inside_is_positive() {
        let sp = Space::<2>::new::<3>(vec![[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [0.3, 0.3]]);
        assert_eq!((sp.orient(&[0, 1, 2], 3, &sp.point(3)), sp.sphere(&[0, 1, 2], &sp.point(3))), (1, 1));
        let sp = Space::<3>::new::<4>(vec![[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.0; 3], [0.2; 3]]);
        assert_eq!((sp.orient(&[0, 1, 2, 3], 4, &sp.point(4)), sp.sphere(&[0, 1, 2, 3], &sp.point(4))), (1, 1));
    }

    #[test]
    fn scaling_by_powers_of_two() {
        assert_eq!(scale2(1.0, -1074), 5e-324);
        assert_eq!(scale2(5e-324, 2097), 2f64.powi(1023));
        assert_eq!(scale2(f64::MAX, -2098), 5e-324);
        assert_eq!(scale2(f64::MAX, -2100), 0.0);
        assert_eq!(scale2(1.5, 2000), f64::INFINITY);
        assert_eq!(scale2(3.0, -1075), 2.0 * 5e-324); // 1.5 units, to even
        assert_eq!(scale2(-0.75, 1), -1.5);
    }
}
