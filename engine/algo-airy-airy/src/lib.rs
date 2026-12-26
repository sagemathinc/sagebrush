//! Airy functions Ai, Bi and their derivatives for real and complex arguments, plain and scaled, their integrals from 0 and their real
//! zeros, with an error bound for each real and imaginary part. See SPEC.md.
mod db;
#[allow(dead_code)]
mod dd;
mod fast;
mod integrals;
mod slow;
mod tables;
pub mod users;
mod zeros;

pub use fast::Scale;
pub use integrals::{integrals, Integrals};
pub use zeros::{zero, zeros, Zero, ZeroOf, MAX_INDEX};
pub use slow::set_stop;

use db::{pow2, Cx, Db, C, S};
use fast::Four;
use sagebrush_ball::{Ball, CBall};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
    pub fn conj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The bounds hold and are at most 0.502 units in the last place of each part (for a subnormal one the bound is 2^-1074).
    Ok,
    /// At least one part is beyond the largest double and given as the infinity of its sign (its bound is infinite); or the
    /// argument is infinite and so is the limit.
    Overflow,
    /// A part could not be found to 2^-62 of itself. The bounds hold (they may be infinite, the value NaN). Not seen for any argument.
    Uncertain,
    /// NaN, because the argument is NaN, or is infinite and the table "Special arguments" of SPEC.md has no value for it (mostly: there is
    /// no limit), or the function is not real there.
    Undefined,
}

/// A real number with a bound for its absolute error.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Real {
    pub value: f64,
    pub err: f64,
    pub status: Status,
}
/// A complex number, with a bound for the absolute error of each part.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex {
    pub value: C64,
    pub err: C64,
    pub status: Status,
}

/// Values of the four functions at one point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Airy<T> {
    pub ai: T,
    pub ai_prime: T,
    pub bi: T,
    pub bi_prime: T,
}
impl<T: Copy> Airy<T> {
    fn from4(v: [T; 4]) -> Airy<T> {
        Airy { ai: v[0], ai_prime: v[1], bi: v[2], bi_prime: v[3] }
    }
    pub fn array(&self) -> [T; 4] {
        [self.ai, self.ai_prime, self.bi, self.bi_prime]
    }
}

/// An error of an argument.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A zero's index outside 1..=MAX_INDEX.
    Range,
    /// The caller's `stop` said true.
    Stopped,
    /// There is no memory for the list.
    Memory,
}

/// Is s known well enough: to 2^-62 of itself, or certainly an infinity or a zero in doubles, of a known sign?
fn known(s: S) -> bool {
    let a = s.m.m.hi.abs();
    s.is_zero() || !s.m.unknown() && s.m.r <= a * 2.1684043449710089e-19 || s.sign() != 0 && s.m.r <= a * 0.5 && (s.e > 1030 || s.e < -1090)
}

/// The nearest double and the bound for its error.
fn round(s: S) -> Real {
    if s.is_zero() {
        return Real { value: 0.0, err: 0.0, status: Status::Ok };
    }
    let Db { m, r } = s.m;
    if !(r <= f64::MAX) {
        return Real { value: f64::NAN, err: f64::INFINITY, status: Status::Uncertain };
    }
    let status = if known(s) { Status::Ok } else { Status::Uncertain };
    // |m.hi| < 2 or so
    if s.e < -1090 {
        let e = pow2((s.e + 3).max(-1074));
        return Real { value: 0f64.copysign(m.hi), err: e, status };
    }
    let k = s.e.min(1100);
    // (in two steps, of which only the last can round or overflow)
    let half = k / 2;
    let value = m.hi * pow2(half) * pow2(k - half);
    if value.is_infinite() {
        return Real { value, err: f64::INFINITY, status: if status == Status::Ok { Status::Overflow } else { status } };
    }
    // v 2^k over 2^-1074, exactly, for |v| 2^k <= 2^-1021 (large factors first, so that nothing underflows on the way)
    let unit = |v: f64| v * pow2(600) * pow2(half) * pow2(474) * pow2(k - half);
    if value.abs() <= f64::MIN_POSITIVE {
        // rounded once, from the pair, to a multiple of 2^-1074; |hi| <= 2^52 in that unit
        let hi = unit(m.hi);
        let near = hi.round_ties_even();
        let (d, lo) = (hi - near, unit(m.lo));
        let rest = d + lo;
        // (at d = +-1/2 the sum could lose a tiny lo, which decides)
        let up = rest > 0.5 || d == 0.5 && lo > 0.0;
        let down = rest < -0.5 || d == -0.5 && lo < 0.0;
        let step = if up { 1.0 } else if down { -1.0 } else { 0.0 };
        let value = ((near + step) * pow2(-1074)).copysign(m.hi);
        let err = if rest == 0.0 && r == 0.0 { 0.0 } else { pow2(-1074) };
        return Real { value, err, status };
    }
    let e = (m.lo.abs() + r) * (1.0 + 1e-14);
    let mut err = e * pow2(half) * pow2(k - half) * (1.0 + 1e-14);
    if e > 0.0 && err < f64::MIN_POSITIVE {
        err = unit(e).ceil() * pow2(-1074); // rounded up, once
    }
    Real { value, err, status }
}

fn join(re: Real, im: Real) -> Complex {
    let worst = |a: Status, b: Status| {
        for s in [Status::Undefined, Status::Uncertain, Status::Overflow] {
            if a == s || b == s {
                return s;
            }
        }
        Status::Ok
    };
    Complex { value: C64::new(re.value, im.value), err: C64::new(re.err, im.err), status: worst(re.status, im.status) }
}


/// Precisions of the ball path.
fn precisions() -> impl Iterator<Item = u64> {
    [160, 320, 640, 1500, 3000, slow::MAX_PREC].into_iter()
}

const NAN: Real = Real { value: f64::NAN, err: f64::INFINITY, status: Status::Undefined };
fn exact(value: f64) -> Real {
    Real { value, err: 0.0, status: Status::Ok }
}
const INFINITE: Real = Real { value: f64::INFINITY, err: f64::INFINITY, status: Status::Overflow };

/// The four functions at a real x. `Scale::Exp`: Ai and Ai' times e^((2/3) x^(3/2)), Bi and Bi' times e^(-(2/3) x^(3/2)); for x < 0 the
/// first two are not real (NaN, `Undefined`; see `airy`) and Bi and Bi' are unscaled.
pub fn airy_real(x: f64, scale: Scale) -> Airy<Real> {
    if x.is_nan() {
        return Airy::from4([NAN; 4]);
    }
    let neg = Real { value: f64::NEG_INFINITY, ..INFINITE };
    let unreal = scale == Scale::Exp && x < 0.0;
    if x.is_infinite() {
        return Airy::from4(match (x > 0.0, scale) {
            (true, Scale::None) => [exact(0.0), exact(-0.0), INFINITE, INFINITE],
            (true, Scale::Exp) => [exact(0.0), neg, exact(0.0), INFINITE],
            // Ai and Bi tend to 0 (from both sides), their derivatives have no limit
            (false, _) => [if unreal { NAN } else { exact(0.0) }, NAN, exact(0.0), NAN],
        });
    }
    let scale = if x < 0.0 { Scale::None } else { scale };
    let mut v = real_known(x, scale).map(round);
    if unreal {
        (v[0], v[1]) = (NAN, NAN);
    }
    Airy::from4(v)
}

fn real_known(x: f64, scale: Scale) -> Four<S> {
    let mut v = fast::real(S::f(x), scale);
    if !v.iter().all(|s| known(*s)) {
        if let Some(b) = Ball::from_f64_exact(x) {
            refine(&mut v, |p| slow::all(&CBall::real(b.clone()), p, scale).map(|w| w.map(|c| slow::to_s(&c.re))));
        }
    }
    v
}

/// Puts better values in the place of those that aren't known well enough.
fn refine<const N: usize>(v: &mut [S; N], f: impl Fn(u64) -> Option<[S; N]>) {
    for p in precisions() {
        if let Some(w) = f(p) {
            for (s, t) in v.iter_mut().zip(w) {
                if !known(*s) {
                    *s = t;
                }
            }
            if v.iter().all(|s| known(*s)) {
                return;
            }
        }
    }
}

/// The four functions at z. `Scale::Exp`: Ai and Ai' times e^zeta, zeta = (2/3) z sqrt(z) with the principal root (on the negative axis
/// the sign of the zero Im z chooses the side), Bi and Bi' times e^(-|Re zeta|).
pub fn airy(z: C64, scale: Scale) -> Airy<Complex> {
    let (x, y) = (z.re, z.im);
    if x.is_nan() || y.is_nan() || (x.is_infinite() || y.is_infinite()) && y != 0.0 {
        return Airy::from4([join(NAN, NAN); 4]);
    }
    if y == 0.0 {
        return on_axis(z, scale);
    }
    let up = y.abs();
    let v = fast::all(x, up, scale);
    let mut w: [S; 8] = std::array::from_fn(|i| if i % 2 == 0 { v[i / 2].re } else { v[i / 2].im });
    if !w.iter().all(|s| known(*s)) {
        if let (Some(a), Some(b)) = (Ball::from_f64_exact(x), Ball::from_f64_exact(up)) {
            let zb = CBall::new(a, b);
            refine(&mut w, |p| {
                let v = slow::all(&zb, p, scale)?.map(|c| slow::to_c(&c));
                Some(std::array::from_fn(|i| if i % 2 == 0 { v[i / 2].re } else { v[i / 2].im }))
            });
        }
    }
    let part = |i: usize| join(round(w[2 * i]), round(if y < 0.0 { w[2 * i + 1].neg() } else { w[2 * i + 1] }));
    Airy::from4([part(0), part(1), part(2), part(3)])
}

/// Im z = +-0: the real values, and zeros with the sign of the limit from that side.
fn on_axis(z: C64, scale: Scale) -> Airy<Complex> {
    let (x, y) = (z.re, z.im);
    let turned = scale == Scale::Exp && x < 0.0;
    let r = airy_real(x, if turned { Scale::None } else { scale }).array();
    let im = |sign: f64| exact(0f64.copysign(sign * 1f64.copysign(y)));
    // (the sign bit: a value that has underflowed to a zero keeps its sign)
    let s = |i: usize| if r[i].value.is_sign_negative() { -1.0 } else { 1.0 };
    // Im f(x + iy) = y f'(x) and Im f'(x + iy) = y x f(x) + ...; at x = 0 the next term, -y^3 f'(0)/3. The scaled Ai and Ai' have the
    // derivatives e^zeta (Ai' + sqrt x Ai) and sqrt x times that, both negative for x > 0
    let sx = |i: usize| if x == 0.0 { -s(i + 1) } else { s(i) * x.signum() };
    let exp = scale == Scale::Exp;
    let mut v = [
        join(r[0], im(if exp { -1.0 } else { s(1) })),
        join(r[1], im(if exp { -1.0 } else { sx(0) })),
        join(r[2], im(s(3))),
        join(r[3], im(sx(2))),
    ];
    if x == f64::INFINITY {
        // (the limits along the axis)
        return Airy::from4(v);
    }
    if turned {
        if x.is_infinite() {
            v[0] = join(NAN, NAN);
            v[1] = v[0];
            return Airy::from4(v);
        }
        let c = turn(x);
        for i in 0..2 {
            v[i] = join(round(c[i].re), round(if y.is_sign_negative() { c[i].im.neg() } else { c[i].im }));
        }
    }
    Airy::from4(v)
}

/// e^zeta Ai(x) and e^zeta Ai'(x) on the upper side of the negative axis: zeta = -i t, t = (2/3) |x|^(3/2)
fn turn(x: f64) -> [C; 2] {
    let v = real_known(x, Scale::None);
    let mut w = fast::turn(S::f(x), [v[0], v[1]]);
    if !w.iter().all(|s| known(*s)) {
        if let Some(b) = Ball::from_f64_exact(x) {
            refine(&mut w, |p| {
                let v = slow::all(&CBall::real(b.clone()), p, Scale::Exp)?.map(|c| slow::to_c(&c));
                Some([v[0].re, v[0].im, v[1].re, v[1].im])
            });
        }
    }
    [Cx::new(w[0], w[1]), Cx::new(w[2], w[3])]
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::Mag;

    fn ball(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }
    fn mid(s: S) -> Ball {
        ball(s.m.m.hi).add(&ball(s.m.m.lo), 4000).mul_2exp(s.e)
    }
    /// |midpoint - t|/radius for a part of the double path; None where it has no radius or isn't used
    fn used(s: S, t: &Ball) -> Option<f64> {
        if s.m.r == 0.0 || !known(s) || s.e.abs() > 1 << 20 {
            return None;
        }
        let d = mid(s).sub(t, 4000).mul_2exp(-s.e);
        assert!(d.rad() < Mag::pow2(-150));
        Some(d.to_f64_approx().abs() / s.m.r)
    }
    /// (how much of the radii is used, the largest radius relative to its part) by the double path at a point
    fn point(x: f64, y: f64, scale: Scale) -> (f64, f64) {
        let scale = if y == 0.0 && x < 0.0 { Scale::None } else { scale };
        let (v, z) = if y == 0.0 {
            (fast::real(S::f(x), scale).map(Cx::real), CBall::real(ball(x)))
        } else {
            (fast::all(x, y, scale), CBall::new(ball(x), ball(y)))
        };
        let small = |t: f64| if t == 0.0 { 0.0 } else { t.abs().log2().abs() };
        let p = 300 + 3 * (small(x) + small(y)) as u64;
        let t = slow::all(&z, p, scale).unwrap();
        let mut w: (f64, f64) = (0.0, 0.0);
        for (v, t) in v.iter().zip(&t) {
            for (s, t) in [(v.re, &t.re), (v.im, &t.im)] {
                w.0 = w.0.max(used(s, t).unwrap_or(0.0));
                if !s.is_zero() {
                    w.1 = w.1.max(s.m.r / s.m.m.hi.abs());
                }
            }
        }
        w
    }
    fn env(name: &str, default: u64) -> u64 {
        std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
    }
    struct Rng(u64);
    impl Rng {
        fn f(&mut self) -> f64 {
            // xorshift64* (Vigna 2016)
            self.0 ^= self.0 >> 12;
            self.0 ^= self.0 << 25;
            self.0 ^= self.0 >> 27;
            (self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as f64 / 9007199254740992.0
        }
    }

    fn climbs() -> (u64, u64) {
        match env("CLIMB", 0) {
            0 => (4, 20),
            n => (12 * n, 40),
        }
    }
    /// The proved radii against the ball path at 300 bits and more, climbing towards the largest used part from some starts in every region.
    /// CLIMB=n: 12 n starts of 40 steps each instead of 4 of 20 (RESULTS.md: CLIMB=8).
    #[test]
    fn radii_hold() {
        let (starts, steps) = climbs();
        let mut r = Rng(env("SEED", 1) * 2 + 0x9E3779B97F4A7C15);
        let pi = std::f64::consts::PI;
        for (name, r0, r1, t0, t1) in [
            ("near", 0.01, 5.5, 0.0, pi),
            ("middle, 0 to 45", 5.5, 12.0, 0.01, pi / 4.0),
            ("middle, 45 to 75", 5.5, 12.0, pi / 4.0, 1.308),
            ("middle, 75 to 165", 5.5, 12.0, 1.309, 2.879),
            ("middle, 165 to 180", 5.5, 12.0, 2.88, pi - 0.002),
            ("far, 0 to 120", 12.0, 80.0, 0.0, 2.0 * pi / 3.0),
            ("far, 120 to 180", 12.0, 80.0, 2.0 * pi / 3.0, pi),
            ("very far", 80.0, 3e5, 0.0, pi),
            ("phases up to 2^42", 3e5, 3.4e8, 0.0, pi),
            ("the same on the axis", 80.0, 3.4e8, pi, pi),
            ("the same beside it", 80.0, 3.4e8, -1.0, pi),
            ("positive axis", 0.0, 80.0, 0.0, 0.0),
            ("negative axis", 0.0, 80.0, pi, pi),
            ("beside the positive axis", 0.0, 80.0, -1.0, 0.0),
            ("beside the negative axis", 0.0, 80.0, -1.0, pi),
        ] {
            let mut top = 0.0f64;
            for start in 0..starts {
                let scale = if start % 2 == 0 { Scale::None } else { Scale::Exp };
                let at = |a: f64, b: f64| {
                    let rho = r0 + (r1 - r0) * if r1 > 1e3 { a * a * a } else { a };
                    if t0 == -1.0 {
                        let x = rho * t1.cos();
                        return (x, fast::THIN / x.abs().sqrt().max(1.0) * 0.5f64.powf(40.0 * b * b));
                    }
                    if t0 == t1 { return (rho * t0.cos(), 0.0) }
                    let t = t0 + (t1 - t0) * b;
                    (rho * t.cos(), rho * t.sin())
                };
                let (mut a, mut b) = (r.f(), r.f());
                let mut best = { let (x, y) = at(a, b); point(x, y, scale).0 };
                let mut step = 0.1;
                for _ in 0..steps {
                    let clip = |v: f64| v.clamp(0.0, 1.0);
                    let (c, d) = (clip(a + step * (r.f() - 0.5)), clip(b + step * (r.f() - 0.5)));
                    let (x, y) = at(c, d);
                    let u = point(x, y, scale).0;
                    if u > best {
                        (a, b, best) = (c, d, u);
                    } else {
                        step *= 0.85;
                    }
                }
                top = top.max(best);
            }
            println!("{name}: {top:.3} of the radius used");
            assert!(top < 0.9, "{name}: {top}");
        }
    }

    /// The same for the integrals: every radius, also of parts that aren't known well enough for a result.
    #[test]
    fn radii_of_integrals_hold() {
        let (starts, steps) = climbs();
        let mut r = Rng(env("SEED", 1) * 2 + 0x9E3779B97F4A7C15);
        for (name, a, b) in [("integrals to 12", 0.01, 12.0), ("12 to 19", 12.0, 19.0), ("19 to 60", 19.0, 60.0), ("-12 to 0", -12.0, -0.01), ("-19 to -12", -19.0, -12.0), ("-300 to -19", -300.0, -19.0)] {
            let at = |u: f64| {
                let x = a + (b - a) * u;
                let t = slow::integrals(&ball(x), 300).unwrap();
                let v = fast::integrals(S::f(x));
                v.iter().zip(&t).filter(|(s, _)| s.m.r > 0.0 && s.m.r < f64::MAX).map(|(s, t)| {
                    let d = mid(*s).sub(t, 4000).mul_2exp(-s.e);
                    assert!(d.rad() < Mag::pow2(-150));
                    d.to_f64_approx().abs() / s.m.r
                }).fold(0.0, f64::max)
            };
            let mut top = 0.0f64;
            for _ in 0..starts {
                let (mut u, mut step) = (r.f(), 0.1);
                let mut best = at(u);
                for _ in 0..steps {
                    let w = (u + step * (r.f() - 0.5)).clamp(0.0, 1.0);
                    let c = at(w);
                    if c > best { (u, best) = (w, c) } else { step *= 0.85 }
                }
                top = top.max(best);
            }
            println!("{name}: {top:.3} of the radius used");
            assert!(top < 0.9, "{name}: {top}");
        }
    }

    /// Each method is used where it leaves enough digits: far more than the 62 bits that are needed.
    #[test]
    fn digits_to_spare() {
        let part = |s: S| s.m.r / s.m.m.hi.abs();
        for i in 0..200 {
            // Ai where it is recessive: the Maclaurin series loses e^(2 zeta)
            let x = 0.5 + i as f64 * 0.0573;
            let v = fast::real(S::f(x), Scale::None);
            assert!(part(v[0]) < 2f64.powi(-74) && part(v[1]) < 2f64.powi(-74), "{x}: {:e} {:e}", part(v[0]), part(v[1]));
            // int Bi without balls: the series to 19, the expansion from 20.1 on (between 19 and that it leaves 57 to 62 bits)
            for x in [12.0 + i as f64 * 0.0349, 20.1 + i as f64] {
                assert!(known(fast::integrals(S::f(x))[1]), "{x}");
            }
        }
    }

    /// How often the double path is not enough (printed), and that it usually is.
    #[test]
    fn how_often_balls() {
        let mut r = Rng(77);
        for (name, r0, r1) in [("|z| < 5.5", 0.0, 5.5), ("5.5 to 12", 5.5, 12.0), ("12 to 100", 12.0, 100.0), ("100 to 1e6", 100.0, 1e6)] {
            let (mut n, mut k) = (0, 0);
            for _ in 0..4000 {
                let (a, t) = (r0 + (r1 - r0) * r.f(), std::f64::consts::PI * r.f());
                let v = fast::all(a * t.cos(), a * t.sin(), if n % 2 == 0 { Scale::None } else { Scale::Exp });
                n += 1;
                k += !v.iter().all(|c| known(c.re) && known(c.im)) as i32;
            }
            println!("{name}: {k} of {n} points need balls");
            assert!(k < 200, "{name}: {k} of {n}");
        }
    }

    /// The ball path against itself at a much higher precision, where it takes the other method or many more terms; also the integrals.
    #[test]
    fn balls_agree() {
        let mut r = Rng(5);
        for i in 0..120 {
            let (rho, t) = (r.f() * if i % 2 == 0 { 40.0 } else { 9.0 }, std::f64::consts::PI * r.f());
            let z = CBall::new(ball(rho * t.cos()), ball(rho * t.sin()));
            for scale in [Scale::None, Scale::Exp] {
                let (a, b) = (slow::all(&z, 20, scale).unwrap(), slow::all(&z, 900, scale).unwrap());
                assert!(a.iter().zip(&b).all(|(a, b)| a.overlaps(b)), "{rho} {t} {scale:?}");
            }
            let x = ball((4.0 + rho) * if i % 4 < 2 { 1.0 } else { -1.0 });
            let (a, b) = (slow::integrals(&x, 20).unwrap(), slow::integrals(&x, 900).unwrap());
            assert!(a.iter().zip(&b).all(|(a, b)| a.overlaps(b) && b.rad() < Mag::pow2(-300) || b.upper_abs() > Mag::pow2(100) && a.overlaps(b)), "{x:?}");
        }
    }

    /// A ball asked for with p bits has nearly that many, also where the series cancels most (Ai on the positive axis: e^(2 zeta)).
    #[test]
    fn balls_are_sharp() {
        for (x, y) in [(2.0, 0.0), (8.0, 0.0), (20.0, 0.0), (20.0, 3.0), (-15.0, 0.5), (-6.0, 9.0)] {
            for scale in [Scale::None, Scale::Exp] {
                for c in slow::all(&CBall::new(ball(x), ball(y)), 300, scale).unwrap() {
                    let size = c.re.to_f64_approx().hypot(c.im.to_f64_approx());
                    assert!(c.re.rad().max(c.im.rad()) < Mag::pow2(size.log2().floor() as i64 - 285), "{x} {y} {scale:?}: {c:?}");
                }
            }
            for v in slow::integrals(&ball(x), 300).unwrap() {
                assert!(v.rad() < Mag::pow2(v.to_f64_approx().abs().log2().floor() as i64 - 285), "{x}: {v:?}");
            }
        }
    }

    /// The integrals by the expansions at precisions where the small term, about e^(-zeta), is just above the rounding.
    #[test]
    fn small_terms_of_integrals() {
        for i in 0..28 {
            let x = ball(18.0 + i as f64 * 0.375);
            for x in [x.clone(), x.neg()] {
                let t = slow::integrals(&x, 900).unwrap();
                for p in (20..100).step_by(3) {
                    assert!(slow::integrals(&x, p).unwrap().iter().zip(&t).all(|(a, b)| a.overlaps(b)), "{x:?} {p}");
                }
            }
        }
    }

    /// The constants of tables.rs against balls: Ai(0), Ai'(0), and Gamma(1/3) against the engine's own.
    #[test]
    fn constants() {
        let g = slow::gamma_third(1000).unwrap();
        let l = sagebrush_ball::lgamma(&Ball::from_i64(1).div_i64(3, 1100), 1000).unwrap().exp(1000).unwrap();
        assert!(g.overlaps(&l) && g.rad() < Mag::pow2(-990) && l.rad() < Mag::pow2(-900));
        let (c1, c2) = slow::start(300).unwrap();
        for (c, t) in [(tables::C1, c1), (tables::C2, c2)] {
            let d = ball(c.hi).add(&ball(c.lo), 4000).sub(&t, 400).upper_abs();
            assert!(d.le_pow2(-106));
        }
    }

    /// Subnormal results are rounded once, from the whole pair.
    #[test]
    fn subnormal_rounding() {
        let unit = 5e-324;
        for (hi, lo, want) in [(2.5, 1e-17, 3.0), (2.5, -1e-17, 2.0), (3.5, -1e-17, 3.0), (3.5, 1e-17, 4.0), (2.5, 0.0, 2.0), (0.5, 1e-18, 1.0), (0.5, -1e-18, 0.0), (7.0, 1e-17, 7.0)] {
            for sign in [1.0, -1.0] {
                let v = round(S::d(Db::c(dd::Dw::from_sum(sign * hi, sign * lo))).shl(-1074));
                assert!(v.value.to_bits() == (sign * want * unit).to_bits() && v.err == unit && v.status == Status::Ok, "{hi} {lo}: {v:?}");
            }
        }
    }

    /// 0 with an unknown radius isn't 0.
    #[test]
    fn nothing_stays_nothing() {
        let v = S::ZERO.mul(S::NOTHING);
        assert!(v.is_zero() || !(v.m.r <= 1.0), "{v:?}");
        let w = S::d(Db { m: dd::Dw::ZERO, r: f64::NAN });
        assert!(!w.is_zero() && !known(w));
        assert!(round(w).value.is_nan() && round(S::NOTHING).status == Status::Uncertain);
    }
}
