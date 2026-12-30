//! Hankel's integral on a parabola through the saddle, by the trapezoidal rule (SPEC.md, section 3).

use crate::dd::{dd, inverse_factorials, two_prod, Dd, PI};
use crate::Error;

const P1: f64 = PI[0];

/// The saddle: s = b + a P with P = x s^-a. `lax` is log(a x), -infinity for a x = 0; b > 0 there.
/// Returns s and s - b = a P.
pub fn saddle(a: f64, b: f64, lax: f64) -> (f64, f64) {
    if lax == f64::NEG_INFINITY {
        return (b, 0.0);
    }
    // t = log(s - b): t + a log(b + e^t) = log(a x); the left side is convex with slopes from 1 to 1 + a, and both
    // starting values are above the root
    let mut t = lax / (1.0 + a);
    if b > 0.0 {
        t = t.min(lax - a * b.ln());
    }
    for _ in 0..60 {
        let e = t.exp();
        let s = b + e;
        let f = t + a * s.ln() - lax;
        let n = t - f / (1.0 + a * (e / s));
        if !n.is_finite() || s == 0.0 {
            break;
        }
        let done = (n - t).abs() <= 1e-9 * (1.0 + t.abs());
        t = n;
        if done {
            break;
        }
    }
    ((b + t.exp()).min(f64::MAX), t.exp())
}

/// s0 and P = x s0^-a for a, b, x >= 0, not both b = 0 and a x = 0.
pub fn saddle_and_p(a: f64, b: f64, x: f64) -> (f64, f64) {
    let lax = if a > 0.0 && x > 0.0 { a.ln() + x.ln() } else { f64::NEG_INFINITY };
    let (s0, ap) = saddle(a, b, lax);
    let p = if x == 0.0 || a == 0.0 {
        x
    } else if a >= 1.0 {
        ap / a
    } else {
        (x.ln() - a * s0.ln()).exp()
    };
    (s0, p)
}

/// The parabola s = s0 (1 + i u)^2 and what belongs to it: p = x s0^-a, rho = s0 - b - a p.
pub struct Contour {
    pub a: f64,
    pub b: f64,
    pub s0: f64,
    pub p: f64,
    pub rho: f64,
}

/// e^-y - 1 + y for y >= 0.
fn exp_rest(y: f64) -> f64 {
    if y < 0.3 {
        // sum_(j>=2) (-y)^j/j!
        let mut t = 1.0;
        for j in (3..=14).rev() {
            t = 1.0 - t * y / j as f64;
        }
        0.5 * y * y * t
    } else {
        (-y).exp_m1() + y
    }
}

/// t - sin t.
fn sin_rest(t: f64) -> f64 {
    if t.abs() < 1.0 {
        let t2 = t * t;
        let mut s = 1.0;
        for j in (2..=9).rev() {
            s = 1.0 - s * t2 / ((2 * j) * (2 * j + 1)) as f64;
        }
        t * t2 / 6.0 * s
    } else {
        t - t.sin()
    }
}

/// u - atan u for u >= 0.
fn atan_rest(u: f64) -> f64 {
    if u < 0.25 {
        let u2 = u * u;
        let mut s = 0.0;
        for j in (1..=14).rev() {
            s = 1.0 / (2 * j + 1) as f64 - s * u2;
        }
        u * u2 * s
    } else {
        u - u.atan()
    }
}

/// The three rests above in double-double, with a relative error of about 2^-99.
pub fn exp_rest_dd(y: Dd) -> Dd {
    if y.hi >= 1.0 {
        let (m, k) = (-y).exp_split();
        return m.scale(k) - Dd::from(1.0) + y;
    }
    // sum_(j>=2) (-y)^j/j!
    let f = inverse_factorials();
    let n = if y.hi < 0.01 { 14 } else { 31 };
    let mut s = f[n];
    for j in (2..n).rev() {
        s = f[j] - s * y;
    }
    s * y * y
}

pub fn sin_rest_dd(t: Dd) -> Dd {
    if t.hi.abs() >= 1.0 {
        return t - t.sin_cos().0;
    }
    let (f, t2) = (inverse_factorials(), t * t);
    let mut s = f[29];
    for j in (1..14).rev() {
        s = f[2 * j + 1] - s * t2;
    }
    s * t2 * t
}

pub fn atan_rest_dd(u: Dd) -> Dd {
    if u.hi >= 0.25 {
        return u - Dd::atan(u);
    }
    let u2 = u * u;
    let n = if u.hi < 0.01 { 9 } else { 28 };
    let mut s = Dd::from(0.0);
    for j in (1..=n).rev() {
        s = Dd::from(1.0) / Dd::from((2 * j + 1) as f64) - s * u2;
    }
    s * u2 * u
}

impl Contour {
    /// H(q) of SPEC.md, (5): log of the bound of |G| on Im w = 1 - q, without sqrt(pi/s0).
    fn height(&self, q: f64) -> f64 {
        let l = q.ln();
        self.s0 * (q - 1.0) * (q + 1.0) + self.p * (-2.0 * self.a * l).exp_m1() - (2.0 * self.b - 1.0) * l
    }

    /// The largest step (up to a coarse search over the shift) for which the bound (6) of the error is about
    /// e^-lam sqrt(pi/s0) for each side.
    fn step(&self, lam: f64, k: f64) -> f64 {
        let d0 = (lam / (2.0 * k)).sqrt();
        let side = |sign: f64, start: f64| {
            let (mut d, mut best) = (start, 0.0);
            for _ in 0..40 {
                let h = 2.0 * P1 * d / (lam + self.height(1.0 + sign * d).max(0.0));
                if h < best {
                    break;
                }
                best = h;
                d *= 0.85;
            }
            best
        };
        side(1.0, 1.3 * d0).min(side(-1.0, d0.min(0.95)))
    }

    /// The bound (6) of |h sum G(jh) - integral G|.
    pub fn trapezoid_error(&self, h: f64) -> f64 {
        // near the saddle H(1 + d) is about 2 K d^2 and the best shift pi/(2 K h), which may be far below 1; any shift
        // gives a bound, so the search may start anywhere above it
        let start = 4.0 * P1 / (h * (self.s0 + self.a * (self.a * self.p)));
        let side = |sign: f64| {
            let mut best = f64::INFINITY;
            let mut d: f64 = start.min(if sign < 0.0 { 0.95 } else { 4.0 });
            for _ in 0..200 {
                let e = self.height(1.0 + sign * d) - 2.0 * P1 * d / h;
                if e < 0.0 && e.is_finite() {
                    if e > best {
                        break;
                    }
                    best = e;
                }
                d *= 0.9;
            }
            best
        };
        // 1/(e^X - 1) <= 1.01 e^-X for X >= 5; X > 5 as the bounds used are far below 1
        1.01 * (P1 / self.s0).sqrt() * (side(1.0).exp() + side(-1.0).exp())
    }

    /// An estimate of the integral of G over the real line with the relative error of the rule below `tol`
    /// (rounding apart).
    pub fn integral(&self, tol: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        let Contour { a, s0, p, .. } = *self;
        let k = s0 + a * (a * p);
        let size = (0.5 * P1 / k).sqrt();
        let lam = -(0.4 * tol).ln() + 0.5 * (2.0 * k / s0).ln();
        let mut h = self.step(lam, k);
        for _ in 0..8 {
            if !(h > 0.0 && h.is_finite()) {
                return Err(Error::Limit);
            }
            let sum = self.sum(h, tol * size, cancel)?;
            if self.trapezoid_error(h) <= tol * sum {
                return Ok(sum);
            }
            // (the integral is much smaller than at a saddle that carries it all)
            h *= 0.85;
        }
        Err(Error::Limit)
    }

    /// h sum_j G(jh), the tail left out being below `cut`.
    fn sum(&self, h: f64, cut: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        let Contour { a, s0, p, rho, .. } = *self;
        let stop = (cut * 0.25).ln() + (2.0 * s0 * h).ln();
        let mut total = 0.0;
        let mut comp = 0.0;
        for j in 1u64..1 << 24 {
            if j % 64 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let u = j as f64 * h;
            let u2 = u * u;
            let l = u2.ln_1p();
            let phi = 2.0 * u.atan();
            let (y, t) = (a * l, a * phi);
            let e = (-y).exp();
            let sh = (0.5 * t).sin();
            let re = -s0 * (u2 + l) + p * (exp_rest(y) - 2.0 * e * sh * sh) + rho * l;
            let im = 2.0 * s0 * atan_rest(u) + p * (sin_rest(t) - (-y).exp_m1() * t.sin()) + rho * phi;
            let v = re.exp() * (im.cos() - u * im.sin());
            // Neumaier's sum
            let n: f64 = total + v;
            comp += if total.abs() >= v.abs() { (total - n) + v } else { (v - n) + total };
            total = n;
            if self.ends(u2, stop) {
                return Ok(h * (1.0 + 2.0 * (total + comp)));
            }
        }
        Err(Error::Limit)
    }

    /// Whether the nodes beyond u may be left out: both parts of the tail in SPEC.md, (7), times 2 s0 u, are below
    /// e^stop.
    fn ends(&self, u2: f64, stop: f64) -> bool {
        let Contour { a, b, s0, p, .. } = *self;
        if s0 * u2 < 5.0 && p < 5.0 {
            return false; // (7) can't be small
        }
        let l = u2.ln_1p();
        let t = 2.0 * a * u2.sqrt().atan();
        // log of the bound, if P (E cos - 1) <= P (c E - 1) from here on; r = 1 - c, and c E - 1 = c (E - 1) - r, as
        // 1 taken from c E itself would leave an error of P 2^-53
        let tail = |u2: f64, l: f64, r: f64| -s0 * u2 - (b - 0.5) * l + p * ((1.0 - r) * (-a * l).exp_m1() - r);
        if t < 2.0 * P1 {
            // up to the next maximum of cos(a phi), then what lies beyond it
            if tail(u2, l, if t < P1 { (2.0 * (0.5 * t).sin().powi(2)).min(1.0) } else { 0.0 }) >= stop {
                return false;
            }
            let next = (2.0 * P1 - t).max(t) / a;
            if next >= P1 {
                return true;
            }
            let u = (0.5 * next).tan();
            tail(u * u, (u * u).ln_1p(), 0.0) < stop
        } else {
            tail(u2, l, 0.0) < stop
        }
    }

    /// The integral with P and rho in double-double, and an estimate of its relative error: 2^-98 each for the rule and
    /// the nodes left out, and for rounding 2^-98 of the parts of the exponent, added up over the nodes.
    pub fn integral_dd(&self, p: Dd, rho: Dd, cancel: &mut dyn FnMut() -> bool) -> Result<(Dd, f64), Error> {
        let tol = 2f64.powi(-98);
        let k = self.s0 + self.a * (self.a * self.p);
        let size = (0.5 * P1 / k).sqrt();
        let two = Dd::from(2.0);
        let mut h = self.step(-(0.4 * tol).ln() + 0.5 * (2.0 * k / self.s0).ln(), k);
        for _ in 0..8 {
            if !(h > 0.0 && h.is_finite()) {
                return Err(Error::Limit);
            }
            let stop = (tol * size * 0.25).ln() + (2.0 * self.s0 * h).ln();
            let mut total = Dd::from(0.5);
            let mut parts = 0.5;
            let mut j = 0.0;
            loop {
                j += 1.0;
                if j > 1e5 {
                    return Err(Error::Limit);
                }
                if j % 16.0 == 0.0 && cancel() {
                    return Err(Error::Cancelled);
                }
                let u = two_prod(j, h);
                let u2 = u * u;
                let l = u2.ln_1p();
                let au = atan_rest_dd(u);
                let phi = Dd::from(2.0) * (u - au);
                let (s0, a) = (Dd::from(self.s0), Dd::from(self.a));
                let (y, t) = (a * l, a * phi);
                if y.hi > 600.0 || t.hi > 1e6 {
                    return Err(Error::Limit);
                }
                let (m, e) = (-y).exp_split();
                let e = m.scale(e);
                // each part of (3) without cancellation: an error of 2^-104 in the brackets would be multiplied by P
                let (sh, ch) = dd(0.5 * t.hi, 0.5 * t.lo).sin_cos();
                let (r1, r2) = (exp_rest_dd(y), two * e * sh * sh);
                let r3 = s0 * (u2 + l);
                let re = p * (r1 - r2) - r3 + rho * l;
                let (i1, i2) = (sin_rest_dd(t), (y - r1) * (two * sh * ch));
                let im = two * s0 * au + p * (i1 + i2) + rho * phi;
                if re.hi > -100.0 {
                    if im.hi.abs() > 1e6 {
                        return Err(Error::Limit);
                    }
                    let (m, e) = re.exp_split();
                    let (si, ci) = im.sin_cos();
                    let v = m.scale(e);
                    total = total + v * (ci - u * si);
                    let all = p.hi * (r1.hi + r2.hi + i1.hi + i2.hi.abs())
                        + (r3 + two * s0 * au).hi
                        + rho.hi.abs() * (l.hi + phi.hi);
                    parts += v.hi * (1.0 + u.hi) * (1.0 + all);
                }
                if self.ends(u2.hi, stop) {
                    break;
                }
            }
            let sum = Dd::from(2.0) * total * Dd::from(h);
            if self.trapezoid_error(h) <= tol * sum.hi {
                return Ok((sum, tol * (2.0 + parts / total.hi)));
            }
            h *= 0.85;
        }
        Err(Error::Limit)
    }
}

pub struct Prefactor {
    pub f0: Dd,
    /// an estimate of the error of f0
    pub err: f64,
    pub contour: Contour,
}

/// f0 = s0 + P - b log s0 in double-double, and the contour.
/// `lx` is log x (None for x = 0).
pub fn prefactor(a: f64, b: Dd, lx: Option<Dd>, s0: f64) -> Prefactor {
    let ls = Dd::from(s0).ln();
    let s = Dd::from(s0);
    let (p, w) = match lx {
        None => (Dd::from(0.0), 0.0),
        Some(lx) => {
            let t = ls * Dd::from(a);
            let e = lx - t;
            let p = if e.hi < -700.0 || e.hi > 700.0 {
                Dd::from(if e.hi < 0.0 { 0.0 } else { f64::INFINITY })
            } else {
                let (m, k) = e.exp_split();
                m.scale(k)
            };
            (p, lx.hi.abs() + t.hi.abs())
        }
    };
    let bl = b * ls;
    let f0 = s + (p - bl);
    let rho = (s - b) - p * Dd::from(a);
    let err = 2f64.powi(-97) * (s0 + bl.hi.abs() + p.hi * (1.0 + w));
    Prefactor { f0, err, contour: Contour { a, b: b.hi, s0, p: p.hi, rho: rho.hi } }
}

/// a + b + 1 or b + 1.
pub fn raised(a: f64, b: f64) -> Dd {
    crate::dd::two_sum(a, b) + dd(1.0, 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bound (6) holds for steps so large that the error shows, and isn't far too large.
    #[test]
    fn the_bound_holds() {
        let never = &mut || false;
        let (mut cases, mut worst) = (0, 0.0f64);
        for a in [0.01, 0.3, 1.0, 2.5, 5.0, 30.0] {
            for b in [1.0, 1.5, 4.0, 50.0] {
                for p in [0.01, 0.5, 3.0, 40.0, 1000.0] {
                    let s0: f64 = b + a * p;
                    if a > 5.0 && s0 < 2.0 * a * a {
                        continue;
                    }
                    let c = Contour { a, b, s0, p, rho: 0.0 };
                    let k = s0 + a * a * p;
                    let size = (0.5 * P1 / k).sqrt();
                    let exact = c.integral(2f64.powi(-50), never).unwrap();
                    let base = c.step(37.0, k);
                    for f in [1.2, 1.5, 2.0, 2.5] {
                        let h = base * f;
                        let e = (c.sum(h, 1e-17 * size, never).unwrap() - exact).abs();
                        let bound = c.trapezoid_error(h);
                        if bound < 0.01 * size && bound > 1e-13 * size {
                            assert!(e <= bound + 1e-14 * size, "{a} {b} {p} {f}: {e:e} {bound:e}");
                            worst = worst.max(e / bound);
                            cases += 1;
                        }
                    }
                }
            }
        }
        println!("the bound (6): {cases} cases, largest error/bound {worst:.3}");
        assert!(cases > 100 && worst > 1e-3);
    }
    /// The nodes end where the exponent of (7) reaches `stop`, also if P is above 2^53: at a = 1, b = P, s0 = 2 P that is
    /// -(2 + 1 + 2 + 1) P u^2 up to a relative error u^2.
    #[test]
    fn the_nodes_end_at_the_right_place() {
        for j in [30, 50, 54, 56, 58, 60, 70, 79] {
            let p = 2f64.powi(j);
            let c = Contour { a: 1.0, b: p, s0: 2.0 * p, p, rho: 0.0 };
            for i in 1..200 {
                let u2 = 0.1 * i as f64 / p;
                let exponent = 6.0 * p * u2;
                if (exponent - 60.0).abs() > 0.01 {
                    assert_eq!(c.ends(u2, -60.0), exponent > 60.0, "2^{j} {exponent}");
                }
            }
        }
    }
    /// The estimate of error is 2^-98 (2 + M) as SPEC.md, section 4, says; M from check/estimate.py (mpmath).
    #[test]
    fn the_estimate_is_the_formula() {
        for (a, b, p, m) in [(0.5, 1000.0, 1000.0, 1.52408), (2.0, 300.0, 500.0, 1.52595), (1.0, 1e6, 1e6, 1.50064)] {
            let c = Contour { a, b, s0: b + a * p, p, rho: 0.0 };
            let (_, err) = c.integral_dd(Dd::from(p), Dd::from(0.0), &mut || false).unwrap();
            assert!((err * 2f64.powi(98) - 2.0 - m).abs() < 1e-3, "{a} {b} {p}: {}", err * 2f64.powi(98));
        }
    }
    /// The bound's search reaches the shifts that count for a narrow integrand (K to 2^80), where the integral is
    /// sqrt(pi/(2K)) but for a part of the order 1/s0.
    #[test]
    fn narrow_integrals() {
        for j in [50, 62, 66, 80] {
            let p = 2f64.powi(j);
            let c = Contour { a: 1.0, b: p, s0: 2.0 * p, p, rho: 0.0 };
            let v = c.integral(2f64.powi(-57), &mut || false).unwrap();
            assert!((v / (P1 / (6.0 * p)).sqrt() - 1.0).abs() < 1e-13, "2^{j}");
        }
    }
}
