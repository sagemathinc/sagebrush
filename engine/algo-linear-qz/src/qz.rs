//! The QZ iteration's driver: finding the active window, deflating zeros on T's diagonal (infinite
//! eigenvalues), counting. The logic is adapted from dhgeqz and zhgeqz (LAPACK 3.12.1); the differences are
//! listed in SPEC.md, "The iteration".

use crate::pencil::Pencil;
use crate::scalar::{norm, Scalar};
use crate::types::{exponent, Cancel, QzError, SAFMIN, ULP};

/// What one step did.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Step {
    /// a sweep, or a rotation of a 2 x 2 window: look for deflations again
    Swept,
    /// the window is a finished 2 x 2 block with complex eigenvalues
    Block,
}

/// Is H(i, i-1) negligible beside its neighbours on the diagonal?
fn negligible<F: Scalar>(p: &Pencil<F>, i: usize) -> bool {
    let d = p.h(i, i).largest() + p.h(i - 1, i - 1).largest();
    p.h(i, i - 1).largest() <= (ULP * d).max(SAFMIN)
}

/// Brings rows lo..hi of the Hessenberg-triangular pair to generalized Schur form. With `schur` false only
/// the diagonal blocks are right on return (enough for the eigenvalues); Q and Z must then be empty.
pub(crate) fn iterate<F: Scalar>(p: &mut Pencil<F>, lo: usize, hi: usize, schur: bool, cancel: Cancel) -> Result<(), QzError> {
    if hi <= lo {
        return Ok(());
    }
    let n = p.n;
    let limit = 30 * (hi - lo).max(10);
    let mut last = hi - 1;
    let (mut iter, mut total) = (0usize, 0usize);
    // the window of the last step and the Frobenius norms of H and T in it (unitary invariants)
    let mut known: Option<(usize, usize, f64, f64)> = None;
    loop {
        if cancel() {
            return Err(QzError::Cancelled);
        }
        // the window first..=last
        let mut first = last;
        while first > lo {
            if negligible(p, first) {
                p.set_h(first, first - 1, F::ZERO);
                break;
            }
            first -= 1;
        }
        if first == last {
            if last == lo {
                return Ok(());
            }
            last -= 1;
            iter = 0;
            continue;
        }
        let (hn, tn) = match known {
            Some((f, l, a, b)) if f == first && l == last => (a, b),
            _ => {
                let (mut a, mut b) = (0.0f64, 0.0f64);
                for j in first..=last {
                    a = a.hypot(norm(&p.h[first + j * n..(j + 2).min(last + 1) + j * n]));
                    b = b.hypot(norm(&p.t[first + j * n..j + 1 + j * n]));
                }
                known = Some((first, last, a, b));
                (a, b)
            }
        };
        // where the neighbours give no scale and the iteration is slow: beside the window's norm
        if iter >= 20 {
            let mut cut = false;
            for i in first + 1..=last {
                if p.h(i, i - 1).largest() <= ULP * hn {
                    p.set_h(i, i - 1, F::ZERO);
                    cut = true;
                }
            }
            if cut {
                iter = 0;
                continue;
            }
        }
        let (rows, cols) = if schur { (0, n) } else { (first, last + 1) };
        // an infinite eigenvalue: a negligible T(j, j)
        let small = ULP * tn;
        if let Some(j) = (first..=last).rev().find(|&j| p.t(j, j).largest() <= small) {
            p.set_t(j, j, F::ZERO);
            infinite(p, first, last, j, rows, cols);
            // (T changed by a rounding error only)
            continue;
        }
        iter += 1;
        total += 1;
        if total > limit {
            return Err(QzError::NoConvergence { index: last });
        }
        // (T has an entry above `small`, and H one that isn't negligible: both norms are > 0)
        if F::step(p, first, last, rows, cols, iter, (exponent(hn), exponent(tn))) == Step::Block {
            if first <= lo {
                return Ok(());
            }
            last = first - 1;
            iter = 0;
        }
    }
}

/// T(j, j) = 0: splits off a 1 x 1 block with beta = 0, at the top when j = first, else at the bottom after
/// moving the zero down (Moler and Stewart, section 5; dhgeqz's loops 40 and 50 and its label 70).
fn infinite<F: Scalar>(p: &mut Pencil<F>, first: usize, last: usize, j: usize, rows: usize, cols: usize) {
    if j == first && j < last {
        let (c, s, r) = F::rotation(p.h(j, j), p.h(j + 1, j));
        p.set_h(j, j, r);
        p.set_h(j + 1, j, F::ZERO);
        p.left(j, c, s, j + 1, j + 1, cols);
        return;
    }
    for k in j..last {
        let (c, s, r) = F::rotation(p.t(k, k + 1), p.t(k + 1, k + 1));
        p.set_t(k, k + 1, r);
        p.set_t(k + 1, k + 1, F::ZERO);
        p.left(k, c, s, k - 1, k + 2, cols);
        let (c, s, r) = F::rotation(p.h(k + 1, k), p.h(k + 1, k - 1));
        p.set_h(k + 1, k, r);
        p.set_h(k + 1, k - 1, F::ZERO);
        p.right(k, k - 1, c, s, rows, k + 1, k);
    }
    let l = last;
    let (c, s, r) = F::rotation(p.h(l, l), p.h(l, l - 1));
    p.set_h(l, l, r);
    p.set_h(l, l - 1, F::ZERO);
    p.right(l, l - 1, c, s, rows, l, l);
}

/// A sweep with one shift on the window first..=last, by rotations (zhgeqz's sweep, and dhgeqz's with one real
/// shift). `shift` belongs to H 2^-e.0 and T 2^-e.1.
pub(crate) fn sweep<F: Scalar>(p: &mut Pencil<F>, first: usize, last: usize, rows: usize, cols: usize, shift: F, e: (i32, i32)) {
    let mut f = p.h(first, first).shift(-e.0) - shift * p.t(first, first).shift(-e.1);
    let mut g = p.h(first + 1, first).shift(-e.0);
    for j in first..last {
        if j > first {
            f = p.h(j, j - 1);
            g = p.h(j + 1, j - 1);
        }
        let (c, s, r) = F::rotation(f, g);
        if j > first {
            p.set_h(j, j - 1, r);
            p.set_h(j + 1, j - 1, F::ZERO);
        }
        p.left(j, c, s, j, j, cols);
        let (c, s, r) = F::rotation(p.t(j + 1, j + 1), p.t(j + 1, j));
        p.set_t(j + 1, j + 1, r);
        p.set_t(j + 1, j, F::ZERO);
        p.right(j + 1, j, c, s, rows, (j + 3).min(last + 1), j + 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::cell::Cell;

    /// Entries that are NaN never become negligible: the iteration ends at its limit, 30 max(m, 10) steps, and says
    /// where. One poll of `cancel` per step, and one more.
    #[test]
    fn the_limit_is_an_error() {
        for (n, steps) in [(3, 300), (4, 300), (12, 360)] {
            let mut p = Pencil { n, h: vec![f64::NAN; n * n], t: vec![f64::NAN; n * n], q: vec![], z: vec![] };
            let polls = Cell::new(0);
            let count = || {
                polls.set(polls.get() + 1);
                assert!(polls.get() < 2000);
                false
            };
            assert_eq!(iterate(&mut p, 0, n, false, &count), Err(QzError::NoConvergence { index: n - 1 }));
            assert_eq!(polls.get(), steps + 1);
        }
    }

    /// T's cut is relative to the active window: a small block beside a large one keeps its entries.
    #[test]
    fn negligible_beside_the_window_only() {
        // rows 0, 1 with T = 1, rows 2, 3 with T = 1e-20 [1 0; 0 0.5], nothing between them
        let d = 1e-20;
        let mut p = Pencil {
            n: 4,
            h: vec![1.0, 1.0, 0.0, 0.0, 2.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, -1.0],
            t: vec![1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, d, 0.0, 0.0, 0.0, 0.0, 0.5 * d],
            q: vec![],
            z: vec![],
        };
        iterate(&mut p, 0, 4, false, &|| false).unwrap();
        assert!((0..4).all(|i| p.t(i, i) != 0.0), "{:?}", p.t);
    }
}
