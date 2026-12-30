//! Polynomials orthonormal on weighted nodes, to nearly double-double accuracy (Vandermonde with Arnoldi, Brubeck-Nakatsukasa-Trefethen section 4), and the
//! change of basis to and from the classical ones.
use crate::basis::Basis;
use crate::big::{lg, up, Lift};
use crate::num::{expo, ldexp, pow2, scale2, Dd, Num, RealNum, Scalar, Wide};
use crate::{pieces, Error, Poll};

/// Columns of double-double numbers, high and low parts apart.
pub(crate) struct Cols<S> { pub hi: Vec<S>, pub lo: Vec<S> }
pub(crate) struct Space<S: Scalar> {
    pub m: usize,
    /// the dimension found: `want`, or less if nodes coalesce in double-double (then `short`)
    pub k: usize,
    /// min(distinct nodes, degree + 1), exact
    pub want: usize,
    /// distinct nodes, but degree + 2 if there are more
    pub distinct: usize,
    /// no node is repeated (known only if there are at most degree + 1 nodes, false otherwise)
    pub simple: bool,
    /// x = 2^e t
    pub e: i64,
    /// w = 2^sw w'
    pub sw: i64,
    w: Vec<f64>,
    t: Vec<S>,
    pub q: Cols<S>,
    /// t q_k = sum_j h[k][j] q_j + q_{k+1} / gamma[k+1]
    pub h: Vec<Vec<(usize, S::W)>>,
    pub gamma: Vec<f64>,
    /// estimated size of the error in the values of q_k: how far a run with every term changed by about 2^-80 of itself moves them, times 2^-19 (about 64 of the nodes are tried, among them the extreme ones)
    pub rho: Vec<f64>,
    /// Q*Q - I, k x k (`gram_wide`)
    pub gram: Cols<S>,
}
/// Coefficient vectors by columns; the true column j is column j times 2^ex[j].
pub(crate) struct Scaled<W> { pub c: Vec<W>, pub ex: Vec<i64>, /// estimated error of each column over its norm (`from_basis`)
    pub err: Vec<f64> }

pub(crate) fn fdot<S: Scalar>(a: &[S], b: &[S]) -> S {
    let mut s = [S::ZERO; 8]; let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8)); let (ra, rb) = (ca.remainder(), cb.remainder());
    for (x, y) in ca.zip(cb) { for i in 0..8 { s[i] = s[i].add(x[i].conj().mul(y[i])); } }
    for (x, y) in ra.iter().zip(rb) { s[0] = s[0].add(x.conj().mul(*y)); }
    s[0].add(s[1]).add(s[2].add(s[3])).add(s[4].add(s[5]).add(s[6].add(s[7])))
}
/// a* b, polled; `wide`: in double-double. (Plain sums of m terms can be wrong by m 2^-53, not sqrt(m) 2^-53: when the terms are equal so are the rounding errors.)
fn dots<S: Scalar>(a: (&[S], &[S]), b: (&[S], &[S]), wide: bool, poll: &Poll) -> Result<S::W, Error> {
    let mut s = S::W::ZERO; for r in pieces(a.0.len(), poll) { let r = r?; s = s.add(if wide { S::dotw(&a.0[r.clone()], &a.1[r.clone()], &b.0[r.clone()], &b.1[r]) } else { S::W::of_s(fdot(&a.0[r.clone()], &b.0[r])) }); } Ok(s)
}
/// (yh + yl) += c (xh + xl)
pub(crate) fn axpy<S: Scalar>(c: S, xh: &[S], xl: &[S], yh: &mut [S], yl: &mut [S]) {
    for (((a, b), h), l) in yh.iter_mut().zip(yl.iter_mut()).zip(xh).zip(xl) { let v = S::W::join(*a, *b).add_v(S::W::join(*h, *l).mul_s_v(c)); *a = v.hi(); *b = v.lo(); }
}
/// From the movement under changes of 2^-80 to that under rounding errors, taken as 2^-102, with a factor 8 to spare. Both recurrences are linear in the changes until these reach size 1.
pub(crate) const SHADOW: f64 = 1.0 / (1u64 << 19) as f64;
/// v (1 + s 2^-80), s one of -2, -1, 1, 2 by a hash of (i, j).
fn nudge<T: Num>(v: T, i: usize, j: usize) -> T {
    let h = (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15).wrapping_add((j as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F)) ^ 0x1656_67B1; let h = (h ^ (h >> 29)).wrapping_mul(0xBF58_476D_1CE4_E5B9) >> 62;
    v.add(v.scale(<T::Real as RealNum>::of([-2.0, -1.0, 1.0, 2.0][h as usize] * pow2(-80))))
}
/// 2^-102: the size of one rounding error of the double-double kernels, with something to spare.
const U: f64 = 1.0 / (1u128 << 102) as f64;
/// The largest |part| in v.
pub(crate) fn top<S: Scalar>(v: &[S]) -> f64 { v.iter().fold(0.0, |a, b| { let (r, i) = b.parts(); a.max(r.abs()).max(i.abs()) }) }
/// The data without the nodes of weight 0, which count for nothing (None: all count).
pub(crate) fn used(w: Option<&[f64]>) -> Option<Vec<usize>> { let w = w?; if w.iter().all(|v| *v != 0.0) { return None; } Some((0..w.len()).filter(|&i| w[i] != 0.0).collect()) }
pub(crate) fn pick<T: Copy>(v: &[T], at: &Option<Vec<usize>>) -> Vec<T> { match at { None => v.to_vec(), Some(i) => i.iter().map(|&i| v[i]).collect() } }
/// (min(number of distinct values, most), are all distinct if there are at most `most` of them)
fn count<S: Scalar>(x: &[S], most: usize, poll: &Poll) -> Result<(usize, bool), Error> {
    let mut seen = std::collections::HashSet::new(); for r in pieces(x.len(), poll) { for v in &x[r?] { let (a, b) = v.parts(); seen.insert(((a + 0.0).to_bits(), (b + 0.0).to_bits())); if seen.len() == most { return Ok((most, false)); } } }
    Ok((seen.len(), seen.len() == x.len()))
}

impl<S: Scalar> Space<S> {
    /// `tight`: the q_k are orthogonal to working precision, not only to 2^-40 (for callers that show them).
    /// Finite x and finite nonzero w of the same length; m (n+1) numbers fit the address range (`sizes`).
    pub fn new(x: &[S], w: Option<&[f64]>, n: usize, tight: bool, poll: &Poll) -> Result<Space<S>, Error> {
        let m = x.len(); let far = top(x); let e = if far > 0.0 { expo(far) + 1 } else { 0 };
        poll.spend(m)?; let t: Vec<S> = x.iter().map(|&v| { let (r, i) = v.parts(); S::new(ldexp(r, -e), ldexp(i, -e)) }).collect();
        poll.spend(m)?; let weighted = w.is_some(); let sw = match w { Some(w) if m > 0 => expo(top(w)) + 1, _ => 0 }; let w: Vec<f64> = match w { Some(w) => w.iter().map(|&v| ldexp(v, -sw)).collect(), None => vec![1.0; m] };
        // distinct nodes, counted on x itself (scaling can merge or lose the smallest; then k < want and the space is `short`)
        let (distinct, simple) = count(x, n + 2, poll)?; let want = distinct.min(n + 1);
        let mut sp = Space { m, k: 0, want, distinct, simple, e, sw, w, t: Vec::new(), q: Cols { hi: Vec::with_capacity(m * want), lo: Vec::with_capacity(m * want) }, h: Vec::new(), gamma: Vec::new(), rho: Vec::new(), gram: Cols { hi: Vec::new(), lo: Vec::new() } };
        if want == 0 { return Ok(sp); }
        let none = [0.0; 256]; let mut sum = Dd::ZERO; if weighted { for r in pieces(m, poll) { for c in sp.w[r?].chunks(256) { let z = &none[..c.len()]; sum = sum.add(f64::dotw(c, z, c, z)); } } } else { sum = Dd::of(m as f64); } let g0 = 1.0 / sum.sqrt().f();
        for r in pieces(m, poll) { for &v in &sp.w[r?] { let d = Dd::from_prod(v, g0); sp.q.hi.push(S::real(d.hi)); sp.q.lo.push(S::real(d.lo)); } }
        poll.spend(m)?; sp.gamma.push(g0); sp.k = 1;
        poll.spend(m)?; let mut vh = vec![S::ZERO; m]; let mut vl = vec![S::ZERO; m];
        // the loop also runs once past the last polynomial when the nodes are used up: that gives h for the multiplication by t on all functions
        while sp.k <= n {
            poll.spend(1)?; let k = sp.k - 1; let mut h = vec![S::W::ZERO; k + 1]; let size;
            {
                let (qh, ql) = sp.col(k); let mut a = S::ZERO; for r in pieces(m, poll) { let r = r?; a = r.fold(a, |a, i| a.add(t[i].scale(qh[i].abs2()))); }
                let (ar, ai) = a.parts(); h[k] = S::W::of_s(a); let mut terms = 0.0f64; let b = if k > 0 { 1.0 / sp.gamma[k] } else { 0.0 };
                if k > 0 { h[k - 1] = S::W::of_s(S::real(b)); }
                let (ph, pl) = if k > 0 { sp.col(k - 1) } else { (qh, ql) };
                for r in pieces(m, poll) { for i in r? {
                    let (tr, ti) = t[i].parts(); let (dr, di) = (Dd::from_diff(tr, ar), Dd::from_diff(ti, ai)); let s = S::W::join(S::new(dr.hi, di.hi), S::new(dr.lo, di.lo));
                    let u = S::W::join(qh[i], ql[i]).mul_v(s); terms += u.hi().abs2(); let v = u.add_v(S::W::join(ph[i], pl[i]).mul_f_v(-b)); vh[i] = v.hi(); vl[i] = v.lo();
                } }
                size = terms.sqrt() + b; // the size of what was added up, where the weights and q_k are: rounding errors are relative to this
            }
            let mut nv; let mut d; let mut pass = 0;
            loop { // orthogonal to 2^-40 of what is left; the coefficients taken out are part of h, exactly
                let v = (&vh[..], &vl[..]); nv = dots(v, v, false, poll)?.hi().parts().0.sqrt(); d = (0..=k).map(|j| Ok(dots(sp.col(j), v, tight, poll)?.hi())).collect::<Result<Vec<S>, Error>>()?;
                let worst = d.iter().fold(0.0f64, |a, b| a.max(b.abs2())).sqrt();
                if nv <= size * U || worst <= nv * pow2(if tight && pass == 0 { -200 } else if tight { -50 } else { -40 }) || pass == 8 { break; }
                for (j, &c) in d.iter().enumerate() { if c.size() <= nv * pow2(if tight { -60 } else { -46 }) { continue; }
                    h[j] = h[j].add(S::W::of_s(c)); let mc = S::ZERO.sub(c); let (qh, ql) = sp.col(j); for r in pieces(m, poll) { let r = r?; axpy(mc, &qh[r.clone()], &ql[r.clone()], &mut vh[r.clone()], &mut vl[r]); } }
                pass += 1;
            }
            let v = (&vh[..], &vl[..]); let norm = dots(v, v, true, poll)?.re().sqrt().f(); sp.h.push(h.into_iter().enumerate().filter(|(_, v)| v.hi() != S::ZERO).collect());
            if sp.k == want || !(norm > size * pow2(-90)) || norm < 1e-140 { break; }
            let g = 1.0 / norm; for r in pieces(m, poll) { for i in r? { let v = S::W::join(vh[i], vl[i]).mul_f_v(g); sp.q.hi.push(v.hi()); sp.q.lo.push(v.lo()); } }
            sp.gamma.push(g); sp.k += 1;
        }
        let k = sp.k; sp.gram = sp.gram_wide(k, poll)?;
        // the nodes to try: evenly spread ones, the ones farthest from and nearest to 0, and the greatest and least weights
        let mut at: Vec<usize> = (0..m).step_by(m.div_ceil(64)).collect(); let even = at.len(); let by = |f: &dyn Fn(usize) -> f64| (0..m).fold(0, |b, i| if f(i) > f(b) { i } else { b }); if m > 64 { let f: [&dyn Fn(usize) -> f64; 4] = [&|i| t[i].size(), &|i| -t[i].size(), &|i| sp.w[i].abs(), &|i| -sp.w[i].abs()]; for f in f { poll.spend(4 * m)?; at.push(by(f)); } }
        let mut sum = vec![0.0; k]; let mut most = vec![0.0f64; k];
        for (c, &i) in at.iter().enumerate() { poll.spend(4 * sp.terms() * S::W::OPS)?; let v: Vec<S::W> = sp.run(up::<S, S::W>(t[i]), true); for (j, a) in v.iter().enumerate() { let d = a.mul_f(sp.w[i]).sub(S::W::join(sp.q.hi[j * m + i], sp.q.lo[j * m + i])).hi().abs2(); if c < even { sum[j] += d; } else { most[j] += d; } } }
        sp.rho = sum.iter().zip(&most).enumerate().map(|(j, (s, x))| { let r = (s * m as f64 / even as f64 + x).sqrt() * SHADOW + (j + 1) as f64 * pow2(-101); if r.is_finite() { r } else { f64::MAX } }).collect();
        sp.t = t; Ok(sp)
    }
    /// the number of terms in one run of the recurrence
    pub fn terms(&self) -> usize { self.k + self.h.iter().map(|h| h.len()).sum::<usize>() }
    pub fn short(&self) -> bool { self.k < self.want }
    pub fn col(&self, j: usize) -> (&[S], &[S]) { (&self.q.hi[j * self.m..(j + 1) * self.m], &self.q.lo[j * self.m..(j + 1) * self.m]) }

    /// The coefficients of the best fit to w y in the q_k, and the least sum of squares divided by 2^(2 (sw + sy)). y is finite; `k`: only the first k of the q_k. Returns (d, rest, sy).
    pub fn project(&self, y: &[S], k: usize, poll: &Poll) -> Result<(Vec<S::W>, Dd, i64), Error> {
        let m = self.m; let far = top(y); let mut d = vec![S::W::ZERO; k];
        if far == 0.0 || k == 0 { return Ok((d, Dd::ZERO, 0)); }
        let sy = expo(far) + 1; let (mut rh, mut rl) = (Vec::with_capacity(m), Vec::with_capacity(m));
        for r in pieces(m, poll) { let r = r?; for (v, &w) in y[r.clone()].iter().zip(&self.w[r]) { let (a, b) = v.parts(); let (a, b) = (Dd::from_prod(ldexp(a, -sy), w), Dd::from_prod(ldexp(b, -sy), w)); rh.push(S::new(a.hi, b.hi)); rl.push(S::new(a.lo, b.lo)); } }
        let size = fdot(&rh, &rh).parts().0.sqrt();
        for round in 0..6 {
            let mut worst = 0.0f64;
            for j in 0..k {
                let (qh, ql) = self.col(j); let mut c = S::W::ZERO;
                // (within a round each coefficient is taken out before the next is computed: modified Gram-Schmidt)
                for r in pieces(m, poll) { let r = r?; let (qh, rh) = (&qh[r.clone()], &rh[r.clone()]); c = c.add(if round == 0 { S::W::of_s(fdot(qh, rh)) } else { S::dotw(qh, &ql[r.clone()], rh, &rl[r]) }); }
                let c = c.hi(); worst = worst.max(c.size()); if c == S::ZERO { continue; }
                // (only the high part is taken out, of the residual and into d: the next round finds the rest)
                d[j] = d[j].add(S::W::of_s(c)); let mc = S::ZERO.sub(c); for r in pieces(m, poll) { let r = r?; axpy(mc, &qh[r.clone()], &ql[r.clone()], &mut rh[r.clone()], &mut rl[r]); }
            }
            if round > 0 && worst <= size * U { break; }
        }
        let mut rest = Dd::ZERO; if !(self.simple && k == self.distinct) { for r in pieces(m, poll) { let r = r?; rest = rest.add(S::dotw(&rh[r.clone()], &rl[r.clone()], &rh[r.clone()], &rl[r]).re()); } }
        Ok((d, Dd { hi: rest.hi.max(0.0), lo: rest.lo }, sy))
    }
    /// The factor 2^(e_b) such that `to_basis` and `from_basis` are for the variable x / 2^(e_b): the power basis is used in t (its columns are only rescaled), the others in x.
    pub fn shift(&self, b: Basis) -> i64 { if b == Basis::Power { self.e } else { 0 } }

    /// C (upper triangular, k x k by columns): the coefficients of q_0 .. q_{k-1} in the polynomials B_i / 2^ex[i].
    /// `shaken`: every term changed by about 2^-80 of itself, for the error estimate.
    pub fn to_basis<T: Lift<S::W>>(&self, b: Basis, ex: &[i64], shaken: bool, poll: &Poll) -> Result<Vec<T>, Error> {
        let k = self.k; let mut c = vec![T::ZERO; k * k]; if k == 0 { return Ok(c); } let re = |d: Dd| T::lift_real(d);
        c[0] = T::real(re(Dd::of(self.gamma[0]))).shl(ex[0]); let f = |x: T, i: usize, j: usize| if shaken { nudge(x, i, j) } else { x }; let down = self.shift(b) - self.e;
        // x B_j = (B_{j+1} - b_j B_j + c_j B_{j-1}) / A_j
        let rec: Vec<_> = (0..k).map(|j| { let (a, s, d) = b.rec(j); let i = Dd::ONE.div(a); (re(i), re(s.mul(i)), re(d), if s == Dd::ZERO { 1 } else { 0 } + if d == Dd::ZERO { 2 } else { 0 }) }).collect(); let step = |j: usize| ex.get(j + 1).map_or(0, |e| e - ex[j]);
        let h: Vec<Vec<(usize, T)>> = self.h.iter().map(|r| r.iter().map(|&(j, h)| (j, T::lift(h))).collect()).collect();
        for q in 0..k - 1 {
            poll.spend((4 + h[q].len()) * (q + 1) * T::OPS)?; let mut v = vec![T::ZERO; k];
            for j in 0..=q {
                let a = c[q * k + j]; let u = f(a.scale(rec[j].0), q, j); v[j + 1] = v[j + 1].add(u.shl(down + step(j)));
                if rec[j].3 & 1 == 0 { v[j] = v[j].sub(f(a.scale(rec[j].1), j, q).shl(down)); } if j > 0 && rec[j].3 & 2 == 0 { v[j - 1] = v[j - 1].add(f(u.scale(rec[j].2), q + j, q).shl(down - step(j - 1))); } }
            for &(j, h) in &h[q] { for i in 0..=j { v[i] = v[i].sub(f(h.mul(c[j * k + i]), q + i, j)); } }
            let g = re(Dd::of(self.gamma[q + 1])); for i in 0..=q + 1 { c[(q + 1) * k + i] = v[i].scale(g); }
        }
        Ok(c)
    }
    /// M (k x (n+1)): the basis polynomials on the nodes, in the q_k, times the weight 2^-sw. With `errors`, how far a second run with every term changed by about 2^-80 of itself moves each column gives its error: where B_j is small at
    /// every node (He_2 near 1 and -1) the column is a small difference of large terms, and has fewer digits than double-double.
    pub fn from_basis(&self, b: Basis, n: usize, errors: bool, poll: &Poll) -> Result<Scaled<S::W>, Error> {
        let mut m = self.from_basis_run(b, n, false, poll)?; if !errors || self.k == 0 { return Ok(m); } let f = self.from_basis_run(b, n, true, poll)?; let k = self.k;
        for j in 0..=n { poll.spend(k)?; let (x, y) = (&m.c[j * k..(j + 1) * k], &f.c[j * k..(j + 1) * k]); let norm = x.iter().fold(0.0, |s, v| s + v.hi().abs2()).sqrt(); if norm == 0.0 { continue; }
            let d = x.iter().zip(y).fold(0.0, |s, (&a, &b)| s + scale2(b, f.ex[j] - m.ex[j]).sub(a).hi().abs2()).sqrt(); m.err[j] = m.err[j].max(f.err[j]) + SHADOW * d / norm; if !m.err[j].is_finite() { m.err[j] = 1.0; } }
        Ok(m)
    }
    fn from_basis_run(&self, b: Basis, n: usize, shaken: bool, poll: &Poll) -> Result<Scaled<S::W>, Error> {
        let f = |x: S::W, i: usize, j: usize| if shaken { nudge(x, i, j) } else { x }; let mut err = vec![0.0f64; n + 1];
        let k = self.k; let mut c = vec![S::W::ZERO; k * (n + 1)]; let mut ex = vec![0i64; n + 1]; if k == 0 { return Ok(Scaled { c, ex, err }); }
        let up = self.e - self.shift(b); let inv: Vec<Dd> = self.gamma.iter().map(|&g| Dd::ONE.div(Dd::of(g))).collect(); ex[0] = expo(inv[0].hi); c[0] = S::W::real(inv[0].pow2(-ex[0]));
        for j in 0..n {
            let r = k.min(j + 1); let (a, s, d) = b.rec(j); let mut v = vec![S::W::ZERO; k]; poll.spend((8 * r) * S::W::OPS)?;
            for q in 0..r { let u = c[j * k + q]; if q + 1 < k { v[q + 1] = v[q + 1].add(f(u.scale(inv[q + 1]), q, j)); } if let Some(h) = self.h.get(q) { poll.spend(h.len() * S::W::OPS)?; for &(i, h) in h { v[i] = v[i].add(f(h.mul(u), k + q + i, j)); } } }
            // (all in units of 2^(ex[j] + big), so that nothing overflows)
            let big = up.max(0); let back = if j > 0 { ex[j - 1] - ex[j] } else { 0 }; let mut col = vec![S::W::ZERO; k]; let mut terms = 0.0f64;
            for i in 0..k { let (x, y, z) = (scale2(v[i], up - big).scale(a), f(scale2(c[j * k + i].scale(s), -big), i, j), if j > 0 { f(scale2(c[(j - 1) * k + i].scale(d), back - big), j, i) } else { S::W::ZERO }); terms = terms.max(x.hi().size()).max(y.hi().size()).max(z.hi().size()); col[i] = x.add(y).sub(z); }
            let mut e = ex[j] + big; let size = |c: &[S::W]| c.iter().fold(0.0f64, |t, v| t.max(v.hi().size())); let mut far = size(&col);
            if b != Basis::Power && far <= terms * pow2(-60) { (col, e, err[j + 1]) = self.vanishing(b, j + 1, up, poll)?; far = size(&col); }
            if far > 0.0 { let k = expo(far); e += k; for v in col.iter_mut() { *v = scale2(*v, -k); } } else { e = ex[j]; } ex[j + 1] = e; c[(j + 1) * k..(j + 2) * k].copy_from_slice(&col);
        }
        if c.iter().any(|v| !v.hi().finite()) { return Err(Error::Range); }
        Ok(Scaled { c, ex, err })
    }
    /// Column j of `from_basis` where the recurrence cancelled down to rounding errors (B_j is 0, or nearly, at every node, as He_2 at 1 and -1): B_j is evaluated at each node instead, where a sum below 2^-90 of its terms is 0
    /// (at a double x this small a value means a root: the roots are simple, and a neighbour of one gives about 2^-53), and projected. Also: the estimated error over the norm of the column.
    fn vanishing(&self, b: Basis, j: usize, up: i64, poll: &Poll) -> Result<(Vec<S::W>, i64, f64), Error> {
        let mut all: Vec<(f64, i64)> = Vec::with_capacity(self.m); let mut v: Vec<(S::W, i64)> = Vec::with_capacity(self.m); let rec: Vec<_> = (0..j).map(|i| b.rec(i)).collect();
        for (&t, &w) in self.t.iter().zip(&self.w) {
            poll.spend((4 * j) * S::W::OPS)?; let (x, ux) = if up > 0 { (S::W::of_s(t), up) } else { (scale2(S::W::of_s(t), up), 0) }; let (mut a, mut u, mut e) = (S::W::ZERO, S::W::real(Dd::ONE), 0i64); let mut terms = (0.0, 0i64); // B_{i-1} = a 2^e, B_i = u 2^e
            for &(p, q, r) in &rec { let (l, m, n) = (u.mul(x).scale(p), scale2(u.scale(q), -ux), scale2(a.scale(r), -ux)); terms = (l.hi().size() + m.hi().size() + n.hi().size(), e + ux); let mut z = l.add(m).sub(n); if z.hi().size() <= pow2(-90) * (l.hi().size() + m.hi().size() + n.hi().size()) { z = S::W::ZERO; } a = scale2(u, -ux); u = z; e += ux;
                let far = a.hi().size().max(u.hi().size()); if far > 0.0 { let k = expo(far); if k.abs() > 200 { a = scale2(a, -k); u = scale2(u, -k); e += k; } } }
            v.push((u.mul_f(w), e)); all.push((if u.hi() == S::ZERO { 0.0 } else { terms.0 * w.abs() }, terms.1));
        }
        let e = v.iter().filter(|v| v.0.hi() != S::ZERO).map(|v| v.1 + expo(v.0.hi().size())).max().unwrap_or(0); let (h, l): (Vec<S>, Vec<S>) = v.iter().map(|&(v, k)| { let v = scale2(v, k - e); (v.hi(), v.lo()) }).unzip();
        let mut out = Vec::with_capacity(self.k); for i in 0..self.k { poll.spend(self.m * S::W::OPS)?; let (a, b) = self.col(i); out.push(S::dotw(a, b, &h, &l)); }
        let norm = fdot(&h, &h).parts().0.sqrt(); let sum = all.iter().fold(0.0, |s, &(t, k)| s + ldexp(t, k - e).powi(2)).sqrt(); Ok((out, e, if norm > 0.0 { (pow2(-99) * j as f64 * sum / norm).min(1.0) } else { 0.0 }))
    }
    /// (I + (Q*Q - I)/2) a for a k x p matrix: Q a = (orthonormal) times that, with a relative error of about 2^-52 on the left (it isn't amplified by the condition of a).
    /// This and the next two are for the first k of the q_k.
    pub fn half(&self, k: usize, a: &mut [S::W], poll: &Poll) -> Result<(), Error> {
        if k == 0 { return Ok(()); }
        for col in a.chunks_exact_mut(k) {
            let hi: Vec<S> = col.iter().map(|v| v.hi()).collect(); poll.spend((k * k / 8 + k) * S::W::OPS)?;
            for (i, x) in col.iter_mut().enumerate() { *x = x.add(S::W::of_s(fdot(&self.gram.hi[i * self.k..i * self.k + k], &hi).scale(0.5))); } // (Hermitian: column i conjugated is row i)
        }
        Ok(())
    }
    /// The first k rows and columns of `gram`.
    pub fn lead(&self, k: usize) -> Cols<S> { let of = |v: &[S]| v.chunks_exact(self.k.max(1)).take(k).flat_map(|c| c[..k].iter().copied()).collect(); Cols { hi: of(&self.gram.hi), lo: of(&self.gram.lo) } }
    /// Q*Q - I with double-double inner products.
    fn gram_wide(&self, k: usize, poll: &Poll) -> Result<Cols<S>, Error> {
        let mut w = vec![S::W::ZERO; k * k]; for j in 0..k { w[j * k + j] = S::W::of_s(S::real(-1.0)); }
        // (rows in pieces that stay in the cache)
        for a in (0..self.m).step_by(256) { let r = a..(a + 256).min(self.m); for j in 0..k { poll.spend(((j + 1) * r.len()) * S::W::OPS)?; let (bh, bl) = self.col(j); let (bh, bl) = (&bh[r.clone()], &bl[r.clone()]); for i in 0..=j { let (ah, al) = self.col(i); let v = &mut w[j * k + i]; *v = v.add(S::dotw(&ah[r.clone()], &al[r.clone()], bh, bl)); } } }
        let mut g = Cols { hi: vec![S::ZERO; k * k], lo: vec![S::ZERO; k * k] }; for j in 0..k { for i in 0..=j { let s = w[j * k + i]; g.hi[j * k + i] = s.hi(); g.lo[j * k + i] = s.lo(); g.hi[i * k + j] = s.hi().conj(); g.lo[i * k + j] = s.lo().conj(); } }
        Ok(g)
    }
    /// (Q*Q)^(1/2) a = (I + G/2 - G^2/8) a to double-double accuracy, G = `lead(k)`, norm(G) about 2^-40 at most.
    pub fn half_wide(&self, k: usize, g: &Cols<S>, a: &mut [S::W], poll: &Poll) -> Result<(), Error> {
        if k == 0 { return Ok(()); }
        for col in a.chunks_exact_mut(k) {
            poll.spend((k * k + k) * S::W::OPS)?; let (h, l): (Vec<S>, Vec<S>) = col.iter().map(|v| (v.hi(), v.lo())).unzip();
            let u: Vec<S::W> = (0..k).map(|i| S::dotw(&g.hi[i * k..(i + 1) * k], &g.lo[i * k..(i + 1) * k], &h, &l)).collect(); let uh: Vec<S> = u.iter().map(|v| v.hi()).collect();
            // (G^2 a / 8 is below 2^-80 of a: doubles do for it)
            for i in 0..k { col[i] = col[i].add(u[i].mul_f(0.5)).sub(S::W::of_s(fdot(&g.hi[i * k..(i + 1) * k], &uh).scale(0.125))); }
        }
        Ok(())
    }
    /// sum d_j q_j(t) for each d, |q(t)|^2 for the exactly orthonormal polynomials (near enough), the estimated error of each value, and that of |q(t)|^2 divided by 1 + |q(t)|^2; `size`: the norm of the data. Numbers with more exponent are used where doubles overflow.
    pub fn value(&self, t: S::W, ds: &[&[S::W]], size: f64, poll: &Poll) -> Result<(Vec<S::W>, f64, Vec<f64>, f64), Error> { let r = self.value_in::<S::W>(t, ds, size, poll)?; if r.1.is_finite() && r.0.iter().all(|v| v.ok()) && r.2.iter().all(|v| v.is_finite()) { return Ok(r); } self.value_in::<S::B<3>>(t, ds, size, poll) }
    fn value_in<T: Lift<S::W>>(&self, t: S::W, ds: &[&[S::W]], size: f64, poll: &Poll) -> Result<(Vec<S::W>, f64, Vec<f64>, f64), Error> {
        let k = self.k; poll.spend(8 * self.terms() * T::OPS + k * k / 8)?; let v: Vec<T> = self.run(T::lift(t), false); let f: Vec<T> = self.run(T::lift(t), true); let (mut out, mut err) = (Vec::new(), Vec::new());
        // (|v|^2 through a common power of 2)
        let hv: Vec<(S::W, i64)> = v.iter().map(|v| v.head()).collect(); let e = hv.iter().filter(|v| v.0.hi() != S::ZERO && v.0.hi().finite()).map(|v| v.1 + expo(v.0.hi().size())).max().unwrap_or(0); let z: Vec<S> = hv.iter().map(|v| scale2(v.0, v.1 - e).hi()).collect();
        let mut q = z.iter().fold(0.0, |s, v| s + v.abs2()); // (z (Q*Q)^-1 z* = |z|^2 - sum z_i G_ij conj(z_j) to first order)
        let zc: Vec<S> = z.iter().map(|v| v.conj()).collect(); for j in 0..k { q -= fdot(&self.gram.hi[j * k..(j + 1) * k], &zc).mul(z[j]).parts().0; }
        // each q_j(t) is off by what rounding does here and by the multiples of itself and the ones before that it is off at the nodes
        let norm = z.iter().fold(0.0, |s, v| s + v.abs2()).sqrt(); let own = v.iter().zip(&f).zip(&self.rho).fold(0.0, |s, ((&v, &f), r)| { let (d, g) = f.sub(v).head(); s + (ldexp(d.hi().size(), g - e) * SHADOW + r * norm).powi(2) }).sqrt();
        let unit = ldexp(1.0, -e); let lever = if norm == 0.0 { 0.0 } else { 2.0 * own * norm / (unit * unit + norm * norm) };
        let size_of = |x: T| { let (v, e) = x.head(); ldexp(v.hi().size(), e) };
        for d in ds {
            let mut s = T::ZERO; let mut er = <T::Real as Num>::ZERO;
            for j in 0..k { s = s.add(T::lift(d[j]).mul(v[j])); let a = d[j].hi().size(); let abs = |x: T| { let (v, e) = x.head(); (v.hi().size(), e) }; let (m, e) = abs(v[j]); let (m2, e2) = abs(f[j].sub(v[j]));
                let big = |m: f64, e: i64| T::lift(S::W::of_s(S::new(m, 0.0))).shl(e).re(); er = er.add(big(m2 * SHADOW * a, e2)).add(big(m * ((j + 1) as f64 * pow2(-101) * a + self.rho[j] * size), e)); }
            let (sv, se) = s.head(); out.push(scale2(sv, se)); err.push(size_of(T::real(er)));
        }
        Ok((out, ldexp(q, 2 * e), err, lever))
    }
    /// Values of q_0 .. q_{k-1} at one point given as t = x / 2^e, without the weight, and the estimated error of each as a value of the exactly orthonormal polynomial: ours differs from that by multiples, of the size of its error at the nodes, of itself and the ones before.
    pub fn at_with_errors<T: Lift<S::W>>(&self, t: S::W) -> Vec<(T, f64)> {
        let v: Vec<T> = self.run(T::lift(t), false); let f: Vec<T> = self.run(T::lift(t), true); let mut sum = 0.0; let size = |x: T| { let (v, e) = x.head(); ldexp(v.hi().size(), e) };
        v.iter().zip(&f).enumerate().map(|(j, (&v, &f))| { sum += size(v); (v, size(f.sub(v)) * SHADOW + (self.rho[j] + (j + 1) as f64 * crate::EPS) * sum) }).collect()
    }
    /// The recurrence at t. `shaken`: every term changed by about 2^-80 of itself.
    pub fn run<T: Lift<S::W>>(&self, t: T, shaken: bool) -> Vec<T> {
        let mut v: Vec<T> = Vec::with_capacity(self.k); if self.k == 0 { return v; } let g = |j: usize| T::lift_real(Dd::of(self.gamma[j]));
        v.push(T::real(g(0))); let f = |x: T, i: usize, j: usize| if shaken { nudge(x, i, j) } else { x };
        for q in 0..self.k - 1 { let mut s = T::ZERO; let mut own = T::ZERO;
            for &(j, h) in &self.h[q] { if j == q { own = T::lift(h); } else { s = s.sub(f(T::lift(h).mul(v[j]), q, j)); } }
            let u = f(t.sub(own).mul(v[q]), q, q).add(s).scale(g(q + 1)); v.push(u); }
        v
    }
}
/// The norm of the scaled data, sqrt(|d|^2 + rest).
pub(crate) fn fsize<W: Wide>(d: &[W], rest: Dd) -> f64 { d.iter().fold(rest.hi, |s, v| s + v.hi().abs2()).sqrt() }
/// max of log2 values
pub(crate) fn most(v: impl Iterator<Item = f64>) -> f64 { v.fold(f64::NEG_INFINITY, f64::max) }
/// c = C d for upper triangular C (k x k), and the estimated error of each entry before the last rounding: |C| times the errors of d, and |d| times those of C (`f`: C shaken). Values and errors with their exponents of 2.
#[allow(clippy::type_complexity)]
pub(crate) fn apply<S: Scalar, T: Lift<S::W>>(sp: &Space<S>, c: &[T], f: &[T], d: &[S::W], size: f64, poll: &Poll) -> Result<(Vec<(S::W, i64)>, Vec<f64>), Error> {
    let k = sp.k; let mut out = vec![T::ZERO; k]; let mut e = vec![f64::NEG_INFINITY; k]; let of = |v: T| { let (v, e) = v.head(); (v.hi().size(), e) }; let mut sum = vec![(0.0f64, 0i64); k];
    // a sum of nonnegative numbers with exponents
    let add = |s: &mut (f64, i64), v: f64, e: i64| { if v == 0.0 { return; } if s.1 == e { s.0 += v; } else { let k = s.1.max(e); *s = (ldexp(s.0, s.1 - k) + ldexp(v, e - k), k); } let x = if s.0 > 1e200 { 600 } else { 0 }; if x > 0 && s.0.is_finite() { *s = (ldexp(s.0, -x), s.1 + x); } };
    for (j, &v) in d.iter().enumerate() {
        poll.spend(6 * (j + 1) * T::OPS)?; let wide = T::lift(v); let a = v.hi().size(); let r = sp.rho[j] * size + (j + 1) as f64 * pow2(-101) * a;
        for i in 0..=j { let x = c[j * k + i]; out[i] = out[i].add(x.mul(wide)); let (m, g) = of(x); add(&mut sum[i], m * r, g); let (m, g) = of(f[j * k + i].sub(x)); add(&mut sum[i], m * SHADOW * a, g); }
    }
    for i in 0..k { e[i] = lg(sum[i].0, sum[i].1); } Ok((out.into_iter().map(|v| v.head()).collect(), e))
}
