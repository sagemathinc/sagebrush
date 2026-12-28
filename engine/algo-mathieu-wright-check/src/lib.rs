//! Checks one claimed double (or a pair for omega) against the definition. Nothing is shared with the pack but the
//! engine's integers. See SPEC.md, section 7.
//!
//! omega: Newton's method from the claimed value in 320-bit numbers finds a root of w + log w = z with the principal
//! logarithm. For a double z that isn't on the lines Im z = +-pi (no double is) the root is unique and is omega(z)
//! (Corless and Jeffrey, 2002, Section 2.1), so it doesn't matter how it was found.
//!
//! Phi: the sum of the series, x^k and k! by multiplication, Gamma from the incomplete gamma function
//! Gamma(z) = N^z e^-N sum_j N^j/(z (z + 1) ... (z + j)) + (less than 2 N^(z-1) e^-N), 1 <= z < 2.

mod float;
use float::{pi, Float};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    /// The claimed value is within the tolerance.
    Right,
    Wrong,
    /// Outside what this check can do.
    Undecided,
}

fn verdict(ok: bool) -> Verdict {
    if ok { Verdict::Right } else { Verdict::Wrong }
}

type C = (Float, Float);

fn cmul(a: &C, b: &C) -> C {
    (a.0.mul(&b.0).sub(&a.1.mul(&b.1)), a.0.mul(&b.1).add(&a.1.mul(&b.0)))
}

fn cdiv(a: &C, b: &C) -> C {
    let n = b.0.mul(&b.0).add(&b.1.mul(&b.1));
    let q = cmul(a, &(b.0.clone(), b.1.neg()));
    (q.0.div(&n), q.1.div(&n))
}

fn norm(a: &C) -> Float {
    a.0.mul(&a.0).add(&a.1.mul(&a.1)).sqrt()
}

/// |claimed - omega(re + i im)| <= tol |omega|, tol >= 2^-200.
pub fn check_omega(re: f64, im: f64, claimed: (f64, f64), tol: f64) -> Verdict {
    let (Some(x), Some(y)) = (Float::from(re), Float::from(im)) else { return Verdict::Undecided };
    let (Some(u), Some(v), Some(tol)) = (Float::from(claimed.0), Float::from(claimed.1), Float::from(tol)) else {
        return Verdict::Wrong;
    };
    if re < -700.0 {
        return Verdict::Undecided; // the value can be below the normal doubles
    }
    let w0: C = (u, v);
    if w0.0.is_zero() && w0.1.is_zero() {
        return Verdict::Wrong; // omega has no zero, and here it is above 2^-1022
    }
    // the claimed value, or if that leads nowhere: e^z, z - log z, 1 + (z - 1)/2
    let one = Float::int(1);
    let z = (x.clone(), y.clone());
    let r = if re < 700.0 { x.exp() } else { one.clone() };
    let half = im.clamp(-3.2, 3.2);
    let starts = [
        w0.clone(),
        (r.mul(&Float::from(half.cos()).unwrap_or(one.clone())), r.mul(&Float::from(half.sin()).unwrap_or(one.clone()))),
        (x.sub(&norm(&z).add(&one).ln()), y.sub(&Float::from(half * 0.9).unwrap_or(one.clone()))),
        (x.add(&one).shift(-1), y.shift(-1)),
    ];
    for w in starts {
        if let Some(w) = root(&z, w) {
            let d = norm(&(w.0.sub(&w0.0), w.1.sub(&w0.1)));
            return verdict(!tol.mul(&norm(&w)).less(&d));
        }
    }
    Verdict::Undecided
}

/// Newton's method for w + log w = z; a w with a residual that is 0 to 220 bits against a slope above 2^-30.
fn root(z: &C, mut w: C) -> Option<C> {
    let one = Float::int(1);
    for _ in 0..100 {
        if w.0.is_zero() && w.1.is_zero() {
            return None;
        }
        let r = (
            z.0.sub(&w.0).sub(&norm(&w).ln()),
            z.1.sub(&w.1).sub(&Float::angle(&w.0, &w.1)),
        );
        let d = (w.0.add(&one), w.1.clone());
        if d.0.is_zero() && d.1.is_zero() {
            return None;
        }
        let step = cmul(&cdiv(&r, &d), &w);
        let small = norm(&step).top() < norm(&w).top() - 220;
        w = (w.0.add(&step.0), w.1.add(&step.1));
        if norm(&w).top() > 5000 {
            return None; // far above every double
        }
        if small {
            return Some(w);
        }
    }
    None
}

/// 1/Gamma(z) for 0 <= z <= 6000.
fn inverse_gamma(z: &Float) -> Float {
    let one = Float::int(1);
    // z = y + n with y in [1, 2)
    let n = z.floor() - 1;
    let y = z.sub(&Float::int(n));
    let big = Float::int(200);
    // N^y e^-N sum_j N^j/(y (y + 1) ... (y + j))
    let mut t = one.div(&y);
    let mut s = t.clone();
    for j in 1..2000 {
        t = t.mul(&big).div(&y.add(&Float::int(j)));
        s = s.add(&t);
        if j > 200 && t.top() < s.top() - 300 {
            break;
        }
    }
    let g = y.mul(&big.ln()).sub(&big).exp().mul(&s);
    let mut p = one.clone();
    if n < 0 {
        // Gamma(y) = z Gamma(z), y = z + 1
        return z.div(&g);
    }
    for j in 0..n {
        p = p.mul(&y.add(&Float::int(j)));
    }
    one.div(&g.mul(&p))
}

/// Phi(a, b; x), or None if it needs more than 5000 terms or an a k + b above 6000.
fn phi(a: f64, b: f64, x: f64) -> Option<Float> {
    let (fa, fb, fx) = (Float::from(a)?, Float::from(b)?, Float::from(x)?);
    if a < 0.0 || b < 0.0 || x < 0.0 || !(b <= 6000.0) {
        return None;
    }
    if b == 0.0 && (a == 0.0 || x == 0.0) {
        return Some(Float::int(0)); // every term has the factor 1/Gamma(0)
    }
    let mut sum = Float::int(0);
    let mut power = Float::int(1); // x^k/k!
    let mut last = Float::int(0);
    let g0 = inverse_gamma(&fb);
    for k in 0..5000i64 {
        let z = fa.mul(&Float::int(k)).add(&fb);
        let t = if a == 0.0 {
            power.mul(&g0)
        } else {
            if a * k as f64 + b > 6000.0 {
                return None;
            }
            power.mul(&inverse_gamma(&z))
        };
        sum = sum.add(&t);
        if x == 0.0 {
            return Some(sum);
        }
        // the quotients of terms fall: once one is below 1/2 the tail is less than the last term
        if !last.is_zero() && t.shift(1).less(&last) && t.top() < sum.top() - 210 {
            return Some(sum);
        }
        last = t;
        power = power.mul(&fx).div(&Float::int(k + 1));
    }
    None
}

/// |claimed - Phi(a, b; x)| <= tol Phi, tol >= 2^-200.
pub fn check_phi(a: f64, b: f64, x: f64, claimed: f64, tol: f64) -> Verdict {
    let Some(v) = phi(a, b, x) else { return Verdict::Undecided };
    let (Some(c), Some(tol)) = (Float::from(claimed), Float::from(tol)) else {
        // infinity is right above the largest double
        return if claimed == f64::INFINITY { verdict(v.top() > 1024) } else { Verdict::Wrong };
    };
    verdict(!tol.mul(&v).less(&c.sub(&v).abs()))
}

/// |claimed - log Phi| <= tol |log Phi|, tol >= 2^-60; Undecided if |log Phi| < 2^-100 without being 0.
pub fn check_log_phi(a: f64, b: f64, x: f64, claimed: f64, tol: f64) -> Verdict {
    let Some(v) = phi(a, b, x) else { return Verdict::Undecided };
    if v.is_zero() {
        return verdict(claimed == f64::NEG_INFINITY);
    }
    let l = v.ln();
    let (Some(c), Some(tol)) = (Float::from(claimed), Float::from(tol)) else { return Verdict::Wrong };
    if l.top() < -100 {
        // 1/Gamma(1) and 1/Gamma(2) are 1
        let exact = x == 0.0 && (b == 1.0 || b == 2.0);
        return if exact { verdict(claimed == 0.0) } else { Verdict::Undecided };
    }
    verdict(!tol.mul(&l.abs()).less(&c.sub(&l).abs()))
}

/// For tests of the check itself: pi as a double.
pub fn pi_f64() -> f64 {
    let p = pi().shift(52).floor();
    p as f64 / (1u64 << 52) as f64
}
