//! Small dense problems, generic over the precision: one-sided Jacobi, and Householder QR with or without column pivoting. Matrices are column-major.
use crate::num::{expo, ldexp, pow2, Num, RealNum};
use crate::{Error, Poll};

/// Sorts numbers of rows by their keys, the largest first, equal ones as they were. (One function for all callers: a sort is 15 kB of wasm.)
#[inline(never)]
pub(crate) fn falling(order: &mut [usize], key: &[f64]) { order.sort_by(|&i, &j| key[j].total_cmp(&key[i])); }
pub(crate) fn dot<T: Num>(a: &[T], b: &[T]) -> T {
    let mut s = [T::ZERO; 4]; let n = a.len().min(b.len()); let whole = n - n % 4; for (x, y) in a[..whole].chunks_exact(4).zip(b[..whole].chunks_exact(4)) { for i in 0..4 { s[i] = s[i].add(x[i].conj().mul(y[i])); } }
    for i in whole..n { s[0] = s[0].add(a[i].conj().mul(b[i])); } s[0].add(s[1]).add(s[2].add(s[3]))
}
fn norm2<T: Num>(a: &[T]) -> T::Real {
    let mut s = [<T::Real as Num>::ZERO; 4]; let whole = a.len() - a.len() % 4; for x in a[..whole].chunks_exact(4) { for i in 0..4 { s[i] = s[i].add(x[i].abs2()); } }
    for x in &a[whole..] { s[0] = s[0].add(x.abs2()); } s[0].add(s[1]).add(s[2].add(s[3]))
}
/// 2-norm; scaled where squares could leave the range of doubles.
pub(crate) fn norm<T: Num>(a: &[T]) -> T::Real {
    let top = a.iter().fold(0.0f64, |t, v| { let (r, i) = v.rough(); t.max(r.abs()).max(i.abs()) }); if top == 0.0 || !top.is_finite() || (1e-100..1e100).contains(&top) { return norm2(a).sqrt(); }
    // (in two steps, as 2^-expo can be infinite)
    let e = -expo(top); let of = <T::Real as RealNum>::of; let (p, q) = (of(pow2(e / 2)), of(pow2(e - e / 2))); let (p1, q1) = (of(pow2(-(e / 2))), of(pow2(e / 2 - e)));
    a.iter().fold(<T::Real as Num>::ZERO, |s, x| s.add(x.scale(p).scale(q).abs2())).sqrt().mul(p1).mul(q1)
}

pub(crate) struct Svd<T: Num> { /// columns sigma_i v_i, not sorted
    pub z: Vec<T>, pub sigma: Vec<T::Real>, /// U* rhs, k values for each right-hand side
    pub rhs: Vec<T> }

/// SVD of the k x p matrix whose conjugate transpose is `z` (p x k): N = U diag(sigma) V*; z becomes V diag(sigma), and `rhs` (k rows) becomes U* rhs.
/// One-sided Jacobi (Demmel and Veselic, LAPACK Working Note 15, algorithm 4.1), with the phase taken out first for complex numbers.
/// While two columns are far from orthogonal, the angle comes from inner products in doubles: the rotation is orthogonal to full precision whatever its angle.
/// `ops`: what one operation costs, in double-double operations.
pub(crate) fn jacobi<T: Num>(p: usize, k: usize, mut z: Vec<T>, mut rhs: Vec<T>, ops: usize, poll: &Poll) -> Result<Svd<T>, Error> {
    let of = <T::Real as RealNum>::of; let one = of(1.0); let two = of(2.0); let nr = if k == 0 { 0 } else { rhs.len() / k };
    let mut nn: Vec<f64> = z.chunks_exact(p.max(1)).take(k).map(rough_norm2).collect(); let mut done = k < 2; let mut sweeps = 0;
    let slack = <T::Real as RealNum>::tol() * (p as f64).sqrt().max(1.0);
    while !done {
        if sweeps == 60 { return Err(Error::NoConvergence); }
        sweeps += 1; done = true;
        let top = nn.iter().fold(0.0f64, |m, x| m.max(*x)); let floor = top * (slack * 1e-3) * (slack * 1e-3);
        for i in 0..k - 1 {
            for j in i + 1..k {
                if nn[i] <= floor || nn[j] <= floor { continue; }
                poll.spend(p * ops)?;
                let (l, r) = z.split_at_mut(j * p); let (a, b) = (&mut l[i * p..(i + 1) * p], &mut r[..p]);
                let (x, y) = rough_dot(a, b); let (mut g, mut na, mut nb) = (T::rough_new(x, y), of(nn[i]), of(nn[j])); let size = (nn[i] * nn[j]).sqrt(); let far = x.hypot(y) > 1e-9 * size;
                if !far { g = dot(a, b); }
                let ag = g.abs2(); if ag.f() == 0.0 || ag.f().sqrt() <= slack * size { continue; }
                poll.spend((6 * p + 4 * nr) * ops)?;
                if !far { na = norm2(a); nb = norm2(b); }
                done = false;
                let ag = ag.sqrt(); let zeta = nb.sub(na).div(two.mul(ag)); let az = if zeta.f() < 0.0 { <T::Real as Num>::ZERO.sub(zeta) } else { zeta };
                let mut t = one.div(az.add(one.add(zeta.mul(zeta)).sqrt())); if az.f() > 1e150 { t = one.div(two.mul(az)); }
                if zeta.f() < 0.0 { t = <T::Real as Num>::ZERO.sub(t); }
                let c = one.div(one.add(t.mul(t)).sqrt()); let s = c.mul(t); let ph = g.scale(one.div(ag)); let cph = ph.conj();
                let (sp, cp) = (cph.scale(s), cph.scale(c));
                for (x, y) in a.iter_mut().zip(b.iter_mut()) { let (u, v) = (*x, *y); *x = u.scale(c).sub(sp.mul(v)); *y = u.scale(s).add(cp.mul(v)); }
                let (sp, cp) = (ph.scale(s), ph.scale(c));
                for q in 0..nr { let (u, v) = (rhs[q * k + i], rhs[q * k + j]); rhs[q * k + i] = u.scale(c).sub(sp.mul(v)); rhs[q * k + j] = u.scale(s).add(cp.mul(v)); }
                nn[i] = rough_norm2(a); nn[j] = rough_norm2(b);
            }
        }
    }
    Ok(Svd { sigma: z.chunks_exact(p.max(1)).take(k).map(|c| norm(c)).collect(), z, rhs })
}
fn rough_dot<T: Num>(a: &[T], b: &[T]) -> (f64, f64) {
    let mut s = [(0.0, 0.0); 4]; let f = |s: (f64, f64), x: &T, y: &T| { let ((a, b), (c, d)) = (x.rough(), y.rough()); (s.0 + (a * c + b * d), s.1 + (a * d - b * c)) }; let (ca, cb) = (a.chunks_exact(4), b.chunks_exact(4));
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) { s[0] = f(s[0], x, y); } for (x, y) in ca.zip(cb) { for i in 0..4 { s[i] = f(s[i], &x[i], &y[i]); } } ((s[0].0 + s[1].0) + (s[2].0 + s[3].0), (s[0].1 + s[1].1) + (s[2].1 + s[3].1))
}
fn rough_norm2<T: Num>(a: &[T]) -> f64 { rough_dot(a, a).0 }

pub(crate) struct Qr<T: Num> { /// rank x p, by columns in the order `perm`; zero below the diagonal, which is real and positive
    pub r: Vec<T>, pub perm: Vec<usize>, pub rank: usize, /// Q* rhs, rank values each (stride: rank)
    pub qb: Vec<T>,
    /// the reflectors I - beta v v* (v below its place, by columns of k), each followed by its phase: Q = H_1 D_1 H_2 D_2 ...
    v: Vec<T>, beta: Vec<T::Real>, phase: Vec<T> }

/// QR of the k x p matrix a by Householder reflections, stopped at rank `most` or when what remains of a column is below `tiny` of it.
/// `weight`: None = columns in their order; Some(e) = the column with the largest remaining norm * 2^e next, the first one on ties.
#[allow(clippy::too_many_arguments)]
pub(crate) fn qr<T: Num>(k: usize, p: usize, a: Vec<T>, rhs: &[T], most: usize, tiny: f64, weight: Option<&[i64]>, ops: usize, poll: &Poll) -> Result<Qr<T>, Error> {
    let most = most.min(k).min(p); let nb = if k == 0 { 0 } else { rhs.len() / k }; let one = <T::Real as RealNum>::of(1.0);
    let mut a = a; let mut perm: Vec<usize> = (0..p).collect(); let full: Vec<f64> = (0..p).map(|j| norm(&a[j * k..(j + 1) * k]).f()).collect();
    let mut b = rhs.to_vec(); let (mut vs, mut beta, mut phase): (Vec<T>, Vec<T::Real>, Vec<T>) = (Vec::new(), Vec::new(), Vec::new()); let mut rank = 0;
    while rank < most {
        poll.spend(k * ops)?;
        if let Some(w) = weight {
            let mut best: Option<(i64, f64, usize)> = None;
            for (at, &c) in perm.iter().enumerate().skip(rank) {
                poll.spend((k - rank) * ops)?; let n = norm(&a[c * k + rank..(c + 1) * k]).f(); if !(n > tiny * full[c]) { continue; }
                let e = expo(n); let key = (e.saturating_add(w[c]), ldexp(n, -e));
                // (a tie within rounding goes to the first)
                let more = match best { None => true, Some((be, bm, _)) => { let d = key.0.saturating_sub(be); d > 1 || (d >= -1 && key.1 * pow2(d) > bm * (1.0 + 1e-13)) } };
                if more { best = Some((key.0, key.1, at)); }
            }
            match best { Some((_, _, at)) => { let c = perm.remove(at); perm.insert(rank, c); } None => break }
        }
        let c = perm[rank]; let mut x = a[c * k + rank..(c + 1) * k].to_vec(); let n = norm(&x); if !(n.f() > tiny * full[c]) || n.f() == 0.0 { break; }
        let inv = one.div(n); for v in x.iter_mut() { *v = v.scale(inv); } let a0 = norm(&x[..1]);
        // (is it 0? not by a0.f(), which is also 0 for long numbers below 2^-1074; and 1 / a0 can be beyond the range of doubles)
        let low = a0.f() > 0.0 && a0.f() < 1e-200; let y = if low { x[0].scale(<T::Real as RealNum>::of(pow2(600))) } else { x[0] }; let ay = if low { norm(&[y]) } else { a0 }; let ph = if ay == <T::Real as Num>::ZERO { T::real(one) } else { y.scale(one.div(ay)) };
        x[0] = x[0].add(ph); let bt = one.div(one.add(a0)); let turn = <T as Num>::ZERO.sub(ph.conj()); // H x = -ph n e_1
        let reflect = |w: &mut [T]| { let h = dot(&x, w).scale(bt); for (u, &v) in w.iter_mut().zip(&x) { *u = u.sub(h.mul(v)); } w[0] = turn.mul(w[0]); };
        a[c * k + rank..(c + 1) * k].fill(T::ZERO); a[c * k + rank] = T::real(n);
        for &j in &perm[rank + 1..] { poll.spend(2 * (k - rank) * ops)?; reflect(&mut a[j * k + rank..(j + 1) * k]); }
        for w in b.chunks_exact_mut(k.max(1)).take(nb) { poll.spend(2 * (k - rank) * ops)?; reflect(&mut w[rank..]); }
        vs.extend(std::iter::repeat_n(T::ZERO, rank)); vs.extend_from_slice(&x); beta.push(bt); phase.push(turn.conj()); rank += 1;
    }
    let mut r = vec![T::ZERO; rank * p]; for (j, &c) in perm.iter().enumerate() { for i in 0..rank.min(j + 1) { r[j * rank + i] = a[c * k + i]; } }
    let mut qb = Vec::with_capacity(rank * nb); for w in b.chunks_exact(k.max(1)).take(nb) { qb.extend_from_slice(&w[..rank]); }
    Ok(Qr { r, perm, rank, qb, v: vs, beta, phase })
}
impl<T: Num> Qr<T> {
    /// Q x for x with `rank` entries.
    pub fn apply(&self, k: usize, x: &[T]) -> Vec<T> {
        let mut w = x.to_vec(); w.resize(k, T::ZERO);
        for i in (0..self.rank).rev() { w[i] = w[i].mul(self.phase[i]); let v = &self.v[i * k + i..(i + 1) * k]; let h = dot(v, &w[i..]).scale(self.beta[i]); for (u, &v) in w[i..].iter_mut().zip(v) { *u = u.sub(h.mul(v)); } } w
    }
}
/// Solves r x = b for the leading n x n triangle with a real positive diagonal.
pub(crate) fn back<T: Num>(r: &[T], stride: usize, n: usize, b: &[T]) -> Vec<T> {
    let mut x = b[..n].to_vec(); let one = <T::Real as RealNum>::of(1.0);
    for i in (0..n).rev() { let v = x[i].scale(one.div(r[i * stride + i].re())); x[i] = v; for (u, &c) in x[..i].iter_mut().zip(&r[i * stride..i * stride + i]) { *u = u.sub(c.mul(v)); } }
    x
}
/// The inverse of the n x n triangle, by columns.
pub(crate) fn inverse<T: Num>(r: &[T], n: usize, ops: usize, poll: &Poll) -> Result<Vec<T>, Error> {
    let mut u = vec![T::ZERO; n * n]; for j in 0..n { poll.spend(j * j / 2 * ops)?; let mut e = vec![T::ZERO; j + 1]; e[j] = T::real(<T::Real as RealNum>::of(1.0)); u[j * n..j * n + j + 1].copy_from_slice(&back(r, n, j + 1, &e)); } Ok(u)
}
/// In doubles, the SVD N = U diag(sigma) V* of the k x p matrix with conjugate transpose z, by a pivoted QR first and the Jacobi method on the triangle, transposed: the triangle is graded, and
/// the method then needs few sweeps (RESULTS.md). Returns (U, V, sigma), sigma descending and without zeros; `vectors` false: only sigma.
#[allow(clippy::type_complexity)]
pub(crate) fn svd64<T: Num<Real = f64>>(p: usize, k: usize, z: Vec<T>, vectors: bool, poll: &Poll) -> Result<(Vec<T>, Vec<T>, Vec<f64>), Error> {
    let f = qr(p, k, z, &[], p.min(k), 0.0, Some(&vec![0; k]), 1, poll)?; let r = f.rank; // z P = Q R
    let mut x = vec![T::ZERO; k * r]; for j in 0..k { for i in 0..r.min(j + 1) { x[i * k + f.perm[j]] = f.r[j * r + i].conj(); } } // P R*
    let mut id = Vec::new(); if vectors { id = vec![T::ZERO; r * r]; for i in 0..r { id[i * r + i] = T::real(1.0); } }
    let s = jacobi(k, r, x, id, 1, poll)?; let mut order: Vec<usize> = (0..r).filter(|&i| s.sigma[i] > 0.0).collect(); falling(&mut order, &s.sigma); let (mut u, mut v) = (Vec::new(), Vec::new());
    if vectors { for &i in &order { poll.spend(2 * p * r)?; u.extend(s.z[i * k..(i + 1) * k].iter().map(|x| x.scale(1.0 / s.sigma[i]))); let col: Vec<T> = (0..r).map(|c| s.rhs[c * r + i].conj()).collect(); v.extend(f.apply(p, &col)); } }
    Ok((u, v, order.iter().map(|&i| s.sigma[i]).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// MathWorks' mldivide page: [1 2 0; 0 4 3] \ [8; 18] = [0; 4; 0.6667], a basic solution. The second column has the largest norm, then the third what is left.
    #[test]
    fn documented_basic_solution() {
        let a = vec![1.0, 0.0, 2.0, 4.0, 0.0, 3.0]; let f = qr::<f64>(2, 3, a, &[8.0, 18.0], 2, 1e-12, Some(&[0; 3]), 1, &Poll::new(&|| false)).unwrap(); let x = back(&f.r, f.rank, 2, &f.qb); let mut full = [0.0; 3]; for i in 0..2 { full[f.perm[i]] = x[i]; }
        assert_eq!(f.perm[..2], [1, 2]); assert!(full[0] == 0.0 && (full[1] - 4.0).abs() < 1e-14 && (full[2] - 2.0 / 3.0).abs() < 1e-14);
    }
    /// U diag(s) V* gives the matrix back, with orthonormal U and V, for a graded complex matrix.
    #[test]
    fn preconditioned_svd() {
        use crate::num::C64; let (p, k) = (7, 9); let mut s = 5u64; let mut r = || { s ^= s << 13; s ^= s >> 7; s ^= s << 17; (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5 };
        let z: Vec<C64> = (0..p * k).map(|i| C64::new(r(), r()).scale(0.02f64.powi((i / p) as i32))).collect(); let (u, v, s) = svd64(p, k, z.clone(), true, &Poll::new(&|| false)).unwrap(); assert_eq!(s.len(), 7);
        for i in 0..7 { for j in 0..7 { let d = if i == j { 1.0 } else { 0.0 }; for (w, n) in [(&u, k), (&v, p)] { assert!((dot(&w[i * n..(i + 1) * n], &w[j * n..(j + 1) * n]).re - d).abs() < 1e-14); } } }
        for i in 0..k { for j in 0..p { let mut t = C64::ZERO; for l in 0..7 { t = t.add(v[l * p + j].mul(u[l * k + i].conj()).scale(s[l])); } assert!(t.sub(z[i * p + j]).size_() < 1e-15); } }
    }
    trait Size { fn size_(self) -> f64; } impl Size for crate::num::C64 { fn size_(self) -> f64 { self.re.hypot(self.im) } }
}
