//! The last step of every fit, and the fits double-double can't hold: the same problems in 1280-bit arithmetic, straight from the basis matrix.
use crate::basis::Basis;
use crate::big::{down, lg, up, Big, Lift};
use crate::dense::{back, dot, falling, inverse, jacobi, qr, Qr};
use crate::num::{ldexp, pow2, scale2, Num, RealNum, Scalar, Wide, EPS};
use crate::space::most;
use crate::{Error, Poll};

/// Words of the long arithmetic.
pub(crate) const L: usize = 20;
type B<X> = <X as Scalar>::B<L>;
type Real = Big<L>;
/// log2 of the relative size of a rounding error, with 40 bits to spare
const ULP: f64 = 40.0 - 64.0 * L as f64;
/// Is the long arithmetic affordable (at most a few seconds)?
pub(crate) fn affordable<X: Scalar>(m: usize, p: usize, nq: usize) -> bool { let c = if X::new(0.0, 1.0).parts().1 != 0.0 { 4 } else { 1 }; m.saturating_add(p.saturating_mul(2)).saturating_mul(p.saturating_mul(p.saturating_add(nq))).saturating_mul(c) <= 1 << 23 }

/// Coefficients before the last rounding.
pub(crate) struct Mid<X: Scalar> {
    /// the coefficients (p for each right-hand side) divided by 2^sy, as v 2^e
    pub c: Vec<(X::W, i64)>,
    /// log2 of the estimated errors of the same numbers
    pub err: Vec<f64>,
    /// log2 of the column norms, weights divided by 2^sw
    pub norm: Vec<f64>,
}
pub(crate) struct Done<X> { pub coef: Vec<X>, pub err: Vec<f64>, pub precise: Vec<bool>, /// rounding to a subnormal number or 0 has changed this fit
    pub lost: Vec<bool>, /// some estimated error is above 2^-54 of the solution, both in columns of norm 1 (of 2^-40 of the data if the solution is smaller than that)
    pub loose: bool }
/// Rounds; `size`: log2 of the norm of the data over 2^(sy + sw) for each right-hand side.
pub(crate) fn finish<X: Scalar>(p: usize, mid: &Mid<X>, sy: &[i64], size: &[f64]) -> Result<Done<X>, Error> {
    let mut out = Done { coef: Vec::with_capacity(mid.c.len()), err: Vec::with_capacity(mid.c.len()), precise: Vec::new(), lost: Vec::new(), loose: false };
    for (q, (&sy, &size)) in sy.iter().zip(size).enumerate() {
        let mut own = size - 40.0; let (mut big, mut bad, mut under) = (size, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for j in 0..p {
            let (v, e) = mid.c[q * p + j]; let er = mid.err[q * p + j]; let r = scale2(v, e + sy).hi(); if !r.finite() { return Err(Error::Range); } let a = v.hi().size(); big = big.max(lg(a, e) + mid.norm[j]); own = own.max(lg(a, e) + mid.norm[j]); bad = bad.max(er + mid.norm[j]);
            let mut s = if er == f64::NEG_INFINITY { 0.0 } else { two(er + sy as f64).max(pow2(-1074)) } + EPS * r.size();
            let part = |t: f64, w: f64| t != 0.0 && w.abs() < f64::MIN_POSITIVE; let (tv, rv) = (v.hi().parts(), r.parts());
            if part(tv.0, rv.0) || part(tv.1, rv.1) { s += pow2(-1074); let d = v.sub(X::W::of_s(scale_s(r, -e - sy))).hi().size(); under = under.max(lg(d, e) + mid.norm[j]); }
            out.err.push(s); out.coef.push(r);
        }
        out.loose |= bad > own - 54.0; let lost = under > big - 50.0; out.precise.push(bad <= big - 26.0 && !lost); out.lost.push(lost);
    }
    Ok(out)
}
fn scale_s<X: Scalar>(v: X, e: i64) -> X { let (a, b) = v.parts(); X::new(ldexp(a, e), ldexp(b, e)) }
/// 2^x
pub(crate) fn two(x: f64) -> f64 { if x == f64::INFINITY { x } else if x < -1100.0 { 0.0 } else { ldexp(2f64.powf(x - x.floor()), x.floor() as i64) } }

/// B_d(x) for the degrees in the list, exact up to rounding in T.
fn columns<X: Scalar, T: Lift<X::W>>(b: Basis, x: X, degs: &[usize], rec: &[(f64, f64, f64, f64)], out: &mut Vec<T>) {
    let of = |v: f64| <T::Real as RealNum>::of(v); let x = up::<X, T>(x); let (mut a, mut u) = (T::ZERO, T::real(of(1.0))); let mut at = 0;
    for j in 0..=degs[degs.len() - 1] {
        if degs[at] == j { out.push(u); at += 1; if at == degs.len() { return; } }
        let v = u.mul(x); let next = if b == Basis::Power { v } else { let (p, q, r, d) = rec[j]; let mut v = v.scale(of(p)); if q != 0.0 { v = v.add(u.scale(of(q))); } if r != 0.0 && j > 0 { v = v.sub(a.scale(of(r))); } if d != 1.0 { v = v.scale(of(1.0).div(of(d))); } v }; a = u; u = next;
    }
}
fn ratios(b: Basis, n: usize) -> Vec<(f64, f64, f64, f64)> { (0..n).map(|j| b.ratios(j)).collect() }
/// sum |w (y - p(x))|^2 for the coefficients as returned.
pub(crate) fn residual<X: Scalar>(x: &[X], y: &[X], w: Option<&[f64]>, b: Basis, degs: &[usize], coef: &[X], poll: &Poll) -> Result<Big<3>, Error> {
    let rec = ratios(b, degs[degs.len() - 1]); let mut s = Big::<3>::ZERO; let mut row: Vec<X::B<3>> = Vec::new(); let c: Vec<X::B<3>> = coef.iter().map(|&v| up(v)).collect();
    for (i, (&x, &y)) in x.iter().zip(y).enumerate() { poll.spend(20 * (degs[degs.len() - 1] + 1))?; row.clear(); columns::<X, X::B<3>>(b, x, degs, &rec, &mut row); let mut r: X::B<3> = up(y); for (&a, &c) in row.iter().zip(&c) { r = r.sub(a.mul(c)); } if let Some(w) = w { r = r.scale(Big::of(w[i])); } s = s.add(r.abs2()); }
    Ok(s)
}

/// The weighted basis matrix with columns scaled by powers of 2 to norms in [1, 2), its QR factorisation, and the data.
pub(crate) struct Deep<X: Scalar> { a: Vec<B<X>>, m: usize, p: usize, /// column j is a_j 2^ex[j]
    pub ex: Vec<i64>, pub f: Qr<B<X>>, y: Vec<B<X>>, /// norm of the data for each right-hand side
    pub size: Vec<Real> }
/// A fit in the powers with its coefficients unrounded, highest first (p for each right-hand side), log2 of their errors, and R if it is of full rank.
pub(crate) struct Long<X: Scalar> { pub c: Vec<B<X>>, pub err: Vec<f64>, pub d: Deep<X>, pub full: bool }
impl<X: Scalar> Long<X> {
    /// log2 of the error of normr: a rounding error times the terms of the residuals. It counts where the residuals are 0 and normr comes out as less than that.
    pub fn residual_error(&self) -> f64 {
        let k = self.d.ex.len(); let c = self.c.iter().enumerate().map(|(i, &v)| lgb::<X>(v) + self.d.ex[i % k] as f64); let y = self.d.size.iter().map(|v| v.log2() as f64 + 1.0); ULP + most(c.chain(y)) + 2.0 * (self.c.len() as f64).log2() + 1.0
    }
}
impl<X: Scalar> Deep<X> {
    /// Finite data without weights 0. `pivot`: columns by remaining norm; Some(true): the true norms, Some(false): columns of norm 1; `rank`: the rank if known, or a bound. `flip`: the last degree first.
    #[allow(clippy::too_many_arguments)]
    pub fn new(x: &[X], ys: &[Vec<X>], w: Option<&[f64]>, b: Basis, degs: &[usize], pivot: Option<bool>, flip: bool, rank: usize, poll: &Poll) -> Result<Self, Error> {
        let (m, p) = (x.len(), degs.len()); let at = |j: usize| if flip { p - 1 - j } else { j }; let rec = ratios(b, degs[p - 1]); let mut rows = Vec::with_capacity(m * p); let ops = <B<X> as Lift<X::W>>::OPS;
        for (i, &x) in x.iter().enumerate() { poll.spend(4 * ops * (degs[p - 1] + 1))?; let from = rows.len(); columns::<X, B<X>>(b, x, degs, &rec, &mut rows); if let Some(w) = w { for v in &mut rows[from..] { *v = v.scale(Big::of(w[i])); } } }
        let mut a = vec![B::<X>::ZERO; m * p]; let mut ex = vec![0i64; p];
        for j in 0..p { poll.spend(m * ops)?; let n = (0..m).fold(Real::ZERO, |s, i| s.add(rows[i * p + at(j)].abs2())); let e = if n.is_zero() { 0 } else { n.log2().div_euclid(2) }; ex[j] = e; for i in 0..m { a[j * m + i] = rows[i * p + at(j)].shl(-e); } }
        let mut y = Vec::with_capacity(m * ys.len()); for c in ys { for (i, &v) in c.iter().enumerate() { let v: B<X> = up(v); y.push(match w { Some(w) => v.scale(Big::of(w[i])), None => v }); } }
        let nil = vec![0; p]; let f = qr(m, p, a.clone(), &y, rank, 0.0, match pivot { None => None, Some(true) => Some(&ex), Some(false) => Some(&nil) }, ops, poll)?;
        let size = y.chunks_exact(m.max(1)).map(|c| c.iter().fold(Real::ZERO, |s, v| s.add(v.abs2())).sqrt()).collect(); Ok(Deep { a, m, p, ex, f, y, size })
    }
    /// The least sums of squares for the coefficients c (scaled columns).
    fn rest(&self, c: &[B<X>], poll: &Poll) -> Result<Vec<Real>, Error> {
        let ops = <B<X> as Lift<X::W>>::OPS; let mut out = Vec::new();
        for (y, c) in self.y.chunks_exact(self.m).zip(c.chunks_exact(self.p)) { let mut r = y.to_vec(); for (a, &c) in self.a.chunks_exact(self.m).zip(c) { if c == B::<X>::ZERO { continue; } poll.spend(self.m * ops)?; for (r, &a) in r.iter_mut().zip(a) { *r = r.sub(a.mul(c)); } } out.push(r.iter().fold(Real::ZERO, |s, v| s.add(v.abs2()))); } Ok(out)
    }
    /// The solution on the first `rank` pivots, 0 elsewhere, in the scaled columns; its least sums of squares, exactly 0 if `exact`; the log2 of the error of each coefficient; and R^-1.
    #[allow(clippy::type_complexity)]
    pub fn basic(&self, exact: bool, poll: &Poll) -> Result<(Vec<B<X>>, Vec<Real>, Vec<f64>, Vec<B<X>>), Error> {
        let (r, p, nq) = (self.f.rank, self.p, self.size.len()); let ops = <B<X> as Lift<X::W>>::OPS; let mut c = vec![B::<X>::ZERO; p * nq]; let mut err = vec![f64::NEG_INFINITY; p * nq];
        for q in 0..nq { poll.spend(r * r * ops)?; for (i, v) in back(&self.f.r, r, r, &self.f.qb[q * r..(q + 1) * r]).into_iter().enumerate() { c[q * p + self.f.perm[i]] = v; } }
        let rest = if exact { vec![Real::ZERO; nq] } else { self.rest(&c, poll)? }; let inv = inverse(&self.f.r, r, ops, poll)?; let lg2 = |v: Real| 0.5 * (v.log2() + 1) as f64;
        // |R^-1| (norm(A) |c| + |y|) and norm(R^-1)^2 norm(r) times a rounding error
        let row: Vec<f64> = (0..r).map(|i| lg2((i..r).fold(Real::ZERO, |s, j| s.add(inv[j * r + i].abs2())))).collect(); let kap = most(row.iter().copied()) + (p as f64).log2();
        for q in 0..nq { let size = lg2(c[q * p..(q + 1) * p].iter().fold(self.size[q].abs2(), |s, v| s.add(v.abs2()))) + (p as f64).log2() + 1.0; let rs = lg2(rest[q]); for i in 0..r { err[q * p + self.f.perm[i]] = ULP + row[i] + (size).max(kap + rs) + 1.0; } }
        Ok((c, rest, err, inv))
    }
    /// In the units of `Mid`, with sy = 0 and sw = 0.
    pub fn mid(&self, c: &[B<X>], err: &[f64]) -> Mid<X> { let e = |i: usize| self.ex[i % self.p]; Mid { c: c.iter().enumerate().map(|(i, v)| v.shl(-e(i)).head()).collect(), err: err.iter().enumerate().map(|(i, v)| v - e(i) as f64).collect(), norm: self.ex.iter().map(|e| *e as f64 + 1.0).collect() } }
    /// |v R^-1|^2 for a row v of the powers t^n .. 1 (full rank, no pivoting); T contains the numbers of the fit by `lift`.
    pub fn leverage<T: Num<Real = Real> + PartialEq>(&self, t: T, shl: impl Fn(T, i64) -> T, lift: impl Fn(B<X>) -> T) -> f64 {
        let p = self.p; let r = &self.f.r; let mut row = vec![T::real(Real::of(1.0)); p]; for i in (0..p - 1).rev() { row[i] = row[i + 1].mul(t); } let mut q = Real::ZERO;
        for j in 0..p { let mut s = shl(row[j], -self.ex[j]); for i in 0..j { s = s.sub(row[i].mul(lift(r[j * p + i]))); } let z = s.scale(Real::of(1.0).div(r[j * p + j].re())); q = q.add(z.abs2()); row[j] = z; } q.f()
    }
}
/// Horner's rule for coefficients of the powers, highest first, with the log2 of their errors: the value and the log2 of its error.
pub(crate) fn horner<T: Num<Real = Real>>(c: &[T], err: &[f64], t: T) -> (T, f64) {
    let (mut s, mut e, r) = (T::ZERO, Real::ZERO, t.abs2().sqrt()); for (&c, &er) in c.iter().zip(err) { s = s.mul(t).add(c); let x = if er == f64::NEG_INFINITY { Real::ZERO } else { Real::of(two(er - er.floor())).shl(er.floor() as i64) }; e = e.mul(r).add(x).add(c.abs2().sqrt().shl(100 - 64 * L as i64)); } (s, if e.is_zero() { f64::NEG_INFINITY } else { (e.log2() + 1) as f64 })
}
/// What a fit with NumPy's rule gives.
pub(crate) struct Raw<X> { pub coef: Vec<X>, pub err: Vec<f64>, pub rest: Vec<f64>, pub rank: usize, pub sv: Vec<f64>, pub cov: Option<Vec<X>>, pub precise: bool, /// an estimated error is above 2^-54 of the solution in columns of norm 1
    pub loose: bool, /// wrong because of rounding at the end of the range, which better arithmetic doesn't change
    pub lost: bool }

/// NumPy's rule in long arithmetic: for columns of norm 1, the singular values above thr times the largest. `want`: the rank if all degrees are present, else a bound. `exact`: the residual is 0. `unit`: as in `Data`. None if even this arithmetic isn't enough.
#[allow(clippy::too_many_arguments)]
pub(crate) fn numpy<X: Scalar>(x: &[X], ys: &[Vec<X>], w: Option<&[f64]>, b: Basis, degs: &[usize], thr: f64, want: usize, all: bool, exact: bool, want_cov: bool, unit: i64, poll: &Poll) -> Result<Option<Raw<X>>, Error> {
    let (p, nq) = (degs.len(), ys.len()); let mut d = Deep::new(x, ys, w, b, degs, Some(false), false, want, poll)?; let ops = <B<X> as Lift<X::W>>::OPS; let one = Real::of(1.0); let r = d.f.rank; if all && r < want { return Ok(None); }
    // columns to norm exactly 1: R's columns with them
    let mut n = vec![one; p]; for j in 0..p { let s = d.a[j * d.m..(j + 1) * d.m].iter().fold(Real::ZERO, |s, v| s.add(v.abs2())).sqrt(); if !s.is_zero() { n[j] = s; } } let ni: Vec<Real> = n.iter().map(|v| one.div(*v)).collect();
    let mut z = vec![B::<X>::ZERO; p * r]; for (j, &c) in d.f.perm.iter().enumerate() { for i in 0..r.min(j + 1) { z[i * p + c] = d.f.r[j * r + i].conj().scale(ni[c]); } }
    let s = jacobi(p, r, z, d.f.qb.clone(), ops, poll)?; let mut order: Vec<usize> = (0..r).collect(); falling(&mut order, &s.sigma.iter().map(|v| v.f()).collect::<Vec<f64>>()); let sv: Vec<f64> = order.iter().map(|&i| s.sigma[i].f()).collect(); let top = order.first().map_or(Real::ZERO, |&i| s.sigma[i]);
    let t = top.mul(Real::of(thr)); let mut tie = false; let keep: Vec<usize> = order.iter().copied().filter(|&i| { let e = s.sigma[i].sub(t); tie |= !e.is_zero() && e.log2() < t.log2() - 200 || s.sigma[i].f() < 1e-150; !e.is_zero() && e.f() > 0.0 }).collect(); let rank = keep.len(); let full = rank == p;
    let (mut c, mut rest, mut err); let mut cov = None;
    if full {
        let inv; (c, rest, err, inv) = d.basic(exact, poll)?; tie &= !(sv[p - 1] > 2.0 * thr * sv[0]);
        if want_cov { let mut u = vec![B::<X>::ZERO; p * p]; for j in 0..p { for i in 0..=j { u[j * p + d.f.perm[i]] = inv[j * p + i]; } } let ex = &d.ex; cov = Some(outer::<X, B<X>>(&u, p, |i, j| 2 * unit - ex[i] - ex[j], poll)?); }
    } else {
        c = vec![B::<X>::ZERO; p * nq]; err = vec![f64::NEG_INFINITY; p * nq]; rest = vec![Real::ZERO; nq]; let last = keep.last().map_or(one, |&i| s.sigma[i]); let next = order.get(rank).map_or(Real::ZERO, |&i| s.sigma[i]); let gap = last.sub(next); let gap = if gap.is_zero() { f64::INFINITY } else { (last.log2() - gap.log2()) as f64 + 1.0 };
        for q in 0..nq {
            let c = &mut c[q * p..(q + 1) * p]; for &i in &keep { poll.spend(p * ops)?; let f = s.rhs[q * r + i].scale(one.div(s.sigma[i].abs2())); for (u, &v) in c.iter_mut().zip(&s.z[i * p..(i + 1) * p]) { *u = u.add(v.mul(f)); } }
            let size = c.iter().fold(d.size[q].abs2(), |s, v| s.add(v.abs2())).log2() as f64 * 0.5 + 1.0; let e = -340.0 + gap - 2.0 * last.log2() as f64 + size; for (j, v) in c.iter_mut().enumerate() { *v = v.scale(ni[j]); err[q * p + j] = e; } // (norms are in [1, 2))
        }
    }
    let size: Vec<f64> = d.size.iter().map(|v| v.log2() as f64 + 1.0).collect(); let done = finish(p, &d.mid(&c, &err), &vec![0; nq], &size)?;
    // enough digits?
    let mut good = true; for q in 0..nq { let big = (0..p).fold(size[q], |a, j| a.max(lgb::<X>(c[q * p + j]))); good &= err[q * p..(q + 1) * p].iter().all(|e| *e <= big - 60.0); } if !good || rank == 0 && !d.a.iter().all(|v| *v == B::<X>::ZERO) { return Ok(None); }
    for q in 0..nq { if done.lost[q] { let s = residual(x, &ys[q], w, b, degs, &done.coef[q * p..(q + 1) * p], poll)?; rest[q] = Real::lift(s.head().0).shl(s.head().1); } } d.a.clear();
    Ok(Some(Raw { coef: done.coef, err: done.err, rest: rest.iter().map(|v| v.shl(-2 * unit).f()).collect(), rank, sv, cov, precise: !tie && done.precise.iter().all(|v| *v), loose: false, lost: done.lost.iter().any(|v| *v) }))
}
fn lgb<X: Scalar>(v: B<X>) -> f64 { let (v, e) = v.head(); lg(v.hi().size(), e) }
/// F F* with entry (i, j) times 2^e(i, j).
pub(crate) fn outer<X: Scalar, T: Lift<X::W>>(f: &[T], p: usize, e: impl Fn(usize, usize) -> i64, poll: &Poll) -> Result<Vec<X>, Error> {
    let mut rows = vec![T::ZERO; p * p]; for l in 0..p { for i in 0..p { rows[i * p + l] = f[l * p + i].conj(); } } let mut out = vec![X::ZERO; p * p];
    for j in 0..p { for i in j..p {
        poll.spend(p * T::OPS)?; let s = dot(&rows[i * p..(i + 1) * p], &rows[j * p..(j + 1) * p]); // sum f_il conj(f_jl)
        let v = down::<X::W, T>(s, e(i, j)); if !v.finite() { return Err(Error::Range); } let v = if i == j { X::real(v.parts().0) } else { v }; out[j * p + i] = v; out[i * p + j] = v.conj(); } }
    Ok(out)
}
