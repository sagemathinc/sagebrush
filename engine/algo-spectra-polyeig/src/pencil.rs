//! From the scaled polynomial to a pencil without the zero and infinite eigenvalues that A_0 and A_d show, and from the
//! pencil's eigenvectors back to those of the polynomial. SPEC.md, "The pencil", has the derivation.
use crate::driver::{Error, Lower};
use crate::scalar::{add_product, adjoint, plain, times, Scalar, View};
use qz::{Cancel, Eig, C64};

/// M = U diag(s) V^H, U and V square.
#[derive(Clone)]
pub(crate) struct Factors<T> {
    pub u: Vec<T>,
    pub s: Vec<f64>,
    pub v: Vec<T>,
}

/// The constraint rows C = [Uc diag(s) 0] [V1 V2]^H that were taken out with the columns V1.
struct Constraint<T> {
    m: usize,
    c: usize,
    f: Factors<T>,
    /// the kept rows of A and B (the polynomial's, not negated) times V1
    av: Vec<T>,
    bv: Vec<T>,
}

pub(crate) struct Pencil<T> {
    n: usize,
    d: usize,
    /// ranks of A_0 and A_d
    pub low: usize,
    pub high: usize,
    /// beta a v = alpha b v
    pub a: Vec<T>,
    pub b: Vec<T>,
    pub order: usize,
    constraint: Option<Constraint<T>>,
}

fn product<T: Scalar>(m: usize, n: usize, k: usize, a: View<T>, b: View<T>) -> Vec<T> {
    let mut c = vec![T::default(); m * n];
    add_product(m, n, k, 1.0, a, b, &mut c, m.max(1));
    c
}
/// The first r rows of diag(s) V^H, and zeros below.
fn rows<T: Scalar>(f: &Factors<T>, r: usize, n: usize) -> Vec<T> {
    let mut c = vec![T::default(); n * n];
    for i in 0..r {
        (0..n).for_each(|j| c[i + j * n] = times(f.v[j + i * n].conj(), f.s[i]));
    }
    c
}

impl<T: Scalar + Lower> Pencil<T> {
    /// `p`: the coefficients; `first`, `last`: the factors of A_0 and A_d with ranks `low` and `high` (not used for d = 1).
    pub fn new(n: usize, p: &[Vec<T>], first: &Factors<T>, last: &Factors<T>, low: usize, high: usize, left: bool, cancel: Cancel) -> Result<Pencil<T>, Error> {
        let d = p.len() - 1;
        if d == 1 {
            let a = p[0].iter().map(|x| -*x).collect();
            return Ok(Pencil { n, d, low: n, high: n, a, b: p[1].clone(), order: n, constraint: None });
        }
        let one = T::new(1.0, 0.0);
        let turn = |a: &[T]| if high < n { product(n, n, n, adjoint(&last.u, n), plain(a, n)) } else { a.to_vec() };
        let big = n * (d - 1) + low;
        let (mut a, mut b) = (vec![T::default(); big * big], vec![T::default(); big * big]);
        // block row k = 0..d of the companion form: A_(d-1-k) in the first columns, then -1 and z on two diagonals
        for k in 0..d {
            let (start, height) = (k * n, if k + 1 < d { n } else { low });
            let c = if k + 1 == d && low < n { rows(first, low, n) } else { turn(&p[d - 1 - k]) };
            for j in 0..n {
                a[start + j * big..start + j * big + height].copy_from_slice(&c[j * n..j * n + height]);
            }
            if k > 0 {
                (0..height).for_each(|i| b[(start + i) * (big + 1)] = one);
            }
            if k + 2 < d || (k + 2 == d && low == n) {
                (0..n).for_each(|i| a[start + i + (start + n + i) * big] = -one);
            } else if k + 2 == d {
                let w = turn_rows(n, low, &first.u, if high < n { Some(&last.u) } else { None });
                for j in 0..low {
                    (0..n).for_each(|i| a[start + i + (start + n + j) * big] = -w[i + j * n]);
                }
            }
            if cancel() {
                return Err(Error::Cancelled);
            }
        }
        let c = if high < n { rows(last, high, n) } else { p[d].clone() };
        for j in 0..n {
            b[j * big..j * big + n].copy_from_slice(&c[j * n..(j + 1) * n]);
        }
        let mut constraint = None;
        let mut order = big;
        if high < n {
            let m = n - high;
            let c = n + if d == 2 { low } else { n };
            let mut r = vec![T::default(); m * c];
            for j in 0..c {
                r[j * m..(j + 1) * m].copy_from_slice(&a[high + j * big..n + j * big]);
            }
            let f = T::svd(m, c, r, true, cancel)?;
            order = big - m;
            let keep = |i: usize| if i < high { i } else { i + m };
            let shrink = |a: &[T]| -> (Vec<T>, Vec<T>) {
                let mut part = vec![T::default(); order * c];
                for j in 0..c {
                    (0..order).for_each(|i| part[i + j * order] = a[keep(i) + j * big]);
                }
                let mut out = product(order, c - m, c, plain(&part, order), plain(&f.v[m * c..], c));
                out.reserve(order * (big - c));
                for j in c..big {
                    out.extend((0..order).map(|i| a[keep(i) + j * big]));
                }
                let gone = if left { product(order, m, c, plain(&part, order), plain(&f.v, c)) } else { Vec::new() };
                (out, gone)
            };
            let (a1, av) = shrink(&a);
            let (b1, bv) = shrink(&b);
            (a, b) = (a1, b1);
            constraint = Some(Constraint { m, c, f, av, bv });
        }
        a.iter_mut().for_each(|x| *x = -*x);
        Ok(Pencil { n, d, low, high, a, b, order, constraint })
    }

    /// The polynomial's right eigenvectors: the first block of the companion form's.
    pub fn right(&self, e: &Eig) -> Vec<C64> {
        let (n, order) = (self.n, self.order);
        match &self.constraint {
            None => (0..order).flat_map(|j| e.vr[j * order..j * order + n].iter().copied()).collect(),
            Some(k) => {
                let v: Vec<C64> = complex(&k.f.v[k.m * k.c..]);
                product(n, order, k.c - k.m, plain(&v, k.c), plain(&e.vr, order))
            }
        }
    }

    /// The polynomial's left eigenvectors, not normalized: for |z| >= 1 from the first block of the companion form's, for
    /// |z| < 1 from the last, with what the deflation took away put back.
    pub fn left(&self, e: &Eig, first: &Factors<T>, last: &Factors<T>, cancel: Cancel) -> Result<Vec<C64>, Error> {
        let (n, d, order) = (self.n, self.d, self.order);
        if d == 1 {
            return Ok(e.vl.clone());
        }
        let q = self.constraint.as_ref().map(|_| complex(&last.u));
        let u = if self.low < n { complex(&first.u) } else { Vec::new() };
        let gone = self.constraint.as_ref().map(|k| (complex(&k.av), complex(&k.bv), complex(&k.f.u)));
        let back = |w: Vec<C64>| match &q {
            Some(q) => product(n, 1, n, plain(q, n), plain(&w, n)),
            None => w,
        };
        let mut out = Vec::with_capacity(n * order);
        for j in 0..order {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let w = &e.vl[j * order..(j + 1) * order];
            let s = 1.0 / e.alpha[j].abs().max(e.beta[j]);
            let (al, be) = (e.alpha[j].scale(s), e.beta[j] * s);
            // block k = 1..d-1, as the companion form has it
            let block = |k: usize| -> Vec<C64> {
                let start = self.high + (k - 1) * n;
                back(w[start..start + if k + 1 < d { n } else { self.low }].to_vec())
            };
            // the first block; if something is put back, times beta and the second number returned, the smallest singular value of the
            // constraint. (If that is 0, P is singular and only the part put back for it is left. Nothing is divided by a small number.)
            let top = || -> (Vec<C64>, f64) {
                match (&self.constraint, &gone) {
                    (Some(k), Some((av, bv, uc))) => {
                        let mut r = product(k.m, 1, order, adjoint(av, order), plain(w, order));
                        let rb = product(k.m, 1, order, adjoint(bv, order), plain(w, order));
                        let least = k.f.s[k.m - 1];
                        for i in 0..k.m {
                            let x = r[i].scale(be) + al.conj() * rb[i];
                            r[i] = -x.scale(if k.f.s[i] > 0.0 { least / k.f.s[i] } else { 1.0 });
                        }
                        let mut y: Vec<C64> = w[..self.high].iter().map(|x| x.scale(be * least)).collect();
                        y.extend(product(k.m, 1, k.m, plain(uc, k.m), plain(&r, k.m)));
                        (back(y), least)
                    }
                    _ => (w[..n].to_vec(), 1.0),
                }
            };
            if al.abs() >= be {
                out.extend(top().0);
            } else if self.low == n {
                out.extend(block(d - 1));
            } else {
                let start = self.high + (d - 2) * n;
                // (beta is 1 here)
                let (before, by) = if d == 2 { top() } else { (block(d - 2), 1.0) };
                let mut c: Vec<C64> = w[start..start + self.low].iter().map(|x| *x * al.conj().scale(by)).collect();
                let rest = n - self.low;
                c.extend(product(rest, 1, n, adjoint(&u[self.low * n..], n), plain(&before, n)));
                out.extend(product(n, 1, n, plain(&u, n), plain(&c, n)));
            }
        }
        Ok(out)
    }
}

/// Q^H U1 (or U1 alone), U1 the first k columns of U.
fn turn_rows<T: Scalar>(n: usize, k: usize, u: &[T], q: Option<&Vec<T>>) -> Vec<T> {
    match q {
        Some(q) => product(n, k, n, adjoint(q, n), plain(u, n)),
        None => u[..n * k].to_vec(),
    }
}

pub(crate) fn complex<T: Scalar>(a: &[T]) -> Vec<C64> {
    a.iter().map(|x| C64::new(x.parts().0, x.parts().1)).collect()
}
