//! Eigenvectors of the pencil in generalized Schur form by substitution (the method of dtgevc and ztgevc,
//! LAPACK 3.12.1, written anew for both kinds of scalars; SPEC.md, "Eigenvectors").

use crate::c64::C64;
use crate::pencil::Pencil;
use crate::scalar::{norm, Scalar};
use crate::types::{ldexp, Cancel, QzError, LIFT, ULP};

const ZERO: C64 = C64::ZERO;

/// The matrix M = beta S - alpha T of one eigenvalue, entry by entry; max(|alpha|, beta) is near 1, so M is as large
/// as S and T are (2^LIFT). The substitution uses M 2^-LIFT.
struct Shifted<'a, F> {
    p: &'a Pencil<F>,
    a: C64,
    b: f64,
}
impl<F: Scalar> Shifted<'_, F> {
    #[inline]
    fn at(&self, i: usize, j: usize) -> C64 {
        self.p.h(i, j).c().scale(self.b) - self.a * self.p.t(i, j).c()
    }
    #[inline]
    fn low(&self, i: usize, j: usize) -> C64 {
        self.at(i, j).shift(-LIFT)
    }
}

/// Multiplies x by a power of 2 when its largest entry is above 2^300.
fn tame(x: &mut [C64]) {
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.abs1()));
    if m > 1e90 {
        let e = crate::types::exponent(m);
        x.iter_mut().for_each(|v| *v = v.shift(-e));
    }
}

/// Solves the 2 x 2 system m x = r by elimination with complete pivoting; a pivot below `small` is replaced by
/// `small`.
fn solve2(m: [[C64; 2]; 2], r: [C64; 2], small: f64) -> [C64; 2] {
    let (mut i, mut j) = (0, 0);
    for a in 0..2 {
        for b in 0..2 {
            if m[a][b].abs1() > m[i][j].abs1() {
                (i, j) = (a, b);
            }
        }
    }
    let fix = |z: C64| if z.abs1() < small { C64::new(small, 0.0) } else { z };
    let piv = fix(m[i][j]);
    let l = m[1 - i][j].div(piv);
    let d = fix(m[1 - i][1 - j] - l * m[i][1 - j]);
    let y = (r[1 - i] - l * r[i]).div(d);
    let x = (r[i] - m[i][1 - j] * y).div(piv);
    if j == 0 {
        [x, y]
    } else {
        [y, x]
    }
}

/// The eigenvectors in the basis of the Schur vectors, as the columns of an n x n matrix: right ones,
/// (beta S - alpha T) x = 0, or left ones, y^H (beta S - alpha T) = 0. `al`, `be` are the pairs of `p.pairs()`.
/// A pair (0, 0) gives a unit coordinate vector.
pub(crate) fn schur_vectors<F: Scalar>(p: &Pencil<F>, al: &[C64], be: &[f64], left: bool, cancel: Cancel) -> Result<Vec<C64>, QzError> {
    let n = p.n;
    let mut out = vec![ZERO; n * n];
    let (ns, nt) = (norm(&p.h), norm(&p.t));
    let mut j = 0;
    while j < n {
        if cancel() {
            return Err(QzError::Cancelled);
        }
        let two = p.pair(j);
        let size = al[j].abs1().max(be[j]);
        let x = &mut out[j * n..j * n + n];
        if size == 0.0 {
            x[j] = C64::ONE;
            j += 1;
            continue;
        }
        let e = crate::types::exponent(size);
        let m = Shifted { p, a: al[j].shift(-e), b: ldexp(be[j], -e) };
        // (a pivot below the rounding errors of M)
        let small = ldexp(ULP * (m.b * ns).max(m.a.abs() * nt), -LIFT).max(crate::types::SAFMIN);
        let next = j + 1 + usize::from(two);
        // the start: a null vector of the diagonal block
        if two {
            let b = [[m.at(j, j), m.at(j, j + 1)], [m.at(j + 1, j), m.at(j + 1, j + 1)]];
            // right: r . x = 0 for the larger row r; left: conj(y) . r = 0 for the larger column
            let line = |k: usize| if left { [b[0][k], b[1][k]] } else { b[k] };
            let sz = |r: [C64; 2]| r[0].abs1().max(r[1].abs1());
            let r = if sz(line(0)) >= sz(line(1)) { line(0) } else { line(1) };
            let d = sz(r);
            let v = if d == 0.0 { [C64::ONE, ZERO] } else { [r[1].unscale(d), -r[0].unscale(d)] };
            (x[j], x[j + 1]) = if left { (v[0].conj(), v[1].conj()) } else { (v[0], v[1]) };
        } else {
            x[j] = C64::ONE;
        }
        if left {
            forward(&m, x, j, next, small);
        } else {
            backward(&m, x, j, next, small);
        }
        if two {
            // the vector of the conjugate eigenvalue
            for i in 0..n {
                out[i + (j + 1) * n] = out[i + j * n].conj();
            }
        }
        j = next;
    }
    Ok(out)
}

/// x[0..j] from x[j..next], by columns.
fn backward<F: Scalar>(m: &Shifted<F>, x: &mut [C64], j: usize, next: usize, small: f64) {
    let p = m.p;
    let n = p.n;
    // x[0..top] -= M[0..top, k] x_k
    let update = |x: &mut [C64], k: usize, top: usize| {
        let (f, g) = (x[k].scale(m.b).shift(-LIFT), (x[k] * m.a).shift(-LIFT));
        let (s, t) = (&p.h[k * n..k * n + top], &p.t[k * n..k * n + top]);
        for ((u, s), t) in x[..top].iter_mut().zip(s).zip(t) {
            *u = *u - f * s.c() + g * t.c();
        }
    };
    for k in j..next {
        update(x, k, j);
    }
    let mut i = j;
    while i > 0 {
        tame(&mut x[..next]);
        i -= 1;
        if i > 0 && p.pair(i - 1) {
            i -= 1;
            let b = [[m.low(i, i), m.low(i, i + 1)], [m.low(i + 1, i), m.low(i + 1, i + 1)]];
            let y = solve2(b, [x[i], x[i + 1]], small);
            (x[i], x[i + 1]) = (y[0], y[1]);
            tame(&mut x[..next]);
            update(x, i, i);
            update(x, i + 1, i);
        } else {
            let d = m.low(i, i);
            x[i] = x[i].div(if d.abs1() < small { C64::new(small, 0.0) } else { d });
            tame(&mut x[..next]);
            update(x, i, i);
        }
    }
}

/// y[next..] from y[j..next]: M^H y = 0, by the columns of M.
fn forward<F: Scalar>(m: &Shifted<F>, y: &mut [C64], j: usize, _next: usize, small: f64) {
    let p = m.p;
    let n = p.n;
    // sum over k in j..i of conj(M[k, c]) y_k
    let dot = |y: &[C64], c: usize, i: usize| {
        let (s, t) = (&p.h[c * n + j..c * n + i], &p.t[c * n + j..c * n + i]);
        let (mut u, mut v) = (ZERO, ZERO);
        for ((y, s), t) in y[j..i].iter().zip(s).zip(t) {
            u += s.c().conj() * *y;
            v += t.c().conj() * *y;
        }
        (u.scale(m.b) - m.a.conj() * v).shift(-LIFT)
    };
    let mut i = _next;
    while i < n {
        tame(&mut y[j..i]);
        if p.pair(i) {
            let r = [-dot(y, i, i), -dot(y, i + 1, i)];
            let b = [[m.low(i, i).conj(), m.low(i + 1, i).conj()], [m.low(i, i + 1).conj(), m.low(i + 1, i + 1).conj()]];
            let z = solve2(b, r, small);
            (y[i], y[i + 1]) = (z[0], z[1]);
            i += 2;
        } else {
            let d = m.low(i, i).conj();
            y[i] = -dot(y, i, i).div(if d.abs1() < small { C64::new(small, 0.0) } else { d });
            i += 1;
        }
    }
}
