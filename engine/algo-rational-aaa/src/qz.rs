//! Eigenvalues alpha / beta of a complex pencil A - lambda B by the single shift QZ iteration, as starting values for
//! the polishing in roots.rs. The reduction and the iteration follow LAPACK's zgghrd and zhgeqz (PROVENANCE.md).

use crate::scalar::{Scalar, C64, U};
use crate::types::{cancelled, AaaError, Cancel, Polls};

/// c, s with [c s; -conj(s) c] (f, g)^T = (r, 0)^T, c real; and r.
fn rotation(f: C64, g: C64) -> (f64, C64, C64) {
    let (a, b) = (f.abs(), g.abs());
    if b == 0.0 {
        return (1.0, C64::ZERO, f);
    }
    let h = a.hypot(b);
    if a == 0.0 {
        return (0.0, g.conj().scale(1.0 / b), C64::new(b, 0.0));
    }
    let ph = f.div(C64::new(a, 0.0));
    (a / h, (ph * g.conj()).div(C64::new(h, 0.0)), ph.scale(h))
}

pub(crate) struct Pencil {
    pub n: usize,
    /// rows consecutive
    pub a: Vec<C64>,
    pub b: Vec<C64>,
}

fn rows(x: &mut [C64], n: usize, i: usize, k: usize, from: usize, to: usize, c: f64, s: C64) {
    for j in from..to {
        let (u, v) = (x[i * n + j], x[k * n + j]);
        x[i * n + j] = u.scale(c) + s * v;
        x[k * n + j] = v.scale(c) - s.conj() * u;
    }
}

/// column i := c col_i + s col_k, column k := c col_k - conj(s) col_i
fn cols(x: &mut [C64], n: usize, i: usize, k: usize, from: usize, to: usize, c: f64, s: C64) {
    for r in from..to {
        let (u, v) = (x[r * n + i], x[r * n + k]);
        x[r * n + i] = u.scale(c) + s * v;
        x[r * n + k] = v.scale(c) - s.conj() * u;
    }
}

fn norm(x: &[C64]) -> f64 {
    x.iter().fold(0.0f64, |s, x| s.hypot(x.abs()))
}

/// The eigenvalues as pairs (alpha, beta). If the iteration doesn't settle, the diagonal so far is used for the rest:
/// the caller checks every root it makes of them.
pub(crate) fn eigenvalues(mut p: Pencil, cancel: Cancel) -> Result<Vec<(C64, C64)>, AaaError> {
    let n = p.n;
    if n == 0 {
        return Ok(Vec::new());
    }
    let (a, b) = (&mut p.a, &mut p.b);
    let mut polls = Polls::new(cancel);
    // B to upper triangular form, column by column from the left
    for j in 0..n {
        cancelled(cancel)?;
        for i in (j + 1..n).rev() {
            polls.did(8 * n)?;
            let (c, s, r) = rotation(b[(i - 1) * n + j], b[i * n + j]);
            rows(b, n, i - 1, i, j, n, c, s);
            b[(i - 1) * n + j] = r;
            b[i * n + j] = C64::ZERO;
            rows(a, n, i - 1, i, 0, n, c, s);
        }
    }
    // A to Hessenberg form, B kept triangular
    for j in 0..n.saturating_sub(2) {
        cancelled(cancel)?;
        for i in (j + 2..n).rev() {
            polls.did(16 * n)?;
            let (c, s, r) = rotation(a[(i - 1) * n + j], a[i * n + j]);
            rows(a, n, i - 1, i, j + 1, n, c, s);
            a[(i - 1) * n + j] = r;
            a[i * n + j] = C64::ZERO;
            rows(b, n, i - 1, i, i - 1, n, c, s);
            let (c, s, r) = rotation(b[i * n + i], b[i * n + i - 1]);
            cols(b, n, i, i - 1, 0, i, c, s);
            b[i * n + i] = r;
            b[i * n + i - 1] = C64::ZERO;
            cols(a, n, i, i - 1, 0, n, c, s);
        }
    }
    let atol = (U * norm(a)).max(f64::MIN_POSITIVE);
    let btol = (U * norm(b)).max(f64::MIN_POSITIVE);
    let (mut last, mut iter) = (n - 1, 0);
    let mut shift_sum = C64::ZERO;
    for _ in 0..40 * n {
        cancelled(cancel)?;
        // the active block first..=last
        let mut first = last;
        while first > 0 {
            if a[first * n + first - 1].abs() <= atol {
                a[first * n + first - 1] = C64::ZERO;
                break;
            }
            first -= 1;
        }
        if first == last {
            if last == 0 {
                break;
            }
            last -= 1;
            iter = 0;
            shift_sum = C64::ZERO;
            continue;
        }
        // (a pivot of B at rounding level stands for an eigenvalue at infinity; moved to the rounding level itself, a
        // change the size of the other rounding errors, it needs no treatment of its own)
        for j in first..=last {
            if b[j * n + j].abs() < btol {
                b[j * n + j] = C64::new(btol, 0.0);
            }
        }
        iter += 1;
        let at = |i: usize, j: usize| i * n + j;
        let shift = if iter % 10 != 0 {
            // the eigenvalue of the last 2 x 2 block of A B^-1 nearest to its last entry
            let (t11, t22) = (b[at(last - 1, last - 1)], b[at(last, last)]);
            let u12 = b[at(last - 1, last)].div(t22);
            let ad11 = a[at(last - 1, last - 1)].div(t11);
            let ad21 = a[at(last, last - 1)].div(t11);
            let ad12 = a[at(last - 1, last)].div(t22);
            let ad22 = a[at(last, last)].div(t22);
            let e = ad22 - u12 * ad21;
            let e12 = ad12 - u12 * ad11;
            // (e + mu with mu^2 - 2 h mu - g2 = 0, the smaller root as -g2 / the larger; h = (ad11 - e) / 2, g2 = e12 ad21)
            let h = (ad11 - e).scale(0.5);
            let g2 = e12 * ad21;
            let root = sqrt(h * h + g2);
            let den = if h.re * root.re + h.im * root.im >= 0.0 { h + root } else { h - root };
            if den == C64::ZERO {
                e
            } else {
                e - g2.div(den)
            }
        } else {
            shift_sum = shift_sum + a[at(last - 1, last)].div(b[at(last - 1, last - 1)]).conj();
            shift_sum
        };
        let mut f = a[at(first, first)] - shift * b[at(first, first)];
        let mut g = a[at(first + 1, first)];
        if !f.finite() {
            (f, g) = (C64::ONE, C64::ONE);
        }
        for j in first..last {
            polls.did(16 * n)?;
            let (c, s, r) = rotation(f, g);
            if j > first {
                a[at(j, j - 1)] = r;
                a[at(j + 1, j - 1)] = C64::ZERO;
            }
            rows(a, n, j, j + 1, j, last + 1, c, s);
            rows(b, n, j, j + 1, j, last + 1, c, s);
            let (c, s, r) = rotation(b[at(j + 1, j + 1)], b[at(j + 1, j)]);
            cols(b, n, j + 1, j, first, j + 1, c, s);
            b[at(j + 1, j + 1)] = r;
            b[at(j + 1, j)] = C64::ZERO;
            cols(a, n, j + 1, j, first, (j + 2).min(last) + 1, c, s);
            if j + 2 <= last {
                (f, g) = (a[at(j + 1, j)], a[at(j + 2, j)]);
            }
        }
    }
    Ok((0..n).map(|i| (a[i * n + i], b[i * n + i])).collect())
}

/// The square root with real part >= 0: SPEC.md, "Poles and zeros", 2.
fn sqrt(z: C64) -> C64 {
    let m = z.abs();
    if m == 0.0 || !m.is_finite() {
        return C64::ZERO;
    }
    // (|z| + |re z| can't cancel)
    let t = (0.5 * (m + z.re.abs())).sqrt();
    let o = 0.5 * z.im.abs() / t;
    let (re, im) = if z.re >= 0.0 { (t, o) } else { (o, t) };
    C64::new(re, im.copysign(z.im))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// L (diag(a) - x diag(b)) R with L and R near orthogonal matrices, and how far the eigenvalues found are from a / b.
    fn worst(n: usize, seed: u64, infinite: usize) -> f64 {
        counted(n, seed, infinite, &never)
    }

    fn counted(n: usize, seed: u64, infinite: usize, cancel: Cancel) -> f64 {
        let mut s = seed;
        let mut unit = move || {
            s = s.wrapping_mul(0xd1342543de82ef95).wrapping_add(0x9e3779b97f4a7c15);
            (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5
        };
        let mut factor = || {
            let mut m: Vec<C64> = (0..n * n).map(|i| if i % (n + 1) == 0 { C64::ONE } else { C64::ZERO }).collect();
            for i in 0..n {
                for k in 0..i {
                    let (c, s, _) = rotation(C64::new(unit(), unit()), C64::new(unit(), unit()));
                    rows(&mut m, n, i, k, 0, n, c, s);
                }
            }
            m
        };
        let (l, r) = (factor(), factor());
        let eig: Vec<C64> = (0..n).map(|i| C64::new(1.0 + i as f64 / n as f64, ((i * 7) % n) as f64 / n as f64)).collect();
        let b: Vec<f64> = (0..n).map(|i| if i < infinite { 0.0 } else { 1.0 }).collect();
        let build = |d: &dyn Fn(usize) -> C64| {
            let mut m = Vec::new();
            for i in 0..n {
                for j in 0..n {
                    m.push((0..n).fold(C64::ZERO, |s, k| s + l[i * n + k] * d(k) * r[k * n + j]));
                }
            }
            m
        };
        let p = Pencil { n, a: build(&|k| if k < infinite { C64::ONE } else { eig[k] }), b: build(&|k| C64::new(b[k], 0.0)) };
        let found: Vec<C64> = eigenvalues(p, cancel).unwrap().iter().filter(|(a, b)| b.abs() > 1e-12 * a.abs()).map(|(a, b)| a.div(*b)).collect();
        assert_eq!(found.len(), n - infinite);
        (infinite..n).map(|k| found.iter().map(|f| (*f - eig[k]).abs()).fold(f64::INFINITY, f64::min)).fold(0.0, f64::max)
    }

    #[test]
    fn known_eigenvalues() {
        for n in [1, 2, 3, 5, 12, 40] {
            for seed in 1..6 {
                assert!(worst(n, seed, 0) < 1e-12, "{n} {seed}");
            }
        }
    }

    /// A wrong shift still ends at the eigenvalues, only later. The cancel check is called once for each column of the
    /// two reductions and once for each step.
    #[test]
    fn few_steps() {
        for n in [5, 12, 40] {
            for seed in 1..6 {
                let calls = std::cell::Cell::new(0);
                counted(n, seed, 0, &|| {
                    calls.set(calls.get() + 1);
                    false
                });
                let steps = calls.get() - (2 * n - 2);
                assert!(steps <= 4 * n + 4, "{n} {seed}: {steps}");
            }
        }
    }

    /// det([1 2; 3 4] - x [1 5; 0 2]) = 2 x^2 + 9 x - 2. The shift is an eigenvalue of the last 2 x 2 block, here of the
    /// whole pencil, so there is next to nothing to do; with a wrong part of it from B's 5 there are many more steps.
    #[test]
    fn order_two_at_once() {
        let c = |v: [f64; 4]| v.iter().map(|x| C64::new(*x, 0.0)).collect::<Vec<_>>();
        let calls = std::cell::Cell::new(0);
        let found = eigenvalues(Pencil { n: 2, a: c([1.0, 2.0, 3.0, 4.0]), b: c([1.0, 5.0, 0.0, 2.0]) }, &|| {
            calls.set(calls.get() + 1);
            false
        });
        for root in [(-9.0 + 97f64.sqrt()) / 4.0, (-9.0 - 97f64.sqrt()) / 4.0] {
            assert!(found.as_ref().unwrap().iter().any(|(a, b)| (a.div(*b) - C64::new(root, 0.0)).abs() < 1e-14 * 5.0), "{found:?}");
        }
        assert!(calls.get() <= 6, "{}", calls.get());
    }

    /// det([1 2; 3 4] - x [1 0; 0 0]) = 4 (1 - x) - 6: one eigenvalue is -1/2, the other infinite, with an exact 0 on B's
    /// diagonal, that would be divided by.
    #[test]
    fn a_zero_on_the_diagonal_of_b() {
        let c = |v: [f64; 4]| v.iter().map(|x| C64::new(*x, 0.0)).collect::<Vec<_>>();
        let found = eigenvalues(Pencil { n: 2, a: c([1.0, 2.0, 3.0, 4.0]), b: c([1.0, 0.0, 0.0, 0.0]) }, &never).unwrap();
        let near = found.iter().filter(|(a, b)| (a.div(*b) - C64::new(-0.5, 0.0)).abs() < 1e-14).count();
        let far = found.iter().filter(|(a, b)| b.abs() < 1e-15 * a.abs()).count();
        assert_eq!((near, far), (1, 1), "{found:?}");
    }

    #[test]
    fn singular_b() {
        for seed in 1..6 {
            assert!(worst(12, seed, 1) < 1e-9 && worst(12, seed, 2) < 1e-7, "{seed} {:e} {:e}", worst(12, seed, 1), worst(12, seed, 2));
        }
    }
}
