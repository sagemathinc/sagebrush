//! The points, sorted and without repetitions, in a common frame: approximate doubles in [0, 1] for the filter,
//! integers for the exact sign.  SPEC.md, "Signs", has the proofs of the bounds used here.

use crate::num::{abs, int, is_zero, q_int, sgn};
use crate::{hull, max_points, sort, Coords, HullError, Options, Stop, STEPS};
use sagebrush_bigint::{gcd, BigInt, BigRational};
use std::cmp::Ordering;

/// A bound for the error of every approximate coordinate: |f - x'| <= ETA.
pub const ETA: f64 = 1.0 / (1u64 << 53) as f64;

/// The third point of a plane may be the interior point O (a quarter of the sum of four points).
pub const O: u32 = u32::MAX;

/// Integer coordinates X/W of a point; x = scale X/W + shift on each axis.
pub type Hom = [BigInt; 4];

pub struct Frame<'a> {
    src: Coords<'a>,
    pub dim: usize,
    /// The input index of every distinct point (the smallest one), points in lexicographic order.
    pub rep: Vec<u32>,
    /// (input index, distinct point) of the other copies, by input index.
    pub copies: Vec<(u32, u32)>,
    pub f: Vec<[f64; 3]>,
    /// Integers with differences below 2^60 and absolute value at most 2^60, if there are such.
    pub grid: Option<Vec<[i64; 3]>>,
    /// All differences of grid coordinates are below 2^kbits.
    pub kbits: u32,
    /// The approximate coordinates are exact, and so is every sign computed from them.
    pub float_exact: bool,
    hom: Option<Vec<Hom>>,
    /// x = (num X/W + shift_num) / den
    pub scale_num: [BigInt; 3],
    pub shift_num: [BigInt; 3],
    pub den: BigInt,
    of: [f64; 3],
    og: [i64; 3],
    oh: Hom,
}

/// x 2^k in two steps, so that 2^k may lie outside the range of the doubles.
fn ldexp(x: f64, k: i32) -> f64 {
    let a = k / 2;
    x * pow2(a) * pow2(k - a)
}

/// 2^k for |k| <= 1022.
fn pow2(k: i32) -> f64 {
    f64::from_bits(((k.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// (m, e) with |x| = m 2^e and m odd, for finite x != 0.
pub fn odd_part(x: f64) -> (u64, i32) {
    let b = x.abs().to_bits();
    let (e, f) = ((b >> 52) as i32, b & ((1 << 52) - 1));
    let (m, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) };
    let z = m.trailing_zeros().min(63);
    (m >> z, e + z as i32)
}

/// The m with x in [2^(m-1), 2^m), for finite x > 0.
fn exponent(x: f64) -> i32 {
    let (m, e) = odd_part(x);
    e + 64 - m.leading_zeros() as i32
}

fn cmp_q(a: &BigRational, b: &BigRational) -> Ordering {
    if a.denom() == b.denom() {
        return a.numer().cmp(b.numer());
    }
    (a.numer() * b.denom()).cmp(&(b.numer() * a.denom()))
}

fn filled<T: Clone>(n: usize, x: T) -> Vec<T> {
    vec![x; n]
}

/// Whether the points can be numbered.
pub fn count(n: usize, dim: usize) -> Result<(), HullError> {
    if n > max_points(dim) {
        return Err(HullError::TooManyPoints(n));
    }
    Ok(())
}

/// The number of points of a valid input.
fn check(src: &Coords, dim: usize, stop: &mut Stop) -> Result<usize, HullError> {
    if dim != 2 && dim != 3 {
        return Err(HullError::Dimension(dim));
    }
    let len = src.len();
    if len % dim != 0 {
        return Err(HullError::Length);
    }
    count(len / dim, dim)?;
    match src {
        Coords::I64(_) => {}
        Coords::F64(v) => {
            for (c, part) in v.chunks(STEPS).enumerate() {
                stop.steps(part.len())?;
                if let Some(i) = part.iter().position(|x| !x.is_finite()) {
                    return Err(HullError::NotFinite(c * STEPS + i));
                }
            }
        }
        Coords::Rat(v) => {
            for (i, x) in v.iter().enumerate() {
                stop.step()?;
                if sgn(x.denom()) <= 0 {
                    return Err(HullError::Denominator(i));
                }
            }
        }
    }
    Ok(len / dim)
}

/// The approximate points with their input indices.
fn keys(f: &[[f64; 3]], stop: &mut Stop) -> Result<Vec<([f64; 3], u32)>, HullError> {
    let mut key: Vec<([f64; 3], u32)> = Vec::with_capacity(f.len());
    for part in f.chunks(STEPS) {
        stop.steps(part.len())?;
        let from = key.len() as u32;
        key.extend(part.iter().zip(from..).map(|(p, i)| (*p, i)));
    }
    Ok(key)
}

/// The points that `hull` would not drop at its start, as increasing input indices: all vertices and all points on the
/// boundary are among them, so the hull of these is the hull of all.  It takes far less memory for each point than
/// the hull does.  `cancel` as for `hull`.
pub fn candidates(src: Coords, dim: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<u32>, HullError> {
    let stop = &mut Stop::new(cancel);
    let n = check(&src, dim, stop)?;
    let mut f = filled(n, [0.0f64; 3]);
    for k in 0..if n == 0 { 0 } else { dim } {
        match src {
            Coords::I64(v) => axis_i64(v, dim, k, &mut f, &mut None, stop)?,
            Coords::F64(v) => axis_f64(v, dim, k, &mut f, &mut None, stop)?,
            Coords::Rat(v) => axis_rat(v, dim, k, &mut f, &mut None, stop)?,
        };
    }
    let mut key = keys(&f, stop)?;
    discard(&src, dim, &f, &mut key, stop)?;
    let mut out = Vec::with_capacity(key.len());
    for part in key.chunks(STEPS) {
        stop.steps(part.len())?;
        out.extend(part.iter().map(|x| x.1));
    }
    Ok(out)
}

/// (e, m) with every finite number of `v` a multiple of 2^e and below 2^m in absolute value; None if all are 0.  With them the
/// lengths of the exact numbers are known before the hull is made.
pub fn exponents(v: &[f64]) -> Option<(i32, i32)> {
    v.iter().filter(|x| **x != 0.0).fold(None, |old, &x| {
        let (e, m) = (odd_part(x).1, exponent(x.abs()));
        let (e0, m0) = old.unwrap_or((e, m));
        Some((e.min(e0), m.max(m0)))
    })
}

struct Axis {
    /// X = (x - shift) / scale for the grid
    scale: BigRational,
    shift: BigRational,
}

impl<'a> Frame<'a> {
    pub fn new(src: Coords<'a>, dim: usize, stop: &mut Stop) -> Result<Self, HullError> {
        let n = check(&src, dim, stop)?;
        let mut f = filled(n, [0.0f64; 3]);
        let mut grid = Some(filled(n, [0i64; 3]));
        let mut kbits = 0;
        let mut axes = Vec::new();
        for k in 0..dim {
            if n == 0 {
                break;
            }
            let (ax, bits) = match src {
                Coords::I64(v) => axis_i64(v, dim, k, &mut f, &mut grid, stop)?,
                Coords::F64(v) => axis_f64(v, dim, k, &mut f, &mut grid, stop)?,
                Coords::Rat(v) => axis_rat(v, dim, k, &mut f, &mut grid, stop)?,
            };
            kbits = kbits.max(bits);
            axes.push(ax);
        }
        // rationals off the grid: every point over its own denominator
        let mut hom = None;
        if let (Coords::Rat(v), None) = (src, &grid) {
            let mut h = Vec::with_capacity(n);
            for i in 0..n {
                stop.step()?;
                let mut w = int(1);
                for x in &v[i * dim..(i + 1) * dim] {
                    let g = gcd(&w, x.denom());
                    w = &w * &(x.denom() / &g);
                }
                let mut p = [int(0), int(0), int(0), w.clone()];
                for (y, x) in p.iter_mut().zip(&v[i * dim..(i + 1) * dim]) {
                    *y = x.numer() * &(&w / x.denom());
                }
                h.push(p);
            }
            hom = Some(h);
            axes.clear();
        }
        while axes.len() < 3 {
            axes.push(Axis { scale: q_int(int(1)), shift: q_int(int(0)) });
        }
        let mut den = int(1);
        for a in &axes {
            for d in [a.scale.denom(), a.shift.denom()] {
                den = &den * &(d / &gcd(&den, d));
            }
        }
        let over = |q: &BigRational| q.numer() * &(&den / q.denom());
        let scale_num = [over(&axes[0].scale), over(&axes[1].scale), over(&axes[2].scale)];
        let shift_num = [over(&axes[0].shift), over(&axes[1].shift), over(&axes[2].shift)];

        // sort, and join equal points
        let mut key = keys(&f, stop)?;
        discard(&src, dim, &f, &mut key, stop)?;
        sort(&mut key, stop, |a, b| {
            for k in 0..dim {
                // the approximation is a monotone function of the coordinate
                let c = if a.0[k] < b.0[k] {
                    Ordering::Less
                } else if a.0[k] > b.0[k] {
                    Ordering::Greater
                } else {
                    src.cmp(a.1 as usize * dim + k, b.1 as usize * dim + k)
                };
                if c != Ordering::Equal {
                    return c;
                }
            }
            a.1.cmp(&b.1)
        })?;
        let mut rep: Vec<u32> = Vec::with_capacity(key.len());
        let mut copies = Vec::new();
        f.clear();
        for (p, id) in &key {
            stop.step()?;
            if let (Some(q), Some(&r)) = (f.last(), rep.last()) {
                if q == p && (0..dim).all(|k| src.cmp(r as usize * dim + k, *id as usize * dim + k) == Ordering::Equal) {
                    copies.push((*id, rep.len() as u32 - 1));
                    continue;
                }
            }
            rep.push(*id);
            f.push(*p);
        }
        drop(key);
        sort(&mut copies, stop, |a, b| a.cmp(b))?;
        if let Some(g) = &mut grid {
            let mut r = Vec::with_capacity(rep.len());
            for &i in &rep {
                stop.step()?;
                r.push(g[i as usize]);
            }
            *g = r;
        }
        let float_exact = grid.is_some() && kbits <= 16;
        Ok(Frame {
            src,
            dim,
            rep,
            copies,
            f,
            grid,
            kbits,
            float_exact,
            hom,
            scale_num,
            shift_num,
            den,
            of: [0.0; 3],
            og: [0; 3],
            oh: [int(0), int(0), int(0), int(1)],
        })
    }

    /// The number of distinct points.
    pub fn len(&self) -> usize {
        self.rep.len()
    }

    /// The exact coordinate k of point p (0 for the third one in the plane).
    pub fn coord(&self, p: u32, k: usize) -> BigRational {
        if k >= self.dim {
            return q_int(int(0));
        }
        self.src.get(self.rep[p as usize] as usize * self.dim + k)
    }

    /// Compare the coordinates k of two points.
    pub fn cmp_axis(&self, a: u32, b: u32, k: usize) -> Ordering {
        if k >= self.dim {
            return Ordering::Equal;
        }
        let (x, y) = (self.f[a as usize][k], self.f[b as usize][k]);
        if x < y {
            Ordering::Less
        } else if x > y {
            Ordering::Greater
        } else {
            self.src.cmp(self.rep[a as usize] as usize * self.dim + k, self.rep[b as usize] as usize * self.dim + k)
        }
    }

    /// Whether every W is 1.
    pub fn integral(&self) -> bool {
        self.hom.is_none()
    }

    /// The integer coordinates of point p.
    pub fn hom(&self, p: u32) -> Hom {
        if p == O {
            return self.oh.clone();
        }
        if let Some(g) = &self.grid {
            let x = g[p as usize];
            return [int(x[0]), int(x[1]), int(x[2]), int(1)];
        }
        if let Some(h) = &self.hom {
            return h[self.rep[p as usize] as usize].clone();
        }
        let mut out = [int(0), int(0), int(0), int(1)];
        let at = self.rep[p as usize] as usize * self.dim;
        for (k, y) in out.iter_mut().enumerate().take(self.dim) {
            // X = (x den - shift_num) / scale_num, an integer
            *y = match self.src {
                Coords::I64(v) => &int(v[at + k]) - &self.shift_num[k],
                Coords::F64(v) => {
                    let x = v[at + k];
                    if x == 0.0 {
                        continue;
                    }
                    let (m, e) = odd_part(x);
                    // scale = 2^e0 with e0 <= e
                    let e0 = pow2_exponent(&self.scale_num[k], &self.den);
                    let m = BigInt::from(m) << (e as i64 - e0).max(0) as u64;
                    if x < 0.0 {
                        -m
                    } else {
                        m
                    }
                }
                Coords::Rat(_) => int(0), // (never: rationals have a grid or hom)
            };
        }
        out
    }

    /// Fix O, the centre of four points that are not in a plane.
    pub fn set_center(&mut self, s: [u32; 4]) {
        for k in 0..3 {
            let g = s.map(|p| self.f[p as usize][k]);
            self.of[k] = (g[0] + g[1] + g[2] + g[3]) * 0.25;
        }
        if let Some(g) = &self.grid {
            for k in 0..3 {
                self.og[k] = s.iter().map(|&p| g[p as usize][k]).sum();
            }
        }
        if self.grid.is_none() {
            let h = s.map(|p| self.hom(p));
            let mut o = [int(0), int(0), int(0), int(4)];
            for (i, p) in h.iter().enumerate() {
                let mut c = int(1);
                for (j, q) in h.iter().enumerate() {
                    if i != j {
                        c = &c * &q[3];
                    }
                }
                for k in 0..3 {
                    o[k] = &o[k] + &(&p[k] * &c);
                }
                o[3] = &o[3] * &p[3];
            }
            self.oh = o;
        }
    }

    /// The sign of (b-a) x (c-a) in the projection to the axes (i, j).
    pub fn orient2(&self, a: u32, b: u32, c: u32, i: usize, j: usize) -> i32 {
        let (p, q, r) = (&self.f[a as usize], &self.f[b as usize], &self.f[c as usize]);
        let (ux, uy, vx, vy) = (q[i] - p[i], q[j] - p[j], r[i] - p[i], r[j] - p[j]);
        let det = ux * vy - uy * vx;
        let e = 16.0 * ETA * (ux.abs() + uy.abs() + vx.abs() + vy.abs()) + 64.0 * ETA * ETA;
        if det > e {
            return 1;
        }
        if det < -e {
            return -1;
        }
        if let Some(g) = &self.grid {
            let (p, q, r) = (&g[a as usize], &g[b as usize], &g[c as usize]);
            let d = |x: &[i64; 3], k: usize| (x[k] - p[k]) as i128;
            return (d(q, i) * d(r, j) - d(q, j) * d(r, i)).signum() as i32;
        }
        let (p, q, r) = (self.hom(a), self.hom(b), self.hom(c));
        let d = |x: &Hom, k: usize| &(&x[k] * &p[3]) - &(&p[k] * &x[3]);
        sgn(&(&(&d(&q, i) * &d(&r, j)) - &(&d(&q, j) * &d(&r, i))))
    }

    /// The plane through a, b, c (c may be O); positive on the side of (b-a) x (c-a).
    pub fn plane(&self, a: u32, b: u32, c: u32) -> Plane {
        let p = &self.f[a as usize];
        let q = &self.f[b as usize];
        let r = if c == O { &self.of } else { &self.f[c as usize] };
        let mut pl = Plane::float(p, q, r);
        pl.pts = [a, b, c];
        if self.float_exact {
            pl.e = 0.0;
        }
        pl
    }

    /// The side of point q: 1, 0 or -1.
    #[inline]
    pub fn side(&self, pl: &mut Plane, q: u32) -> i32 {
        let x = &self.f[q as usize];
        let s = pl.n[0] * x[0] + pl.n[1] * x[1] + pl.n[2] * x[2] - pl.d;
        if s > pl.e {
            1
        } else if s < -pl.e {
            -1
        } else if self.float_exact {
            0
        } else {
            self.side_exact(pl, q)
        }
    }

    #[cold]
    fn side_exact(&self, pl: &mut Plane, q: u32) -> i32 {
        let [a, b, c] = pl.pts;
        if let Some(g) = &self.grid {
            let p = g[a as usize];
            let n = grid_normal(p, g[b as usize], if c == O { None } else { Some(g[c as usize]) }, self.og);
            let x = g[q as usize];
            // the sum of three products n_k d_k, |n_k| < 2^124, |d_k| < 2^60, as hi 2^64 + lo
            let (mut hi, mut lo) = (0i128, 0u64);
            for k in 0..3 {
                let d = (x[k] - p[k]) as i128;
                let t = (n[k] as u64) as i128 * d;
                let (l, carry) = lo.overflowing_add(t as u64);
                lo = l;
                hi += (n[k] >> 64) * d + (t >> 64) + carry as i128;
            }
            return if hi < 0 {
                -1
            } else if hi > 0 || lo > 0 {
                1
            } else {
                0
            };
        }
        if pl.big.is_none() {
            pl.big = Some(Box::new(self.big_plane(a, b, c)));
        }
        match &pl.big {
            Some(m) => {
                let x = self.hom(q);
                let s = &(&(&m[0] * &x[0]) + &(&m[1] * &x[1])) + &(&(&m[2] * &x[2]) + &(&m[3] * &x[3]));
                sgn(&s)
            }
            None => 0,
        }
    }

    /// (N, D) with N.X + D W of the sign of the side of X/W.
    fn big_plane(&self, a: u32, b: u32, c: u32) -> Hom {
        let (p, q, r) = (self.hom(a), self.hom(b), self.hom(c));
        let d = |x: &Hom, k: usize| &(&x[k] * &p[3]) - &(&p[k] * &x[3]);
        let u = [d(&q, 0), d(&q, 1), d(&q, 2)];
        let v = [d(&r, 0), d(&r, 1), d(&r, 2)];
        let n = cross(&u, &v);
        let e = &(&(&n[0] * &p[0]) + &(&n[1] * &p[1])) + &(&n[2] * &p[2]);
        [&n[0] * &p[3], &n[1] * &p[3], &n[2] * &p[3], -e]
    }

    /// Whether three points lie on a line.
    pub fn collinear(&self, a: u32, b: u32, c: u32) -> bool {
        self.orient2(a, b, c, 0, 1) == 0
            && (self.dim == 2 || (self.orient2(a, b, c, 1, 2) == 0 && self.orient2(a, b, c, 2, 0) == 0))
    }
}

/// e with num/den = 2^e.
fn pow2_exponent(num: &BigInt, den: &BigInt) -> i64 {
    num.trailing_zeros().unwrap_or(0) as i64 - den.trailing_zeros().unwrap_or(0) as i64
}

pub fn cross(u: &[BigInt; 3], v: &[BigInt; 3]) -> [BigInt; 3] {
    let c = |i: usize, j: usize| &(&u[i] * &v[j]) - &(&u[j] * &v[i]);
    [c(1, 2), c(2, 0), c(0, 1)]
}

/// (b-a) x (c-a), or 4 (b-a) x (O-a) with the sum `og` = 4 O.
fn grid_normal(a: [i64; 3], b: [i64; 3], c: Option<[i64; 3]>, og: [i64; 3]) -> [i128; 3] {
    let mut u = [0i128; 3];
    let mut v = [0i128; 3];
    for k in 0..3 {
        u[k] = b[k] as i128 - a[k] as i128;
        v[k] = match c {
            Some(c) => c[k] as i128 - a[k] as i128,
            None => og[k] as i128 - 4 * a[k] as i128,
        };
    }
    [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}

pub struct Plane {
    n: [f64; 3],
    d: f64,
    /// A bound for the error of n.x - d.
    e: f64,
    pts: [u32; 3],
    big: Option<Box<Hom>>,
}

impl Plane {
    fn float(p: &[f64; 3], q: &[f64; 3], r: &[f64; 3]) -> Plane {
        let u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        let v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        let m = |w: &[f64; 3]| w[0].abs().max(w[1].abs()).max(w[2].abs());
        let e = 128.0 * ETA * (m(&u) + m(&v)) + 512.0 * ETA * ETA;
        Plane { n, d: n[0] * p[0] + n[1] * p[1] + n[2] * p[2], e, pts: [0; 3], big: None }
    }

    /// The approximate value at an approximate point: only to choose, never to decide.
    pub fn rough(&self, x: &[f64; 3]) -> f64 {
        self.n[0] * x[0] + self.n[1] * x[1] + self.n[2] * x[2] - self.d
    }
}

/// Drop points that the filter proves to be in the interior of the hull of a few of the others (after Akl and
/// Toussaint): they are neither vertices nor on the boundary.
fn discard(src: &Coords, dim: usize, f: &[[f64; 3]], key: &mut Vec<([f64; 3], u32)>, stop: &mut Stop) -> Result<(), HullError> {
    if f.len() < 200 {
        return Ok(());
    }
    // extreme points in the directions {-1, 0, 1}^dim
    let mut few: Vec<u32> = Vec::new();
    for code in 1..3usize.pow(dim as u32) {
        let d = [code % 3, code / 3 % 3, code / 9 % 3].map(|x| [0.0, 1.0, -1.0][x]);
        let (mut best, mut at) = (f64::NEG_INFINITY, 0);
        for (c, part) in f.chunks(STEPS).enumerate() {
            stop.steps(part.len())?;
            for (i, p) in part.iter().enumerate() {
                let x = d[0] * p[0] + d[1] * p[1] + d[2] * p[2];
                if x > best {
                    (best, at) = (x, (c * STEPS + i) as u32);
                }
            }
        }
        few.push(at);
    }
    few.sort_unstable();
    few.dedup();
    let pick = || few.iter().flat_map(|&i| i as usize * dim..(i as usize + 1) * dim);
    let bare = Options { seed: 1, measures: false, lattice: false, boundary: false };
    // (no more than 26 points, so this does not come back here; it counts its own steps, hence the asks)
    stop.now()?;
    let h = match src {
        Coords::I64(v) => hull(Coords::I64(&pick().map(|i| v[i]).collect::<Vec<_>>()), dim, &bare, stop.f),
        Coords::F64(v) => hull(Coords::F64(&pick().map(|i| v[i]).collect::<Vec<_>>()), dim, &bare, stop.f),
        Coords::Rat(v) => hull(Coords::Rat(&pick().map(|i| v[i].clone()).collect::<Vec<_>>()), dim, &bare, stop.f),
    }?;
    stop.now()?;
    if h.rank != dim as i32 {
        return Ok(());
    }
    let at = |v: u32| f[few[h.vertices[v as usize]] as usize];
    let planes: Vec<Plane> = h
        .facets
        .iter()
        .map(|g| {
            let (a, b) = (at(g.cycle[0]), at(g.cycle[1]));
            // in the plane: the third point above b, so that the outer side is positive
            let c = if dim == 3 { at(g.cycle[2]) } else { [b[0], b[1], 1.0] };
            Plane::float(&a, &b, &c)
        })
        .collect();
    let mut kept = 0;
    for i in 0..key.len() {
        stop.step()?;
        if planes.iter().any(|pl| pl.rough(&key[i].0) >= -pl.e) {
            key[kept] = key[i];
            kept += 1;
        }
    }
    key.truncate(kept);
    Ok(())
}

type AxisOut = Result<(Axis, u32), HullError>;
type Grid = Option<Vec<[i64; 3]>>;

/// The number of bits of x.
fn bits128(x: u128) -> u32 {
    128 - x.leading_zeros()
}

/// The bit count of the largest difference on an axis, if the grid can hold it.  It is compared before it is made
/// shorter: a count of 2^32 + 1 is not 1.
fn grid_bits(bits: u64) -> Option<u32> {
    if bits > 60 {
        None
    } else {
        Some(bits as u32)
    }
}

fn axis_i64(v: &[i64], dim: usize, k: usize, f: &mut [[f64; 3]], grid: &mut Grid, stop: &mut Stop) -> AxisOut {
    let (mut lo, mut hi) = (i64::MAX, i64::MIN);
    for p in v.chunks_exact(dim) {
        stop.step()?;
        lo = lo.min(p[k]);
        hi = hi.max(p[k]);
    }
    let bits = bits128((hi as i128 - lo as i128) as u128);
    let s = pow2(-(bits as i32));
    if bits > 60 {
        *grid = None;
    }
    for (i, p) in v.chunks_exact(dim).enumerate() {
        stop.step()?;
        let d = p[k].wrapping_sub(lo) as u64; // the true difference: it is in [0, 2^64)
        f[i][k] = d as f64 * s;
        if let Some(g) = grid {
            g[i][k] = d as i64;
        }
    }
    Ok((Axis { scale: q_int(int(1)), shift: q_int(int(lo)) }, bits))
}

fn axis_f64(v: &[f64], dim: usize, k: usize, f: &mut [[f64; 3]], grid: &mut Grid, stop: &mut Stop) -> AxisOut {
    let (mut lo, mut hi, mut e0) = (f64::INFINITY, f64::NEG_INFINITY, i32::MAX);
    for p in v.chunks_exact(dim) {
        stop.step()?;
        let x = p[k];
        lo = lo.min(x);
        hi = hi.max(x);
        if x != 0.0 {
            e0 = e0.min(odd_part(x).1);
        }
    }
    if e0 == i32::MAX {
        e0 = 0;
    }
    // the filter's coordinate: (x - lo) 2^-m, from quarters if the difference overflows
    let q = if (hi - lo).is_finite() { 1.0 } else { 0.25 };
    let ext = hi * q - lo * q;
    let m = if ext > 0.0 { exponent(ext) } else { 0 };
    // integers X = x 2^-e0
    let mut bits = 0;
    if grid.is_some() {
        if exponent(lo.abs().max(hi.abs()).max(f64::MIN_POSITIVE)) as i64 - e0 as i64 > 59 {
            *grid = None;
        } else {
            let d = ldexp(hi, -e0) as i64 as i128 - ldexp(lo, -e0) as i64 as i128;
            bits = bits128(d as u128);
        }
    }
    for (i, p) in v.chunks_exact(dim).enumerate() {
        stop.step()?;
        f[i][k] = ldexp(p[k] * q - lo * q, -m);
        if let Some(g) = grid {
            g[i][k] = ldexp(p[k], -e0) as i64;
        }
    }
    let scale = if e0 >= 0 { q_int(int(1) << e0 as u64) } else { BigRational::new(int(1), int(1) << (-e0) as u64) };
    Ok((Axis { scale, shift: q_int(int(0)) }, bits))
}

fn axis_rat(v: &[BigRational], dim: usize, k: usize, f: &mut [[f64; 3]], grid: &mut Grid, stop: &mut Stop) -> AxisOut {
    let mut lo = &v[k];
    let mut hi = lo;
    for p in v.chunks_exact(dim) {
        stop.step()?;
        if cmp_q(&p[k], lo) == Ordering::Less {
            lo = &p[k];
        }
        if cmp_q(&p[k], hi) == Ordering::Greater {
            hi = &p[k];
        }
    }
    let one = q_int(int(1));
    let mut bits = 0;
    let mut lcm = int(1);
    if grid.is_some() {
        for p in v.chunks_exact(dim) {
            stop.step()?;
            let d = p[k].denom();
            if d.bits() > 60 {
                *grid = None;
                break;
            }
            lcm = &lcm * &(d / &gcd(&lcm, d));
            if lcm.bits() > 60 {
                *grid = None;
                break;
            }
        }
    }
    let at = |x: &BigRational| x.numer() * &(&lcm / x.denom());
    if grid.is_some() {
        match grid_bits((&at(hi) - &at(lo)).bits()) {
            Some(b) => bits = b,
            None => *grid = None,
        }
    }
    if let Some(g) = grid {
        let base = at(lo);
        let s = pow2(-(bits as i32));
        for (i, p) in v.chunks_exact(dim).enumerate() {
            stop.step()?;
            let d = u64::try_from(&(&at(&p[k]) - &base)).map_err(|_| HullError::Internal("grid"))?;
            f[i][k] = d as f64 * s;
            g[i][k] = d as i64;
        }
        let shift = BigRational::new(base, lcm.clone());
        return Ok((Axis { scale: BigRational::new(int(1), lcm), shift }, bits));
    }
    // x - lo = num/den, scaled by a power of two into [0, 2^62)
    let diff = |x: &BigRational| (&(x.numer() * lo.denom()) - &(lo.numer() * x.denom()), x.denom() * lo.denom());
    let (en, ed) = diff(hi);
    if !is_zero(&en) {
        let sh = 61 - (en.bits() as i64 - ed.bits() as i64);
        for (i, p) in v.chunks_exact(dim).enumerate() {
            stop.step()?;
            let (a, b) = diff(&p[k]);
            let t = if sh >= 0 { &(a << sh as u64) / &b } else { &a / &(b << (-sh) as u64) };
            let t = u64::try_from(&t).map_err(|_| HullError::Internal("approximation"))?;
            f[i][k] = t as f64 / (1u64 << 62) as f64;
        }
    }
    Ok((Axis { scale: one, shift: q_int(int(0)) }, bits))
}

impl Coords<'_> {
    fn cmp(&self, i: usize, j: usize) -> Ordering {
        match self {
            Coords::I64(v) => v[i].cmp(&v[j]),
            Coords::F64(v) => v[i].partial_cmp(&v[j]).unwrap_or(Ordering::Equal),
            Coords::Rat(v) => cmp_q(&v[i], &v[j]),
        }
    }

    fn get(&self, i: usize) -> BigRational {
        match self {
            Coords::I64(v) => q_int(int(v[i])),
            Coords::F64(v) => {
                let x = v[i];
                if x == 0.0 {
                    return q_int(int(0));
                }
                let (m, e) = odd_part(x);
                let m = if x < 0.0 { -BigInt::from(m) } else { BigInt::from(m) };
                if e >= 0 {
                    q_int(m << e as u64)
                } else {
                    // (m is odd)
                    BigRational::new_raw(m, int(1) << (-e) as u64)
                }
            }
            Coords::Rat(v) => {
                let g = gcd(&abs(v[i].numer()), v[i].denom());
                BigRational::new_raw(v[i].numer() / &g, v[i].denom() / &g)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exponents_of_doubles() {
        assert_eq!(exponents(&[0.0, -0.0]), None);
        assert_eq!(exponents(&[-3.0, 0.0]), Some((0, 2)));
        assert_eq!(exponents(&[8.0, 0.75]), Some((-2, 4)));
        assert_eq!(exponents(&[f64::MAX, 5e-324]), Some((-1074, 1024)));
    }

    /// The numbers themselves would take 512 MB each, so only their bit counts are tested here.
    #[test]
    fn long_bit_counts_leave_the_grid() {
        assert_eq!([0, 1, 60].map(grid_bits), [Some(0), Some(1), Some(60)]);
        assert_eq!([61, 1 << 32, (1 << 32) + 1, (1 << 32) + 60, u64::MAX].map(grid_bits), [None; 5]);
    }

    /// Planes through O, by hand: O = (2, 2, 2) for the corners of 8 times the unit simplex, and the plane through
    /// (0, 0, 8), (8, 0, 0) and O is x + 2 y + z = 8.  In all arithmetics; O matters only for the exact sign of points close to such a plane.
    #[test]
    fn planes_through_the_center() {
        let p = [0, 0, 0, 0, 0, 8, 0, 3, 1, 0, 4, 0, 0, 4, 1, 0, 8, 0, 1, 3, 1, 8, 0, 0i64];
        let sides = |src: Coords| {
            let mut never = || false;
            let mut fr = Frame::new(src, 3, &mut Stop::new(&mut never)).unwrap();
            assert_eq!(fr.rep, [0, 1, 2, 3, 4, 5, 6, 7]);
            fr.set_center([0, 1, 5, 7]);
            let mut pl = fr.plane(1, 7, O);
            let mut exact = fr.plane(1, 7, O);
            // (8, 0, -8) x (2, 2, -6) = 16 (1, 2, 1)
            for (q, s) in [(0, -1), (2, -1), (3, 0), (4, 1), (5, 1), (6, 0), (7, 0)] {
                assert_eq!((fr.side(&mut pl, q), fr.side_exact(&mut exact, q)), (s, s), "point {q}");
            }
            fr.grid.is_some()
        };
        for (f, grid) in [(1, true), (1 << 40, true), ((1 << 59) + 1, false)] {
            assert_eq!(sides(Coords::I64(&p.map(|x| x * f))), grid);
        }
        // (in lowest terms the denominators differ from point to point)
        let q: Vec<BigRational> = p.iter().map(|&x| BigRational::new(int(x), int(10).pow(30))).collect();
        assert!(!sides(Coords::Rat(&q)));
    }
}
