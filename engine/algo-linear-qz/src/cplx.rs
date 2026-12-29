//! One step of the complex QZ iteration: the single shift of zhgeqz (LAPACK 3.12.1).

use crate::c64::C64;
use crate::pencil::Pencil;
use crate::qz::Step;
use crate::scalar::Scalar;

/// A sweep with one shift on the window first..=last; T's diagonal has no negligible entry there. `e`: the exponents
/// of the window's norms in H and T; the shift belongs to the window divided by these powers of 2, where no quotient
/// overflows.
pub(crate) fn step(p: &mut Pencil<C64>, first: usize, last: usize, rows: usize, cols: usize, iter: usize, e: (i32, i32)) -> Step {
    let l = last;
    let h = |i: usize, j: usize| p.h(i, j).shift(-e.0);
    let t = |i: usize, j: usize| p.t(i, j).shift(-e.1);
    // M = H T^-1, its trailing 2 x 2 block
    let (t1, t2) = (t(l - 1, l - 1), t(l, l));
    let ad11 = h(l - 1, l - 1).div(t1);
    let ad21 = h(l, l - 1).div(t1);
    let shift = if iter % 10 != 0 {
        // the eigenvalue of that block nearer to its last entry
        let u12 = t(l - 1, l).div(t2);
        let ad12 = h(l - 1, l).div(t2);
        let ad22 = h(l, l).div(t2);
        let m22 = ad22 - u12 * ad21;
        let m12 = ad12 - u12 * ad11;
        near(ad11, m12, ad21, m22)
    } else if iter % 20 == 0 {
        h(l, l).div(t2) + ad21
    } else {
        ad11 + ad21.scale(0.75)
    };
    crate::qz::sweep(p, first, last, rows, cols, shift, e);
    Step::Swept
}

/// The eigenvalue of [a b; c d] nearer to d: d - bc / (x + y), x = (a - d)/2, y = +-sqrt(x^2 + bc) with the
/// sign that makes |x + y| largest (Wilkinson's shift; the form of zhgeqz).
fn near(a: C64, b: C64, c: C64, d: C64) -> C64 {
    let w = b.sqrt() * c.sqrt();
    if w == C64::ZERO {
        return d;
    }
    let x = (a - d).scale(0.5);
    let m = x.abs1().max(w.abs1());
    let (x1, w1) = (x.unscale(m), w.unscale(m));
    let mut y = (x1 * x1 + w1 * w1).sqrt();
    if x1.re * y.re + x1.im * y.im < 0.0 {
        y = -y;
    }
    let den = x1 + y;
    if den == C64::ZERO {
        return d;
    }
    d - w * w1.div(den)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Q's first column after a step with the shift w is a multiple of (M - w) e1, M = H T^-1 (implicit Q theorem). The last blocks
    /// of H and T are [1 3i; 2 2] and [4 1; 0 2]: M's is [1/4 a; 1/2 3/4], a = (3i - 1/4)/2.
    #[test]
    fn the_shifts_of_a_step() {
        let c = C64::new;
        let r = |x: f64| c(x, 0.0);
        // the root of w^2 - w + 3/16 - a/2 nearer to 3/4: 1/2 + sqrt(1/16 + a/2), and 1/16 + a/2 = 3i/4: sqrt(3i/4) = (1 + i) sqrt(3/8)
        let y = 0.375f64.sqrt();
        let shifts = [(1, c(0.5 + y, y)), (10, r(0.25 + 0.75 * 0.5)), (20, r(1.0 + 0.5))];
        for (iter, w) in shifts {
            let h = vec![c(4.0, 1.0), r(3.0), r(0.0), r(1.0), r(1.0), r(2.0), r(2.0), c(0.0, 3.0), r(2.0)];
            let t = vec![r(2.0), r(0.0), r(0.0), r(1.0), r(4.0), r(0.0), r(-1.0), r(1.0), r(2.0)];
            let one: Vec<C64> = (0..9).map(|k| r(f64::from(u8::from(k % 4 == 0)))).collect();
            let mut p = Pencil { n: 3, h, t, q: one.clone(), z: one };
            assert!(step(&mut p, 0, 2, 0, 3, iter, (2, 1)) == Step::Swept);
            // (M - w) e1 = (h11/t11 - w, h21/t11, 0)
            let want = [c(2.0, 0.5) - w, r(1.5)];
            let size = want[0].abs().hypot(1.5);
            // the free phase goes out with the quotient of the two entries
            let (q, v) = (p.q[0].div(p.q[1]), want[0].div(want[1]));
            assert!((q - v).abs() < 1e-14 && (p.q[1].abs() - 1.5 / size).abs() < 1e-14 && p.q[2] == C64::ZERO, "iter {iter}: {:?}, expected {want:?}", &p.q[..3]);
        }
    }
}
