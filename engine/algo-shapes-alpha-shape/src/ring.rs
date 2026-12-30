//! Number types on which one formula can be evaluated, and the formulas.
use sagebrush_bigint::{from_limbs, BigInt, Sign};
use std::cmp::Ordering;

/// Ring operations; every formula below is written once over this trait.
pub trait Ring: Clone {
    fn add(&self, o: &Self) -> Self;
    fn sub(&self, o: &Self) -> Self;
    fn mul(&self, o: &Self) -> Self;
}

/// An f64 value with the same formula evaluated on absolute values (SPEC 4.5).
#[derive(Clone, Copy, Debug)]
pub struct Mag {
    pub v: f64,
    pub p: f64,
}

/// 2^-47 = 64 units: more than ((1+u)^40 - 1) / (1-u)^40.
pub const REL: f64 = 1.0 / (1u64 << 47) as f64;

impl Ring for Mag {
    #[inline(always)]
    fn add(&self, o: &Self) -> Self {
        Mag { v: self.v + o.v, p: self.p + o.p }
    }
    #[inline(always)]
    fn sub(&self, o: &Self) -> Self {
        Mag { v: self.v - o.v, p: self.p + o.p }
    }
    #[inline(always)]
    fn mul(&self, o: &Self) -> Self {
        Mag { v: self.v * o.v, p: self.p * o.p }
    }
}

/// Used only when a bound shows that nothing overflows; wrapping, so that no input can panic.
impl Ring for i128 {
    #[inline(always)]
    fn add(&self, o: &Self) -> Self {
        self.wrapping_add(*o)
    }
    #[inline(always)]
    fn sub(&self, o: &Self) -> Self {
        self.wrapping_sub(*o)
    }
    #[inline(always)]
    fn mul(&self, o: &Self) -> Self {
        self.wrapping_mul(*o)
    }
}

impl Ring for BigInt {
    fn add(&self, o: &Self) -> Self {
        self + o
    }
    fn sub(&self, o: &Self) -> Self {
        self - o
    }
    fn mul(&self, o: &Self) -> Self {
        self * o
    }
}

/// Two's complement integers modulo 2^(64 N).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Wide<const N: usize>(pub [u64; N]);

impl<const N: usize> Wide<N> {
    pub const ZERO: Self = Wide([0; N]);
    #[inline]
    pub fn from_i128(x: i128) -> Self {
        let fill = if x < 0 { u64::MAX } else { 0 };
        let mut w = [fill; N];
        w[0] = x as u64;
        w[1] = (x >> 64) as u64;
        Wide(w)
    }
    #[inline]
    pub fn is_neg(&self) -> bool {
        self.0[N - 1] >> 63 == 1
    }
    #[inline]
    pub fn is_zero(&self) -> bool {
        self.0.iter().all(|&x| x == 0)
    }
    /// Bits of the absolute value.
    pub fn bits(&self) -> u32 {
        let a = if self.is_neg() { Wide::ZERO.sub(self) } else { *self };
        a.0.iter().rposition(|&x| x != 0).map_or(0, |i| 64 * i as u32 + 64 - a.0[i].leading_zeros())
    }
    /// Times 2^s; None if the result (of a value >= 0) would not fit.
    pub fn shl(&self, s: u32) -> Option<Self> {
        if self.bits() + s > 64 * N as u32 - 2 {
            return None;
        }
        let (w, b) = ((s / 64) as usize, s % 64);
        let mut r = [0u64; N];
        for i in w..N {
            r[i] = self.0[i - w] << b;
            if b > 0 && i > w {
                r[i] |= self.0[i - w - 1] >> (64 - b);
            }
        }
        Some(Wide(r))
    }
    pub fn to_big(self) -> BigInt {
        if self.is_neg() {
            from_limbs(true, &Wide::ZERO.sub(&self).0)
        } else {
            from_limbs(false, &self.0)
        }
    }
}

impl<const N: usize> Ring for Wide<N> {
    #[inline]
    fn add(&self, o: &Self) -> Self {
        let mut r = [0u64; N];
        let mut c = false;
        for i in 0..N {
            let (a, c1) = self.0[i].overflowing_add(o.0[i]);
            let (b, c2) = a.overflowing_add(c as u64);
            r[i] = b;
            c = c1 | c2;
        }
        Wide(r)
    }
    #[inline]
    fn sub(&self, o: &Self) -> Self {
        let mut r = [0u64; N];
        let mut c = false;
        for i in 0..N {
            let (a, c1) = self.0[i].overflowing_sub(o.0[i]);
            let (b, c2) = a.overflowing_sub(c as u64);
            r[i] = b;
            c = c1 | c2;
        }
        Wide(r)
    }
    #[inline]
    fn mul(&self, o: &Self) -> Self {
        let mut r = [0u64; N];
        for i in 0..N {
            let mut c = 0u128;
            for j in 0..N - i {
                // at most (2^64-1)^2 + 2 (2^64-1) = 2^128 - 1
                let t = self.0[i] as u128 * o.0[j] as u128 + r[i + j] as u128 + c;
                r[i + j] = t as u64;
                c = t >> 64;
            }
        }
        Wide(r)
    }
}

/// Integers with a sign, for the exact stages.
pub trait Exact: Ring {
    fn sign(&self) -> Ordering;
    fn big(self) -> BigInt;
}
impl Exact for i128 {
    fn sign(&self) -> Ordering {
        self.cmp(&0)
    }
    fn big(self) -> BigInt {
        BigInt::from(self)
    }
}
impl<const N: usize> Exact for Wide<N> {
    fn sign(&self) -> Ordering {
        if self.is_neg() {
            Ordering::Less
        } else if self.is_zero() {
            Ordering::Equal
        } else {
            Ordering::Greater
        }
    }
    fn big(self) -> BigInt {
        self.to_big()
    }
}
impl Exact for BigInt {
    fn sign(&self) -> Ordering {
        match BigInt::sign(self) {
            Sign::Minus => Ordering::Less,
            Sign::NoSign => Ordering::Equal,
            Sign::Plus => Ordering::Greater,
        }
    }
    fn big(self) -> BigInt {
        self
    }
}

pub type V3<R> = [R; 3];

/// A formula in differences of points. `PAIRS[i] = (a, b)` says that row i is point a minus point b.
pub trait Formula {
    const PAIRS: &'static [(usize, usize)];
    /// The largest total degree of an output.
    const DEG: u32;
    /// All values, also intermediate ones, are at most 2^LOGC * (largest difference)^DEG.
    const LOGC: u32;
}
/// A formula whose sign is wanted.
pub trait SignFormula: Formula {
    fn eval<R: Ring>(r: &[V3<R>]) -> R;
}

#[inline(always)]
fn cross2<R: Ring>(a: &V3<R>, b: &V3<R>) -> R {
    a[0].mul(&b[1]).sub(&a[1].mul(&b[0]))
}
#[inline(always)]
pub fn cross<R: Ring>(a: &V3<R>, b: &V3<R>) -> V3<R> {
    [
        a[1].mul(&b[2]).sub(&a[2].mul(&b[1])),
        a[2].mul(&b[0]).sub(&a[0].mul(&b[2])),
        a[0].mul(&b[1]).sub(&a[1].mul(&b[0])),
    ]
}
#[inline(always)]
pub fn dot<R: Ring>(a: &V3<R>, b: &V3<R>) -> R {
    a[0].mul(&b[0]).add(&a[1].mul(&b[1])).add(&a[2].mul(&b[2]))
}
#[inline(always)]
fn norm2d<R: Ring>(a: &V3<R>) -> R {
    a[0].mul(&a[0]).add(&a[1].mul(&a[1]))
}
#[inline(always)]
fn scale<R: Ring>(s: &R, a: &V3<R>) -> V3<R> {
    [s.mul(&a[0]), s.mul(&a[1]), s.mul(&a[2])]
}
#[inline(always)]
fn add3<R: Ring>(a: &V3<R>, b: &V3<R>) -> V3<R> {
    [a[0].add(&b[0]), a[1].add(&b[1]), a[2].add(&b[2])]
}
/// det(b-a, c-a): positive if a, b, c turn left.
pub struct Orient2;
impl Formula for Orient2 {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0)];
    const DEG: u32 = 2;
    const LOGC: u32 = 1;
}
impl SignFormula for Orient2 {
    #[inline(always)]
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        cross2(&r[0], &r[1])
    }
}

/// One coordinate of (b-a) x (c-a).
pub struct Minor<const I: usize, const J: usize>;
impl<const I: usize, const J: usize> Formula for Minor<I, J> {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0)];
    const DEG: u32 = 2;
    const LOGC: u32 = 1;
}
impl<const I: usize, const J: usize> SignFormula for Minor<I, J> {
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        r[0][I].mul(&r[1][J]).sub(&r[0][J].mul(&r[1][I]))
    }
}

/// det(b-a, c-a, d-a).
pub struct Orient3;
impl Formula for Orient3 {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0), (3, 0)];
    const DEG: u32 = 3;
    const LOGC: u32 = 3;
}
impl SignFormula for Orient3 {
    #[inline(always)]
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        dot(&r[0], &cross(&r[1], &r[2]))
    }
}

/// Positive iff point 3 is inside the circle of the positively oriented points 0, 1, 2.
pub struct InCircle;
impl Formula for InCircle {
    const PAIRS: &'static [(usize, usize)] = &[(0, 3), (1, 3), (2, 3)];
    const DEG: u32 = 4;
    const LOGC: u32 = 4;
}
impl SignFormula for InCircle {
    #[inline(always)]
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        let a = norm2d(&r[0]).mul(&cross2(&r[1], &r[2]));
        let b = norm2d(&r[1]).mul(&cross2(&r[0], &r[2]));
        let c = norm2d(&r[2]).mul(&cross2(&r[0], &r[1]));
        a.sub(&b).add(&c)
    }
}

/// Positive iff point 4 is inside the sphere of the positively oriented points 0..3.
pub struct InSphere;
impl Formula for InSphere {
    const PAIRS: &'static [(usize, usize)] = &[(0, 4), (1, 4), (2, 4), (3, 4)];
    const DEG: u32 = 5;
    const LOGC: u32 = 7;
}
impl SignFormula for InSphere {
    #[inline(always)]
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        // sum (-1)^i |r_i|^2 det(the other three), grouped by the two cross products
        let c01 = cross(&r[0], &r[1]);
        let c23 = cross(&r[2], &r[3]);
        let d123 = dot(&r[1], &c23);
        let d023 = dot(&r[0], &c23);
        let d013 = dot(&r[3], &c01);
        let d012 = dot(&r[2], &c01);
        let a = dot(&r[0], &r[0]).mul(&d123).sub(&dot(&r[1], &r[1]).mul(&d023));
        let b = dot(&r[2], &r[2]).mul(&d013).sub(&dot(&r[3], &r[3]).mul(&d012));
        a.add(&b)
    }
}

/// Positive iff point 2 is in the open ball with diameter 0, 1.
pub struct AttachEdge;
impl Formula for AttachEdge {
    const PAIRS: &'static [(usize, usize)] = &[(0, 2), (2, 1)];
    const DEG: u32 = 2;
    const LOGC: u32 = 2;
}
impl SignFormula for AttachEdge {
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        dot(&r[0], &r[1])
    }
}

/// Positive iff point 3 is in the open ball whose great circle is the circumcircle of 0, 1, 2:
/// p.(|u|^2 (v x n) + |v|^2 (n x u)) - |p|^2 |n|^2 with n = u x v.
pub struct AttachTriangle;
impl Formula for AttachTriangle {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0), (3, 0)];
    const DEG: u32 = 6;
    const LOGC: u32 = 7;
}
impl SignFormula for AttachTriangle {
    fn eval<R: Ring>(r: &[V3<R>]) -> R {
        let (u, v, p) = (&r[0], &r[1], &r[2]);
        let n = cross(u, v);
        let c = add3(&scale(&dot(u, u), &cross(v, &n)), &scale(&dot(v, v), &cross(&n, u)));
        dot(p, &c).sub(&dot(p, p).mul(&dot(&n, &n)))
    }
}

/// Squared half length.
pub struct RadiusEdge;
impl Formula for RadiusEdge {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0)];
    const DEG: u32 = 2;
    const LOGC: u32 = 2;
}
impl RadiusFormula for RadiusEdge {
    fn num<R: Ring>(r: &[V3<R>]) -> R {
        dot(&r[0], &r[0])
    }
    fn quarter_den<R: Ring>(_: &[V3<R>]) -> Option<R> {
        None
    }
}

/// |u|^2 |v|^2 |u-v|^2 / (4 |u x v|^2).
pub struct RadiusTriangle;
impl Formula for RadiusTriangle {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0), (2, 1)];
    const DEG: u32 = 6;
    const LOGC: u32 = 6;
}
impl RadiusFormula for RadiusTriangle {
    #[inline(always)]
    fn num<R: Ring>(r: &[V3<R>]) -> R {
        dot(&r[0], &r[0]).mul(&dot(&r[1], &r[1])).mul(&dot(&r[2], &r[2]))
    }
    #[inline(always)]
    fn quarter_den<R: Ring>(r: &[V3<R>]) -> Option<R> {
        let n = cross(&r[0], &r[1]);
        Some(dot(&n, &n))
    }
}

/// The squared area of a triangle, |u x v|^2 / 4.
pub struct AreaTriangle;
impl Formula for AreaTriangle {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0)];
    const DEG: u32 = 4;
    const LOGC: u32 = 4;
}
impl RadiusFormula for AreaTriangle {
    const DIFF: i64 = 4;
    fn num<R: Ring>(r: &[V3<R>]) -> R {
        let n = cross(&r[0], &r[1]);
        dot(&n, &n)
    }
    fn quarter_den<R: Ring>(_: &[V3<R>]) -> Option<R> {
        None
    }
}

/// | |u|^2 (v x w) + |v|^2 (w x u) + |w|^2 (u x v) |^2 / (4 det(u,v,w)^2).
pub struct RadiusTetrahedron;
impl Formula for RadiusTetrahedron {
    const PAIRS: &'static [(usize, usize)] = &[(1, 0), (2, 0), (3, 0)];
    const DEG: u32 = 8;
    const LOGC: u32 = 10;
}
impl RadiusFormula for RadiusTetrahedron {
    #[inline(always)]
    fn num<R: Ring>(r: &[V3<R>]) -> R {
        let (u, v, w) = (&r[0], &r[1], &r[2]);
        let a = scale(&dot(u, u), &cross(v, w));
        let b = scale(&dot(v, v), &cross(w, u));
        let c = scale(&dot(w, w), &cross(u, v));
        let s = add3(&add3(&a, &b), &c);
        dot(&s, &s)
    }
    #[inline(always)]
    fn quarter_den<R: Ring>(r: &[V3<R>]) -> Option<R> {
        let d = dot(&r[0], &cross(&r[1], &r[2]));
        Some(d.mul(&d))
    }
}

/// A squared circumradius num / (4 quarter_den); no denominator means 1.
pub trait RadiusFormula: Formula {
    /// Degree of the quotient.
    const DIFF: i64 = 2;
    fn num<R: Ring>(r: &[V3<R>]) -> R;
    fn quarter_den<R: Ring>(r: &[V3<R>]) -> Option<R>;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Largest number of roundings on a path from a coordinate difference to the value.
    #[derive(Clone, Copy)]
    struct Depth(u32);
    impl Ring for Depth {
        fn add(&self, o: &Self) -> Self {
            Depth(self.0.max(o.0) + 1)
        }
        fn sub(&self, o: &Self) -> Self {
            self.add(o)
        }
        fn mul(&self, o: &Self) -> Self {
            Depth(self.0 + o.0 + 1)
        }
    }
    /// (sum of the absolute coefficients, degree)
    #[derive(Clone, Copy)]
    struct Size(u64, u32);
    impl Ring for Size {
        fn add(&self, o: &Self) -> Self {
            assert_eq!(self.1, o.1, "not homogeneous");
            Size(self.0 + o.0, self.1)
        }
        fn sub(&self, o: &Self) -> Self {
            self.add(o)
        }
        fn mul(&self, o: &Self) -> Self {
            Size(self.0 * o.0, self.1 + o.1)
        }
    }
    fn sign<F: SignFormula>() {
        assert!(F::eval(&[[Depth(1); 3]; 4]).0 <= 40);
        let s = F::eval(&[[Size(1, 1); 3]; 4]);
        assert!(s.1 == F::DEG && s.0 <= 1 << F::LOGC);
    }
    fn radius<F: RadiusFormula>() {
        assert!(F::num(&[[Depth(1); 3]; 4]).0 <= 40);
        let n = F::num(&[[Size(1, 1); 3]; 4]);
        assert!(n.1 == F::DEG && n.0 <= 1 << F::LOGC);
        if let Some(d) = F::quarter_den(&[[Depth(1); 3]; 4]) {
            assert!(d.0 <= 40);
        }
        // four times the quarter denominator must fit as well (radius_up_fast)
        let d = F::quarter_den(&[[Size(1, 1); 3]; 4]).unwrap_or(Size(1, 0));
        assert!(4 * d.0 <= 1 << F::LOGC.max(2) && (F::DEG - d.1) as i64 == F::DIFF);
    }
    #[test]
    fn constants_of_the_formulas() {
        sign::<Orient2>();
        sign::<Orient3>();
        sign::<Minor<0, 1>>();
        sign::<InCircle>();
        sign::<InSphere>();
        sign::<AttachEdge>();
        sign::<AttachTriangle>();
        radius::<RadiusEdge>();
        radius::<RadiusTriangle>();
        radius::<RadiusTetrahedron>();
        radius::<AreaTriangle>();
        // (1+u)^40 - 1 < 64 u (1-u)^40, with room
        let u = 2f64.powi(-53);
        assert!(40.0 * u * 1.001 < REL * (1.0 - 41.0 * u) && REL == 64.0 * u);
    }

    #[test]
    fn wide_numbers_agree_with_big_ones() {
        let mut z = 7u64;
        let mut next = || {
            // Marsaglia, Xorshift RNGs (2003), section 3: the 64-bit triple 13, 7, 17
            z ^= z << 13;
            z ^= z >> 7;
            z ^= z << 17;
            z
        };
        for i in 0..20000 {
            let mut r = || {
                let s = next() % 127;
                let x = (((next() as u128) << 64 | next() as u128) >> 1 >> s) as i128;
                if next() & 1 == 0 { x } else { -x }
            };
            let (a, b, c) = (r(), r(), r());
            let w = [a, b, c].map(Wide::<8>::from_i128);
            let g = [a, b, c].map(BigInt::from);
            let x = Ring::sub(&w[0].mul(&w[1]).mul(&w[2]), &w[0].add(&w[1]));
            let y = Ring::sub(&g[0].mul(&g[1]).mul(&g[2]), &g[0].add(&g[1]));
            assert_eq!(x.to_big(), y);
            assert_eq!(Exact::sign(&x), Exact::sign(&y));
            assert_eq!(x.bits() as u64, y.bits());
            let s = i % 131;
            let p = w[0].mul(&w[0]);
            assert_eq!(p.shl(s).map(|v| v.to_big()), Some(g[0].mul(&g[0]) << s as usize));
            assert!(p.is_zero() || p.shl(511).is_none());
            let t = w.map(|v| Wide::<6>([v.0[0], v.0[1], v.0[2], v.0[3], v.0[4], v.0[5]]));
            assert_eq!(t[0].mul(&t[1]).mul(&t[2]).to_big(), g[0].mul(&g[1]).mul(&g[2]));
        }
    }
}
