//! One system (1) of SPEC.md: assembled, reduced to the null space of P^T, solved and refined; and its evaluation.

use crate::dense::{cholesky, cholesky_rcond, cholesky_solve, sym_norm1, Qr, Work};
use crate::eft::{axpy2, dd_add, dd_mul, dot2, two_prod, two_sum};
use crate::kernels::{scaled_dist2, Kernel};
use crate::poly::{shift_scale, Basis};
use crate::{check, zeros, Cancel, Error, Report, MAX_CONDITION, MAX_RESIDUAL};

/// Up to this many points K is kept for the refinement; above, its columns are formed again.
const KEEP: usize = 4096;
/// The most refinement steps.
const STEPS: usize = 8;
const HUGE: f64 = f64::from_bits((900 + 1023) << 52); // 2^900
const TINY: f64 = f64::from_bits((1023 - 900) << 52); // 2^-900
const TINY2: f64 = f64::from_bits((1023 - 600) << 52); // 2^-600

/// f, ready to be evaluated. Everything is stored by columns; the value columns are scaled by 2^-exponent.
#[derive(Clone, Debug)]
pub(crate) struct Function {
    pub n: usize,
    pub k: usize,
    pub kernel: Kernel,
    pub e: f64,
    /// n x d
    pub cols: Vec<f64>,
    pub basis: Basis,
    pub shift: Vec<f64>,
    pub scale: Vec<f64>,
    /// n x k
    pub a: Vec<f64>,
    /// M x k
    pub b: Vec<f64>,
    pub exponent: Vec<i32>,
}

/// The solution of one system, and what was measured.
#[derive(Clone, Debug)]
pub(crate) struct Solved {
    pub f: Function,
    /// at least every |phi(s_ij)| and every |P_ij|
    pub phi_size: f64,
    pub p_size: f64,
    pub report: Report,
}

/// 2^e v, in steps so that no factor leaves the range.
pub(crate) fn ldexp(v: f64, e: i32) -> f64 {
    let pow = |e: i32| f64::from_bits(((e + 1023) as u64) << 52);
    if e.abs() > 2000 {
        let step = 1000 * e.signum();
        return if v == 0.0 || !v.is_finite() { v } else { ldexp(v * pow(step), e - step) };
    }
    let h = e / 2;
    v * pow(h) * pow(e - h)
}

/// The binary exponent of v > 0 finite: 2^e <= v < 2^(e+1).
pub(crate) fn exponent(v: f64) -> i32 {
    let bits = ((v.to_bits() >> 52) & 0x7ff) as i32;
    if bits == 0 {
        let m = v.to_bits() & ((1 << 52) - 1);
        -1011 - m.leading_zeros() as i32
    } else {
        bits - 1023
    }
}

pub(crate) fn max_abs(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |m, x| if x.abs() > m || x.is_nan() { x.abs() } else { m })
}

/// K := the kernel matrix (both triangles), without the smoothing. Returns W: every entry is within Kernel::rounding(d) u W
/// of the exact phi(e |x_i - x_j|), and |K_ij| <= W (SPEC.md, "The bound in the report").
fn assemble(kernel: Kernel, e: f64, cols: &[f64], n: usize, d: usize, k: &mut [f64], cancel: Cancel) -> Result<f64, Error> {
    let mut x = zeros(d)?;
    let mut largest = 0.0f64;
    let mut largest_phi = 0.0f64;
    let mut distinct = false;
    for j in 0..n {
        check(cancel)?;
        for t in 0..d {
            x[t] = cols[t * n + j];
        }
        let col = &mut k[j * n..j * n + j + 1];
        scaled_dist2(&x[..d], cols, n, e, col);
        largest = largest.max(max_abs(col));
        distinct = distinct || (0..d).any(|t| x[t] != cols[t * n]);
        kernel.apply(col);
        // (written so that a NaN is refused too)
        let top = max_abs(col);
        if !(top <= HUGE) {
            return Err(Error::Range);
        }
        largest_phi = largest_phi.max(top);
    }
    if kernel.homogeneous() && distinct && (largest < TINY2 || largest_phi < TINY) {
        return Err(Error::Range);
    }
    // the lower triangle, by tiles
    const TILE: usize = 64;
    for jb in (0..n).step_by(TILE) {
        check(cancel)?;
        for ib in (jb..n).step_by(TILE) {
            for i in ib..(ib + TILE).min(n) {
                for j in jb..(jb + TILE).min(i) {
                    k[i + j * n] = k[j + i * n];
                }
            }
        }
    }
    // s^2 log s is 0 at s = 1, but its slope isn't: there the rounding of s counts, not the size of phi
    Ok(if kernel == Kernel::ThinPlate { largest_phi + largest } else { largest_phi })
}

/// max_i |y - (K+L)a - Pb|_i with the entries of K in twice the working precision, for the kernels that are a power of
/// s; `p` is n x M by columns.
#[allow(clippy::too_many_arguments)]
fn sharp_residual(kernel: Kernel, e: f64, cols: &[f64], n: usize, d: usize, p: &[f64], l: &[f64], y: &[f64], a: &[f64], b: &[f64], cancel: Cancel) -> Result<f64, Error> {
    let (mut hi, mut lo) = (zeros(n)?, zeros(n)?);
    hi.copy_from_slice(y);
    // e = e1 2^p, and 2^p goes to the differences: neither factor of a pair product is then near the end of the range,
    // where the splitting overflows
    let p2 = exponent(e);
    let e1 = ldexp(e, -p2);
    for j in 0..n {
        check(cancel)?;
        let t = -a[j];
        for i in 0..n {
            let mut s2 = (0.0, 0.0);
            for col in cols.chunks_exact(n).take(d) {
                let (h, l) = two_sum(col[i], -col[j]);
                let v = dd_mul((ldexp(h, p2), ldexp(l, p2)), (e1, 0.0));
                s2 = dd_add(s2, dd_mul(v, v));
            }
            let (h, l) = kernel.power(s2);
            let (q, f) = two_prod(h, t);
            let (s, g) = two_sum(hi[i], q);
            hi[i] = s;
            lo[i] += f + g + l * t;
        }
        axpy2(&mut hi[j..j + 1], &mut lo[j..j + 1], &l[j..j + 1], t);
    }
    for (col, &b) in p.chunks_exact(n).zip(b) {
        check(cancel)?;
        axpy2(&mut hi, &mut lo, col, -b);
    }
    hi.iter_mut().zip(&lo).for_each(|(h, l)| *h += l);
    Ok(max_abs(&hi))
}

/// Solves (1) for the points in `cols` (n x d by columns), the values `y` (n x k by columns, overwritten) and smoothing
/// `l` (length n). The caller has checked sizes, finiteness, equal points and M <= n.
#[allow(clippy::too_many_arguments)]
pub(crate) fn solve(kernel: Kernel, e: f64, basis: &Basis, degree: i32, cols: Vec<f64>, n: usize, mut y: Vec<f64>, k: usize, l: &[f64], w: &mut Work, cancel: Cancel) -> Result<Solved, Error> {
    let (d, m) = (basis.d, basis.len());
    let nn = n.checked_mul(n).ok_or(Error::Memory)?;
    let nk = n.checked_mul(k).ok_or(Error::Memory)?;
    if l.iter().any(|&v| v > HUGE) {
        return Err(Error::Range);
    }

    // each value column to max |y| in [1, 2)
    let mut exponents: Vec<i32> = Vec::new();
    exponents.try_reserve_exact(k).map_err(|_| Error::Memory)?;
    for col in y.chunks_exact_mut(n) {
        let top = max_abs(col);
        let e = if top > 0.0 { exponent(top) } else { 0 };
        col.iter_mut().for_each(|v| *v = ldexp(*v, -e));
        exponents.push(e);
    }

    // P and its QR
    let (shift, scale) = shift_scale(&cols, n, d)?;
    let mut p = zeros(n.checked_mul(m).ok_or(Error::Memory)?)?;
    let (mut row, mut u) = (zeros(m)?, zeros(d)?);
    if m > 0 {
        for i in 0..n {
            if i % 256 == 0 {
                check(cancel)?;
            }
            for t in 0..d {
                u[t] = (cols[t * n + i] - shift[t]) / scale[t];
            }
            basis.values(&u[..d], &mut row);
            for (j, &v) in row.iter().enumerate() {
                p[j * n + i] = v;
            }
        }
    }
    let p_size = max_abs(&p);
    let mut p_copy = zeros(p.len())?;
    p_copy.copy_from_slice(&p);
    // P's rounding errors, and those of the coordinates: they come rounded, which moves a scaled one by up to
    // u max|x_t| / h_t (nothing where the coordinate is constant), and a monomial by up to m times that. SPEC.md, `RankDeficient`
    let mut moved = 0.0f64;
    for t in 0..d {
        let col = &cols[t * n..(t + 1) * n];
        if col.iter().any(|v| *v != col[0]) {
            moved = moved.max(max_abs(col) / scale[t]);
        }
    }
    let tol = f64::from(degree.max(1)) * (m as f64).sqrt() * (f64::EPSILON / 2.0) * (16.0 * (n as f64).sqrt() + 4.0 * moved);
    let qr = Qr::new(p, n, m, tol, cancel)?;
    let p = p_copy;

    // K + L, then B = Q2^T (K + L) Q2 in the trailing block
    let mut mat = zeros(nn)?;
    let phi_size = assemble(kernel, e, &cols, n, d, &mut mat, cancel)?;
    let kept = if n <= KEEP {
        let mut c = zeros(nn)?;
        for (to, from) in c.chunks_exact_mut(n).zip(mat.chunks_exact(n)) {
            check(cancel)?;
            to.copy_from_slice(from);
        }
        Some(c)
    } else {
        None
    };
    for (i, &v) in l.iter().enumerate() {
        mat[i * n + i] += v;
    }
    qr.two_sided(&mut mat, w, cancel)?;
    let r = n - m;
    let mut condition = qr.condition()?;
    check(cancel)?;
    if r > 0 {
        let b = &mut mat[m * n + m..];
        let norm = sym_norm1(b, r, n, cancel)?;
        if !cholesky(b, r, n, w, cancel)? {
            return Err(Error::IllConditioned { condition: f64::INFINITY, bound: None });
        }
        check(cancel)?;
        let reduced = 1.0 / cholesky_rcond(b, r, n, norm, cancel)?;
        // (f64::max would drop a NaN)
        condition = if reduced.is_nan() { f64::INFINITY } else { condition.max(reduced) };
        check(cancel)?;
    }
    if !(condition <= MAX_CONDITION) {
        return Err(Error::IllConditioned { condition, bound: None });
    }

    // refinement from a = b = 0
    let mk = m.checked_mul(k).ok_or(Error::Memory)?;
    let (mut a, mut b) = (zeros(nk)?, zeros(mk)?);
    let (mut best_a, mut best_b) = (zeros(nk)?, zeros(mk)?);
    let mut best = zeros(k)?;
    best.fill(f64::INFINITY);
    let mut res = zeros(nk)?;
    res.copy_from_slice(&y);
    let mut low = zeros(nk)?;
    let mut column = zeros(n)?;
    let mut x = zeros(d)?;
    let mut steps = 0;
    while steps < STEPS {
        steps += 1;
        for col in res.chunks_exact_mut(n) {
            check(cancel)?;
            qr.apply_t(col);
        }
        if r > 0 {
            cholesky_solve(&mat[m * n + m..], r, n, &mut res[m..], k, n, w, cancel)?;
        }
        for c in 0..k {
            check(cancel)?;
            let g = &mut res[c * n..(c + 1) * n];
            qr.solve_r(&mut g[..m]);
            for (j, &v) in g[..m].iter().enumerate() {
                b[c * m + qr.perm[j]] += v;
            }
            g[..m].fill(0.0);
            qr.apply(g);
            let a = &mut a[c * n..(c + 1) * n];
            let before = max_abs(a);
            for (s, &v) in a.iter_mut().zip(g.iter()) {
                *s += v;
            }
            // A sum that cancels is orthogonal to the polynomials only relative to its terms: project it again. (Not
            // always: the projection has rounding errors of its own, of size u |a|, which cost residual.)
            if max_abs(a) < before / 1024.0 {
                qr.apply_t(a);
                a[..m].fill(0.0);
                qr.apply(a);
            }
        }
        // res = y - (K + L) a - P b
        res.copy_from_slice(&y);
        low.fill(0.0);
        for j in 0..n {
            check(cancel)?;
            let col: &[f64] = match &kept {
                Some(c) => &c[j * n..(j + 1) * n],
                None => {
                    for t in 0..d {
                        x[t] = cols[t * n + j];
                    }
                    scaled_dist2(&x[..d], &cols, n, e, &mut column);
                    kernel.apply(&mut column);
                    &column
                }
            };
            for c in 0..k {
                let t = -a[c * n + j];
                let (hi, lo) = (&mut res[c * n..(c + 1) * n], &mut low[c * n..(c + 1) * n]);
                axpy2(hi, lo, col, t);
                axpy2(&mut hi[j..j + 1], &mut lo[j..j + 1], &l[j..j + 1], t);
            }
        }
        for c in 0..k {
            check(cancel)?;
            for j in 0..m {
                axpy2(&mut res[c * n..(c + 1) * n], &mut low[c * n..(c + 1) * n], &p[j * n..(j + 1) * n], -b[c * m + j]);
            }
        }
        res.iter_mut().zip(&low).for_each(|(h, l)| *h += l);
        // keep the best of each column; go on while some column still halves
        let mut go_on = steps < 2;
        for c in 0..k {
            let now = max_abs(&res[c * n..(c + 1) * n]);
            if now < best[c] {
                go_on |= now <= 0.5 * best[c] && now > f64::EPSILON / 2.0;
                best[c] = now;
                best_a[c * n..(c + 1) * n].copy_from_slice(&a[c * n..(c + 1) * n]);
                best_b[c * m..(c + 1) * m].copy_from_slice(&b[c * m..(c + 1) * m]);
            }
        }
        if !go_on {
            break;
        }
    }
    let residual = max_abs(&best);
    // The residual was measured with the rounded K and P. With the exact ones it is at most `bound` (SPEC.md). The
    // condition of B can't stand in for this test: B may be far smaller than K, and consist of K's rounding errors.
    let unit = f64::EPSILON / 2.0;
    let mut bound = 0.0f64;
    for c in 0..k {
        let sum = |v: &[f64]| v.iter().map(|v| v.abs()).sum::<f64>();
        let kernel_part = kernel.rounding(d) * phi_size * sum(&best_a[c * n..(c + 1) * n]);
        let poly_part = (3.0 * f64::from(degree.max(0)) + 4.0) * p_size * sum(&best_b[c * m..(c + 1) * m]);
        let mut total = best[c] + unit * (kernel_part + poly_part);
        if !(total <= MAX_RESIDUAL) && kernel.is_power() {
            // The bound is for the worst case, about 30 times too large on random points. For these kernels the
            // residual with the exact K can be measured; what is left of K's part is of the size n u^2.
            let sharp = sharp_residual(kernel, e, &cols, n, d, &p, l, &y[c * n..(c + 1) * n], &best_a[c * n..(c + 1) * n], &best_b[c * m..(c + 1) * m], cancel)?;
            total = sharp + unit * ((1000.0 + 10.0 * n as f64) * unit * kernel_part + poly_part);
        }
        if !(total <= MAX_RESIDUAL) {
            return Err(Error::IllConditioned { condition, bound: Some(total) });
        }
        bound = bound.max(total);
    }
    let mut moment = 0.0f64;
    for c in 0..k {
        check(cancel)?;
        let col = &best_a[c * n..(c + 1) * n];
        let sum: f64 = col.iter().map(|v| v.abs()).sum();
        for j in 0..m {
            let (h, l) = dot2(&p[j * n..(j + 1) * n], col);
            if sum > 0.0 {
                moment = moment.max((h + l).abs() / sum);
            }
        }
    }
    let report = Report { points: n, monomials: m, condition, residual, bound, moment, steps };
    Ok(Solved { f: Function { n, k, kernel, e, cols, basis: basis.clone(), shift, scale, a: best_a, b: best_b, exponent: exponents }, phi_size, p_size, report })
}

/// Buffers for evaluating a [`Function`].
pub(crate) struct Eval {
    phi: Vec<f64>,
    diff: Vec<f64>,
    p: Vec<f64>,
    dp: Vec<f64>,
    /// the point in the monomials' coordinates
    u: Vec<f64>,
}

impl Eval {
    pub(crate) fn new(n: usize, m: usize, d: usize) -> Result<Eval, Error> {
        Ok(Eval { phi: zeros(n)?, diff: zeros(n)?, p: zeros(m)?, dp: zeros(m)?, u: zeros(d)? })
    }
}

impl Function {
    /// f(x), one value per value column.
    pub(crate) fn value(&self, x: &[f64], s: &mut Eval, out: &mut [f64]) -> Result<(), Error> {
        let (n, m) = (self.n, self.basis.len());
        scaled_dist2(x, &self.cols, n, self.e, &mut s.phi);
        self.kernel.apply(&mut s.phi);
        self.scaled_monomials(x, s);
        for (c, o) in out.iter_mut().enumerate() {
            let (a, b) = (&self.a[c * n..(c + 1) * n], &self.b[c * m..(c + 1) * m]);
            let (h1, l1) = dot2(&s.phi, a);
            let (h2, l2) = dot2(&s.p, b);
            let (h, l) = two_sum(h1, h2);
            let mut f = h + (l + l1 + l2);
            if !f.is_finite() {
                // the splitting of a huge factor can overflow where the plain sum doesn't
                f = s.phi.iter().zip(a).map(|(p, a)| p * a).sum::<f64>() + s.p.iter().zip(b).map(|(p, b)| p * b).sum::<f64>();
            }
            *o = ldexp(f, self.exponent[c]);
            if !o.is_finite() {
                return Err(Error::Range);
            }
        }
        Ok(())
    }

    fn scaled_monomials(&self, x: &[f64], s: &mut Eval) {
        if self.basis.len() > 0 {
            for t in 0..x.len() {
                s.u[t] = (x[t] - self.shift[t]) / self.scale[t];
            }
            self.basis.values(&s.u, &mut s.p);
        }
    }

    /// The gradients, k rows of d.
    pub(crate) fn gradient(&self, x: &[f64], s: &mut Eval, out: &mut [f64]) -> Result<(), Error> {
        let (n, m, d) = (self.n, self.basis.len(), x.len());
        scaled_dist2(x, &self.cols, n, self.e, &mut s.phi);
        // where s^2 overflows psi comes out as 0; for these two kernels psi(s) s is -1 there, not small
        if matches!(self.kernel, Kernel::Linear | Kernel::Multiquadric) && s.phi.iter().any(|v| !v.is_finite()) {
            return Err(Error::Range);
        }
        if self.kernel == Kernel::Linear {
            for i in 0..n {
                if s.phi[i] == 0.0 {
                    if (0..self.k).any(|c| self.a[c * n + i] != 0.0) {
                        return Err(Error::NotDifferentiable { centre: i });
                    }
                    s.phi[i] = f64::INFINITY; // (psi = -0 there)
                }
            }
        }
        self.kernel.apply_psi(&mut s.phi);
        self.scaled_monomials(x, s);
        for t in 0..d {
            // e psi(s_i) (e (x_t - c_it))
            for ((o, &p), &c) in s.diff.iter_mut().zip(&s.phi).zip(&self.cols[t * n..(t + 1) * n]) {
                let v = self.e * (x[t] - c);
                *o = if v == 0.0 || p == 0.0 { 0.0 } else { p * v };
            }
            if m > 0 {
                self.basis.derivatives(&s.u, t, &s.p, &mut s.dp);
            }
            for c in 0..self.k {
                let (h1, l1) = dot2(&s.diff, &self.a[c * n..(c + 1) * n]);
                let (h2, l2) = dot2(&s.dp, &self.b[c * m..(c + 1) * m]);
                let (h1, e1) = two_prod(h1, self.e);
                let poly = (h2 + l2) / self.scale[t];
                let g = h1 + (e1 + l1 * self.e + poly);
                let mut g = ldexp(g, self.exponent[c]);
                if !g.is_finite() {
                    // the splitting of a huge factor, or e times the sum before y's exponent is put back, can overflow
                    // where the gradient doesn't
                    let plain = |v: &[f64], w: &[f64]| v.iter().zip(w).map(|(v, w)| v * w).sum::<f64>();
                    let (pe, ph) = (exponent(self.e), exponent(self.scale[t]));
                    let first = plain(&s.diff, &self.a[c * n..(c + 1) * n]) * ldexp(self.e, -pe);
                    let second = plain(&s.dp, &self.b[c * m..(c + 1) * m]) / ldexp(self.scale[t], -ph);
                    g = ldexp(first, pe + self.exponent[c]) + ldexp(second, self.exponent[c] - ph);
                }
                if !g.is_finite() {
                    return Err(Error::Range);
                }
                out[c * d + t] = g;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The second measurement of the residual costs O(n^2 d): it asks once for each column of K and of P.
    #[test]
    fn the_second_residual_can_be_cancelled() {
        let polls = std::cell::Cell::new(0usize);
        let count = || {
            polls.set(polls.get() + 1);
            false
        };
        // -|x_i - x_j|, a = (1, 0, 0), b = 2, l = 3, y = 0: y - (K+L)a - Pb = (-3 - 2, 1 - 2, 2 - 2)
        let r = sharp_residual(Kernel::Linear, 1.0, &[0.0, 1.0, 2.0], 3, 1, &[1.0; 3], &[3.0; 3], &[0.0; 3], &[1.0, 0.0, 0.0], &[2.0], &count);
        assert_eq!((r, polls.get()), (Ok(5.0), 4));
        assert_eq!(sharp_residual(Kernel::Linear, 1.0, &[0.0], 1, 1, &[1.0], &[0.0], &[0.0], &[1.0], &[2.0], &|| true), Err(Error::Cancelled));
    }
}
