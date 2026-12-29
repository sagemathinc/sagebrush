//! One step of the real QZ iteration (double shift), and real 2 x 2 blocks.

use crate::c64::C64;
use crate::hess::reflector;
use crate::pencil::Pencil;
use crate::qz::Step;
use crate::scalar::Scalar;
use crate::types::{exponent, ldexp, ULP};

/// The eigenvalues of a real 2 x 2 pencil, of A 2^-ea and B 2^-eb where the largest entries of both are in [1, 2)
/// (the eigenvalues of (A, B) itself can overflow).
#[derive(Clone, Copy, Debug)]
pub(crate) enum Two {
    /// both real, the first one nearer to M(2, 2), M = A B^-1
    Real(f64, f64),
    /// re +- i im, im > 0
    Complex(f64, f64),
}

fn scale_of(x: &[f64]) -> i32 {
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if m > 0.0 && m.is_finite() {
        exponent(m)
    } else {
        0
    }
}

/// The eigenvalues of a - w b, a = [a11 a12; a21 a22] by rows, b = [b11 b12; 0 b22] with b11, b22 != 0, both scaled
/// (see [`Two`]).
/// Van Loan's method as in dlag2 (LAPACK 3.12.1), with the scaling done beforehand by powers of 2 and
/// without dlag2's perturbation of B and its scale factors.
pub(crate) fn two(a: [f64; 4], b: [f64; 3]) -> Two {
    let (ea, eb) = (scale_of(&a), scale_of(&b));
    let [a11, a12, a21, a22] = a.map(|x| ldexp(x, -ea));
    let [b11, b12, b22] = b.map(|x| ldexp(x, -eb));
    let (i11, i22) = (1.0 / b11, 1.0 / b22);
    let (s1, s2) = (a11 * i11, a22 * i22);
    let ss = a21 * (i11 * i22);
    // shifted by the smaller quotient of the diagonals
    let (as12, m22, pp, shift) = if s1.abs() <= s2.abs() {
        let m22 = (a22 - s1 * b22) * i22 - ss * b12;
        (a12 - s1 * b12, m22, 0.5 * m22, s1)
    } else {
        let m22 = -ss * b12;
        (a12 - s2 * b12, m22, 0.5 * ((a11 - s2 * b11) * i11 + m22), s2)
    };
    let qq = ss * as12;
    // sqrt(|pp^2 + qq|); pp and qq are at most about 2^110 here, but their squares may underflow
    let e = if pp == 0.0 && qq == 0.0 {
        0
    } else {
        let ep = if pp == 0.0 { i32::MIN / 4 } else { exponent(pp) };
        let eq = if qq == 0.0 { i32::MIN / 4 } else { exponent(qq).div_euclid(2) };
        ep.max(eq)
    };
    let pe = ldexp(pp, -e);
    let disc = pe * pe + ldexp(ldexp(qq, -e), -e);
    let r = ldexp(disc.abs().sqrt(), e);
    if disc >= 0.0 || r == 0.0 {
        let r = r.copysign(pp);
        let big = shift + (pp + r);
        let mut little = shift + (pp - r);
        if 0.5 * big.abs() > little.abs() {
            little = ((a11 * a22 - a12 * a21) * (i11 * i22)) / big;
        }
        let (x, y) = if pp > m22 { (big.min(little), big.max(little)) } else { (big.max(little), big.min(little)) };
        Two::Real(x, y)
    } else {
        Two::Complex(shift + pp, r)
    }
}

/// (alpha, beta) of a finished 2 x 2 block: the diagonal of the triangular pair to which unitary
/// transformations take it. With w an eigenvalue and x its unit null vector, (A - w B) x = 0, the first
/// diagonal entry of B becomes ||B x|| (made positive) and the second one det B / ||B x||: determinants keep
/// their modulus. alpha = w beta. (SPEC.md, "alpha and beta")
pub(crate) fn block_pairs(a: [f64; 4], b: [f64; 3]) -> ([C64; 2], [f64; 2]) {
    let (ea, eb) = (scale_of(&a), scale_of(&b));
    let (a, bs) = (a.map(|x| ldexp(x, -ea)), b.map(|x| ldexp(x, -eb)));
    match two(a, bs) {
        Two::Real(x, y) => {
            // (only when the caller's pair is not a finished one)
            let u = first_beta(a, bs, C64::new(x, 0.0));
            let v = (bs[0] * bs[2]).abs() / u;
            ([C64::new(ldexp(x * u, ea), 0.0), C64::new(ldexp(y * v, ea), 0.0)], [ldexp(u, eb), ldexp(v, eb)])
        }
        Two::Complex(x, y) => {
            let u = first_beta(a, bs, C64::new(x, y));
            let v = (bs[0] * bs[2]).abs() / u;
            // (im != 0 marks the pair: it must not underflow)
            let im = |z: f64| ldexp(z, ea).max(f64::from_bits(1));
            ([C64::new(ldexp(x * u, ea), im(y * u)), C64::new(ldexp(x * v, ea), -im(y * v))], [ldexp(u, eb), ldexp(v, eb)])
        }
    }
}

/// ||B x|| for the unit null vector x of A - w B, both scaled.
fn first_beta(a: [f64; 4], bs: [f64; 3], w: C64) -> f64 {
    let [a11, a12, a21, a22] = a;
    let r = |x: f64| C64::new(x, 0.0);
    let r1 = [r(a11) - w.scale(bs[0]), r(a12) - w.scale(bs[1])];
    let r2 = [r(a21), r(a22) - w.scale(bs[2])];
    let size = |v: &[C64; 2]| v[0].abs1().max(v[1].abs1());
    let v = if size(&r1) >= size(&r2) { r1 } else { r2 };
    let m = size(&v);
    if m == 0.0 {
        // A = w B: every vector will do
        return bs[0].abs();
    }
    let (x0, x1) = (v[1].unscale(m), -v[0].unscale(m));
    let d = x0.abs().hypot(x1.abs());
    let y0 = x0.scale(bs[0]) + x1.scale(bs[1]);
    let y1 = x1.scale(bs[2]);
    y0.abs().hypot(y1.abs()) / d
}

/// Rows i..i+3 of a matrix, columns lo..hi: the reflector I - tau v v^T.
#[inline]
fn rows3(m: &mut [f64], n: usize, i: usize, v: [f64; 2], tau: f64, lo: usize, hi: usize) {
    let (t1, t2) = (tau * v[0], tau * v[1]);
    for col in m[lo * n..hi.max(lo) * n].chunks_exact_mut(n) {
        if let [a, b, c] = &mut col[i..i + 3] {
            let w = *a + v[0] * *b + v[1] * *c;
            *a -= w * tau;
            *b -= w * t1;
            *c -= w * t2;
        }
    }
}
/// Columns j..j+3, rows lo..hi.
#[inline]
fn cols3(m: &mut [f64], n: usize, j: usize, v: [f64; 2], tau: f64, lo: usize, hi: usize) {
    if lo >= hi {
        return;
    }
    let (t1, t2) = (tau * v[0], tau * v[1]);
    let (a, rest) = m[j * n..(j + 3) * n].split_at_mut(n);
    let (b, c) = rest.split_at_mut(n);
    for ((x, y), z) in a[lo..hi].iter_mut().zip(&mut b[lo..hi]).zip(&mut c[lo..hi]) {
        let w = *x + v[0] * *y + v[1] * *z;
        *x -= w * tau;
        *y -= w * t1;
        *z -= w * t2;
    }
}

/// One step on the window first..=last; T's diagonal has no negligible entry there. `e`: the exponents of the
/// window's norms in H and T. The shifts are those of the window divided by these powers of 2: a quotient of the
/// entries as they are can overflow when the window is tiny in T.
pub(crate) fn step(p: &mut Pencil<f64>, first: usize, last: usize, rows: usize, cols: usize, iter: usize, e: (i32, i32)) -> Step {
    let l = last;
    let ends = (
        [p.h(l - 1, l - 1), p.h(l - 1, l), p.h(l, l - 1), p.h(l, l)],
        [p.t(l - 1, l - 1), p.t(l - 1, l), p.t(l, l)],
    );
    let tail = two(ends.0, ends.1);
    if first + 1 == last {
        return match tail {
            Two::Real(x, y) => {
                split_real(p, first, x, y, rows, cols);
                Step::Swept
            }
            Two::Complex(..) => {
                if standardize(p, first, rows, cols) {
                    Step::Block
                } else {
                    Step::Swept
                }
            }
        };
    }
    // from the scale of the last block to that of the window
    let k = scale_of(&ends.0) - e.0 - (scale_of(&ends.1) - e.1);
    let tail = match tail {
        Two::Real(x, y) => Two::Real(ldexp(x, k), ldexp(y, k)),
        Two::Complex(x, y) => Two::Complex(ldexp(x, k), ldexp(y, k)),
    };
    if let (Two::Real(x, _), true) = (tail, iter % 10 != 0) {
        // one real shift, the eigenvalue nearer to the last entry; rotations keep small columns accurate beside large
        // ones, which the reflectors of the double shift don't
        crate::qz::sweep(p, first, last, rows, cols, x, e);
        return Step::Swept;
    }
    // the entries of the scaled window
    let h = |i: usize, j: usize| ldexp(p.h(i, j), -e.0);
    let t = |i: usize, j: usize| ldexp(p.t(i, j), -e.1);
    // the shifts (r1, i1), (r2, i2)
    let (r1, i1, r2, i2) = if iter % 10 == 0 {
        // exceptional shifts, those of dlahqr (LAPACK 3.12): the eigenvalues of [x -0.4375 s; s x], x = m + 0.75 s
        let (i, k) = if iter % 20 == 0 { (first, first + 1) } else { (l, l - 1) };
        let s = (h(k.max(i), k.min(i)) / t(k.min(i), k.min(i))).abs();
        let x = 0.75 * s + h(i, i) / t(i, i);
        let y = 0.4375f64.sqrt() * s;
        (x, y, x, -y)
    } else {
        match tail {
            Two::Complex(x, y) => (x, y, x, -y),
            Two::Real(x, y) => (x, 0.0, y, 0.0),
        }
    };
    // the first column of (M - w1)(M - w2), M = H T^-1
    let f = first;
    let (t1, t2) = (t(f, f), t(f + 1, f + 1));
    let m11 = h(f, f) / t1;
    let m21 = h(f + 1, f) / t1;
    let m12 = (h(f, f + 1) - m11 * t(f, f + 1)) / t2;
    let m22 = (h(f + 1, f + 1) - m21 * t(f, f + 1)) / t2;
    let m32 = h(f + 2, f + 1) / t2;
    let s = (m11 - r2).abs() + i2.abs() + m21.abs();
    let mut v = [0.0; 3];
    if s > 0.0 {
        let q = m21 / s;
        v = [q * m12 + (m11 - r1) * ((m11 - r2) / s) - i1 * (i2 / s), q * (m11 + m22 - r1 - r2), q * m32];
    }
    for k in first..last - 1 {
        if k > first {
            v = [p.h(k, k - 1), p.h(k + 1, k - 1), p.h(k + 2, k - 1)];
        }
        let (beta, tau) = reflector(&mut v);
        if k > first {
            p.set_h(k, k - 1, beta);
            p.set_h(k + 1, k - 1, 0.0);
            p.set_h(k + 2, k - 1, 0.0);
        }
        let n = p.n;
        if tau != 0.0 {
            let w = [v[1], v[2]];
            rows3(&mut p.h, n, k, w, tau, k, cols);
            rows3(&mut p.t, n, k, w, tau, k, cols);
            if !p.q.is_empty() {
                cols3(&mut p.q, n, k, w, tau, 0, n);
            }
        }
        // T(k+1, k) = T(k+2, k) = 0 by a reflector from the right
        let mut x = null3([p.t(k + 1, k), p.t(k + 1, k + 1), p.t(k + 1, k + 2)], [p.t(k + 2, k), p.t(k + 2, k + 1), p.t(k + 2, k + 2)]);
        let (_, tau) = reflector(&mut x);
        if tau != 0.0 {
            let w = [x[1], x[2]];
            cols3(&mut p.h, n, k, w, tau, rows, (k + 4).min(last + 1));
            cols3(&mut p.t, n, k, w, tau, rows, k + 3);
            if !p.z.is_empty() {
                cols3(&mut p.z, n, k, w, tau, 0, n);
            }
        }
        p.set_t(k + 1, k, 0.0);
        p.set_t(k + 2, k, 0.0);
    }
    let k = last - 1;
    let (c, s, r) = f64::rotation(p.h(k, k - 1), p.h(k + 1, k - 1));
    p.set_h(k, k - 1, r);
    p.set_h(k + 1, k - 1, 0.0);
    p.left(k, c, s, k, k, cols);
    triangular2(p, k, rows);
    Step::Swept
}

/// T(k+1, k) = 0 by a rotation of the columns k, k+1.
fn triangular2(p: &mut Pencil<f64>, k: usize, rows: usize) {
    let (c, s, r) = f64::rotation(p.t(k + 1, k + 1), p.t(k + 1, k));
    p.set_t(k + 1, k + 1, r);
    p.set_t(k + 1, k, 0.0);
    p.right(k + 1, k, c, s, rows, k + 2, k + 1);
}

/// A unit vector x with a . x = b . x = 0: three rotations G with [a; b] G = [0 * *; 0 0 *], x = G e1
/// (SPEC.md, "The real sweep"). A reflector that takes x to a multiple of e1 has x as its first column.
fn null3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    // (c, s) with c p - s q = 0
    let rot = |p: f64, q: f64| {
        let (c, s, _) = f64::rotation(q, p);
        (c, s)
    };
    let (c1, s1) = rot(b[1], b[2]);
    let b2 = s1 * b[1] + c1 * b[2];
    let (a1, a2) = (c1 * a[1] - s1 * a[2], s1 * a[1] + c1 * a[2]);
    let (c2, s2) = rot(b[0], b2);
    let a0 = c2 * a[0] - s2 * a2;
    let (c3, s3) = rot(a0, a1);
    [c3 * c2, -s3 * c1 - c3 * s2 * s1, s3 * s1 - c3 * s2 * c1]
}

/// The 2 x 2 window at j with the real eigenvalues w1, w2 (of the scaled blocks, see [`Two`]): makes H(j+1, j) and T(j+1, j) zero. For each
/// eigenvalue the null vector x of A - w B gives the rotation of the columns, and then the rows are rotated to
/// make either A or B triangular; the choice with the smallest remainder in the other matrix is taken. If that
/// remainder is above 8 ulps of the matrix it stays in H, T is made triangular, and the iteration goes on.
fn split_real(p: &mut Pencil<f64>, j: usize, w1: f64, w2: f64, rows: usize, cols: usize) {
    let a0 = [p.h(j, j), p.h(j, j + 1), p.h(j + 1, j), p.h(j + 1, j + 1)];
    let b0 = [p.t(j, j), p.t(j, j + 1), 0.0, p.t(j + 1, j + 1)];
    let (ea, eb) = (scale_of(&a0), scale_of(&b0));
    let (a, b) = (a0.map(|x| ldexp(x, -ea)), b0.map(|x| ldexp(x, -eb)));
    // (error, right rotation, left rotation, B was made triangular)
    let mut best: Option<(f64, (f64, f64), (f64, f64), bool)> = None;
    for w in [w1, w2] {
        let g = 1.0 / w.abs().max(1.0);
        let c = |i: usize| g * a[i] - (g * w) * b[i];
        let (r1, r2) = ([c(0), c(1)], [c(2), c(3)]);
        let r = if r1[0].abs().max(r1[1].abs()) >= r2[0].abs().max(r2[1].abs()) { r1 } else { r2 };
        // x = (cr, sr), r . x = 0
        let (cr, sr) = if r == [0.0, 0.0] {
            (1.0, 0.0)
        } else {
            let (c, s, _) = f64::rotation(r[1], r[0]);
            (c, -s)
        };
        let mul = |m: &[f64; 4]| [m[0] * cr + m[1] * sr, m[1] * cr - m[0] * sr, m[2] * cr + m[3] * sr, m[3] * cr - m[2] * sr];
        let (ar, br) = (mul(&a), mul(&b));
        for by_b in [true, false] {
            let m = if by_b { &br } else { &ar };
            let (cl, sl, _) = f64::rotation(m[0], m[2]);
            let o = if by_b { &ar } else { &br };
            let err = (cl * o[2] - sl * o[0]).abs();
            if best.is_none_or(|x| err < x.0) {
                best = Some((err, (cr, sr), (cl, sl), by_b));
            }
        }
    }
    let Some((err, (cr, sr), (cl, sl), by_b)) = best else { return };
    p.right(j, j + 1, cr, sr, rows, j + 2, j + 2);
    p.left(j, cl, sl, j, j, cols);
    if err <= 8.0 * ULP {
        p.set_h(j + 1, j, 0.0);
        p.set_t(j + 1, j, 0.0);
    } else if by_b {
        p.set_t(j + 1, j, 0.0);
    } else {
        triangular2(p, j, rows);
    }
}

/// The 2 x 2 window at j with complex eigenvalues: rotations make T's block diagonal, T(j, j) >= T(j+1, j+1) > 0.
/// Returns false when the rounded block has real eigenvalues (the next step then splits it).
fn standardize(p: &mut Pencil<f64>, j: usize, rows: usize, cols: usize) -> bool {
    let b = [p.t(j, j), p.t(j, j + 1), p.t(j + 1, j + 1)];
    let e = scale_of(&b);
    let [f, g, h] = b.map(|x| ldexp(x, -e));
    // one-sided Jacobi: columns u, v of B R orthogonal (SPEC.md, "Standard 2 x 2 blocks")
    let (mut u, mut v) = ([f, 0.0], [g, h]);
    let (mut c, mut s) = (1.0f64, 0.0f64);
    for _ in 0..6 {
        let (uu, vv, uv) = (u[0] * u[0] + u[1] * u[1], v[0] * v[0] + v[1] * v[1], u[0] * v[0] + u[1] * v[1]);
        if uv == 0.0 || uv.abs() <= 0.25 * ULP * (uu.sqrt() * vv.sqrt()) {
            break;
        }
        let z = (vv - uu) / (2.0 * uv);
        let t = 1f64.copysign(z) / (z.abs() + 1f64.hypot(z));
        let cj = 1.0 / 1f64.hypot(t);
        let sj = cj * t;
        // u := c u - s v, v := s u + c v
        for i in 0..2 {
            (u[i], v[i]) = (cj * u[i] - sj * v[i], sj * u[i] + cj * v[i]);
        }
        (c, s) = (cj * c - sj * s, sj * c + cj * s);
    }
    // here u = c b1 - s b2, v = s b1 + c b2: the columns' rotation with sine -s
    let mut right = (c, -s);
    if u[0].hypot(u[1]) < v[0].hypot(v[1]) {
        // u := v, v := -u
        (u, v) = (v, [-u[0], -u[1]]);
        right = (s, c);
    }
    let d = right.0.hypot(right.1);
    right = (right.0 / d, right.1 / d);
    let (cl, sl, r) = f64::rotation(u[0], u[1]);
    let d2 = cl * v[1] - sl * v[0];
    p.right(j, j + 1, right.0, right.1, rows, j + 2, j + 2);
    p.left(j, cl, sl, j, j, cols);
    p.set_t(j, j, ldexp(r, e));
    p.set_t(j, j + 1, 0.0);
    p.set_t(j + 1, j, 0.0);
    p.set_t(j + 1, j + 1, ldexp(d2, e));
    for (k, d) in [(j, r), (j + 1, d2)] {
        if d < 0.0 {
            // the whole column, H(j+1, j) included
            let n = p.n;
            for m in [&mut p.h, &mut p.t] {
                m[k * n + rows..k * n + j + 2].iter_mut().for_each(|x| *x = -*x);
            }
            if !p.z.is_empty() {
                p.z[k * n..k * n + n].iter_mut().for_each(|x| *x = -*x);
            }
        }
    }
    let a = [p.h(j, j), p.h(j, j + 1), p.h(j + 1, j), p.h(j + 1, j + 1)];
    matches!(two(a, [p.t(j, j), 0.0, p.t(j + 1, j + 1)]), Two::Complex(..))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// numbers in (-1, 1), times powers of 10 down to 10^-range (SplitMix64)
    fn numbers(seed: u64, range: f64) -> impl FnMut() -> f64 {
        let mut s = seed;
        let mut next = move || {
            s = s.wrapping_add(0x9E3779B97F4A7C15);
            let mut z = s;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
            ((z ^ (z >> 31)) >> 11) as f64 / 9007199254740992.0
        };
        move || (2.0 * next() - 1.0) * 10f64.powf(-range * next())
    }
    fn pencil(h: [f64; 4], t: [f64; 3]) -> Pencil<f64> {
        Pencil { n: 2, h: vec![h[0], h[2], h[1], h[3]], t: vec![t[0], 0.0, t[1], t[2]], q: vec![], z: vec![] }
    }

    /// The choice among four ways leaves at most 8 ulps, so every real block is finished at once.
    #[test]
    fn real_blocks_split_at_once() {
        for range in [0.0, 3.0, 8.0] {
            let mut r = numbers(4, range);
            let mut k = 0;
            while k < 30_000 {
                let (a, b) = ([r(), r(), r(), r()], [r(), r(), r()]);
                if b[0].abs() < 1e-15 || b[2].abs() < 1e-15 {
                    continue;
                }
                if let Two::Real(x, y) = two(a, b) {
                    k += 1;
                    let mut p = pencil(a, b);
                    split_real(&mut p, 0, x, y, 0, 2);
                    assert!(p.h(1, 0) == 0.0 && p.t(1, 0) == 0.0, "{a:?} {b:?}: {:e} left", p.h(1, 0));
                }
            }
        }
    }

    /// A number that is no eigenvalue must not make an entry vanish.
    #[test]
    fn a_wrong_eigenvalue_drops_nothing() {
        let mut p = pencil([2.0, 1.0, 1.0, 2.0], [1.0, 0.5, 1.0]);
        let Two::Real(x, y) = two([2.0, 1.0, 1.0, 2.0], [1.0, 0.5, 1.0]) else { panic!() };
        split_real(&mut p, 0, x * (1.0 + 1e-9), y * (1.0 - 1e-9), 0, 2);
        assert!(p.t(1, 0) == 0.0 && p.h(1, 0).abs() > 1e-11 && p.h(1, 0).abs() < 1e-7, "{:e}", p.h(1, 0));
        // determinants keep their size: nothing was lost
        let (dh, dt) = (p.h(0, 0) * p.h(1, 1) - p.h(0, 1) * p.h(1, 0), p.t(0, 0) * p.t(1, 1));
        assert!((dh.abs() - 3.0).abs() < 1e-14 && (dt.abs() - 1.0).abs() < 1e-14);
    }
    #[test]
    fn a_pair_stays_a_pair_when_its_imaginary_part_underflows() {
        // alpha = u +- i u/32 about, with u = 2^-1074
        let u = f64::from_bits(1);
        let (al, be) = super::block_pairs([2.0 * u, u, -u, 0.0], [1.0, 0.0, 1.0 - 0.5f64.powi(10)]);
        assert!(al[0].im > 0.0 && al[1].im < 0.0 && be[0] > 0.0 && be[1] > 0.0, "{al:?} {be:?}");
    }

    /// H and T of order 4, Q = Z = I; `c`: the last entry below H's diagonal
    fn window(c: f64) -> Pencil<f64> {
        let h = [[4.0, 1.0, 2.0, -1.0], [3.0, -2.0, 1.0, 5.0], [0.0, 2.0, 1.0, 3.0], [0.0, 0.0, c, 2.0]];
        let t = [[2.0, 1.0, -1.0, 3.0], [0.0, 1.0, 2.0, 1.0], [0.0, 0.0, 4.0, 1.0], [0.0, 0.0, 0.0, 2.0]];
        let m = |x: [[f64; 4]; 4]| (0..16).map(|k| x[k % 4][k / 4]).collect::<Vec<_>>();
        let one = || (0..16).map(|k| f64::from(u8::from(k % 5 == 0))).collect::<Vec<_>>();
        Pencil { n: 4, h: m(h), t: m(t), q: one(), z: one() }
    }
    /// The implicit Q theorem: a step with the shifts w1, w2 makes Q's first column a multiple of (M - w1)(M - w2) e1,
    /// M = H T^-1, and with one shift w of (M - w) e1. Computed here as M (M e1) - (w1 + w2) M e1 + w1 w2 e1. `sum`, `product`: of the shifts.
    fn first_column(c: f64, iter: usize, sum: f64, product: Option<f64>) {
        let p = window(c);
        let times_m = |v: [f64; 4]| {
            let mut y = [0.0; 4];
            for i in (0..4).rev() {
                y[i] = (v[i] - (i + 1..4).map(|k| p.t(i, k) * y[k]).sum::<f64>()) / p.t(i, i);
            }
            [0, 1, 2, 3].map(|i| (0..4).map(|k| p.h(i, k) * y[k]).sum::<f64>())
        };
        let e1 = [1.0, 0.0, 0.0, 0.0];
        let m1 = times_m(e1);
        let want = match product {
            Some(q) => { let m2 = times_m(m1); [0, 1, 2, 3].map(|i| m2[i] - sum * m1[i] + q * e1[i]) }
            None => [0, 1, 2, 3].map(|i| m1[i] - sum * e1[i]),
        };
        let size = want.iter().map(|x| x * x).sum::<f64>().sqrt();
        let mut p = window(c);
        assert!(step(&mut p, 0, 3, 0, 4, iter, (2, 1)) == Step::Swept);
        let sign = (p.q[0] * want[0]).signum();
        for i in 0..4 {
            assert!((p.q[i] - sign * want[i] / size).abs() < 1e-14, "c {c}, iter {iter}: {:?}, expected {want:?} / {size}", &p.q[..4]);
        }
    }
    #[test]
    fn the_shifts_of_a_step() {
        // the last block [1 3; c 2] - w [4 1; 0 2]: 8 w^2 - (10 - c) w + 2 - 3 c = 0.
        // c = -4: complex, 8 w^2 - 14 w + 14
        first_column(-4.0, 1, 14.0 / 8.0, Some(14.0 / 8.0));
        // c = 3: real, 8 w^2 - 7 w - 7: one shift, the root nearer to M's last entry, 2/2 - (3/4) (1/2) = 5/8: (7 + sqrt(273)) / 16 = 1.47, not -0.60
        first_column(3.0, 1, (7.0 + 273f64.sqrt()) / 16.0, None);
        // every tenth step: x +- i y, x = 0.75 s + the last (every twentieth: the first) quotient, y^2 = 0.4375 s^2, so x^2 + y^2
        for c in [-4.0f64, 3.0] {
            let (s, x) = (c.abs() / 4.0, 0.75 * c.abs() / 4.0 + 1.0);
            first_column(c, 10, 2.0 * x, Some(x * x + 0.4375 * s * s));
            let (s, x) = (1.5, 0.75 * 1.5 + 2.0);
            first_column(c, 20, 2.0 * x, Some(x * x + 0.4375 * s * s));
        }
    }

    /// (alpha, beta) of a block whose T isn't diagonal yet: rows 0, 1 of `GIVEN` in tests/values (tools/fixed.py).
    #[test]
    fn pairs_of_an_unfinished_block() {
        let (al, be) = block_pairs([1.0, 2.0, -3.0, 1.0], [2.0, 1.0, 1.0]);
        let want = [1.9639610121239315, 1.4638501094227998, 2.29128784747792, -1.707825127659933, 1.3093073414159544, 1.5275252316519468];
        for (x, y) in [al[0].re, al[0].im, al[1].re, al[1].im, be[0], be[1]].iter().zip(want) {
            assert!((x - y).abs() < 1e-14, "{al:?} {be:?}");
        }
    }

    /// What is above 8 ulp stays: an eigenvalue that is off by 1e-14.
    #[test]
    fn a_remainder_above_8_ulp_stays() {
        let (a, b) = ([2.0, 1.0, 1.0, 2.0], [1.0, 0.5, 1.0]);
        let Two::Real(x, y) = two(a, b) else { panic!() };
        let mut p = pencil(a, b);
        split_real(&mut p, 0, x * (1.0 + 1e-14), y * (1.0 - 1e-14), 0, 2);
        assert!(p.h(1, 0).abs() > 8.0 * ULP && p.h(1, 0).abs() < 100.0 * ULP, "{:e}", p.h(1, 0));
    }
}
