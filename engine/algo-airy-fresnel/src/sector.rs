//! C, S, f and g in ball arithmetic in the sector 0 <= Im z <= Re z: SPEC.md, "Method".
use num_traits::ToPrimitive;
use sagebrush_ball::{pi, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

/// Enough bits for every product and sum here to be exact.
pub const EXACT: u64 = 1 << 20;
/// The largest |theta| for which the power series is summed.
const SERIES_MAX: f64 = 12000.0;
/// From 2^HOLD on e^q is replaced by e^(2^(HOLD - 1)).
const HOLD: i64 = 20;

/// The constants of the bounds, SPEC.md, "Method" (`proved_constants` compares them with what is proved there).
/// 100 e^2/sqrt 2 in |R| <= (e^2/sqrt 2) sqrt(N + 1) (1/2)_N |theta|^(-N), rounded up.
const REMAINDER: u128 = 523;
/// 8 times the radius of Cauchy's discs, and 100 * 2/radius * REMAINDER/100, rounded up.
const DISC: i64 = 3;
const DERIVATIVE: u128 = 2790;
/// The tails of the power series are at most 2^this times the next term.
const TAIL: i64 = 1;
const TAIL_IM: i64 = 2;
/// b sqrt(n + 1), from above
fn with_root(b: Mag, n: u64) -> Mag {
    b.mul_u64(n + 1)
}

/// An argument z in the sector, with theta = pi z^2/2.
pub enum Arg {
    /// z itself, and z^2 (all exact)
    Plain { z: CBall, sq: CBall },
    /// z = x sqrt(2/pi) for a real x >= 0: theta = x^2, exact
    Mod { x: Ball, x2: Ball },
}

fn half(x: &Ball) -> Ball {
    x.mul_2exp(-1)
}
pub fn one() -> Ball {
    Ball::one()
}

impl Arg {
    pub fn plain(x: Ball, y: Ball) -> Arg {
        let re = x.sub(&y, EXACT).mul(&x.add(&y, EXACT), EXACT);
        let im = x.mul(&y, EXACT).mul_2exp(1);
        Arg::Plain { z: CBall::new(x, y), sq: CBall::new(re, im) }
    }
    pub fn modified(x: Ball) -> Arg {
        let x2 = x.sqr(EXACT);
        Arg::Mod { x, x2 }
    }
    fn z(&self, p: u64) -> Option<CBall> {
        Some(match self {
            Arg::Plain { z, .. } => z.clone(),
            Arg::Mod { x, .. } => CBall::real(x.mul(&Ball::from_i64(2).div(&pi(p + 8), p + 8)?.sqrt(p + 8)?, p + 4)),
        })
    }
    fn theta(&self, p: u64) -> CBall {
        match self {
            Arg::Plain { sq, .. } => sq.scale(&half(&pi(p + 4)), p + 4),
            Arg::Mod { x2, .. } => CBall::real(x2.clone()),
        }
    }
    /// (cos, sin) of Re theta, to about p bits each
    pub fn trig(&self, p: u64) -> Option<(Ball, Ball)> {
        match self {
            Arg::Plain { sq, .. } => {
                let (k, s) = quarters(&sq.re);
                let a = s.mul(&half(&pi(p + 8)), p + 8);
                let (c, s) = (a.cos(p)?, a.sin(p)?);
                Some(match k {
                    0 => (c, s),
                    1 => (s.neg(), c),
                    2 => (c.neg(), s.neg()),
                    _ => (s, c.neg()),
                })
            }
            Arg::Mod { x2, .. } => Some((x2.cos(p)?, x2.sin(p)?)),
        }
    }
    /// (cosh, sinh) of Im theta >= 0, each to about p bits
    fn hyper(&self, p: u64) -> Option<(Ball, Ball)> {
        hyper(self.theta(p + 8).im, p)
    }
}

/// An exact r >= 0 as k + s with an integer k (given modulo 4) and |s| <= 1/2, both exact.
pub fn quarters(r: &Ball) -> (u8, Ball) {
    let (m, e) = r.mid();
    if e >= 2 {
        return (0, Ball::zero());
    }
    let (n, s) = if e >= 0 {
        (m << e as u64, Ball::zero())
    } else {
        let f = (-e) as u64;
        let n = (&m + (BigInt::from(1) << (f - 1))) >> f;
        let s = m - (&n << f);
        (n, Ball::exact(s, e))
    };
    (n.bit(0) as u8 + 2 * n.bit(1) as u8, s)
}

fn hyper(q: Ball, p: u64) -> Option<(Ball, Ball)> {
    if !q.upper_abs().le_pow2(0) {
        let q = if q.upper_abs().le_pow2(HOLD) { q } else { one().mul_2exp(HOLD - 1) };
        let e = q.exp(p + 4)?;
        let i = e.recip(p + 4)?;
        return Some((half(&e.add(&i, p)), half(&e.sub(&i, p))));
    }
    // sinh q = q sum q^(2k)/(2k+1)!, every term over the next one is at least 6
    let q2 = q.sqr(p + 16);
    let (mut sum, mut term, mut k) = (one(), one(), 1);
    loop {
        term = term.mul(&q2, p + 16).div_i64(2 * k * (2 * k + 1), p + 16);
        sum = sum.add(&term, p + 16);
        k += 1;
        let b = term.upper_abs();
        if b.le_pow2(-(p as i64) - 3) {
            sum = sum.add_error(b);
            break;
        }
    }
    let s = q.mul(&sum, p + 16);
    Some((one().add(&s.sqr(p + 16), p + 16).sqrt(p)?, s))
}

/// |z| from below
fn lower(z: &CBall) -> Option<Mag> {
    Some(z.re.sqr(80).add(&z.im.sqr(80), 80).sqrt(80)?.lower_abs())
}

/// C and S by their power series, to about p bits of each part if nothing cancels. SPEC.md, "Power series".
fn series(a: &Arg, p: u64) -> Option<(CBall, CBall)> {
    let size = a.theta(32).upper_abs();
    let size = size.to_dyadic().map(|(m, e)| Ball::exact(m, e).to_f64_approx())?;
    if !(size <= SERIES_MAX) {
        return None;
    }
    let wp = p + (1.45 * size) as u64 + 40;
    let (z, th) = (a.z(wp)?, a.theta(wp));
    let (ca, sa) = sums(&th.sqr(wp).neg(), p, wp);
    Some((z.mul(&ca, wp), z.mul(&th, wp).mul(&sa, wp)))
}

/// sum W^n/((2n)! (4n + 1)) and sum W^n/((2n + 1)! (4n + 3)) at wp bits, their tails below about 2^-(p + 24).
fn sums(w: &CBall, p: u64, wp: u64) -> (CBall, CBall) {
    let (wa, wi) = (w.upper_abs(), w.im.upper_abs());
    let (mut ca, mut sa) = (CBall::zero(), CBall::zero());
    let mut t = CBall::real(one());
    // w^n over (2n)!, from above; and |Im w^n| <= n |w|^(n-1) |Im w|
    let mut b = Mag::pow2(0);
    let mut n = 0i64;
    let bi = loop {
        sagebrush_interrupt::check();
        // here t = w^n/(2n)!
        ca = ca.add(&t.div_i64(4 * n + 1, wp), wp);
        sa = sa.add(&t.div_i64((2 * n + 1) * (4 * n + 3), wp), wp);
        n += 1;
        let d = (2 * n * (2 * n - 1)) as u64;
        let bi = if n == 1 { wi.div_u64(2) } else { b.mul(wi).mul_u64(n as u64).div_u64(d) };
        b = b.mul(wa).div_u64(d);
        t = t.mul(w, wp).div_i64(d as i64, wp);
        // all later terms together: at most twice the next, four times for the imaginary parts, as soon as |w| <= (2n+1)(2n+2)/4
        let room = Mag::from_u128_down(((2 * n + 1) * (2 * n + 2) / 4) as u128, 0);
        if wa <= room && b.le_pow2(-(p as i64) - 24) && (wi.is_zero() || bi <= wi.mul_2exp(-(p as i64) - 24)) {
            break bi;
        }
    };
    for s in [&mut ca, &mut sa] {
        s.re = s.re.add_error(b.mul_2exp(TAIL));
        s.im = s.im.add_error(bi.mul_2exp(TAIL_IM));
    }
    (ca, sa)
}

/// f and g by their asymptotic series: SPEC.md, "Asymptotic series". None if they can't give p bits.
fn asymptotic(a: &Arg, p: u64) -> Option<(CBall, CBall)> {
    let (z, th) = (a.z(80)?, a.theta(80));
    let (zu, y) = (z.upper_abs(), z.im.clone());
    let (low, low0) = (lower(&th)?, {
        let x = z.re.sub(&Ball::from_i64(DISC).mul_2exp(-3), 80);
        if !x.is_positive() {
            return None;
        }
        x.sqr(80).mul(&pi(80), 80).mul_2exp(-1).lower_abs()
    });
    if low <= Mag::pow2(3) {
        return None;
    }
    // of g, about 1/(2 pi |z| |theta|), 2^-p
    let goal = Mag::pow2(-(p as i64) - 4).div(zu.mul(th.upper_abs()));
    let (yu, goal_im) = (y.upper_abs(), if y.is_exact() && y.contains_zero() { Mag::ZERO } else { goal.mul_down(y.lower_abs().div_down(zu)) });
    // 5.23 (n + 1) (1/2)_n/t^n, and 16/3 of it for the derivative
    let (mut b, mut d, mut n) = (Mag::from_u128_up(REMAINDER, 0).div_u64(100), Mag::from_u128_up(DERIVATIVE, 0).div_u64(100), 0u64);
    let (re, im) = loop {
        sagebrush_interrupt::check();
        n += 1;
        let k = Mag::from_u64(2 * n - 1).mul_2exp(-1);
        if k >= low {
            return None;
        }
        b = b.mul(k).div(low);
        d = d.mul(k).div(low0);
        let re = with_root(b, n);
        let im = with_root(yu.mul(d), n);
        let im = if im < re { im } else { re };
        if n % 2 == 0 && re <= goal && (yu.is_zero() || im <= goal_im) {
            break (re, im);
        }
    };
    let m = (n / 2) as i64;
    let wp = p + 24 + 2 * (64 - n.leading_zeros() as u64);
    let v = a.theta(wp + 4).recip(wp + 4)?;
    let v2 = v.sqr(wp).neg();
    let sum = |j: i64| {
        let mut s = CBall::real(one());
        for m in (0..m - 1).rev() {
            sagebrush_interrupt::check();
            s = s.mul(&v2, wp).scale(&Ball::from_i64((4 * m + j) * (4 * m + j + 2)), wp).mul_2exp(-2);
            s.re = s.re.add(&one(), wp);
        }
        s
    };
    let k = a.z(wp + 4)?.recip(wp + 4)?.scale(&pi(wp + 4).recip(wp + 4)?, wp);
    let widen = |s: CBall| CBall::new(s.re.add_error(re), if yu.is_zero() { s.im } else { s.im.add_error(im) });
    Some((widen(k.mul(&sum(1), wp)), widen(k.mul(&v, wp).mul(&sum(3), wp).mul_2exp(-1))))
}

/// Either 1/2 - C, 1/2 - S, f and g (large |z|), or C and S.
enum Found {
    Far { f: CBall, g: CBall },
    Near { c: CBall, s: CBall },
}
fn find(a: &Arg, p: u64) -> Option<Found> {
    if let Some((f, g)) = asymptotic(a, p) {
        return Some(Found::Far { f, g });
    }
    series(a, p).map(|(c, s)| Found::Near { c, s })
}

/// C(z) and S(z).
pub fn cs(a: &Arg, p: u64) -> Option<(CBall, CBall)> {
    match find(a, p)? {
        Found::Near { c, s } => Some((c, s)),
        Found::Far { f, g } => {
            let ((c, s), (ch, sh)) = (a.trig(p + 8)?, a.hyper(p + 8)?);
            let q = p + 8;
            let sin = CBall::new(s.mul(&ch, q), c.mul(&sh, q));
            let cos = CBall::new(c.mul(&ch, q), s.mul(&sh, q).neg());
            let h = CBall::real(half(&one()));
            let re = h.add(&f.mul(&sin, q).sub(&g.mul(&cos, q), q), q);
            Some((re, h.sub(&f.mul(&cos, q).add(&g.mul(&sin, q), q), q)))
        }
    }
}

/// What the real functions are made of, for x >= 0.
pub struct Parts {
    /// cos and sin of theta
    pub c: Ball,
    pub s: Ball,
    pub f: Ball,
    pub g: Ball,
    /// 1/2 - C, 1/2 - S
    pub hc: Ball,
    pub hs: Ball,
    /// f - g
    pub d: Ball,
}
pub fn parts(a: &Arg, p: u64) -> Option<Parts> {
    let q = p + 8;
    let (c, s) = a.trig(q)?;
    let dot = |a: &Ball, b: &Ball, c: &Ball, d: &Ball| a.mul(b, q).add(&c.mul(d, q), q);
    Some(match find(a, p)? {
        Found::Far { f, g } => {
            let (f, g) = (f.re, g.re);
            let (hc, hs) = (dot(&g, &c, &f, &s.neg()), dot(&f, &c, &g, &s));
            Parts { d: f.sub(&g, q), hc, hs, c, s, f, g }
        }
        Found::Near { c: cc, s: ss } => {
            let h = half(&one());
            let (hc, hs) = (h.sub(&cc.re, q), h.sub(&ss.re, q));
            // f - g = cos (C - S) - sin (1 - C - S): nothing cancels near 0
            let d = dot(&c, &cc.re.sub(&ss.re, q), &s.neg(), &hc.add(&hs, q));
            Parts { f: dot(&hs, &c, &hc, &s.neg()), g: dot(&hc, &c, &hs, &s), d, hc, hs, c, s }
        }
    })
}

/// 2^k for -1074 <= k <= 1023
pub fn pow2(k: i64) -> f64 {
    if k >= -1022 { f64::from_bits(((k + 1023) as u64) << 52) } else { f64::from_bits(1 << (k + 1074).max(0)) }
}

/// A bound as a double, rounded up.
pub fn up(m: Mag) -> f64 {
    let Some((m, e)) = m.to_dyadic() else { return f64::INFINITY };
    let m = m.to_u64().unwrap_or(u64::MAX); // below 2^32
    if m == 0 {
        0.0
    } else if e > 992 {
        f64::INFINITY
    } else if e >= -1074 {
        // (infinite if m 2^e is)
        m as f64 * pow2(e.min(900)) * pow2((e - 900).max(0))
    } else {
        let s = -1074 - e;
        let q = if s >= 40 { 0 } else { m >> s };
        (q + (s >= 40 || q << s != m) as u64) as f64 * pow2(-1074)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn d(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }
    /// The bounds of both series, at few bits, where the terms left out are larger than the rounding: against themselves at many bits,
    /// and against each other.
    #[test]
    fn remainders() {
        let (mut both, mut most, mut most_im) = (0, 0.0f64, 0.0f64);
        for i in 0..150u32 {
            let x = 3.9 + 0.027 * i as f64;
            let y = [0.0, 1e-30, 1e-3, 0.3, 0.7, 0.95, 1.0][i as usize % 7] * x;
            let a = Arg::plain(d(x), d(y));
            let (c, s) = series(&a, 1000).unwrap();
            for p in [2, 6, 10, 20, 40] {
                let (c1, s1) = series(&a, p).unwrap();
                assert!(c1.contains(&c) && s1.contains(&s), "{x} {y} {p}");
                let Some((f, g)) = asymptotic(&a, p) else { continue };
                // DLMF 7.2.10, 7.2.11
                let q = 1000;
                let ((ct, st), (ch, sh)) = (a.trig(q).unwrap(), a.hyper(q).unwrap());
                let sin = CBall::new(st.mul(&ch, q), ct.mul(&sh, q));
                let cos = CBall::new(ct.mul(&ch, q), st.mul(&sh, q).neg());
                let h = CBall::real(half(&one()));
                let (u, v) = (h.sub(&s, q), h.sub(&c, q));
                let f0 = u.mul(&cos, q).sub(&v.mul(&sin, q), q);
                let g0 = v.mul(&cos, q).add(&u.mul(&sin, q), q);
                assert!(f.contains(&f0) && g.contains(&g0), "{x} {y} {p}: {f} {f0} {g} {g0}");
                // how much of the radius is used
                for (a, b) in [(&f, &f0), (&g, &g0)] {
                    most = most.max(a.re.sub(&b.re, q).to_f64_approx().abs() / a.re.rad_f64_approx());
                    if y > 0.0 {
                        most_im = most_im.max(a.im.sub(&b.im, q).to_f64_approx().abs() / a.im.rad_f64_approx());
                    }
                }
                both += 1;
            }
        }
        println!("{both} asymptotic values, at most {most} and {most_im} of the radius used");
        assert!(both > 500 && most > 0.001 && most_im > 0.001, "{both} {most} {most_im}");
    }
    /// No output shows an error in these constants (the bounds have much in reserve), so they are compared with SPEC.md here.
    #[test]
    fn proved_constants() {
        let (e, disc) = (std::f64::consts::E, DISC as f64 / 8.0);
        let c = REMAINDER as f64 / 100.0;
        assert!(c >= e * e / 2f64.sqrt());
        // twice the remainder on discs that stay in Im a >= -1/2, Im b >= -1/2, over their radius
        assert!(disc > 0.0 && disc * (std::f64::consts::PI / 2.0).sqrt() < 0.5 && DERIVATIVE as f64 / 100.0 >= 2.0 * c / disc);
        // 1 + q + q^2 + ... for the quotients 1/4 and 1/2
        assert!(2f64.powi(TAIL as i32) >= 1.0 / (1.0 - 0.25) && 2f64.powi(TAIL_IM as i32) >= 1.0 / (1.0 - 0.5));
        for n in [2, 3, 10, 1000] {
            assert!(up(with_root(Mag::pow2(0), n)) >= ((n + 1) as f64).sqrt());
        }
    }
    /// From |theta| = 2 bits on the asymptotic series is enough, so that the power series is only used for smaller arguments.
    #[test]
    fn who_takes_over() {
        for p in [80, 160, 320, 640, 1280, 2560] {
            let z = (4.0 * p as f64 / std::f64::consts::PI).sqrt();
            for t in [0.0f64, 1e-300, 0.3, 0.785] {
                assert!(asymptotic(&Arg::plain(d(z * t.cos()), d(z * t.sin())), p).is_some(), "{p} {t}");
            }
        }
    }
    #[test]
    fn too_far_for_the_power_series() {
        assert!(series(&Arg::plain(d(87.0), Ball::zero()), 80).is_some() && series(&Arg::plain(d(88.0), Ball::zero()), 80).is_none());
    }
    /// The tails of the power series, for each part of the sums alone.
    #[test]
    fn tails() {
        for (a, b) in [(-0.1, 1e-3), (-2.0, 1.0), (-30.0, 1e-20), (-600.0, 40.0), (3.0, 0.5), (900.0, 1e-9)] {
            let w = CBall::new(d(a), d(b));
            let (c, s) = sums(&w, 300, 600);
            for p in 1..40 {
                let (c1, s1) = sums(&w, p, 300);
                assert!(c1.contains(&c) && s1.contains(&s), "{a} {b} {p}");
                assert!(c1.im.rel_accuracy_bits() >= p as i64 && s1.im.rel_accuracy_bits() >= p as i64, "{a} {b} {p}: {c1} {s1}");
            }
        }
    }
    /// The hyperbolic functions keep their digits for tiny arguments, and hold large ones.
    #[test]
    fn small_and_large() {
        for q in [1e-300, 1e-9, 0.3, 0.99, 1.0, 1.01, 30.0] {
            let (c, s) = hyper(d(q), 100).unwrap();
            let (c1, s1) = hyper(d(q), 700).unwrap();
            assert!(c.contains(&c1) && s.contains(&s1) && s.rel_accuracy_bits() > 95);
            let at = |b: &Ball| { let (m, e) = b.mid(); Ball::exact(m, e) };
            for p in 3..40 {
                let (c, s) = hyper(d(q), p).unwrap();
                assert!(c.contains(&at(&c1)) && s.contains(&at(&s1)), "{q} {p}");
            }
            let one = c1.sqr(700).sub(&s1.sqr(700), 700);
            assert!(one.contains(&Ball::one()) && one.rad() <= Mag::pow2(-500));
        }
        let (c, _) = hyper(d(1e300), 100).unwrap();
        assert!(c.is_finite() && !c.lower_abs().le_pow2(700_000));
        // 7 + 1/4 = 3 mod 4 and a quarter; ties go up
        for (r, k, s) in [(7.25, 3, 0.25), (7.5, 0, -0.5), (1e300, 0, 0.0), (6.0, 2, 0.0), (0.625, 1, -0.375), (9007199254740993.0, 0, 0.0)] {
            let (a, b) = quarters(&d(r));
            assert!(a == k && b.to_f64_approx() == s, "{r}");
        }
    }
    #[test]
    fn bounds_as_doubles() {
        assert_eq!((up(Mag::ZERO), up(Mag::INF), up(Mag::pow2(-1074)), up(Mag::pow2(-3000)), up(Mag::pow2(1023)), up(Mag::pow2(1024))),
            (0.0, f64::INFINITY, pow2(-1074), pow2(-1074), pow2(1023), f64::INFINITY));
        assert_eq!(up(Mag::from_u64(5).mul_2exp(-1075)), 3.0 * pow2(-1074));
        assert_eq!(pow2(-1074), f64::from_bits(1));
        assert_eq!(pow2(3), 8.0);
    }
}
