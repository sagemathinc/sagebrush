//! Complex numbers with double-double parts ([`C`]), the same with one separate exponent ([`Cx`]) or one for each part ([`Xy`]).
use crate::elem::*;
use crate::tables::{LN2, PI_2, TWO_PI_INV};

#[derive(Clone, Copy, Debug)]
pub struct C {
    pub re: D,
    pub im: D,
}
pub const fn c(re: D, im: D) -> C {
    C { re, im }
}
impl std::ops::Add for C {
    type Output = C;
    #[inline]
    fn add(self, o: C) -> C {
        c(self.re + o.re, self.im + o.im)
    }
}
impl std::ops::Sub for C {
    type Output = C;
    #[inline]
    fn sub(self, o: C) -> C {
        c(self.re - o.re, self.im - o.im)
    }
}
impl std::ops::Mul for C {
    type Output = C;
    #[inline]
    fn mul(self, o: C) -> C {
        c(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl std::ops::Neg for C {
    type Output = C;
    #[inline]
    fn neg(self) -> C {
        c(-self.re, -self.im)
    }
}
impl C {
    pub const ZERO: C = c(D::ZERO, D::ZERO);
    pub const ONE: C = c(D::ONE, D::ZERO);
    pub fn sqr(self) -> C {
        c((self.re - self.im) * (self.re + self.im), (self.re * self.im).scale(2.0))
    }
    /// Times a real number
    #[inline]
    pub fn by(self, o: D) -> C {
        c(self.re * o, self.im * o)
    }
    #[inline]
    pub fn byf(self, o: f64) -> C {
        c(self.re.mulf(o), self.im.mulf(o))
    }
    /// Times a power of two
    #[inline]
    pub fn scale(self, p: f64) -> C {
        c(self.re.scale(p), self.im.scale(p))
    }
    #[inline]
    pub fn plus(self, o: f64) -> C {
        c(self.re.addf(o), self.im)
    }
    pub fn norm(self) -> D {
        self.re.sqr() + self.im.sqr()
    }
    /// 1/self, for a modulus in [2^-400, 2^400]
    pub fn recip(self) -> C {
        let n = self.norm().recip();
        c(self.re * n, -(self.im * n))
    }
    pub fn times_i(self) -> C {
        c(-self.im, self.re)
    }
    pub fn conj(self) -> C {
        c(self.re, -self.im)
    }
    /// max(|re|, |im|)
    #[inline]
    pub fn top(self) -> f64 {
        self.re.0.abs().max(self.im.0.abs())
    }
    pub fn lead(self) -> F {
        F(self.re.0, self.im.0)
    }
    /// The square root with real part >= 0; of a negative number the one with the imaginary part >= 0, or <= 0 if `low`.
    /// (r + |a|)/2 has no cancellation, and b/(2 s) gives the other part
    pub fn sqrt(self, low: bool) -> C {
        if self.top() == 0.0 {
            return C::ZERO;
        }
        let s = (self.norm().sqrt() + self.re.abs()).scale(0.5).sqrt();
        let t = self.im.div(s).scale(0.5);
        if self.re.0 >= 0.0 {
            c(s, t)
        } else if self.im.0 < 0.0 || self.im.0 == 0.0 && low {
            c(-t, -s)
        } else {
            c(t, s)
        }
    }
    /// The principal cube root, |self| in [2^-10, 2^10]: Newton's method from a double
    pub fn cbrt(self) -> C {
        let l = self.ln();
        let r = expd(l.re.divf(3.0));
        let (s, co) = sincos_small(l.im.divf(3.0) - if l.im.0 > 2.3 { d(PI_2).scale(0.5) } else if l.im.0 < -2.3 { -d(PI_2).scale(0.5) } else { D::ZERO });
        // (a turn by pi/4 taken off above, as the table of sincos_small ends at 0.8)
        let w = if l.im.0.abs() > 2.3 {
            let h = d(crate::tables::SQRT_1_2);
            if l.im.0 > 0.0 { c((co - s) * h, (co + s) * h) } else { c((co + s) * h, (s - co) * h) }
        } else {
            c(co, s)
        };
        let y = w.by(r);
        // y - (y^3 - x)/(3 y^2) squares the relative error 2^-74
        let y2 = y * y;
        let e = (y2 * y - self) * y2.byf(3.0).recip();
        y - e
    }
    /// The principal logarithm; the errors are absolute ones
    pub fn ln(self) -> C {
        c(ln(self.norm()).scale(0.5), arg(self.im, self.re))
    }
}
/// The angle of (x, y) in (-pi, pi], for numbers whose quotient the smaller by the larger can be formed
pub fn arg(y: D, x: D) -> D {
    let (a, b) = (y.abs(), x.abs());
    if a.0 == 0.0 && x.0 >= 0.0 {
        return D::ZERO;
    }
    let t = if a.0 <= b.0 { atan(a.div(b)) } else { d(PI_2) - atan(b.div(a)) };
    let t = if x.0 < 0.0 { d(crate::tables::PI) - t } else { t };
    if y.0 < 0.0 { -t } else { t }
}
/// i^v = (cos, sin)(v pi/2), |v| < 2^51: exact for an integer v
pub fn turn(v: D) -> C {
    let (q, f) = split_quarters(v);
    let (s, co) = sincos_quarter(q, f);
    c(co, s)
}
/// Radians to quarter turns
pub fn quarters(v: D) -> D {
    v * d(TWO_PI_INV)
}

/// A complex number in doubles
#[derive(Clone, Copy, Debug)]
pub struct F(pub f64, pub f64);
impl F {
    #[inline]
    pub fn mul(self, o: F) -> F {
        F(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
    #[inline]
    pub fn add(self, o: F) -> F {
        F(self.0 + o.0, self.1 + o.1)
    }
    #[inline]
    pub fn by(self, r: f64) -> F {
        F(self.0 * r, self.1 * r)
    }
    #[inline]
    pub fn top(self) -> f64 {
        self.0.abs().max(self.1.abs())
    }
    pub fn recip(self) -> F {
        let n = self.0 * self.0 + self.1 * self.1;
        F(self.0 / n, -self.1 / n)
    }
    pub fn dd(self) -> C {
        c(D(self.0, 0.0), D(self.1, 0.0))
    }
}

/// m 2^e; the larger part of m is in [1, 2), or m = 0
#[derive(Clone, Copy, Debug)]
pub struct Cx {
    pub m: C,
    pub e: i64,
}
impl Cx {
    pub const ZERO: Cx = Cx { m: C::ZERO, e: 0 };
    pub fn new(m: C, e: i64) -> Cx {
        let t = m.top();
        if t == 0.0 {
            return Cx::ZERO;
        }
        let k = frexp1(t).1;
        Cx { m: m.scale(pow2(-k / 2)).scale(pow2(-(k - k / 2))), e: e + k }
    }
    pub fn mul(self, o: C) -> Cx {
        Cx::new(self.m * o, self.e)
    }
    pub fn mulx(self, o: Cx) -> Cx {
        Cx::new(self.m * o.m, self.e + o.e)
    }
    pub fn recip(self) -> Cx {
        Cx::new(self.m.recip(), -self.e)
    }
    pub fn add(self, o: Cx) -> Cx {
        if self.m.top() == 0.0 {
            return o;
        }
        if o.m.top() == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        if a.e - b.e > 900 {
            return a;
        }
        Cx::new(a.m + b.m.scale(pow2(b.e - a.e)), a.e)
    }
    /// 1/sqrt of a number with real part >= 0
    pub fn rsqrt(self) -> Cx {
        let o = self.e & 1;
        Cx::new(self.m.scale(pow2(o)).sqrt(false).recip(), -(self.e - o) / 2)
    }
    /// The number itself, for |e| <= 400; 0 below that
    pub fn get(self) -> C {
        if self.e < -900 { C::ZERO } else { self.m.scale(pow2(self.e)) }
    }
    /// Times exp(re) i^quarters
    pub fn wave(self, re: D, quarters: D) -> Cx {
        let (g, k) = exp(re);
        Cx::new((self.m * turn(quarters)).by(g), self.e + k)
    }
    pub fn xy(self) -> Xy {
        Xy { re: X::new(self.m.re, self.e), im: X::new(self.m.im, self.e) }
    }
}
/// The parts with an exponent each
#[derive(Clone, Copy, Debug)]
pub struct Xy {
    pub re: X,
    pub im: X,
}
impl Xy {
    pub const ZERO: Xy = Xy { re: X::ZERO, im: X::ZERO };
    pub fn mul(self, o: C) -> Xy {
        let m = |x: X, y: D| X::new(x.m * y, x.e);
        Xy { re: m(self.re, o.re).add(m(self.im, o.im).neg()), im: m(self.re, o.im).add(m(self.im, o.re)) }
    }
    pub fn add(self, o: Xy) -> Xy {
        Xy { re: self.re.add(o.re), im: self.im.add(o.im) }
    }
    pub fn conj(self) -> Xy {
        Xy { re: self.re, im: self.im.neg() }
    }
}
/// (ln |z/2|, the angle of z), x, y >= 0 not both 0; the angle is measured from the nearer axis: (angle from the real axis, false), or
/// (angle back from the imaginary axis, true)
pub fn polar(x: f64, y: f64) -> (D, D, bool) {
    let z = Cx::of(x, y);
    let l = ln(z.m.norm()).scale(0.5) + d(LN2).mulf((z.e - 1) as f64);
    if y <= x { (l, arg(z.m.im, z.m.re), false) } else { (l, arg(z.m.re, z.m.im), true) }
}
impl Cx {
    pub fn of(x: f64, y: f64) -> Cx {
        let e = frexp1(x.abs().max(y.abs())).1;
        let (p, q) = (pow2(-e / 2), pow2(-e - -e / 2));
        Cx { m: c(D(x * p * q, 0.0), D(y * p * q, 0.0)), e }
    }
}
/// (sin, cos) of pi a, a >= 0, exact at multiples of 1/2; for tiny a to a relative 2^-75
pub fn power_of_i_sin_cos(a: f64) -> (D, D) {
    let t = turn(D(a % 2.0 * 2.0, 0.0));
    (t.im, t.re)
}

/// Fixed values of the elementary functions, by mpmath at 70 digits, as pairs of doubles
#[cfg(test)]
mod tests {
    use super::*;
    /// Within e of w
    fn near(a: D, w: (f64, f64), e: f64) {
        assert!((a - d(w)).0.abs() <= e, "{a:?} for {w:?}");
    }
    #[test]
    fn roots_and_logarithms() {
        for (w, re, im) in [
            (F(1.0, 2.0), (1.2196165079717576, 4.2917869946088227e-17), (0.471711267789389, 1.6512289074513655e-17)),
            (F(-1.5, 0.25), (0.6289013270405001, -4.113123227938103e-17), (0.9627441191823765, 4.8003158084577943e-17)),
            (F(-1.5, -0.25), (0.6289013270405001, -4.113123227938103e-17), (-0.9627441191823765, -4.8003158084577943e-17)),
            (F(-0.75, -3.0), (1.198085982392986, 6.005418669502184e-17), (-0.8289367683890735, 5.214988462885004e-17)),
        ] {
            let v = w.dd().cbrt();
            near(v.re, re, 1e-28);
            near(v.im, im, 1e-28);
        }
        for (w, re, im) in [
            (F(1.0, 2.0), (0.8047189562170501, 4.640040845542951e-17), (1.1071487177940904, 9.40447137356638e-17)),
            (F(-1.5, 0.25), (0.4191645952022216, 1.8386556529282787e-18), (2.976443976175166, 1.9405064350005406e-16)),
            (F(0.75, -3.0), (1.128924599576327, 4.2447213121158384e-17), (-1.3258176636680326, 8.824429373951136e-17)),
        ] {
            let v = w.dd().ln();
            near(v.re, re, 1e-29);
            near(v.im, im, 1e-29);
        }
        for (w, re, im) in [
            (F(1.0, 2.0), (1.272019649514069, -1.982284322743343e-17), (0.7861513777574233, 1.0764187905699136e-17)),
            (F(-1.5, 0.25), (0.10171192794985975, -3.35776487793629e-18), (1.2289610719169577, -7.98517784859114e-17)),
        ] {
            let v = w.dd().sqrt(false);
            near(v.re, re, 1e-30);
            near(v.im, im, 1e-30);
        }
        assert!(F(-4.0, 0.0).dd().sqrt(true).im.0 == -2.0 && F(-4.0, 0.0).dd().sqrt(false).im.0 == 2.0);
    }
    #[test]
    fn exponential_and_circular() {
        near(expd_full(D(3.7, 0.0)), (40.4473043600674, -1.2179541332469429e-15), 1e-27);
        near(expd(D(3.7, 0.0)), (40.4473043600674, -1.2179541332469429e-15), 2e-21);
        near(expd_full(D(-250.25, 0.0)).scale(pow2(362)), (2.078767430030078e-109 * pow2(362), -9.589378899375833e-126 * pow2(362)), 1e-28);
        for (f, e) in [(sincos_full as fn(D) -> (D, D), 1e-30), (sincos_small, 1e-23)] {
            let (s, co) = f(D(0.7, 0.0));
            near(s, (0.644217687237691, 2.8740567927338755e-18), e);
            near(co, (0.7648421872844885, -4.013780434022238e-17), e);
            let (s, co) = f(D(-0.33, 0.0));
            near(s, (-0.32404302839486837, 9.551413613791896e-18), e);
            near(co, (0.946042343528387, -4.2118221272419625e-17), e);
        }
        near(atan(D(0.3, 0.0)), (0.2914567944778671, -1.6448555435075034e-17), 1e-29);
        near(atan(D(0.9, 0.0)), (0.7328151017865066, 5.30568089079825e-17), 1e-29);
        near(atan(D(7.5, 0.0)), (1.4382447944982226, -2.4930199102645656e-17), 1e-29);
        // x 2/pi modulo 4
        for (x, q, f) in [
            (1.0, 1, (-0.3633802276324187, 1.6153797880892852e-17)),
            (10.0, 2, (0.36619772367581344, -4.99547488484495e-18)),
            (1e22, 3, (0.3505349005744814, -1.1115528234819985e-17)),
            (1.7e308, 0, (-0.40589877734755847, 9.738480669716223e-18)),
            (3e-60, 0, (1.909859317102744e-60, 1.3419571379864823e-76)),
        ] {
            let (p, g) = quarter_turns(x);
            assert_eq!(p, q);
            near(g, f, 1e-29 * f.0.abs());
        }
    }
    #[test]
    fn ends_of_the_exponents() {
        // e^(2^58) = m 2^k
        let (m, k) = exp(D(pow2(58), 0.0));
        let (m, k) = if m.0 < 1.0 { (m.0 * 2.0, k - 1) } else { (m.0, k) };
        assert!(k == 415828534307635077 && (m - 1.823876706447299).abs() < 1e-11, "{m} {k}");
        // i^(+-(2^50 + 1/2 + 1/16)): the low part takes it out of the nearest quarter
        for s in [1.0, -1.0] {
            let v = turn(D(s * (pow2(50) + 0.5), s * 0.0625));
            near(v.re, (0.6343932841636455, 1.0420901929280035e-17), 1e-23);
            near(v.im.scale(s), (0.773010453362737, -3.256590703364977e-17), 1e-23);
        }
        // next to a tie of two subnormals the low part decides: 2.5 and 3.5 units of 2^-1074
        for (m, l, n) in [(1.25, 1e-20, 3), (1.25, -1e-20, 2), (1.25, 0.0, 2), (1.75, -1e-20, 3), (1.75, 1e-20, 4)] {
            assert_eq!((X { m: D(m, l), e: -1073 }).to_f64(), f64::from_bits(n), "{m} {l}");
        }
    }
    /// Each table is the one tools/gen_tables.py writes: the sum of the bits of its i-th number times 2i + 1 (mod 2^64), computed in
    /// Python from the generator's output
    #[test]
    fn tables() {
        use crate::tables::*;
        let all: [(Vec<f64>, usize, u64); 13] = [
            (LOG_T.iter().flat_map(|t| [t.0, t.1, t.2]).collect(), 285, 0xaa4ce0669e0b2a28),
            (EXP_T.iter().flat_map(|t| [t.0, t.1]).collect(), 128, 0x6c93e279fa055058),
            (SIN_T.iter().flat_map(|t| [t.0, t.1]).collect(), 54, 0xb01e58878c176a78),
            (COS_T.iter().flat_map(|t| [t.0, t.1]).collect(), 54, 0x559527561251b547),
            (ATAN_T.iter().flat_map(|t| [t.0, t.1]).collect(), 66, 0xd666739e58e97aca),
            (INV_ODD.iter().flat_map(|t| [t.0, t.1]).collect(), 64, 0x9dfc65a65c0c6729),
            (INV_FACT.iter().flat_map(|t| [t.0, t.1]).collect(), 56, 0x931857b2a1981cc7),
            (RGAMMA_EVEN.iter().flat_map(|t| [t.0, t.1]).collect(), 36, 0x420c75e62824197f),
            (RGAMMA_ODD.iter().flat_map(|t| [t.0, t.1]).collect(), 36, 0x4dc96dc3cfc8a411),
            (DEBYE.to_vec(), 231, 0x7b74aba23dbd5a61),
            (AIRY_T.iter().flatten().flat_map(|t| [t.0, t.1]).collect(), 4488, 0x366a591ccaf3564f),
            (OLVER_A.concat(), 694, 0x96a7473bad97665c),
            (OLVER_B.concat(), 678, 0x91cd40b891ea0d1b),
        ];
        for (n, (t, len, sum)) in all.iter().enumerate() {
            let s = t.iter().enumerate().fold(0u64, |s, (i, x)| s.wrapping_add(x.to_bits().wrapping_mul(2 * i as u64 + 1)));
            assert!(t.len() == *len && s == *sum, "table {n}: {} {s:x}", t.len());
        }
    }
}
