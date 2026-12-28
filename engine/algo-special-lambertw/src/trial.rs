//! Trial values of about 40 to 50 bits, from doubles. Nothing here is proved and nothing has to be:
//! `step` believes no trial value.

use crate::num::{ball, crude_arg, exact_c, sign, split};
use crate::target::Target;
use sagebrush_ball::{pi, Ball, CBall};
use sagebrush_bigint::BigInt;
use std::f64::consts::{LN_2, PI, TAU};

#[derive(Clone, Copy)]
struct C(f64, f64);

impl C {
    fn add(self, o: C) -> C {
        C(self.0 + o.0, self.1 + o.1)
    }
    fn sub(self, o: C) -> C {
        C(self.0 - o.0, self.1 - o.1)
    }
    fn mul(self, o: C) -> C {
        C(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
    fn div(self, o: C) -> C {
        // scaled by the larger part of the divisor
        let m = o.0.abs().max(o.1.abs());
        let (a, b) = (o.0 / m, o.1 / m);
        let n = (a * a + b * b) * m;
        C((self.0 * a + self.1 * b) / n, (self.1 * a - self.0 * b) / n)
    }
    fn exp(self) -> C {
        let r = self.0.exp();
        C(r * self.1.cos(), r * self.1.sin())
    }
    fn ln(self) -> C {
        C(self.abs().ln(), self.1.atan2(self.0))
    }
    fn abs(self) -> f64 {
        self.0.hypot(self.1)
    }
    fn ball(self) -> CBall {
        CBall::new(ball(self.0), ball(self.1))
    }
    fn ok(self) -> bool {
        self.0.is_finite() && self.1.is_finite()
    }
}

/// The trial values for a target, the usual one first.
pub(crate) struct Starts {
    given: u32,
    /// log|z| and theta
    x: f64,
    theta: f64,
}

impl Starts {
    pub fn new(t: &Target) -> Starts {
        let ((a, ta), (b, tb)) = (split(&t.z.re), split(&t.z.im));
        let e = if a == 0.0 { tb } else if b == 0.0 { ta } else { ta.max(tb) };
        let (a, b) = (crate::num::ldexp(a, ta - e), crate::num::ldexp(b, tb - e));
        let arg = if t.below { -PI } else if sign(&t.z.im) == 0 { crude_arg(&t.z.re, &t.z.im) } else { b.atan2(a) };
        Starts { given: 0, x: a.hypot(b).ln() + e as f64 * LN_2, theta: arg + TAU * t.n as f64 }
    }

    pub fn next(&mut self, t: &Target) -> Option<CBall> {
        while self.given < 2 {
            self.given += 1;
            let w = if self.given == 1 { self.usual(t) } else { self.bisect(t).map(C::ball) };
            if let Some(w) = w {
                return Some(exact_c(&w));
            }
        }
        None
    }

    fn usual(&self, t: &Target) -> Option<CBall> {
        if let Some(w) = t.s.as_ref().and_then(|s| puiseux(t, s)) {
            return Some(w);
        }
        if t.n == 0 && (self.x < -1.0 || (t.real && sign(&t.z.re) < 0)) {
            return self.near_zero(t);
        }
        if t.n > 1 << 16 || self.x.abs() > 65536.0 {
            return self.far(t);
        }
        if t.real {
            let w = if t.n == 1 { -lower_real(-self.x) } else { upper_real(self.x) };
            return w.is_finite().then(|| C(w, 0.0).ball());
        }
        // above the slit theta = pi, x < -1, on which W_-1 is real: from the value on the slit
        let start = (t.n == 1 && self.x < -1.0 && self.theta < PI + 0.5).then(|| C(-lower_real(-self.x), 0.0));
        newton(C(self.x, self.theta), start).map(C::ball)
    }

    /// W_0(z) = z c with c = exp(-z c): the relative accuracy doesn't depend on the size of z.
    fn near_zero(&self, t: &Target) -> Option<CBall> {
        let z = C(crate::num::to_f64(&t.z.re), crate::num::to_f64(&t.z.im));
        let one = C(1.0, 0.0);
        let mut c = one.div(one.add(z));
        for _ in 0..12 {
            let g = C(0.0, 0.0).sub(z.mul(c)).exp();
            let d = c.sub(g).div(one.add(z.mul(g)));
            c = c.sub(d);
            if d.abs() < 1e-13 {
                break;
            }
        }
        c.ok().then(|| t.z.mul(&c.ball(), 64))
    }

    /// Large |log z + 2 pi i k|: its value to 160 bits and the rest, -log w, as doubles.
    fn far(&self, t: &Target) -> Option<CBall> {
        let z = CBall::new(t.z.re.rounded(160), t.z.im.rounded(160));
        let turns = pi(160).mul(&Ball::from_int(&BigInt::from(t.n)), 160).mul_2exp(1);
        let l = if sign(&z.re) < 0 {
            let l = z.neg().log(160)?;
            let half = if t.below || sign(&z.im) < 0 { pi(160).neg() } else { pi(160) };
            CBall::new(l.re, l.im.add(&half, 160))
        } else {
            z.log(160)?
        };
        let approx = C(self.x, self.theta);
        if t.real {
            let w = if t.n == 1 { self.x - lower_real(-self.x).ln() } else { self.x - upper_real(self.x).ln() };
            return w.is_finite().then(|| CBall::real(l.re.add(&ball(w - self.x), 160)));
        }
        let mut c = C(0.0, 0.0).sub(approx.ln());
        for _ in 0..6 {
            c = C(0.0, 0.0).sub(approx.add(c).ln());
        }
        if !c.ok() {
            return None;
        }
        let c = c.ball();
        Some(CBall::new(l.re.add(&c.re, 160), l.im.add(&turns, 160).add(&c.im, 160)))
    }

    /// The argument a of w solves (theta - a) cot a + log((theta - a) / sin a) = x, and the left side falls
    /// (SPEC.md, section 3): bisection cannot miss it.
    fn bisect(&self, t: &Target) -> Option<C> {
        if t.real {
            return None;
        }
        let (mut lo, mut hi) = (0.0, self.theta.min(PI));
        for _ in 0..200 {
            let a = 0.5 * (lo + hi);
            if a <= lo || a >= hi {
                break;
            }
            let r = (self.theta - a) / a.sin();
            if r * a.cos() + r.ln() > self.x {
                lo = a;
            } else {
                hi = a;
            }
        }
        let a = 0.5 * (lo + hi);
        let r = (self.theta - a) / a.sin();
        let w = C(r * a.cos(), r * a.sin());
        newton(C(self.x, self.theta), Some(w)).or(w.ok().then_some(w))
    }
}

/// w + log w = l in the upper half plane.
fn newton(l: C, start: Option<C>) -> Option<C> {
    let one = C(1.0, 0.0);
    let mut w = match start {
        Some(w) => w,
        // for a small theta, W_0 near the positive axis: log(1 + z) is near enough
        None if l.1 < 3.0 && l.0 < 1.5 => one.add(l.exp()).ln(),
        None => l.sub(l.ln()),
    };
    for _ in 0..20 {
        // w - (w + log w - l) w / (1 + w)
        let d = w.add(w.ln()).sub(l).mul(w).div(one.add(w));
        w = w.sub(d);
        if !w.ok() {
            return None;
        }
        if d.abs() <= 1e-14 * w.abs() {
            break;
        }
    }
    (w.1 >= 0.0).then_some(w)
}

/// v - log v = t, v > 1 (W_-1 = -v): Newton from the right of the solution.
fn lower_real(t: f64) -> f64 {
    let mut v = t + (2.0 * (t - 1.0).max(0.0)).sqrt();
    for _ in 0..40 {
        let d = (v - v.ln() - t) * v / (v - 1.0);
        v -= d;
        if d.abs() <= 1e-15 * v {
            break;
        }
    }
    v
}

/// w + log w = x, w > 0.
fn upper_real(x: f64) -> f64 {
    let mut w = if x > 1.0 { x - x.ln() } else { x.exp() / (1.0 + x.exp()) };
    for _ in 0..40 {
        let d = (w + w.ln() - x) * w / (1.0 + w);
        w -= d;
        if d.abs() <= 1e-15 * w {
            break;
        }
    }
    w
}

/// The coefficients of W = sum mu_l p^l at the branch point (Corless et al., (4.22) to (4.24)).
fn mu() -> [f64; 20] {
    let (mut m, mut al) = ([0.0; 20], [0.0; 20]);
    (m[0], m[1], al[0], al[1]) = (-1.0, 1.0, 2.0, -1.0);
    for k in 2..20 {
        al[k] = (2..k).map(|j| m[j] * m[k + 1 - j]).sum();
        let f = k as f64;
        m[k] = (f - 1.0) / (f + 1.0) * (m[k - 2] / 2.0 + al[k - 2] / 4.0) - al[k] / 2.0 - m[k - 1] / (f + 1.0);
    }
    m
}

/// Near -1/e on the sheets that see the branch point.
fn puiseux(t: &Target, s: &CBall) -> Option<CBall> {
    if !t.branches() {
        return None;
    }
    if !s.upper_abs().le_pow2(-6) {
        return None;
    }
    let two = s.mul_2exp(1);
    let p = if sign(&s.im) != 0 {
        let p = two.sqrt(80)?;
        if t.n == 1 { p.neg() } else { p }
    } else if t.real {
        let p = CBall::real(two.re.sqrt(80)?);
        if t.n == 1 { p.neg() } else { p }
    } else {
        // left of -1/e: both sheets have the same value, in the upper half plane
        CBall::new(Ball::zero(), two.re.neg().sqrt(80)?)
    };
    let f = C(crate::num::to_f64(&p.re), crate::num::to_f64(&p.im));
    let m = mu();
    let mut g = C(0.0, 0.0);
    for &c in m[1..].iter().rev() {
        g = g.mul(f).add(C(c, 0.0));
    }
    let v = exact_c(&p).mul(&g.ball(), 80);
    // (exact: the parts of v can be small)
    let small = (-crate::num::top(v.upper_abs())).max(0) as u64;
    Some(CBall::new(v.re.sub(&Ball::one(), small + 100), v.im))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Stop;

    /// Both starts are good to about 40 bits. (A bad one costs only time: `step` refuses it, and nothing else tells.)
    #[test]
    fn both_starts_are_near_the_value() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let near = -(-1f64).exp();
        for (k, x, y) in [
            (0i64, 1.0, 0.0), (0, 50.0, 0.0), (0, 0.4, 0.0), (0, -0.3, 0.0), (0, -0.25, 0.1), (0, 1e-9, 1e-7), (0, 1.0, 2.0), (0, -5.0, 0.0), (0, -5.0, -1.0),
            (0, near + 1e-4, 0.0), (0, near - 1e-4, 0.0), (0, near, 1e-3), (-1, near + 1e-4, 0.0), (-1, near, 1e-3), (1, near, -1e-3), (0, near - 1e-3, -1e-3),
            (-1, -0.1, 0.0), (-1, -1e-200, 0.0), (-1, -0.2, 0.01), (-1, -0.2, -0.01), (1, -0.2, 0.0), (1, 3.0, -1.0), (2, -0.1, 0.0), (-3, 1e200, 1.0),
            (70_000, 1.0, 1.0), (1 << 40, 1.0, 1.0), (-(1 << 50), -2.0, 0.0), (i64::MAX, 1e-10, 0.0),
        ] {
            let t = Target::new(k, &CBall::new(ball(x), ball(y)), stop).unwrap();
            let v = crate::step::solve(&t, 100, None, stop).unwrap().0;
            let mut starts = Starts::new(&t);
            let mut n = 0;
            while let Some(w) = starts.next(&t) {
                n += 1;
                let gap = CBall::new(w.re.sub(&v.re, 100), w.im.sub(&v.im, 100)).upper_abs();
                assert!(gap <= v.upper_abs().mul_2exp(-36), "start {n} for W_{k}({x:e} + {y:e} i): {w} for {v}");
            }
            assert_eq!(n, if t.real { 1 } else { 2 }, "W_{k}({x:e} + {y:e} i)");
        }
        // far out: log z + 2 pi i k is formed with 160 bits
        for (k, m, e) in [(0i64, 1i64, 1i64 << 30), (0, 1, -(1 << 30)), (-1, -1, -(1 << 30)), (2, -3, 1 << 30), (-2, -3, -(1 << 30))] {
            let t = Target::new(k, &CBall::real(Ball::exact(BigInt::from(m), e)), stop).unwrap();
            let v = crate::step::solve(&t, 100, None, stop).unwrap().0;
            let w = Starts::new(&t).next(&t).unwrap();
            let gap = CBall::new(w.re.sub(&v.re, 100), w.im.sub(&v.im, 100)).upper_abs();
            assert!(gap <= v.upper_abs().mul_2exp(-36), "W_{k}({m} 2^{e}): {w} for {v}");
        }
    }
}
