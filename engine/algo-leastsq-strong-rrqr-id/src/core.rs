//! The strong rank-revealing QR factorization of Gu and Eisenstat (1996).
//!
//! R = [R11 R12; 0 R22] comes from [`crate::qrcp::partial`]. Then, while some rho_ij = (|W_ij|^2 + r_i^2 c_j^2)^(1/2) is over f, columns i and k + j are
//! interchanged, W = R11^-1 R12, r_i the norm of row i of R11^-1, c_j that of column j of R22. R itself is changed by orthogonal transformations only, which are
//! kept as [`Op`]s for Q; W and R11^-1 are updated beside it, only to choose the next pair, and computed anew from R after every [`FRESH`] interchanges and before
//! anything is returned.

use crate::house::{apply_q, largest, larfg, Reflectors};
use crate::qrcp::{partial, swap_cols, Stop, FLUSH};
use crate::scalar::{amax1, axpy, dotc, exponent, ldexp, nrm2, nrm2_asked, scale2, sq, Ctx, Scalar, PIECE};
use crate::tri::{inverse, solve_upper};
use crate::types::{size, zeros, Mat, RqError, MAX_ELEMS};

/// Which k.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pick {
    /// this many columns, 0 <= k <= min(m, n) (fewer if nothing at all is left after fewer: R22 is computed as
    /// zero, or is under 2^-1800 of the largest entry; see SPEC.md)
    Rank(usize),
    /// the k at which the pivoted QR factorization first has ||R22||_F <= eps ||A||_F; more, if the interchanges bring R22 over that again
    Tol(f64),
    /// SciPy's rule: the leading k with |R_kk| > eps |R_11| in the pivoted QR factorization
    Diagonal(f64),
}

/// The same by name, for callers that can't write the variants.
impl Pick {
    pub fn rank(k: usize) -> Pick {
        Pick::Rank(k)
    }
    pub fn tolerance(eps: f64) -> Pick {
        Pick::Tol(eps)
    }
    pub fn diagonal(eps: f64) -> Pick {
        Pick::Diagonal(eps)
    }
}

/// The bound f, and a limit for the work.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// f >= 1; the default is 2. Infinity: no interchanges, QR with column pivoting alone.
    pub f: f64,
    /// stop after so many interchanges, with `strong == false` in [`Quality`]; the default is no limit: they end by themselves (SPEC.md, 4)
    pub max_swaps: Option<usize>,
}
impl Default for Options {
    fn default() -> Options {
        Options { f: 2.0, max_swaps: None }
    }
}
impl Options {
    pub fn with_f(f: f64) -> Options {
        Options { f, max_swaps: None }
    }
}

/// An interchange is made when rho is over f (1 + SLACK): rounding errors alone don't count.
pub(crate) const SLACK: f64 = 1.0 / 17179869184.0; // 2^-34, 5.8e-11
const FRESH: usize = 32;
/// So many interchanges may fail (see [`Work::settle`]).
const LOST: usize = 10;
/// The largest |re| or |im| is brought to [2^TOP, 2^(TOP + 1)).
const TOP: i32 = 900;

/// One change of R: rotations of the rows `row - cs.len()`, ..., `row` (neighbours, from the top), then the reflector I - tau v v^H on the rows from
/// `row` on. R_new = H^H G R, so Q_new = Q G^H H.
#[derive(Clone, Debug)]
struct Op<T> {
    row: usize,
    cs: Vec<(f64, T)>,
    v: Vec<T>,
    tau: T,
}
impl<T: Scalar> Op<T> {
    /// c := G c
    fn turn(&self, c: &mut [T]) {
        let first = self.row - self.cs.len();
        let mut a = match c.get(first) {
            Some(x) => *x,
            None => return,
        };
        for (l, &(cs, s)) in self.cs.iter().enumerate() {
            let b = c[first + l + 1];
            c[first + l] = a.scale(cs) + s * b;
            a = b.scale(cs) - s.conj() * a;
        }
        c[self.row] = a;
    }
    /// c := G^H c
    fn turn_back(&self, c: &mut [T]) {
        let first = self.row - self.cs.len();
        for (l, &(cs, s)) in self.cs.iter().enumerate().rev() {
            let (a, b) = (c[first + l], c[first + l + 1]);
            c[first + l] = a.scale(cs) - s * b;
            c[first + l + 1] = b.scale(cs) + s.conj() * a;
        }
    }
    /// c := H c, or H^H c
    fn reflect(&self, adj: bool, c: &mut [T]) {
        if self.tau != T::default() {
            let c = &mut c[self.row..];
            let t = if adj { self.tau.conj() } else { self.tau };
            let s = -(t * dotc(&self.v, c));
            axpy(c, s, &self.v);
        }
    }
}

/// (c, s) with [c s; -conj(s) c] [a; b] = [r; 0], c real. (Derived in SPEC.md, "Small loops".)
fn rotation<T: Scalar>(a: T, b: T) -> (f64, T) {
    let big = amax1(a).max(amax1(b));
    if big == 0.0 || b == T::default() {
        return (1.0, T::default());
    }
    if a == T::default() {
        return (0.0, T::ONE);
    }
    // a's phase at a's own size: beside a large b it may vanish
    let ph = scale2(a, -exponent(amax1(a)));
    let ph = ph.scale(1.0 / nrm2(&[ph]));
    let e = -exponent(big);
    let (a, b) = (scale2(a, e), scale2(b, e));
    let h = nrm2(&[a, b]);
    (nrm2(&[a]) / h, (ph * b.conj()).scale(1.0 / h))
}

/// The matrix times 2^up.
pub(crate) struct Scaled<T> {
    pub a: Vec<T>,
    pub up: i32,
    /// some part that isn't 0 is under 2^-1800 of the largest: it may have lost digits, or be gone
    pub small: bool,
}
pub(crate) fn scaled<T: Scalar>(a: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Scaled<T>, RqError> {
    crate::scalar::ask(cancel, 0, 0)?;
    let mut big = 0.0f64;
    for (l, a) in a.data().chunks(PIECE).enumerate() {
        crate::scalar::ask(cancel, l, PIECE)?;
        let (b, finite) = largest(a);
        if !finite {
            return Err(RqError::NotFinite);
        }
        big = big.max(b);
    }
    let mut w = crate::scalar::zeros_asked::<T>(cancel, size(a.rows(), a.cols())?)?;
    if big == 0.0 {
        return Ok(Scaled { a: w, up: 0, small: false });
    }
    let up = TOP - exponent(big);
    let least = ldexp(1.0, exponent(big) - 2 * TOP);
    let mut small = false;
    let odd = |x: f64| (x != 0.0) & (x.abs() < least);
    let f = if (-1022..=1023).contains(&up) { ldexp(1.0, up) } else { 0.0 };
    for (l, (w, a)) in w.chunks_mut(4096).zip(a.data().chunks(4096)).enumerate() {
        crate::scalar::ask(cancel, l, 4096)?;
        if f != 0.0 {
            w.iter_mut().zip(a).for_each(|(w, a)| *w = a.scale(f));
        } else {
            w.iter_mut().zip(a).for_each(|(w, a)| *w = scale2(*a, up));
        }
        small |= a.iter().fold(false, |s, a| s | odd(a.re()) | odd(a.im()));
    }
    Ok(Scaled { a: w, up, small })
}

/// W, R11^-1 and the norms, for choosing.
struct State<T> {
    /// R11^-1 R12, k x (n - k)
    w: Vec<T>,
    /// 2^e R11^-1
    x: Vec<T>,
    e: i32,
    /// the norms of x's rows
    r: Vec<f64>,
    /// 2^-e times the norms of R22's columns
    c: Vec<f64>,
}
/// The norms of the rows of the k x k matrix x.
fn row_norms<T: Scalar>(x: &[T], k: usize, r: &mut [f64]) {
    let mut top = 0.0f64;
    let mut fine = true;
    for v in x {
        let y = amax1(*v);
        fine &= y.is_finite() && !(v.re() + v.im()).is_nan();
        top = top.max(y);
    }
    r.fill(0.0);
    let e = if top > 0.0 && fine { exponent(top) } else { 0 };
    for c in x.chunks_exact(k.max(1)) {
        for (r, v) in r.iter_mut().zip(c) {
            *r += sq(scale2(*v, -e));
        }
    }
    r.iter_mut().for_each(|r| *r = ldexp(r.sqrt(), e));
}

#[derive(Clone, Copy)]
enum Next {
    /// the largest rho; none is over the limit
    Settled(f64),
    /// this pair, and its rho
    Pair(usize, usize, f64),
    /// this pair: a number of W or R11^-1 overflowed there
    Wild(usize, usize),
}
impl<T: Scalar> State<T> {
    fn next(&self, k: usize, limit: f64) -> Next {
        let rest = self.c.len();
        if k == 0 || rest == 0 {
            return Next::Settled(0.0);
        }
        let mut top = 0.0f64;
        for (j, w) in self.w.chunks_exact(k).enumerate() {
            let (big, fine) = largest(w);
            if !fine {
                // (the lowest: those above may only follow from it)
                let i = w.iter().rposition(|x| !x.re().is_finite() || !x.im().is_finite());
                return Next::Wild(i.unwrap_or(k - 1), j);
            }
            top = top.max(big);
        }
        let (jmax, cmax) = self.c.iter().enumerate().fold((0, 0.0), |a, (j, c)| if *c > a.1 { (j, *c) } else { a });
        let rmax = self.r.iter().fold(0.0f64, |a, r| a.max(*r));
        if cmax > 0.0 {
            if let Some(i) = self.r.iter().rposition(|r| !(r * cmax).is_finite()) {
                return Next::Wild(i, jmax);
            }
        }
        // squares must not overflow
        let size = if cmax > 0.0 { top.max(rmax * cmax) } else { top };
        let s = if size > 1e150 { ldexp(1.0, -600) } else if size < 1e-150 { ldexp(1.0, 600) } else { 1.0 };
        let (mut best, mut at) = (-1.0, (0, 0));
        for (j, (w, c)) in self.w.chunks_exact(k).zip(&self.c).enumerate() {
            let val = |i: usize| {
                // (r_i may be infinite where all of R22 is 0: their product is 0 then, not a NaN)
                let y = if *c == 0.0 { 0.0 } else { self.r[i] * c * s };
                sq(w[i].scale(s)) + y * y
            };
            let mut mx = 0.0f64;
            for i in 0..k {
                let v = val(i);
                if v > mx {
                    mx = v;
                }
            }
            if mx >= best {
                // ties: the smallest i, then j
                let i = (0..k).position(|i| val(i) >= mx).unwrap_or(0);
                if mx > best || i < at.0 {
                    (best, at) = (mx, (i, j));
                }
            }
        }
        let rho = best.sqrt() / s;
        if rho > limit {
            Next::Pair(at.0, at.1, rho)
        } else {
            Next::Settled(rho)
        }
    }
}

/// The factorization being worked on: A 2^up P = Q [R11 R12; 0 R22].
struct Work<T> {
    m: usize,
    n: usize,
    k: usize,
    /// columns 0..k0: the first reflectors (below the diagonal); columns k..n: R12 above R22
    a: Vec<T>,
    tau: Vec<T>,
    ops: Vec<Op<T>>,
    /// keep `ops`? Only Q needs them, and there can be many.
    for_q: bool,
    /// k x k, zeros below the diagonal
    r11: Vec<T>,
    perm: Vec<usize>,
}
/// What [`Work::swap`] changes, as it was.
struct Kept<T> {
    r11: Vec<T>,
    rest: Vec<T>,
    perm: Vec<usize>,
    ops: usize,
}
fn push<X>(v: &mut Vec<X>, x: X) -> Result<(), RqError> {
    v.try_reserve(1).map_err(|_| RqError::TooLarge)?;
    v.push(x);
    Ok(())
}

impl<T: Scalar> Work<T> {
    fn done(&mut self, op: Op<T>) -> Result<(), RqError> {
        if self.for_q {
            push(&mut self.ops, op)?;
        }
        Ok(())
    }
    fn rest(&self) -> usize {
        self.n - self.k
    }
    /// Column j of [R12; R22]
    fn col(&self, j: usize) -> &[T] {
        &self.a[(self.k + j) * self.m..(self.k + j + 1) * self.m]
    }
    fn norms(&self, cx: &Ctx, e: i32, c: &mut [f64]) -> Result<(), RqError> {
        for (j, c) in c.iter_mut().enumerate() {
            cx.ask(j, self.m)?;
            *c = ldexp(nrm2(&self.col(j)[self.k..]), -e);
        }
        Ok(())
    }
    /// W, R11^-1 and the norms from R.
    fn fresh(&self, cx: &mut Ctx) -> Result<State<T>, RqError> {
        let (k, rest) = (self.k, self.rest());
        let mut c = cx.zeros::<f64>(rest)?;
        self.norms(cx, 0, &mut c)?;
        // (R11^-1 times about the least of R11's diagonal: numbers near 1 when the pivots were good)
        let least = (0..k).map(|i| amax1(self.r11[i * k + i])).fold(f64::MAX, f64::min);
        let e = exponent(least.max(f64::MIN_POSITIVE)).clamp(-TOP, TOP);
        // (each row of R11 times the power of two that brings its diagonal to about 1, and R12's rows as well: R's entries are near 2^900, and
        // products with them would overflow long before W does)
        let mut d = cx.zeros::<i32>(k)?;
        d.iter_mut().enumerate().for_each(|(i, d)| *d = -exponent(amax1(self.r11[i * k + i]).max(f64::MIN_POSITIVE)));
        let mut r11 = cx.zeros::<T>(size(k, k)?)?;
        for (l, (r, c)) in r11.chunks_exact_mut(k.max(1)).zip(self.r11.chunks_exact(k.max(1))).enumerate() {
            cx.ask(l, k)?;
            r.iter_mut().zip(c).zip(&d).for_each(|((r, c), d)| *r = scale2(*c, *d));
        }
        let mut w = cx.zeros::<T>(size(k, rest)?)?;
        for (j, w) in w.chunks_exact_mut(k.max(1)).enumerate() {
            cx.ask(j, k)?;
            w.iter_mut().zip(self.col(j)).zip(&d).for_each(|((w, c), d)| *w = scale2(*c, *d));
        }
        solve_upper(cx, &r11, k, k, &mut w, k, rest)?;
        let x = inverse(cx, &r11, k, |j| ldexp(1.0, e + d[j]))?;
        let mut r = cx.zeros::<f64>(k)?;
        row_norms(&x, k, &mut r);
        c.iter_mut().for_each(|c| *c = ldexp(*c, -e));
        Ok(State { w, x, e, r, c })
    }
    /// Applies `op` to all columns of the rest.
    fn reflect_rest(&mut self, cx: &Ctx, op: &Op<T>) -> Result<(), RqError> {
        let (k, m) = (self.k, self.m);
        for (j, c) in self.a[k * m..].chunks_exact_mut(m).enumerate() {
            cx.ask(j, m)?;
            op.turn(c);
            op.reflect(true, c);
        }
        Ok(())
    }
    /// Interchanges column i of R11, which goes to position k + j, and column j of the rest, which becomes the last of R11; the columns
    /// between move up by one. Updates `st`, if given.
    ///
    /// With R11 = [S b; 0 g] after column i was moved to the end and the triangle restored, and the new R11 = [S b'; 0 g'], both with the same S:
    /// p = S^-1 b, q = S^-1 b'; S^-1 (R12's first rows) = W_top + p W_last; the new W has the last row (new row k) / g' and above it
    /// S^-1 (R12's first rows) - q (that row). R11^-1 changes only in its last column, to [-q; 1] / g'.
    fn swap(&mut self, cx: &mut Ctx, i: usize, j: usize, st: Option<&mut State<T>>) -> Result<(), RqError> {
        let (m, k) = (self.m, self.k);
        let last = k - 1;
        let mut op = Op { row: last, cs: Vec::new(), v: cx.zeros::<T>(m - last)?, tau: T::default() };
        op.cs.try_reserve_exact(last - i).map_err(|_| RqError::TooLarge)?;
        // column i to the end; the triangle again
        self.r11[i * k..].rotate_left(k);
        self.perm[i..k].rotate_left(1);
        for l in i..last {
            let (a, b) = (self.r11[l * k + l], self.r11[l * k + l + 1]);
            let (c, s) = rotation(a, b);
            // (the rows l and l + 1, column by column: columns l.. of R11)
            cx.ask(l, k)?;
            for q in self.r11[l * k..].chunks_exact_mut(k) {
                let (a, b) = (q[l], q[l + 1]);
                q[l] = a.scale(c) + s * b;
                q[l + 1] = b.scale(c) - s.conj() * a;
            }
            self.r11[l * k + l + 1] = T::default();
            op.cs.push((c, s));
        }
        // the rest's rows
        for (l, c) in self.a[k * m..].chunks_exact_mut(m).enumerate() {
            cx.ask(l, m)?;
            op.turn(c);
        }
        // the exchange: `old` is the column that leaves, `new` the one that comes
        let mut old = cx.zeros::<T>(k)?;
        old.copy_from_slice(&self.r11[last * k..]);
        let at = (k + j) * m;
        let new = &mut self.a[at..at + m];
        op.v.copy_from_slice(&new[last..]);
        let (head, tail) = op.v.split_at_mut(1);
        let (beta, tau) = larfg(head[0], tail);
        head[0] = T::ONE;
        op.tau = tau;
        self.r11[last * k..last * k + last].copy_from_slice(&new[..last]);
        self.r11[last * k + last] = T::from_re(beta);
        new.fill(T::default());
        new[..k].copy_from_slice(&old);
        self.perm.swap(last, k + j);
        for (l, c) in self.a[k * m..].chunks_exact_mut(m).enumerate() {
            cx.ask(l, m)?;
            op.reflect(true, c);
        }
        if let Some(st) = st {
            let g = T::from_re(beta).recip();
            let (mut p, mut q) = (old, cx.zeros::<T>(k)?);
            q.copy_from_slice(&self.r11[last * k..]);
            p[last] = T::default();
            q[last] = T::default();
            solve_upper(cx, &self.r11, k, last, &mut p, k, 1)?;
            solve_upper(cx, &self.r11, k, last, &mut q, k, 1)?;
            for (l, w) in st.w.chunks_exact_mut(k).enumerate() {
                cx.ask(l, k)?;
                w[i..].rotate_left(1);
                if l == j {
                    w.copy_from_slice(&p);
                } else {
                    let y = w[last];
                    axpy(&mut w[..last], y, &p[..last]);
                }
                let y = self.a[(k + l) * m + last] * g;
                axpy(&mut w[..last], -y, &q[..last]);
                w[last] = y;
            }
            // R11^-1: its rows move as R11's columns did, its columns turn as R11's rows did
            for (l, x) in st.x.chunks_exact_mut(k).enumerate() {
                cx.ask(l, k)?;
                x[i..].rotate_left(1);
            }
            for (l, &(c, s)) in (i..last).zip(&op.cs) {
                cx.ask(l, k)?;
                let (x, y) = st.x[l * k..].split_at_mut(k);
                for (x, y) in x.iter_mut().zip(&mut y[..k]) {
                    (*x, *y) = (x.scale(c) + s.conj() * *y, y.scale(c) - s * *x);
                }
            }
            let f = g.scale(ldexp(1.0, st.e));
            q[last] = -T::ONE;
            st.x[last * k..].iter_mut().zip(&q).for_each(|(x, q)| *x = -(*q * f));
            row_norms(&st.x, k, &mut st.r);
            self.norms(cx, st.e, &mut st.c)?;
        }
        self.done(op)
    }
    /// Is rho_ij, from R as it is, not over the limit? y, the conjugate of row i of R11^-1, solves R11^H y = e_i, and W_ij = y^H (column j of R12).
    fn stale(&self, i: usize, j: usize, limit: f64) -> Result<bool, RqError> {
        let k = self.k;
        let mut y = zeros::<T>(k)?;
        for l in i..k {
            let c = &self.r11[l * k..(l + 1) * k];
            let s = if l == i { T::ONE } else { -dotc(&c[i..l], &y[i..l]) };
            y[l] = s * c[l].conj().recip();
        }
        let b = self.col(j);
        let c = nrm2(&b[k..]);
        let rho = nrm2(&[dotc(&y[i..], &b[i..k])]).hypot(if c == 0.0 { 0.0 } else { nrm2(&y[i..]) * c });
        Ok(rho.is_nan() || rho <= limit)
    }
    /// log2 |det R11|, the logarithm of the chosen columns' volume
    fn volume(&self) -> f64 {
        (0..self.k).map(|i| nrm2(&self.r11[i * self.k + i..=i * self.k + i]).log2()).sum()
    }
    /// Interchanges until no rho is over f (1 + SLACK), or `max` of them are done, or [`LOST`] of them failed. The state returned was computed from R as it
    /// is now. (rho, strong?)
    ///
    /// An interchange multiplies |det R11| by its rho > f >= 1. One after which the computed |det R11| hasn't grown by f^(1/2) at least has failed: R11 was singular but
    /// for rounding errors. In a round that comes back to an earlier R11 one must fail, so this ends without `max` too (SPEC.md, 4). If the limit is reached and one
    /// has failed, the factorization is put back to what it was before the first failure.
    fn settle(&mut self, cx: &mut Ctx, f: f64, max: usize, swaps: &mut usize) -> Result<(State<T>, f64, bool), RqError> {
        let limit = f * (1.0 + SLACK);
        let (mut lost, mut kept) = (0, None);
        loop {
            let mut st = self.fresh(cx)?;
            for since in 0..FRESH {
                cx.check()?;
                let next = st.next(self.k, limit);
                let (i, j, wild) = match next {
                    Next::Settled(rho) if since == 0 => return Ok((st, rho, true)),
                    Next::Settled(_) => break,
                    Next::Pair(..) | Next::Wild(..) if *swaps >= max || lost >= LOST => {
                        if since > 0 {
                            break;
                        }
                        if let (Some(k), true) = (kept.take(), lost > 0) {
                            self.back(k);
                            // (the old one first: two at a time are never needed)
                            drop(st);
                            st = self.fresh(cx)?;
                        }
                        return match st.next(self.k, limit) {
                            Next::Settled(rho) => Ok((st, rho, true)),
                            Next::Pair(_, _, rho) => Ok((st, rho, false)),
                            Next::Wild(..) => Err(RqError::Overflow),
                        };
                    }
                    // (the updated numbers may be wrong where R11 is nearly singular: a pair is taken by R itself)
                    Next::Pair(i, j, _) if since > 0 && self.stale(i, j, limit)? => break,
                    Next::Pair(i, j, _) => (i, j, false),
                    Next::Wild(..) if f.is_infinite() => return Err(RqError::Overflow),
                    Next::Wild(..) if since > 0 => break,
                    Next::Wild(i, j) => (i, j, true),
                };
                // the pivot to come is rho / r_i: at the size of rounding errors the interchange may fail
                if lost == 0 {
                    kept = match next {
                        Next::Pair(i, _, rho) if ldexp(rho / st.r[i], st.e) <= ldexp(1.0, TOP - 40) => Some(self.keep(cx)?),
                        _ => None,
                    };
                }
                let before = self.volume();
                self.swap(cx, i, j, if wild { None } else { Some(&mut st) })?;
                *swaps += 1;
                // (a NaN, from no volume before and none after, is a failure as well)
                let grown = self.volume() - before > 0.5 * f.log2();
                lost += !grown as usize;
                if wild || !grown {
                    break;
                }
            }
        }
    }
    fn keep(&self, cx: &Ctx) -> Result<Kept<T>, RqError> {
        let rest = &self.a[self.k * self.m..];
        let mut k = Kept { r11: cx.zeros(self.r11.len())?, rest: cx.zeros(rest.len())?, perm: cx.zeros(self.n)?, ops: self.ops.len() };
        k.r11.copy_from_slice(&self.r11);
        k.rest.copy_from_slice(rest);
        k.perm.copy_from_slice(&self.perm);
        Ok(k)
    }
    fn back(&mut self, k: Kept<T>) {
        let at = self.k * self.m;
        self.a[at..].copy_from_slice(&k.rest);
        (self.r11, self.perm) = (k.r11, k.perm);
        self.ops.truncate(k.ops);
    }
    /// The longest column of R22 becomes column k of R11. False if R22 is zero to working range (it is set to zero).
    fn grow(&mut self, cx: &mut Ctx) -> Result<bool, RqError> {
        let (m, k) = (self.m, self.k);
        let mut c = cx.zeros::<f64>(self.rest())?;
        self.norms(cx, 0, &mut c)?;
        let (j, top) = c.iter().enumerate().fold((0, 0.0), |a, (j, c)| if *c > a.1 { (j, *c) } else { a });
        if top < FLUSH {
            for (l, c) in self.a[k * m..].chunks_exact_mut(m).enumerate() {
                cx.ask(l, m)?;
                c[k..].fill(T::default());
            }
            return Ok(false);
        }
        swap_cols(&mut self.a, m, k, k + j);
        self.perm.swap(k, k + j);
        let mut op = Op { row: k, cs: Vec::new(), v: cx.zeros::<T>(m - k)?, tau: T::default() };
        let mut r11 = cx.zeros::<T>(size(k + 1, k + 1)?)?;
        for l in 0..k {
            r11[l * (k + 1)..l * (k + 1) + k].copy_from_slice(&self.r11[l * k..(l + 1) * k]);
        }
        let c = &self.a[k * m..(k + 1) * m];
        op.v.copy_from_slice(&c[k..]);
        let (head, tail) = op.v.split_at_mut(1);
        let (beta, tau) = larfg(head[0], tail);
        head[0] = T::ONE;
        op.tau = tau;
        r11[k * (k + 1)..k * (k + 1) + k].copy_from_slice(&c[..k]);
        r11[k * (k + 1) + k] = T::from_re(beta);
        self.r11 = r11;
        self.k = k + 1;
        self.reflect_rest(cx, &op)?;
        self.done(op)?;
        Ok(true)
    }
}

/// A P = Q [R11 R12; 0 R22], R11 k x k and upper triangular, with bounded R11^-1 R12.
#[derive(Clone, Debug)]
pub struct StrongRrqr<T> {
    m: usize,
    n: usize,
    k: usize,
    a: Vec<T>,
    tau: Vec<T>,
    ops: Vec<Op<T>>,
    r11: Vec<T>,
    perm: Vec<usize>,
    /// R is held 2^up too large
    pub(crate) up: i32,
    t: Mat<T>,
    f: f64,
    quality: Quality,
}

/// What was found out about a factorization. Computed in doubles; the numbers called estimates are not bounds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quality {
    /// is every rho_ij at most f (1 + 2^-34)? False only if the limit on interchanges was reached, or ten of them failed (SPEC.md, 4). The bounds need it.
    pub strong: bool,
    /// the largest rho_ij = (|T_ij|^2 + (row i of R11^-1)^2 (column j of R22)^2)^(1/2); it is at least the largest |T_ij|
    pub rho: f64,
    /// interchanges made, also those that were taken back
    pub swaps: usize,
    /// k when the column pivoting ended; `Tol` may have added to it after interchanges
    pub k_pivoted: usize,
    /// (1 + f^2 k (n - k))^(1/2), with rho for f if `strong` is false: in exact arithmetic sigma_i(R11) >= sigma_i(A) / g and
    /// sigma_j(R22) <= g sigma_{k+j}(A)
    pub g: f64,
    /// the same with the sum of all rho_ij^2 for f^2 k (n - k): smaller, and as good in exact arithmetic
    pub g_measured: f64,
    /// ||R22||_F
    pub rest_fro: f64,
    /// ||R22||_F / ||A||_F (0 for A = 0)
    pub rest_rel: f64,
    /// an estimate of ||R22||_2 from below, by the power method
    pub rest_norm_estimate: f64,
    /// 1 / ||R11^-1||_F: in exact arithmetic sigma_k(A) >= sigma_k(R11) >= this. Infinite for k = 0.
    pub sigma_low: f64,
}

/// `for_q`: will Q be asked for (`q`, `apply_q`)?
pub(crate) fn factor<T: Scalar>(cx: &mut Ctx, m: usize, n: usize, s: Scaled<T>, pick: Pick, opts: Options, for_q: bool) -> Result<StrongRrqr<T>, RqError> {
    if opts.f.is_nan() || opts.f < 1.0 {
        return Err(RqError::Factor);
    }
    let Scaled { mut a, up, small } = s;
    let most = m.min(n);
    let norm = nrm2_asked(cx.cancel, &a)?;
    // tight: numbers under 2^-1800 of the largest could matter (a tolerance over 0 is at least 2^-1074, and never asks about them)
    let (stop, tight) = match pick {
        Pick::Rank(k) if k > most => return Err(RqError::Rank),
        Pick::Rank(k) => (Stop::After(k), true),
        Pick::Tol(eps) | Pick::Diagonal(eps) if eps.is_nan() || eps < 0.0 => return Err(RqError::Tolerance),
        // (an infinite eps with a zero norm must not give a NaN)
        Pick::Tol(eps) => (Stop::Rest(if eps >= 1.0 { f64::INFINITY } else { eps * norm }), eps == 0.0),
        // (no column is longer than the first pivot)
        Pick::Diagonal(eps) if eps >= 1.0 => (Stop::After(0), false),
        Pick::Diagonal(eps) => (Stop::Column(eps), eps == 0.0),
    };
    let p = partial(cx, &mut a, m, n, stop)?;
    if p.ended && small && tight {
        return Err(RqError::Range);
    }
    let k0 = p.k;
    let mut w = Work { m, n, k: k0, a, tau: p.tau, ops: Vec::new(), for_q, r11: cx.zeros::<T>(size(k0, k0)?)?, perm: p.perm };
    for j in 0..k0 {
        w.r11[j * k0..j * k0 + j + 1].copy_from_slice(&w.a[j * m..j * m + j + 1]);
    }
    let mut swaps = 0;
    let (st, rho, strong) = loop {
        let max = opts.max_swaps.unwrap_or(usize::MAX);
        let r = w.settle(cx, opts.f, max, &mut swaps)?;
        if let Stop::Rest(x) = stop {
            if w.k < most && ldexp(nrm2(&r.0.c), r.0.e) > x && w.grow(cx)? {
                continue;
            }
        }
        break r;
    };
    let (k, rest) = (w.k, w.rest());
    // (st.c is R22's columns as they are: after a `grow` that found nothing they are zero)
    let mut c = st.c;
    w.norms(cx, 0, &mut c)?;
    let fro = nrm2(&c);
    let xf = nrm2(&st.r);
    let pairs = k as f64 * rest as f64;
    let f = if strong { opts.f } else { rho.max(opts.f) };
    let wf = nrm2(&st.w);
    let g = if pairs == 0.0 { 1.0 } else { 1f64.hypot(f * pairs.sqrt()) };
    let est = norm_estimate(cx, m, m - k, rest, &w.a[(k * m + k).min(w.a.len())..], c.iter().fold(0.0, |a: f64, b| a.max(*b)), fro, SEED, POWERS)?;
    let quality = Quality {
        strong,
        rho,
        swaps,
        k_pivoted: k0,
        g,
        g_measured: 1f64.hypot(wf).hypot(if fro == 0.0 { 0.0 } else { xf * ldexp(fro, -st.e) }),
        rest_fro: ldexp(fro, -up),
        rest_rel: if norm == 0.0 { 0.0 } else { fro / norm },
        rest_norm_estimate: ldexp(est, -up),
        sigma_low: if k == 0 { f64::INFINITY } else { ldexp(1.0 / xf, st.e.saturating_sub(up)) },
    };
    Ok(StrongRrqr { m, n, k, a: w.a, tau: w.tau, ops: w.ops, r11: w.r11, perm: w.perm, up, t: Mat::new(k, rest, st.w)?, f: opts.f, quality })
}

pub(crate) const SEED: u64 = 0x5eed;
/// Steps of the power method in the estimates that come with a result.
pub(crate) const POWERS: usize = 6;

/// The power method for the 2-norm of the r x n matrix `a` (leading dimension ld): the largest ||a x|| seen for unit vectors x, at least `low`
/// (the longest column) and at most `fro`. Never more than the norm, but for rounding; it may be less.
#[allow(clippy::too_many_arguments)]
pub(crate) fn norm_estimate<T: Scalar>(cx: &mut Ctx, ld: usize, r: usize, n: usize, a: &[T], low: f64, fro: f64, seed: u64, its: usize) -> Result<f64, RqError> {
    if r == 0 || n == 0 || fro == 0.0 {
        return Ok(0.0);
    }
    let mut rng = crate::rng::Rng(seed);
    let (mut x, mut y) = (cx.zeros::<T>(n)?, cx.zeros::<T>(r)?);
    x.iter_mut().for_each(|x| *x = rng.entry());
    let mut best = low;
    for _ in 0..its {
        let s = nrm2(&x);
        if s == 0.0 {
            break;
        }
        let f = 1.0 / s;
        x.iter_mut().for_each(|x| *x = x.scale(f));
        y.fill(T::default());
        product(cx, false, ld, a, &x, &mut y)?;
        let s = nrm2(&y);
        best = best.max(s);
        if s == 0.0 {
            break;
        }
        // (first to about 1: 1 / s may be out of range)
        let e = -exponent(s);
        y.iter_mut().for_each(|y| *y = scale2(*y, e));
        product(cx, true, ld, a, &y, &mut x)?;
        let e = -exponent(largest(&x).0.max(f64::MIN_POSITIVE));
        x.iter_mut().for_each(|x| *x = scale2(*x, e));
    }
    Ok(best.min(fro))
}
/// y := y + a x, or x' := a^H y (adj, into the last argument); in pieces with a cancel check.
fn product<T: Scalar>(cx: &Ctx, adj: bool, ld: usize, a: &[T], x: &[T], y: &mut [T]) -> Result<(), RqError> {
    let rows = if adj { x.len() } else { y.len() };
    let step = ((1usize << 22) / rows.max(1) / 4 * 4).max(4);
    if adj {
        for (l, y) in y.chunks_mut(step).enumerate() {
            cx.check()?;
            crate::scalar::gemv_h(y, &a[l * step * ld..], ld, 0, x);
        }
    } else {
        for (l, x) in x.chunks(step).enumerate() {
            cx.check()?;
            crate::scalar::gemv_add(y, &a[l * step * ld..], ld, 0, x);
        }
    }
    Ok(())
}

/// The strong rank-revealing QR factorization of an m x n matrix. `cancel` is asked during the work; if it returns true, so does this function: `Cancelled`.
pub fn strong_rrqr<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, cancel: &dyn Fn() -> bool) -> Result<StrongRrqr<T>, RqError> {
    check_arguments(a.rows(), a.cols(), pick, opts)?;
    let s = scaled(a, cancel)?;
    factor(&mut Ctx::new(cancel), a.rows(), a.cols(), s, pick, opts, true)
}
/// The arguments are looked at before the matrix.
pub(crate) fn check_arguments(m: usize, n: usize, pick: Pick, opts: Options) -> Result<(), RqError> {
    if opts.f.is_nan() || opts.f < 1.0 {
        return Err(RqError::Factor);
    }
    match pick {
        Pick::Rank(k) if k > m.min(n) => Err(RqError::Rank),
        Pick::Tol(eps) | Pick::Diagonal(eps) if eps.is_nan() || eps < 0.0 => Err(RqError::Tolerance),
        // (an array of m + n + 48 numbers is needed: not first some seconds of work)
        _ if m > 0 && n > 0 && m.saturating_add(n) > MAX_ELEMS - 48 => Err(RqError::TooLarge),
        _ => Ok(()),
    }
}

pub(crate) fn in_range<T: Scalar>(a: Mat<T>) -> Result<Mat<T>, RqError> {
    if largest(a.data()).1 {
        Ok(a)
    } else {
        Err(RqError::Overflow)
    }
}

impl<T: Scalar> StrongRrqr<T> {
    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }
    /// The number of columns chosen.
    pub fn k(&self) -> usize {
        self.k
    }
    /// The f asked for.
    pub fn f(&self) -> f64 {
        self.f
    }
    /// Column j of A P is column `perm()[j]` of A (from 0); the first k are the chosen ones, in the order of R11's columns.
    pub fn perm(&self) -> &[usize] {
        &self.perm
    }
    /// T = R11^-1 R12, k x (n - k): A[:, perm[k..]] is A[:, perm[..k]] T but for a matrix of the size of R22.
    pub fn t(&self) -> &Mat<T> {
        &self.t
    }
    pub fn quality(&self) -> &Quality {
        &self.quality
    }
    pub(crate) fn into_parts(self) -> (Vec<usize>, Mat<T>, Quality) {
        (self.perm, self.t, self.quality)
    }
    pub(crate) fn r11_scaled(&self) -> &[T] {
        &self.r11
    }
    /// R12 above R22, held 2^up too large, by columns of length m
    pub(crate) fn rest_scaled(&self) -> &[T] {
        &self.a[self.k * self.m..]
    }
    fn part(&self, rows: std::ops::Range<usize>) -> Result<Mat<T>, RqError> {
        let mut r = Mat::zeros(rows.len(), self.n - self.k)?;
        let h = rows.len().max(1);
        for (r, c) in r.data_mut().chunks_exact_mut(h).zip(self.rest_scaled().chunks_exact(self.m.max(1))) {
            r.iter_mut().zip(&c[rows.clone()]).for_each(|(r, c)| *r = scale2(*c, -self.up));
        }
        in_range(r)
    }
    /// k x k, upper triangular. Its diagonal is real if A is, or if no interchange was made; it has no zero, but for the last rounding.
    pub fn r11(&self) -> Result<Mat<T>, RqError> {
        let mut r = Mat::zeros(self.k, self.k)?;
        r.data_mut().iter_mut().zip(&self.r11).for_each(|(r, x)| *r = scale2(*x, -self.up));
        in_range(r)
    }
    /// k x (n - k)
    pub fn r12(&self) -> Result<Mat<T>, RqError> {
        self.part(0..self.k)
    }
    /// (m - k) x (n - k), a full matrix
    pub fn r22(&self) -> Result<Mat<T>, RqError> {
        self.part(self.k..self.m)
    }
    /// The first `cols` columns (at most m) of the m x m unitary Q.
    pub fn q(&self, cols: usize, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, RqError> {
        if cols > self.m {
            return Err(RqError::Shape);
        }
        let cx = &mut Ctx::new(cancel);
        let mut c = cx.zeros::<T>(size(self.m, cols)?)?;
        for j in 0..cols {
            c[j * self.m + j] = T::ONE;
        }
        self.apply(cx, false, &mut c)?;
        Mat::new(self.m, cols, c)
    }
    /// Q C, or Q^H C, for C with m rows.
    pub fn apply_q(&self, adjoint: bool, c: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, RqError> {
        if c.rows() != self.m {
            return Err(RqError::Shape);
        }
        let s = scaled(c, cancel)?;
        let mut w = s.a;
        self.apply(&mut Ctx::new(cancel), adjoint, &mut w)?;
        w.iter_mut().for_each(|x| *x = scale2(*x, -s.up));
        in_range(Mat::new(self.m, c.cols(), w)?)
    }
    fn apply(&self, cx: &mut Ctx, adj: bool, c: &mut [T]) -> Result<(), RqError> {
        let m = self.m;
        if m == 0 {
            return Ok(());
        }
        let nc = c.len() / m;
        let refl = Reflectors { a: &self.a, lda: m, m, off: 0, tau: &self.tau };
        if adj {
            apply_q(cx, &refl, true, c, m, nc)?;
        }
        let per = m.max(1).saturating_mul(self.ops.len().max(1));
        for (j, c) in c.chunks_exact_mut(m).enumerate() {
            cx.ask(j, per)?;
            if adj {
                for op in &self.ops {
                    op.turn(c);
                    op.reflect(true, c);
                }
            } else {
                for op in self.ops.iter().rev() {
                    op.reflect(false, c);
                    op.turn_back(c);
                }
            }
        }
        if !adj {
            apply_q(cx, &refl, false, c, m, nc)?;
        }
        Ok(())
    }
}

/// The number of leading |R_kk| > eps |R_11| in QR with column pivoting.
pub(crate) fn rank_only<T: Scalar>(cx: &mut Ctx, m: usize, n: usize, s: Scaled<T>, eps: f64) -> Result<usize, RqError> {
    let mut a = s.a;
    let p = partial(cx, &mut a, m, n, if eps >= 1.0 { Stop::After(0) } else { Stop::Column(eps) })?;
    if p.ended && s.small && eps == 0.0 {
        return Err(RqError::Range);
    }
    Ok(p.k)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;
    use crate::types::C64;
    /// After each of many interchanges, of any pair, what `swap` made of W, R11^-1 and the norms is what R gives anew.
    fn updates<T: Scalar>() {
        let never = || false;
        let mut cx = Ctx::new(&never);
        let mut r = Rng(5);
        for (m, n, k) in [(9, 12, 5), (12, 9, 4), (7, 7, 7), (6, 11, 6), (8, 5, 1)] {
            let mut a = zeros::<T>(m * n).unwrap();
            a.iter_mut().for_each(|a| *a = r.entry::<T>().scale(ldexp(1.0, 900)));
            let p = partial(&mut cx, &mut a, m, n, Stop::After(k)).unwrap();
            let mut w = Work { m, n, k, a, tau: p.tau, ops: Vec::new(), for_q: true, r11: zeros::<T>(k * k).unwrap(), perm: p.perm };
            (0..k).for_each(|j| w.r11[j * k..j * k + j + 1].copy_from_slice(&w.a[j * m..j * m + j + 1]));
            let mut st = w.fresh(&mut cx).unwrap();
            for t in 0..if n > k { 25 } else { 0 } {
                // (any pair whose interchange doesn't make R11 much worse: rho over 1/4)
                let (i, j) = (0..500).map(|l| ((t * 7 + l) % k, (t * 3 + l / k) % (n - k))).find(|&(i, j)| (sq(st.w[i + j * k]).sqrt()).hypot(st.r[i] * st.c[j]) > 0.25).unwrap();
                w.swap(&mut cx, i, j, Some(&mut st)).unwrap();
                let new = w.fresh(&mut cx).unwrap();
                let f = ldexp(1.0, new.e - st.e);
                let near = |a: f64, b: f64| (a - b).abs() < 1e-10 * (1.0 + b.abs());
                assert!(st.w.iter().zip(&new.w).all(|(a, b)| amax1(*a - *b) < 1e-10 * (1.0 + amax1(*b))));
                assert!(st.x.iter().zip(&new.x).all(|(a, b)| amax1(a.scale(f) - *b) < 1e-10));
                assert!(st.r.iter().zip(&new.r).all(|(a, b)| near(a * f, *b)) && st.c.iter().zip(&new.c).all(|(a, b)| near(a / f, *b)));
            }
        }
    }
    #[test]
    fn updates_are_what_r_gives() {
        updates::<f64>();
        updates::<C64>();
    }
    /// `grow` takes the longest column of R22, and its reflector leaves nothing under the diagonal, complex too.
    #[test]
    fn growing_takes_the_longest_column() {
        let never = || false;
        let mut cx = Ctx::new(&never);
        let mut r = Rng(8);
        let (m, n, k) = (9, 12, 4);
        let mut a = zeros::<C64>(m * n).unwrap();
        a.iter_mut().for_each(|a| *a = r.entry::<C64>().scale(ldexp(1.0, 900)));
        let p = partial(&mut cx, &mut a, m, n, Stop::After(k)).unwrap();
        let mut w = Work { m, n, k, a, tau: p.tau, ops: Vec::new(), for_q: true, r11: zeros(k * k).unwrap(), perm: p.perm };
        let long = (0..n - k).map(|j| (nrm2(&w.col(j)[k..]), w.perm[k + j])).fold((0.0, 0), |a, b| if b.0 > a.0 { b } else { a });
        let own = w.col(w.perm[k..].iter().position(|p| *p == long.1).unwrap()).to_vec();
        assert!(w.grow(&mut cx).unwrap() && w.k == k + 1 && w.perm[k] == long.1);
        assert!((nrm2(&w.r11[k * (k + 1) + k..]) / long.0 - 1.0).abs() < 1e-14);
        // the same reflector on the column itself
        let mut c = own.clone();
        w.ops[0].reflect(true, &mut c);
        assert!(nrm2(&c[k + 1..]) < 1e-14 * long.0 && amax1(c[k] - w.r11[k * (k + 1) + k]) < 1e-14 * long.0);
    }
    /// The largest rho; of equal ones the smallest i, then j; a number that overflowed before all, the lowest in its column.
    #[test]
    fn the_next_pair() {
        let go = |w: [f64; 6], r: [f64; 2], c: [f64; 3], limit: f64| match (State { w: w.to_vec(), x: vec![0.0; 4], e: 0, r: r.to_vec(), c: c.to_vec() }).next(2, limit) {
            Next::Settled(_) => (9, 9),
            Next::Pair(i, j, _) => (i, j),
            Next::Wild(i, j) => (i + 100, j),
        };
        let (z, o) = ([0.0; 3], [0.0; 2]);
        assert_eq!(go([3.0; 6], o, z, 2.0), (0, 0));
        assert_eq!(go([1.0, 3.0, 3.0, 1.0, -3.0, 3.0], o, z, 2.0), (0, 1));
        assert_eq!(go([1.0, 3.0, 1.0, 3.0, 1.0, -3.0], o, z, 2.0), (1, 0));
        assert_eq!(go([1.0, 3.0, 1.0, 3.5, 1.0, -3.0], o, z, 3.5), (9, 9));
        // r c counts too, and squares over the range
        assert_eq!(go([1.0, 3.0, 1.0, 3.0, 1.0, 3.0], [1.0, 0.0], [0.0, 3.0, 3.0], 2.0), (0, 1));
        assert_eq!(go([1.0, 1e200, 1e201, 0.0, 0.0, 0.0], o, z, 2.0), (0, 1));
        assert_eq!(go([1.0, 1e200, 1e201, 0.0, 0.0, 0.0], o, z, 2e201), (9, 9));
        assert_eq!(go([1.0, 1.0, f64::NAN, f64::INFINITY, f64::NAN, 1.0], o, z, 2.0), (101, 1));
        assert_eq!(go([1.0; 6], [1e300, 1e300], [0.0, 1e200, 1.0], 2.0), (101, 1));
        // a norm that overflowed beside R22 = 0 counts as 0, and the row's entries of W still count
        assert_eq!(go([1.0, 1.0, 1.0, 1.0, 1.0, 3.0], [1.0, f64::INFINITY], z, 2.0), (1, 2));
        assert_eq!(go([1.0; 6], [f64::INFINITY; 2], z, 2.0), (9, 9));
    }
    /// Too long for the vectors of length m + n + 48 is refused before any work.
    #[test]
    fn too_long_at_once() {
        let go = |m, n| check_arguments(m, n, Pick::Rank(1), Options::default());
        let n = MAX_ELEMS - 49;
        assert!(go(1, n).is_ok() && go(n, 1).is_ok());
        assert!(go(1, n + 1) == Err(RqError::TooLarge) && go(n + 1, 1) == Err(RqError::TooLarge));
        assert!(check_arguments(0, usize::MAX, Pick::Rank(0), Options::default()).is_ok());
    }
    #[test]
    fn rotations() {
        let mut r = Rng(6);
        for e in [-1070, -600, 0, 60, 900] {
            for d in [-1200, -60, 0, 60, 1200] {
                let (a, b) = (scale2(r.entry::<C64>(), e), scale2(r.entry::<C64>(), (e + d).clamp(-1074, 1000)));
                let (c, s) = rotation(a, b);
                assert!((c * c + sq(s) - 1.0).abs() < 1e-14, "{e} {d}");
                let z = b.scale(c) - s.conj() * a;
                assert!(amax1(z) <= 1e-15 * nrm2(&[a, b]) + 1e-323, "{e} {d}: {z:?}");
            }
        }
    }
}
