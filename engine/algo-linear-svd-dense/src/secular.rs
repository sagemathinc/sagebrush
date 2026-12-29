//! The secular equation of a rank-one SVD update: the roots of
//!   f(s) = 1/rho + sum_j w_j / (d_j^2 - s^2),   0 = d_0 < d_1 < ... < d_{k-1},  w_j = z_j^2 > 0,  sum w_j = 1,
//! one in each (d_i, d_{i+1}), and the last in (d_{k-1}, sqrt(d_{k-1}^2 + rho)).
//!
//! A root is kept as its distance mu from the nearer pole, so that every d_j - s = (d_j - d_p) - mu and d_j + s has a
//! small relative error (Gu and Eisenstat 1995). Each step replaces f by a rational function with the interval's two
//! poles that has f's value and slope: with the near pole's own weight (Li 1993, the fixed-weight method) or, after a step
//! that didn't bring |f| down to a tenth, with the slopes of the two sides matched one by one (his Middle Way); as his
//! hybrid scheme does. The last root, with both poles on one side, has as its other method a single pole with 1/rho - f's value
//! and slope. The first guesses of all roots but the last, the two-pole steps with their quadratic equations, the Newton step in place of one with the wrong sign,
//! the kind of stopping test and the test for a slow step are those of LAPACK's dlasd4 (PROVENANCE.md). Its steps with three
//! poles are not here. A bracket makes it end: see [`MAX_STEPS`].

use crate::types::SvdError;

const EPS: f64 = f64::EPSILON / 2.0;
/// Rational steps taken on trust; they usually need three to six.
const FREE: usize = 8;
/// The most evaluations of f a root can take. The bracket [lo, hi] holds mu's of one sign, and N doubles lie strictly
/// between its ends, N < 2^63. Every evaluation is strictly inside and becomes an end, so N falls. After the free
/// steps, when N has not halved over two steps, the next point is one a little past the root the model gives (steps
/// from one side only leave the bracket long; this one usually ends that), and when it still hasn't, the one after is
/// the middle one of the N doubles ([`middle`]), which halves it. So N halves at least once in any four steps, and
/// reaches 0, where the loop ends, after at most FREE + 4 * 63 + 1 of them, whatever the values of f were.
pub(crate) const MAX_STEPS: usize = FREE + 4 * 63 + 1;

/// f, its derivative with respect to s^2, and the sum of its terms' absolute values, at s = d_p + mu.
#[derive(Clone, Copy)]
struct Value {
    w: f64,
    dw: f64,
    /// the part of dw from the poles on the other side of the root than d_p
    far: f64,
    abs: f64,
}

/// Sums of w_j / D_j, w_j / D_j^2 and |w_j / D_j| for D_j = d_j^2 - s^2.
#[inline]
fn sums(d: &[f64], w: &[f64], dp: f64, mu: f64) -> (f64, f64) {
    let (mut s, mut t) = ([0.0f64; 4], [0.0f64; 4]);
    let (mut cd, mut cw) = (d.chunks_exact(4), w.chunks_exact(4));
    for (d, w) in (&mut cd).zip(&mut cw) {
        for l in 0..4 {
            let q = 1.0 / (((d[l] - dp) - mu) * ((d[l] + dp) + mu));
            let v = w[l] * q;
            s[l] += v;
            t[l] += v * q;
        }
    }
    for (d, w) in cd.remainder().iter().zip(cw.remainder()) {
        let q = 1.0 / (((d - dp) - mu) * ((d + dp) + mu));
        s[0] += w * q;
        t[0] += w * q * q;
    }
    ((s[0] + s[1]) + (s[2] + s[3]), (t[0] + t[1]) + (t[2] + t[3]))
}

/// The i-th root: returns s and fills `prod[j]` with d_j^2 - s^2 to a small relative error.
pub(crate) fn root(d: &[f64], w: &[f64], rho: f64, i: usize, prod: &mut [f64]) -> Result<f64, SvdError> {
    let k = d.len();
    let rinv = 1.0 / rho;
    let last = i + 1 == k;
    let split = i + 1; // terms before it are negative, the others positive
    let eval = |dp: f64, mu: f64, p_right: bool| -> Value {
        let (a, da) = sums(&d[..split], &w[..split], dp, mu);
        let (b, db) = sums(&d[split..], &w[split..], dp, mu);
        Value { w: rinv + a + b, dw: da + db, far: if p_right { da } else { db }, abs: rinv - a + b }
    };
    // the origin p, the bracket [lo, hi] for mu (f(lo) < 0 < f(hi)), and the first guess
    let p;
    let (mut lo, mut hi);
    let mut mu;
    // the interval's other pole
    let q;
    if last {
        p = i;
        q = i - 1;
        // (at the root, w_p / (s^2 - d_p^2) is one of positive terms that add up to 1 / rho)
        lo = 0.5 * shift_of(d[i], w[i] * rho);
        hi = rho / (d[i] + (d[i] * d[i] + rho).sqrt());
        hi += 4.0 * EPS * hi;
        mu = 0.5 * rho / (d[i] + (d[i] * d[i] + 0.5 * rho).sqrt());
    } else {
        let (a, b) = (d[i], d[i + 1]);
        let gap = (b - a) * (b + a);
        let mid = 0.5 * gap / (a + (a * a + 0.5 * gap).sqrt());
        let v = eval(a, mid, false);
        // f at the middle without the two poles
        let near = 1.0 / (-mid * (a + a + mid));
        let far = 1.0 / (((b - a) - mid) * (a + b + mid));
        let c = v.w - w[i] * near - w[i + 1] * far;
        // (and here at most the terms of the other sign and 1 / rho, all of them at most what they are in the middle or
        // smaller: half of that distance is on the pole's side of the root)
        let bb;
        if v.w >= 0.0 {
            (p, q) = (i, i + 1);
            (lo, hi) = (0.5 * shift_of(a, w[i] / v.abs), mid);
            bb = w[i] * gap;
            mu = quadratic(c, c * gap + w[i] + w[i + 1], bb);
        } else {
            (p, q) = (i + 1, i);
            (lo, hi) = (mid - (b - a), 0.5 * shift_of(b, -w[i + 1] / v.abs));
            bb = -w[i + 1] * gap;
            mu = quadratic(c, -c * gap + w[i] + w[i + 1], bb);
        }
        mu = shift_of(d[p], mu);
    }
    let dp = d[p];
    let nk = k as f64;
    let mut prev = f64::INFINITY;
    let mut other = false;
    let mut done = false;
    // the doubles between the ends when the current pair of steps began, and how many steps ago that was
    let (mut inside, mut since) = (u64::MAX, 0);
    if !(mu > lo && mu < hi) {
        mu = middle(lo, hi);
    }
    for step in 0..MAX_STEPS {
        #[cfg(test)]
        STEPS.with(|x| x.set(x.get().max(step + 1)));
        let v = eval(dp, mu, q < p && !last);
        let aw = v.w.abs();
        // (next to a pole the terms can overflow: then f has the pole's sign, and is no root)
        if v.abs.is_finite() && (aw <= 8.0 * EPS * v.abs || (aw <= nk * EPS * v.abs && aw >= 0.25 * prev)) {
            done = true;
            break;
        }
        if v.w < 0.0 {
            lo = mu;
        } else {
            hi = mu;
        }
        let left = between(lo, hi);
        if left == 0 {
            // f changes sign between two neighbouring doubles, and mu is one of them
            done = true;
            break;
        }
        // (a slow step: the other method next)
        other ^= aw > 0.1 * prev;
        prev = aw;
        since += 1;
        if step < FREE || left <= inside / 2 {
            (inside, since) = (left, 0);
        }
        if since >= 3 {
            mu = middle(lo, hi);
            continue;
        }
        let s = dp + mu;
        let (tp, tq) = (-mu * (dp + s), ((d[q] - dp) - mu) * ((d[q] + dp) + mu));
        // f ~ c + a_p / (tp - x) + a_q / (tq - x), x the change in s^2: a_p is w_p, or each a gives its side's slope
        let (ap, aq) = if other {
            (tp * tp * (v.dw - v.far), tq * tq * v.far)
        } else {
            (w[p], (tq * tq * (v.dw - w[p] / tp / tp)).max(0.0))
        };
        let c = v.w - ap / tp - aq / tq;
        let (a, b) = (c * (tp + tq) + ap + aq, tp * tq * v.w);
        let mut x = if !last {
            quadratic(c, a, b)
        } else if other {
            // one pole of the value and slope of 1/rho - f, which tends to 0: x solves 1/rho = that
            -v.w * rho * (rinv - v.w) / v.dw
        } else {
            quadratic_far(c, a, b)
        };
        // (f increases with s^2: the step must go against f's sign)
        if !(x * v.w < 0.0) || !x.is_finite() {
            x = -v.w / v.dw;
        }
        let mut new = mu + shift_of(s, x);
        if since == 2 {
            new += 3.0 * (new - mu) + if v.w < 0.0 { 8.0 } else { -8.0 } * EPS * mu.abs();
        }
        mu = if new > lo && new < hi { new } else { middle(lo, hi) };
    }
    if !done {
        return Err(SvdError::NoConvergence);
    }
    for (o, dj) in prod.iter_mut().zip(d) {
        *o = ((dj - dp) - mu) * ((dj + dp) + mu);
    }
    Ok(dp + mu)
}

/// sqrt(s^2 + x) - s
#[inline]
fn shift_of(s: f64, x: f64) -> f64 {
    let t = s * s + x;
    if t < 0.0 {
        return f64::NAN;
    }
    x / (s + t.sqrt())
}
/// The root (a - r) / (2 c) of c x^2 - a x + b, r = sqrt(a^2 - 4 b c), in the form where nothing cancels, as LAPACK's dlasd4 computes it.
#[inline]
fn quadratic(c: f64, a: f64, b: f64) -> f64 {
    let r = (a * a - 4.0 * b * c).abs().sqrt();
    if a > 0.0 {
        2.0 * b / (a + r)
    } else {
        (a - r) / (2.0 * c)
    }
}
/// The other one, (a + r) / (2 c) (the larger, to the right of both poles, for c > 0), as dlasd4 does for the last one.
#[inline]
fn quadratic_far(c: f64, a: f64, b: f64) -> f64 {
    let r = (a * a - 4.0 * b * c).abs().sqrt();
    if a >= 0.0 {
        (a + r) / (2.0 * c)
    } else {
        2.0 * b / (a - r)
    }
}
/// How many doubles lie strictly between lo < hi, which don't have opposite signs. (Doubles of one sign are in the
/// order of their bits.)
fn between(lo: f64, hi: f64) -> u64 {
    lo.abs().to_bits().abs_diff(hi.abs().to_bits()).saturating_sub(1)
}
/// The middle one of them.
fn middle(lo: f64, hi: f64) -> f64 {
    let (a, b) = (lo.abs().to_bits(), hi.abs().to_bits());
    let m = f64::from_bits(a.min(b) + a.abs_diff(b) / 2);
    if lo < 0.0 {
        -m
    } else {
        m
    }
}

#[cfg(test)]
thread_local! {
    /// the most evaluations any root has taken on this thread
    pub(crate) static STEPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_middle_halves_and_never_leaves() {
        for (lo, hi) in [(0.0, 1.0), (-1.0, 0.0), (0.0, 5e-324 * 3.0), (1.0, 2.0), (-1e-300, -1e-310), (1e-10, 1.1e-10)] {
            let (mut lo, mut hi, mut k) = (lo, hi, 0);
            while between(lo, hi) > 0 {
                let (n, m) = (between(lo, hi), middle(lo, hi));
                assert!(m > lo && m < hi, "{lo:e} {m:e} {hi:e}");
                if k % 3 == 0 {
                    lo = m;
                } else {
                    hi = m;
                }
                assert!(between(lo, hi) <= n / 2);
                k += 1;
            }
            assert!(k <= 63);
        }
    }
    /// The review's 2-cycle: n = 30, alternating 1 and 1e-8, whose 14th root of 16 never converged.
    #[test]
    fn hostile_cycle() {
        for x in [1e-7, 1e-8, 1e-9, 1e-10, 1e-12, 1e-14] {
            for n in (26..=400).step_by(11).chain([30, 52]) {
                let d: Vec<f64> = (0..n).map(|i| if i % 2 == 1 { 1.0 } else { x }).collect();
                let e: Vec<f64> = (0..n - 1).map(|i| if i % 2 == 1 { x } else { 1.0 }).collect();
                let r = crate::bidiagonal_svd(&d, &e, crate::Side::Upper, true, crate::Method::DivideAndConquer, &|| false).unwrap();
                assert!(!r.fallback);
            }
        }
        let most = STEPS.with(|x| x.get());
        assert!(most > 1 && most <= 40, "{most}");
    }
    /// c x^2 - a x + b = c (x - x1) (x - x2) in whole numbers, both forms of each root.
    #[test]
    fn quadratics() {
        for (lo, hi) in [(1.0, 2.0), (-2.0, -1.0), (-4.0, 3.0), (-1.0, 3.0)] {
            for c in [1.0, 3.0, -2.0] {
                let (a, b) = (c * (lo + hi), c * lo * hi);
                assert_eq!((quadratic(c, a, b), quadratic_far(c, a, b)), if c > 0.0 { (lo, hi) } else { (hi, lo) }, "{c} {lo} {hi}");
            }
        }
        assert_eq!((shift_of(3.0, 7.0), shift_of(3.0, -9.0)), (1.0, -3.0));
        assert!(shift_of(1.0, -2.0).is_nan());
    }
    /// How many evaluations the roots of 200 equations with random poles and weights take: 3.435 on average when this was written.
    #[test]
    fn few_steps() {
        let mut z = 7u64;
        let mut next = || {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (z >> 33) as f64 / (1u64 << 31) as f64
        };
        let (mut all, mut roots) = (0, 0);
        for _ in 0..200 {
            let k = 20;
            let mut d = vec![0.0; k];
            let mut w: Vec<f64> = (0..k).map(|_| next() + 1e-3).collect();
            for i in 1..k {
                d[i] = d[i - 1] + next() + 1e-3;
            }
            let sum: f64 = w.iter().sum();
            w.iter_mut().for_each(|w| *w /= sum);
            for i in 0..k {
                STEPS.with(|x| x.set(0));
                root(&d, &w, 3.0, i, &mut vec![0.0; k]).unwrap();
                all += STEPS.with(|x| x.get());
                roots += 1;
            }
        }
        STEPS.with(|x| x.set(0));
        let mean = all as f64 / roots as f64;
        println!("{mean}");
        assert!(mean < 3.6, "{mean}");
    }
    #[test]
    fn roots_interlace_and_solve() {
        // k = 2, checked against the closed form: s^2 are the eigenvalues of diag(0, d^2) + rho z z^T
        for (d1, z0) in [(1.0f64, 0.6f64), (1e-3, 0.8), (1.0, 1e-8), (0.5, 0.99999999)] {
            let (d, z1) = ([0.0, d1], (1.0 - z0 * z0).sqrt());
            let w = [z0 * z0, z1 * z1];
            let rho = 0.7;
            let (a, b, c) = (rho * w[0], rho * z0 * z1, d1 * d1 + rho * w[1]);
            let mut p = [0.0; 2];
            let s0 = root(&d, &w, rho, 0, &mut p).unwrap();
            let s1 = root(&d, &w, rho, 1, &mut p).unwrap();
            let big = 0.5 * (a + c) + (0.25 * (a - c) * (a - c) + b * b).sqrt();
            assert!((s1 * s1 / big - 1.0).abs() < 1e-14, "{s1}");
            // the product of the eigenvalues: rho z0^2 d1^2
            assert!((s0 * s1 / (rho.sqrt() * z0 * d1) - 1.0).abs() < 1e-13, "{s0}");
        }
    }
}
