//! omega(z) in doubles (SPEC.md, section 2): a trial value, then Newton steps in w + log w = z whose residual is
//! formed in double-double numbers.

use crate::dd::{dd, frexp, ldexp, two_sum, Dd, PI};
use crate::Error;

type C = (f64, f64);

fn mul(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}

/// a/b, b scaled by its larger part; b != 0.
fn div(a: C, b: C) -> C {
    let (_, e) = frexp(b.0.abs().max(b.1.abs()));
    let b = (ldexp(b.0, -e), ldexp(b.1, -e));
    let n = b.0 * b.0 + b.1 * b.1;
    let q = mul(a, (b.0 / n, -b.1 / n));
    (ldexp(q.0, -e), ldexp(q.1, -e))
}

fn abs(a: C) -> f64 {
    a.0.hypot(a.1)
}

/// y - pi for a double y; pi has three parts here, so little is lost where they cancel.
fn minus_pi(y: f64) -> Dd {
    two_sum(y, -PI[0]) + dd(-PI[1], -PI[2])
}

/// omega(x) for a real x with |x| < 2^1000: the root of w + log w = x, in double-double.
/// For x < -745 the root is given as e^x 2^-k with the k returned.
fn real(x: f64) -> (Dd, i64) {
    if x < -40.0 {
        let (m, k) = Dd::from(x).exp_split();
        let q = ldexp(m.hi, k);
        return (m - dd(m.hi * q, 0.0), k);
    }
    let mut w = if x < -1.0 {
        let q = x.exp();
        q / (1.0 + q)
    } else if x < 3.0 {
        (1.0 + (x - 1.0) * 0.5 + (x - 1.0) * (x - 1.0) / 16.0).max(0.2)
    } else {
        x - x.ln()
    };
    for _ in 0..12 {
        let n = w * (1.0 + (x - w.ln() - w) / (1.0 + w));
        let done = (n - w).abs() <= 1e-9 * w;
        w = n;
        if done {
            break;
        }
    }
    let w = Dd::from(w);
    let r = (Dd::from(x) - w - w.ln()).hi;
    let t = r / (1.0 + w.hi);
    // third order: the next term is t^3/6 of w at most
    (w + dd(w.hi * t * (1.0 + 0.5 * t / (1.0 + w.hi)), 0.0), 0)
}

/// z - w - log w for y >= 0, w in the closed upper half plane and not 0.
fn residual(z: C, w: (Dd, Dd)) -> (Dd, Dd) {
    let (u, v) = w;
    let (_, e) = frexp(u.hi.abs().max(v.hi));
    let (us, vs) = (u.scale(-e), v.scale(-e));
    let us = if us.hi < 0.0 { -us } else { us };
    let n = us * us + vs * vs;
    let l = n.ln();
    let ln_abs = dd(0.5 * l.hi, 0.5 * l.lo) + Dd::from(2.0).ln() * Dd::from(e as f64);
    // the angle of (|u|, v)
    let g = vs.hi.atan2(us.hi);
    let (s, c) = Dd::from(g).sin_cos();
    let a = Dd::from(g) + (vs * c - us * s) / n.sqrt();
    let im = if u.hi >= 0.0 { Dd::from(z.1) - v - a } else { minus_pi(z.1) - v + a };
    (Dd::from(z.0) - u - ln_abs, im)
}

/// A trial value in the upper half plane, y > 0.
fn trial(x: f64, y: f64) -> C {
    let below = minus_pi(y).hi;
    let d = (x + 1.0, below);
    if abs(d) < 0.8 {
        // 1 + w = p - p^2/3 + p^3/36 + ..., p^2 = -2 (z + 1 - i pi), Im p > 0
        let (a, b) = (-2.0 * d.0, -2.0 * d.1);
        let m = abs((a, b));
        // the smaller part without cancellation
        let mut p = if a >= 0.0 {
            let s = (0.5 * (m + a)).sqrt();
            (s, if s == 0.0 { 0.0 } else { 0.5 * b / s })
        } else {
            let t = (0.5 * (m - a)).sqrt();
            (0.5 * b.abs() / t, if b < 0.0 { -t } else { t })
        };
        if p.1 < 0.0 {
            p = (-p.0, -p.1);
        }
        let p2 = mul(p, p);
        let p3 = mul(p2, p);
        return (-1.0 + p.0 - p2.0 / 3.0 + p3.0 / 36.0, p.1 - p2.1 / 3.0 + p3.1 / 36.0);
    }
    if below < 0.0 && x < 0.0 {
        let r = x.exp();
        let q = (r * y.cos(), r * y.sin());
        if x < -2.0 {
            return mul(q, (1.0 - q.0, -q.1));
        }
        return div(q, (1.0 + 0.7 * q.0, 0.7 * q.1));
    }
    if x < 0.0 && below < 1.0 {
        // beside the cut: omega is near the real u < -1 with u + log(-u) = x
        let mut u = x - (1.0 - x).ln();
        for _ in 0..3 {
            u -= (u + (-u).ln() - x) / (1.0 + 1.0 / u);
        }
        return (u, below / (1.0 + 1.0 / u));
    }
    if abs((x, y)) < 3.0 {
        // about z = 1, where omega = 1
        let t = (x - 1.0, y);
        let t2 = mul(t, t);
        return (1.0 + 0.5 * t.0 + t2.0 / 16.0, 0.5 * y + t2.1 / 16.0);
    }
    (x - abs((x, y)).ln(), y - y.atan2(x))
}

/// The value for y > 0 in general; None if the steps don't settle.
fn upper(x: f64, y: f64) -> Option<(Dd, Dd)> {
    let mut w = trial(x, y);
    if x < -2.0 || y > 4.0 || x > 0.0 {
        // away from the branch point, plain doubles first
        for _ in 0..8 {
            let a = abs(w);
            let im = if w.0 >= 0.0 { y - w.1.atan2(w.0) } else { minus_pi(y).hi + w.1.atan2(-w.0) };
            let r = (x - w.0 - a.ln(), im - w.1);
            let t = mul(r, div(w, (1.0 + w.0, w.1)));
            let n = (w.0 + t.0, w.1 + t.1);
            if !(n.1 > 0.0 && n.0.is_finite() && n.1.is_finite()) {
                break;
            }
            w = n;
            if abs(t) < 1e-9 * a {
                break;
            }
        }
    }
    let mut w = (Dd::from(w.0), Dd::from(w.1));
    for _ in 0..12 {
        let (rr, ri) = residual((x, y), w);
        let r = (rr.hi, ri.hi);
        let one = ((w.0 + Dd::from(1.0)).hi, w.1.hi);
        // t = r/(1 + w)^2 measures the step against the distance of the branch point
        let s = div(r, one);
        let t = div(s, one);
        let f = (1.0 + 0.5 * t.0, 0.5 * t.1);
        let d = mul(mul(s, (w.0.hi, w.1.hi)), f);
        w = (w.0 + Dd::from(d.0), w.1 + Dd::from(d.1));
        if !(w.1.hi > 0.0 && w.0.hi.is_finite() && w.1.hi.is_finite()) {
            return None;
        }
        // the error left is about |t|^3 |w (1 - 2 w)(1 + w)|/6 (SPEC.md, section 2)
        if abs(t) < 1e-9 {
            return Some(w);
        }
    }
    None
}

/// omega(re + i im) = W_K(z)(e^z), K(z) = ceil((Im z - pi)/(2 pi)). The imaginary part of a real value has the sign
/// of `im`. Values below the doubles round to 0.
pub fn wright_omega(re: f64, im: f64) -> Result<(f64, f64), Error> {
    if !re.is_finite() || !im.is_finite() {
        return Err(Error::NotFinite);
    }
    let (y, sign) = (im.abs(), if im.is_sign_negative() { -1.0 } else { 1.0 });
    if re.abs().max(y) > 2f64.powi(900) && (re > 0.0 || minus_pi(y).hi > 0.0) {
        // omega = z - log omega, and log omega = log z up to |z|^-1 log |z|
        let l = (0.25 * re).hypot(0.25 * y).ln() + 4f64.ln();
        let v = if re >= 0.0 { y - y.atan2(re) } else { minus_pi(y).hi + y.atan2(-re) };
        return Ok((re - l, sign * v));
    }
    if y < 2f64.powi(-60) {
        // omega(x + iy) = omega(x) + i y omega'(x), omega' = omega/(1 + omega); the next terms are below 2^-119
        let (w, k) = real(re.max(-1e6)); // (below -10^6 the value is far below the doubles)
        let d = if k == 0 { w / (w + Dd::from(1.0)) } else { w };
        let (m, e) = frexp(y);
        let v = if y == 0.0 { 0.0 } else { ldexp((d * Dd::from(m)).hi, k + e) };
        return Ok((ldexp(w.hi, k), sign * v));
    }
    if re < -40.0 && minus_pi(y).hi < 0.0 {
        // q - q^2 with q = e^z, |q| < 2^-57
        let (m, k) = Dd::from(re.max(-1e6)).exp_split();
        let (s, c) = if y > 2.0 {
            let (s, c) = (-minus_pi(y)).sin_cos();
            (s, -c)
        } else {
            Dd::from(y).sin_cos()
        };
        let (a, b) = (m * c, m * s);
        let q = mul((a.hi, b.hi), (ldexp(a.hi, k), ldexp(b.hi, k)));
        let (a, b) = (a - Dd::from(q.0), b - Dd::from(q.1));
        return Ok((ldexp(a.hi, k), sign * ldexp(b.hi, k)));
    }
    if let Some((u, v)) = upper(re, y) {
        return Ok((u.hi, sign * v.hi));
    }
    crate::ball::omega_f64(re, y).map(|(u, v)| (u, sign * v))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// y - pi beside pi, to all three parts of pi: pi - 3.141592653589793 = 1.2246467991473531772...e-16, whose
    /// nearest double and the rest of it (mpmath) are written here.
    #[test]
    fn distance_from_pi() {
        let d = minus_pi(std::f64::consts::PI);
        assert_eq!(d.hi, -REST[0]);
        assert!((d.lo + REST[1]).abs() < 1e-48, "{d:?}");
    }
    const REST: [f64; 2] = [1.2246467991473532e-16, -2.9947698097183397e-33];
}
