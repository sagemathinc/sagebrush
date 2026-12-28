//! The singular values and the part above the cut of a matrix in double-double.
use crate::dense::{dot, jacobi, svd64, Svd};
use crate::big::Lift;
use crate::num::{pow2, Dd, Num, RealNum, Scalar, Wide, EPS};
use crate::space::Cols;
use crate::{Error, Poll};

/// N = U diag(sigma) V* for the k x p matrix N, as far as a cut at thr * sigma_1 needs it.
pub(crate) struct Parts<W: Wide> {
    /// at least the singular values above the cut, in any order: columns sigma_i v_i (p each), sigma_i, and U* rhs (stride: their number)
    pub main: Svd<W>,
    /// the others, all below the cut
    pub tail: Vec<f64>,
    /// if all of `main` is clearly above the cut: V diag(1/sigma) U* rhs, and then `main.z` and `main.rhs` are empty and `main.sigma` is right to about 2^-52 sigma_1
    pub x: Option<Vec<W>>,
}

fn unzip<W: Wide + Lift<W>>(v: &[W]) -> Cols<W::S> { let (hi, lo) = v.iter().map(|v| (v.hi(), v.lo())).unzip(); Cols { hi, lo } }
/// `a`: N by columns, k x p; rhs: k rows; `f`: its SVD in doubles (U, V, sigma).
/// The dominant singular subspaces, taken in doubles from `f`, are corrected with residuals in double-double until those vanish; then only a matrix as large as the number of singular values kept is left for the Jacobi method. Where the cut is too close
/// to rounding errors in doubles, or the correction doesn't converge, the Jacobi method in double-double does everything.
#[allow(clippy::type_complexity)]
pub(crate) fn split<W: Wide + Lift<W>>(k: usize, p: usize, a: &[W], rhs: &[W], thr: f64, f: (Vec<W::S>, Vec<W::S>, Vec<f64>), poll: &Poll) -> Result<Parts<W>, Error> {
    let mut z = vec![W::ZERO; p * k]; for j in 0..p { for i in 0..k { z[i * p + j] = a[j * k + i].conj(); } } let ops = 2 * W::OPS;
    if p.min(k) > 12 { if let Some(r) = refine(k, p, a, &z, rhs, thr, f, poll)? { return Ok(r); } }
    Ok(Parts { main: jacobi_wide(p, k, z, rhs.to_vec(), ops, poll)?, tail: Vec::new(), x: None })
}

/// Pairs of singular subspaces by correction. With U, V (k x s, p x s) near the dominant subspaces, the residuals E = (I - U U*) N V and F = (I - V V*) N* U are computed in double-double; corrections P, Q orthogonal to U and V with
/// P S - N2 Q = E, Q S* - N2* P = F (N2: the rest of N, S = U* N V) make the residuals second order small. S and N2 are replaced by their values in doubles, diagonal in the singular vectors at hand, so the error contracts by about
/// 2^-52 / (sigma_s - sigma_{s+1}) in each round (sigma_1 = 1).
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
fn refine<W: Wide + Lift<W>>(k: usize, p: usize, a: &[W], z: &[W], rhs: &[W], thr: f64, f: (Vec<W::S>, Vec<W::S>, Vec<f64>), poll: &Poll) -> Result<Option<Parts<W>>, Error> {
    let (u0, v0, sig) = f; let s1 = match sig.first() { Some(&s) if s > 0.0 => s, _ => return Ok(None) }; let (thr1, noise) = (thr * s1, 16.0 * EPS * s1); if thr1 < noise { return Ok(None); }
    // the first gap at or after the last singular value that can be above the cut
    let from = sig.iter().filter(|&&s| s > thr1 - noise / 2.0).count(); let at = |i: usize| sig.get(i).copied().unwrap_or(0.0);
    let s = match (from.max(1)..=sig.len()).find(|&s| at(s - 1) - at(s) > 0.1 * at(s - 1) && at(s - 1) - at(s) > noise / 2.0) { Some(s) => s, None => return Ok(None) };
    let (ac, zc) = (unzip(a), unzip(z)); let zero = <W::S as Num>::ZERO; let nil = vec![zero; k.max(p)];
    let mut u = Pair::new(k, s, &u0); let mut v = Pair::new(p, s, &v0);
    // X = N V, Y = N* U
    let mult = |c: &Cols<W::S>, rows: usize, x: &[W::S], xl: &[W::S]| -> Result<(Vec<W::S>, Vec<W::S>), Error> { poll.spend((rows * x.len()) * W::OPS)?; Ok(W::S::product(&c.hi, &c.lo, x, xl, &nil[..rows], &nil[..rows])) };
    let mut x = Pair::zero(k, s); let mut y = Pair::zero(p, s);
    for j in 0..s { x.add(j, &mult(&ac, k, v.hi(j), v.lo(j))?); y.add(j, &mult(&zc, p, u.hi(j), u.lo(j))?); }
    let mut active: Vec<usize> = (0..s).collect(); let mut before = f64::INFINITY; let goal = pow2(-100) * s1;
    for round in 0.. {
        if round == 16 { return Ok(None); } let mut next = Vec::new(); let mut worst = 0.0f64; let mut change = Vec::new();
        for &j in &active {
            let e = u.beyond(&x, j, poll)?; let g = v.beyond(&y, j, poll)?; let sj = at(j); let size = |v: &[W::S]| v.iter().fold(0.0f64, |s, v| s + v.abs2()).sqrt(); let r = size(&e).max(size(&g)); if !r.is_finite() { return Ok(None); } worst = worst.max(r / sj);
            // the stopping rule: rounding errors are about 2^-104 sqrt(k) of sigma_1
            if r <= goal * (k as f64).sqrt() * 0.5 { continue; } next.push(j);
            let mut pj: Vec<W::S> = e.iter().map(|v| v.scale(1.0 / sj)).collect(); let mut qj: Vec<W::S> = g.iter().map(|v| v.scale(1.0 / sj)).collect();
            for i in s..sig.len() { let t = sig[i]; if t < 1e-6 * sj { break; } poll.spend((k + p) * W::OPS)?; let (ui, vi) = (&u0[i * k..(i + 1) * k], &v0[i * p..(i + 1) * p]); let (al, be) = (crate::space::fdot(ui, &e), crate::space::fdot(vi, &g)); let d = 1.0 / ((sj - t) * (sj + t));
                let cp = al.scale(sj * d - 1.0 / sj).add(be.scale(t * d)); let cq = be.scale(sj * d - 1.0 / sj).add(al.scale(t * d)); for (o, &w) in pj.iter_mut().zip(ui) { *o = o.add(cp.mul(w)); } for (o, &w) in qj.iter_mut().zip(vi) { *o = o.add(cq.mul(w)); } }
            change.push((j, pj, qj));
        }
        if next.is_empty() { break; } if round > 2 && worst > 0.5 * before { return Ok(None); } before = worst; active = next;
        for (j, pj, qj) in change { let (dx, dy) = (mult(&ac, k, &qj, &nil[..p])?, mult(&zc, p, &pj, &nil[..k])?); x.add(j, &dx); y.add(j, &dy); u.add_s(j, &pj); v.add_s(j, &qj); }
        // (until here U and V were orthonormal to working precision only, and big corrections spoil that by about their squares: the residuals would then keep parts along U and V)
        if (round == 0 || worst > 1e-13) && !(u.orth(Some(&mut y), poll)? && v.orth(Some(&mut x), poll)?) { return Ok(None); }
    }
    if !(u.orth(Some(&mut y), poll)? && v.orth(Some(&mut x), poll)?) { return Ok(None); }
    // S* = V* N* U = V* Y, by columns: row i of S conjugated
    let mut sm = Vec::with_capacity(s * s); for i in 0..s { for j in 0..s { poll.spend(p * W::OPS)?; sm.push(W::S::dotw(v.hi(j), v.lo(j), y.hi(i), y.lo(i))); } }
    let mut b = Vec::new(); for c in rhs.chunks_exact(k) { let c = unzip(c); for j in 0..s { poll.spend(k * W::OPS)?; b.push(W::S::dotw(u.hi(j), u.lo(j), &c.hi, &c.lo)); } }
    // (diagonal up to about 2^-52, so that a few steps of D x = b - (S - D) x solve S x = b)
    let diag: Vec<f64> = (0..s).map(|i| sm[i * s + i].re().f()).collect(); let low = diag.iter().fold(f64::INFINITY, |a, b| a.min(*b)); let off = (0..s * s).filter(|i| i % (s + 1) != 0).fold(0.0f64, |a, i| a.max(sm[i].hi().size())) * s as f64; let mut solved = None;
    if from == s && low > 1.01 * thr1 + noise && off < 0.5 * low {
        let c = unzip(&sm); let mut out: Vec<W> = Vec::with_capacity(b.len() / s * p); // (column i of `sm`: row i of S, conjugated)
        for b in b.chunks_exact(s) {
            let mut w = vec![W::ZERO; s]; let mut good = false; for _ in 0..200 { poll.spend((s * s) * W::OPS)?; let q = unzip(&w); let mut far = 0.0f64; let mut size = 0.0f64; let step: Vec<W::S> = (0..s).map(|i| b[i].sub(W::S::dotw(&c.hi[i * s..(i + 1) * s], &c.lo[i * s..(i + 1) * s], &q.hi, &q.lo)).hi().scale(1.0 / diag[i])).collect(); for (w, &d) in w.iter_mut().zip(&step) { far = far.max(d.size()); *w = w.add(W::of_s(d)); size = size.max(w.hi().size()); } if far <= pow2(-100) * size { good = true; break; } } if !good { break; }
            let q = unzip(&w); let (h, l) = mult(&v.c, p, &q.hi, &q.lo)?; out.extend(h.iter().zip(&l).map(|(&h, &l)| W::join(h, l)));
        }
        if out.len() == b.len() / s * p { solved = Some(out); }
    }
    let main = if solved.is_some() { Svd { z: Vec::new(), sigma: diag.into_iter().map(Dd::of).collect(), rhs: Vec::new() } } else {
        let inner = jacobi(s, s, sm, b, W::OPS, poll)?; let mut big = Vec::with_capacity(s * p); for i in 0..s { let c = unzip(&inner.z[i * s..(i + 1) * s]); let (h, l) = mult(&v.c, p, &c.hi, &c.lo)?; big.extend(h.iter().zip(&l).map(|(&h, &l)| W::join(h, l))); } Svd { z: big, sigma: inner.sigma, rhs: inner.rhs } };
    // what is left of N, in doubles: N - U Y*
    let mut rest = Vec::with_capacity(p * k); for i in 0..k { poll.spend((p * s) * W::OPS)?; let (c, d): (Vec<W::S>, Vec<W::S>) = (0..s).map(|j| (zero.sub(u.hi(j)[i].conj()), zero.sub(u.lo(j)[i].conj()))).unzip(); rest.extend(W::S::product(&y.c.hi, &y.c.lo, &c, &d, &zc.hi[i * p..(i + 1) * p], &zc.lo[i * p..(i + 1) * p]).0); }
    let tail = svd64(p, k, rest, false, poll)?.2; let top = main.sigma.iter().fold(0.0f64, |t, s| t.max(s.f()));
    if tail.first().is_some_and(|&t| t >= thr * top * (1.0 - 1e-12)) { return Ok(None); }
    Ok(Some(Parts { main, tail, x: solved }))
}
/// s columns of n double-double numbers.
struct Pair<S> { n: usize, s: usize, c: Cols<S> }
impl<S: Scalar> Pair<S> {
    fn new(n: usize, s: usize, v: &[S]) -> Self { Pair { n, s, c: Cols { hi: v[..n * s].to_vec(), lo: vec![S::ZERO; n * s] } } }
    fn zero(n: usize, s: usize) -> Self { Pair { n, s, c: Cols { hi: vec![S::ZERO; n * s], lo: vec![S::ZERO; n * s] } } }
    fn hi(&self, j: usize) -> &[S] { &self.c.hi[j * self.n..(j + 1) * self.n] }
    fn lo(&self, j: usize) -> &[S] { &self.c.lo[j * self.n..(j + 1) * self.n] }
    fn add(&mut self, j: usize, v: &(Vec<S>, Vec<S>)) { for (i, (&h, &l)) in v.0.iter().zip(&v.1).enumerate() { let k = j * self.n + i; let t = S::W::join(self.c.hi[k], self.c.lo[k]).add(S::W::join(h, l)); self.c.hi[k] = t.hi(); self.c.lo[k] = t.lo(); } }
    fn add_s(&mut self, j: usize, v: &[S]) { for (i, &v) in v.iter().enumerate() { let k = j * self.n + i; let t = S::W::join(self.c.hi[k], self.c.lo[k]).add(S::W::of_s(v)); self.c.hi[k] = t.hi(); self.c.lo[k] = t.lo(); } }
    /// (I - U U*) x_j, rounded.
    fn beyond(&self, x: &Pair<S>, j: usize, poll: &Poll) -> Result<Vec<S>, Error> {
        poll.spend((2 * self.n * self.s) * S::W::OPS)?; let (h, l) = (x.hi(j), x.lo(j)); let (c, d): (Vec<S>, Vec<S>) = (0..self.s).map(|i| { let c = S::W::ZERO.sub(S::dotw(self.hi(i), self.lo(i), h, l)); (c.hi(), c.lo()) }).unzip();
        Ok(S::product(&self.c.hi, &self.c.lo, &c, &d, h, l).0)
    }
    /// Orthonormal to double-double precision, by steps U (I - (U*U - I)/2); the same combinations of columns are taken in `with`. False if that doesn't converge.
    fn orth(&mut self, mut with: Option<&mut Pair<S>>, poll: &Poll) -> Result<bool, Error> {
        let s = self.s;
        for _ in 0..8 {
            let mut e = vec![S::ZERO; s * s]; let mut far = 0.0f64;
            for j in 0..s { for i in 0..=j { poll.spend((self.n) * S::W::OPS)?; let v = S::dotw(self.hi(i), self.lo(i), self.hi(j), self.lo(j)); let v = if i == j { v.sub(S::W::real(Dd::ONE)) } else { v }.hi(); far = far.max(v.size()); let v = v.scale(-0.5); e[j * s + i] = v; e[i * s + j] = v.conj(); } }
            if far <= pow2(-101) { return Ok(true); } if !(far < 0.1) { return Ok(false); }
            self.combine(&e, poll)?; if let Some(w) = with.as_deref_mut() { w.combine(&e, poll)?; }
            if far < pow2(-56) { return Ok(true); } // (the next error is its square)
        }
        Ok(false)
    }
    /// U + U E.
    fn combine(&mut self, e: &[S], poll: &Poll) -> Result<(), Error> {
        let old = Cols { hi: self.c.hi.clone(), lo: self.c.lo.clone() }; let (n, s) = (self.n, self.s); let nil = vec![S::ZERO; s];
        for j in 0..s { poll.spend((n * s) * S::W::OPS)?; let (h, l) = S::product(&old.hi, &old.lo, &e[j * s..(j + 1) * s], &nil, &old.hi[j * n..(j + 1) * n], &old.lo[j * n..(j + 1) * n]); self.c.hi[j * n..(j + 1) * n].copy_from_slice(&h); self.c.lo[j * n..(j + 1) * n].copy_from_slice(&l); } Ok(())
    }
}

/// `jacobi` in double-double. The transformation is found in doubles first, made orthogonal to double-double precision by one step B + (I - B B*) B / 2, and applied; the Jacobi method then has less left to do.
fn jacobi_wide<W: Wide + Lift<W>>(p: usize, k: usize, z: Vec<W>, rhs: Vec<W>, ops: usize, poll: &Poll) -> Result<Svd<W>, Error> {
    if k < 4 { return jacobi(p, k, z, rhs, ops, poll); }
    let mut id = vec![<W::S as Num>::ZERO; k * k]; for i in 0..k { id[i * k + i] = <W::S as Num>::real(1.0); }
    let b: Vec<W> = jacobi(p, k, z.iter().map(|v| v.hi()).collect(), id, 1, poll)?.rhs.into_iter().map(W::of_s).collect(); // U*, k x k by columns
    // rows are what is multiplied: keep B* (its columns are the rows of B, conjugated)
    let mut u = vec![W::ZERO; k * k]; for j in 0..k { for i in 0..k { u[i * k + j] = b[j * k + i].conj(); } } let mut v = u.clone();
    for i in 0..k { for j in 0..k {
        // entry (j, i) of B B* - I, conjugated into U (U*U - I)
        poll.spend(2 * k * ops)?; let mut e = dot(&u[j * k..(j + 1) * k], &u[i * k..(i + 1) * k]); if i == j { e = e.sub(W::real(Dd::ONE)); } let e = <W::S as Num>::ZERO.sub(e.hi()).scale(0.5); if e == <W::S as Num>::ZERO { continue; }
        for r in 0..k { v[i * k + r] = v[i * k + r].add(u[j * k + r].mul_s(e)); } } }
    let mut y = vec![W::ZERO; p * k]; for i in 0..k { let out = &mut y[i * p..(i + 1) * p]; for j in 0..k { let c = v[i * k + j]; if c == W::ZERO { continue; } poll.spend(p * ops)?; for (o, &x) in out.iter_mut().zip(&z[j * p..(j + 1) * p]) { *o = o.add(x.mul(c)); } } }
    let mut r = Vec::with_capacity(rhs.len()); for c in rhs.chunks_exact(k) { for i in 0..k { poll.spend(k * ops)?; r.push(dot(&v[i * k..(i + 1) * k], c)); } }
    jacobi(p, k, y, r, ops, poll)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::Cdd;
    /// The correction of subspaces against the Jacobi method in double-double, for graded matrices with a cut in various places.
    fn same<W: Wide + Lift<W>>(seed: u64) {
        let mut s = seed; let mut r = || { s ^= s << 13; s ^= s >> 7; s ^= s << 17; (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5 }; let poll = Poll::new(&|| false); let mut used = 0;
        for case in 0..60 {
            let (k, p) = (14 + case % 9, 14 + case * 5 % 11); let grade = [0.2f64, 0.05, 0.5][case % 3]; let a: Vec<W> = (0..k * p).map(|i| W::join(W::S::new(r(), r()), W::S::new(r() * 1e-17, 0.0)).mul_f(grade.powi((i % k) as i32))).collect(); let rhs: Vec<W> = (0..2 * k).map(|_| W::of_s(W::S::new(r(), r()))).collect(); let thr = [1e-13, 1e-8, 1e-5][case / 3 % 3];
            let mut z = vec![W::ZERO; p * k]; for j in 0..p { for i in 0..k { z[i * p + j] = a[j * k + i].conj(); } } let f = svd64(p, k, z.iter().map(|v| v.hi()).collect(), true, &poll).unwrap();
            let part = match refine(k, p, &a, &z, &rhs, thr, f, &poll).unwrap() { Some(v) => v, None => continue }; used += 1; let all = jacobi_wide(p, k, z, rhs.clone(), 1, &poll).unwrap();
            let top = all.sigma.iter().fold(0.0f64, |a, b| a.max(b.f())); let solve = |s: &Svd<W>, q: usize| { let n = s.sigma.len(); let mut x = vec![W::ZERO; p]; let mut last = f64::MAX; for i in 0..n { if s.sigma[i].f() > thr * top { last = last.min(s.sigma[i].f()); let f = s.rhs[q * n + i].scale(Dd::ONE.div(s.sigma[i].abs2())); for (x, &v) in x.iter_mut().zip(&s.z[i * p..(i + 1) * p]) { *x = x.add(v.mul(f)); } } } (x, last) };
            for q in 0..2 { let (x, last) = solve(&all, q); let y = match &part.x { Some(y) => y[q * p..(q + 1) * p].to_vec(), None => solve(&part.main, q).0 }; let size = x.iter().fold(1.0f64, |a, v| a.max(v.hi().size())); for (a, b) in x.iter().zip(&y) { let d = a.sub(*b).hi().size(); assert!(d <= 1e-26 * top / last * size, "case {case}: {d:e} of {size:e}, last {last:e}"); } }
            let mut one: Vec<f64> = all.sigma.iter().map(|v| v.f()).collect(); let mut two: Vec<f64> = part.main.sigma.iter().map(|v| v.f()).chain(part.tail).collect(); one.sort_by(|a, b| b.total_cmp(a)); two.sort_by(|a, b| b.total_cmp(a)); two.resize(one.len(), 0.0); for (a, b) in one.iter().zip(&two) { assert!((a - b).abs() < 1e-14 * top, "case {case}: {a:e} {b:e}"); }
        }
        assert!(used > 30, "{used}");
    }
    #[test]
    fn subspaces_against_jacobi() { same::<Dd>(3); same::<Cdd>(4); }
}
