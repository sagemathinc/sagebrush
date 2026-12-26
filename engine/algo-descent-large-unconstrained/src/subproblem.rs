//! Trust-region and cubic subproblems. The method and the proofs of the bounds used are in SPEC.md.

use crate::vecs::*;
use crate::{Certificate, Error, SubKind, SubSolution};
use sagebrush_nd::chol::{potrf, potrf_work_len};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

const EPS: f64 = f64::EPSILON;

/// v -> B v for a symmetric B; `false` ends the solver with [`Error::NonFiniteInput`].
pub type Operator<'a> = dyn FnMut(&[f64], &mut [f64]) -> bool + 'a;

/// Options of the dense solvers.
#[derive(Clone, Copy, Default)]
pub struct SubOptions<'a> {
    /// Stop when the gap is at most this times |model value|; 0: go on to rounding level.
    pub gap_rtol: f64,
    /// A guess of mu (not used if 0).
    pub hint: f64,
    pub cancel: Option<&'a dyn Fn() -> bool>,
}

/// Options of the Lanczos solvers.
#[derive(Clone, Copy)]
pub struct LanczosOptions<'a> {
    /// Stop when |(B + mu I) p + g| <= tol |g|.
    pub tol: f64,
    /// Products with B in all.
    pub max_steps: usize,
    /// Afterwards look for the lowest eigenvalue of B from another vector, and solve again with its eigenvector if the
    /// answer isn't the least value in the whole space (the hard case, or g nearly orthogonal to that vector).
    pub restart: bool,
    /// Numbers of working memory allowed; by default there is no limit.
    pub max_doubles: usize,
    pub cancel: Option<&'a dyn Fn() -> bool>,
}

impl Default for LanczosOptions<'_> {
    fn default() -> Self {
        LanczosOptions { tol: 1e-10, max_steps: 300, restart: true, max_doubles: usize::MAX, cancel: None }
    }
}

pub(crate) fn cancelled(c: Option<&dyn Fn() -> bool>) -> bool {
    c.is_some_and(|f| f())
}

/// |p| <= D, or the weight sigma of |p|^3 / 3.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Radius {
    Ball(f64),
    Cubic(f64),
}

#[derive(Clone, Copy)]
pub(crate) enum Matrix<'a> {
    /// n x n, symmetric.
    Dense(&'a [f64]),
    /// Diagonal and off-diagonal.
    Tri(&'a [f64], &'a [f64]),
}

/// B + mu I = R'R for changing mu.
trait Shift {
    fn apply(&self, v: &[f64], out: &mut [f64]);
    /// Gershgorin bounds of the spectrum and the smallest diagonal entry.
    fn spectrum(&self) -> (f64, f64, f64);
    /// `Err(t)`: not positive definite, and -lambda_1 >= mu + t, t >= 0; t is NaN if `cancel` said so.
    fn factor(&mut self, mu: f64) -> Result<(), f64>;
    /// b := R^-T b
    fn solve_rt(&self, b: &mut [f64]);
    /// b := R^-1 b
    fn solve_r(&self, b: &mut [f64]);
}

struct DenseShift<'c> {
    n: usize,
    a: Vec<f64>,
    r: Vec<f64>,
    work: Vec<f64>,
    kern: Kernel,
    cancel: Option<&'c dyn Fn() -> bool>,
}

impl Shift for DenseShift<'_> {
    fn apply(&self, v: &[f64], out: &mut [f64]) {
        for (o, row) in out.iter_mut().zip(self.a.chunks_exact(self.n)) {
            *o = dot(row, v);
        }
    }
    fn spectrum(&self) -> (f64, f64, f64) {
        let (mut lo, mut hi, mut dmin) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY);
        for (i, row) in self.a.chunks_exact(self.n).enumerate() {
            let s: f64 = row.iter().map(|v| v.abs()).sum::<f64>() - row[i].abs();
            lo = lo.min(row[i] - s);
            hi = hi.max(row[i] + s);
            dmin = dmin.min(row[i]);
        }
        (lo, hi, dmin)
    }
    fn factor(&mut self, mu: f64) -> Result<(), f64> {
        let n = self.n;
        self.r.copy_from_slice(&self.a);
        for i in 0..n {
            self.r[i * n + i] += mu;
        }
        let k = match cholesky(self.kern, &mut self.r, n, &mut self.work, self.cancel) {
            Pivot::Fine => return Ok(()),
            Pivot::Bad(k) => k,
            Pivot::Refused => return Err(0.0),
            Pivot::Cancelled => return Err(f64::NAN),
        };
        // columns 0..k of R are final: v = (-R11^-1 w, 1), w = R11^-T a_k, has v'(B + mu I)v = a_kk + mu - |w|^2
        let mut w = self.a[k * n..k * n + k].to_vec();
        for i in 0..k {
            w[i] = (w[i] - dot(&self.r[i * n..i * n + i], &w[..i])) / self.r[i * n + i];
        }
        let d = dot(&w, &w) - (self.a[k * n + k] + mu);
        for i in (0..k).rev() {
            let t = w[i] / self.r[i * n + i];
            w[i] = t;
            for j in 0..i {
                w[j] -= t * self.r[i * n + j];
            }
        }
        let t = d.max(0.0) / (1.0 + dot(&w, &w));
        Err(if t.is_finite() { t } else { 0.0 })
    }
    fn solve_rt(&self, b: &mut [f64]) {
        let n = self.n;
        for i in 0..n {
            b[i] = (b[i] - dot(&self.r[i * n..i * n + i], &b[..i])) / self.r[i * n + i];
        }
    }
    fn solve_r(&self, b: &mut [f64]) {
        let n = self.n;
        for i in (0..n).rev() {
            let t = b[i] / self.r[i * n + i];
            b[i] = t;
            axpy(-t, &self.r[i * n..i * n + i], &mut b[..i]);
        }
    }
}

enum Pivot {
    Fine,
    /// The first column whose pivot isn't positive; those before it are final.
    Bad(usize),
    Refused,
    Cancelled,
}

/// Columns of a block of `cholesky`: one takes 2 * 128^2 n operations at most between two questions to `cancel`.
const BLOCK: usize = 128;

/// a := R with R'R = a, columns one after another, the upper triangle only. Up to 4 blocks it is one call of `potrf`; above that a
/// Stop must not wait for the end, so it goes block by block, column block J from the block rows I above it:
/// R_IJ = R_II^-T (a_IJ - sum over K < I of R_KI'R_KJ), then R_JJ from a_JJ less the sum over all K < J.
fn cholesky(kern: Kernel, a: &mut [f64], n: usize, work: &mut [f64], cancel: Option<&dyn Fn() -> bool>) -> Pivot {
    let whole = |r| match r {
        Ok(None) => Pivot::Fine,
        Ok(Some(k)) => Pivot::Bad(k),
        Err(_) => Pivot::Refused,
    };
    if n <= 4 * BLOCK {
        return whole(potrf(kern, a, n, n, work));
    }
    for jb in (0..n).step_by(BLOCK) {
        let je = (jb + BLOCK).min(n);
        for ib in (0..=jb).step_by(BLOCK) {
            if cancelled(cancel) {
                return Pivot::Cancelled;
            }
            let ie = (ib + BLOCK).min(n);
            let (scratch, turned) = work.split_at_mut(scratch_len());
            // (columns before J, J)
            let (left, right) = a.split_at_mut(jb * n);
            if ib > 0 {
                // R_KI' for all K < I, and a copy of R_KJ, which lies in the same columns as a_IJ
                let (t, rest) = turned.split_at_mut((ie - ib) * ib);
                let c = &mut rest[..ib * (je - jb)];
                for i in ib..ie {
                    let col = if ib == jb { &right[(i - jb) * n..][..ib] } else { &left[i * n..][..ib] };
                    for (k, v) in col.iter().enumerate() {
                        t[i - ib + k * (ie - ib)] = *v;
                    }
                }
                for (c, col) in c.chunks_exact_mut(ib).zip(right.chunks(n)) {
                    c.copy_from_slice(&col[..ib]);
                }
                let (Some(t), Some(c)) = (Mat::new(t, ie - ib, ib, ie - ib), Mat::new(c, ib, je - jb, ib)) else { return Pivot::Refused };
                if !kern.gemm_update(&t, &c, &mut right[ib..], n, scratch) {
                    return Pivot::Refused;
                }
            }
            if ib < jb {
                for col in right.chunks_mut(n).take(je - jb) {
                    for i in ib..ie {
                        let r = &left[i * n..][..i + 1];
                        col[i] = (col[i] - dot(&r[ib..i], &col[ib..i])) / r[i];
                    }
                }
            }
        }
        match whole(potrf(kern, &mut a[jb * n + jb..], je - jb, n, work)) {
            Pivot::Fine => (),
            Pivot::Bad(k) => return Pivot::Bad(jb + k),
            other => return other,
        }
    }
    Pivot::Fine
}

struct TriShift {
    d: Vec<f64>,
    e: Vec<f64>,
    r: Vec<f64>,
    s: Vec<f64>,
}

impl Shift for TriShift {
    fn apply(&self, v: &[f64], out: &mut [f64]) {
        let n = self.d.len();
        for i in 0..n {
            let mut t = self.d[i] * v[i];
            if i > 0 {
                t += self.e[i - 1] * v[i - 1];
            }
            if i + 1 < n {
                t += self.e[i] * v[i + 1];
            }
            out[i] = t;
        }
    }
    fn spectrum(&self) -> (f64, f64, f64) {
        let n = self.d.len();
        let (mut lo, mut hi, mut dmin) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY);
        for i in 0..n {
            let s = (if i > 0 { self.e[i - 1].abs() } else { 0.0 }) + (if i + 1 < n { self.e[i].abs() } else { 0.0 });
            lo = lo.min(self.d[i] - s);
            hi = hi.max(self.d[i] + s);
            dmin = dmin.min(self.d[i]);
        }
        (lo, hi, dmin)
    }
    fn factor(&mut self, mu: f64) -> Result<(), f64> {
        let n = self.d.len();
        let mut s2 = 0.0;
        for i in 0..n {
            let piv = self.d[i] + mu - s2;
            if !(piv > 0.0) {
                let (mut v, mut vv) = (1.0f64, 1.0f64);
                for j in (0..i).rev() {
                    v *= -self.s[j] / self.r[j];
                    vv += v * v;
                }
                let t = (-piv).max(0.0) / vv;
                return Err(if t.is_finite() { t } else { 0.0 });
            }
            self.r[i] = piv.sqrt();
            if i + 1 < n {
                self.s[i] = self.e[i] / self.r[i];
                s2 = self.s[i] * self.s[i];
            }
        }
        Ok(())
    }
    fn solve_rt(&self, b: &mut [f64]) {
        for i in 0..b.len() {
            if i > 0 {
                b[i] -= self.s[i - 1] * b[i - 1];
            }
            b[i] /= self.r[i];
        }
    }
    fn solve_r(&self, b: &mut [f64]) {
        for i in (0..b.len()).rev() {
            if i + 1 < b.len() {
                b[i] -= self.s[i] * b[i + 1];
            }
            b[i] /= self.r[i];
        }
    }
}

/// The best answers met so far, in scaled units.
struct Found {
    p: Vec<f64>,
    mu: f64,
    value: f64,
    residual: f64,
    hard: bool,
    /// Rounding of `value` where p was completed to the boundary: that of z'Bz times the square of the way.
    noise: f64,
}

fn finite(v: &[f64]) -> bool {
    inf_norm(v).is_finite()
}

/// The roots t of |p + t z| = r with the smaller |t|, |z| = 1.
fn to_sphere(p: &[f64], z: &[f64], pn: f64, r: f64) -> Option<f64> {
    let b = dot(p, z);
    let c = (pn - r) * (pn + r);
    let disc = b * b - c;
    if !(disc >= 0.0) {
        return None;
    }
    let q = b.abs() + disc.sqrt();
    if q == 0.0 {
        return Some(0.0);
    }
    // the product of the roots is c, the larger one is -sign(b) q
    let t = c / q;
    Some(if b >= 0.0 { -t } else { t })
}

/// Global minimiser of g'p + p'Bp/2 in the ball, or with the cubic term.
pub(crate) fn solve(m: Matrix, g: &[f64], rad: Radius, opt: &SubOptions) -> Result<SubSolution, Error> {
    let n = g.len();
    let bmax = match m {
        Matrix::Dense(a) => inf_norm(a),
        Matrix::Tri(d, e) => inf_norm(d).max(inf_norm(e)),
    };
    let gmax = inf_norm(g);
    if !bmax.is_finite() || !gmax.is_finite() {
        return Err(Error::NonFiniteInput);
    }
    let zero = |work| SubSolution {
        p: vec![0.0; n],
        mu: 0.0,
        value: 0.0,
        kind: SubKind::Interior,
        certificate: Some(Certificate { residual: gmax, complementarity: 0.0, psd_shift: 0.0, gap: 0.0 }),
        work,
    };
    if bmax == 0.0 && gmax == 0.0 {
        return Ok(zero(0));
    }
    // lengths in units of 2^el, model values in units of 2^es
    let lg = |v: f64| if v == 0.0 { -1_000_000 } else { exponent(v) };
    let (eb, eg) = (lg(bmax), lg(gmax));
    let (el, es, rad_s) = match rad {
        Radius::Ball(d) => {
            let el = exponent(d);
            (el, (eb + 2 * el).max(eg + el), Radius::Ball(scale2(d, -el)))
        }
        Radius::Cubic(s) => {
            let e = exponent(s);
            let el = (eb - e).max((eg - e).div_euclid(2));
            let es = (eb + 2 * el).max(eg + el);
            (el, es, Radius::Cubic(scale2(s, 3 * el - es)))
        }
    };
    let (kb, kg) = (2 * el - es, el - es);
    let mut gs: Vec<f64> = g.iter().map(|v| scale2(*v, kg)).collect();
    // so small against B that only B^-1 g (if B is definite) or an eigenvector matters
    let faint = inf_norm(&gs) < 1e-280;
    if faint {
        gs.fill(0.0);
    }
    let mut sh: Box<dyn Shift> = match m {
        Matrix::Dense(a) => {
            let wl = potrf_work_len(n).ok_or(Error::TooLarge)?;
            Box::new(DenseShift {
                n,
                a: a.iter().map(|v| scale2(*v, kb)).collect(),
                r: vec![0.0; a.len()],
                work: vec![0.0; wl],
                kern: Kernel::selected(),
                cancel: opt.cancel,
            })
        }
        Matrix::Tri(d, e) => {
            Box::new(TriShift {
                d: d.iter().map(|v| scale2(*v, kb)).collect(),
                e: e.iter().map(|v| scale2(*v, kb)).collect(),
                r: vec![0.0; n],
                s: vec![0.0; n],
            })
        }
    };
    let mut work = 0;
    let (lo, hi, dmin) = sh.spectrum();
    let bnorm = lo.abs().max(hi.abs());
    let gn = norm2(&gs);

    // The minimiser without a region, in units where g isn't small.
    let mut low = (-dmin).max(0.0);
    let ball = matches!(rad, Radius::Ball(_));
    // (model values are of size |g|^2: they would underflow below 1e-154)
    let dim = inf_norm(&gs) < 1e-140;
    if dmin > 0.0 && (ball && !(opt.hint > 0.0) || dim) || lo >= 0.0 && gmax == 0.0 {
        if gmax == 0.0 && lo >= 0.0 {
            return Ok(zero(0));
        }
        work += 1;
        match sh.factor(0.0) {
            Ok(()) => {
                if gmax == 0.0 {
                    return Ok(zero(work));
                }
                let gu: Vec<f64> = g.iter().map(|v| scale2(*v, -eg)).collect();
                let mut x: Vec<f64> = gu.iter().map(|v| -v).collect();
                sh.solve_rt(&mut x);
                sh.solve_r(&mut x);
                let xn = norm2(&x);
                let p: Vec<f64> = x.iter().map(|v| scale2(*v, eg + kb)).collect();
                let cubic_mu = if let Radius::Cubic(s) = rad { s * norm2(&p) } else { f64::NAN };
                // is the cubic term below rounding?
                // (|g| itself may overflow, |gu| can't)
                // what it adds at p is also a bound for the gap: without it p is the minimiser
                let pn = norm2(&p);
                let more = cubic_mu * pn * (pn / 3.0);
                let value = scale2(0.5 * dot(&gu, &x), 2 * eg + kb) + more;
                if scale2(cubic_mu * pn, -eg) <= 0.5 * EPS * norm2(&gu) && value <= 0.0 {
                    let mu = cubic_mu;
                    let mut r = vec![0.0; n];
                    sh.apply(&x, &mut r);
                    axpy(1.0, &gu, &mut r);
                    let res = scale2(norm2(&r), eg);
                    let cert = Certificate { residual: res, complementarity: 0.0, psd_shift: mu, gap: more };
                    return Ok(SubSolution { p, mu, value, kind: SubKind::Boundary, certificate: Some(cert), work });
                }
                // B = B_s 2^-kb, so p = x 2^(eg + kb)
                if let (Radius::Ball(d), true) = (rad, xn.is_finite()) {
                    if scale2(xn, (eg + kb - el).max(-1000)) <= scale2(d, -el) {
                        let mut r = vec![0.0; n];
                        sh.apply(&x, &mut r);
                        axpy(1.0, &gu, &mut r);
                        let value = scale2(0.5 * dot(&gu, &x), 2 * eg + kb);
                        let p: Vec<f64> = x.iter().map(|v| scale2(*v, eg + kb)).collect();
                        let res = scale2(norm2(&r), eg);
                        let cert = Certificate { residual: res, complementarity: 0.0, psd_shift: 0.0, gap: 0.0 };
                        return Ok(SubSolution { p, mu: 0.0, value, kind: SubKind::Interior, certificate: Some(cert), work });
                    }
                }
            }
            Err(t) if t.is_nan() => return Err(Error::Cancelled),
            Err(t) => low = low.max(t),
        }
    }

    // the bracket of mu
    let mut up;
    match rad_s {
        Radius::Ball(d) => {
            low = low.max(gn / d - hi);
            up = (gn / d - lo).max(0.0);
        }
        Radius::Cubic(s) => {
            // mu (mu + lambda) = s |g| at lambda = hi and lo
            let root = |l: f64| {
                let q = (l * l + 4.0 * s * gn).sqrt();
                if l >= 0.0 {
                    if gn == 0.0 { 0.0 } else { 2.0 * s * gn / (l + q) }
                } else {
                    0.5 * (q - l)
                }
            };
            low = low.max(root(hi));
            up = root(lo);
        }
    }
    let tiny = EPS * (bnorm + gn) * 1e-3;
    let mut bump = 4.0 * EPS * (bnorm + up) * (n as f64).sqrt();
    up = up.max(low) * (1.0 + 8.0 * EPS) + if low > 0.0 || dmin <= 0.0 { bump } else { 0.0 };
    let hint = match rad_s {
        _ if !(opt.hint > 0.0) => 0.0,
        _ => scale2(opt.hint, kb),
    };
    let mut mu = if hint > low && hint < up {
        hint
    } else if low > 0.0 && (!ball || low > -dmin) {
        low
    } else {
        (low + 1e-3 * (up - low)).max((low * up).sqrt()).min(up)
    };
    let radius_at = |mu: f64| match rad_s {
        Radius::Ball(d) => d,
        Radius::Cubic(s) => mu / s,
    };
    let bound_at = |rp2: f64, mu: f64| match rad_s {
        Radius::Ball(d) => -0.5 * rp2 - 0.5 * mu * d * d,
        Radius::Cubic(s) => -0.5 * rp2 - mu / s * (mu / s) * mu / 6.0,
    };
    let extra = |r: f64| match rad_s {
        Radius::Ball(_) => 0.0,
        Radius::Cubic(s) => s / 3.0 * r * r * r,
    };

    let mut rng = Rng(7);
    let mut z: Vec<f64> = Vec::new();
    let mut best: Option<Found> = None;
    // the least p(mu) inside the region whose residual with mu = 0 (cubic: sigma |p|) is rounding, and its value
    let mut inside: Option<(Vec<f64>, f64, f64)> = None;
    let mut lower = f64::NEG_INFINITY;
    let mut widths = [f64::INFINITY; 3];
    let mut stuck = 0;
    for it in 0..160 {
        if cancelled(opt.cancel) {
            return Err(Error::Cancelled);
        }
        work += 1;
        let mut newton = f64::NAN;
        match sh.factor(mu) {
            Err(t) if t.is_nan() => return Err(Error::Cancelled),
            Err(t) => {
                low = low.max(mu + t).max(mu);
                if low >= up * (1.0 - 2.0 * EPS) {
                    bump *= 2.0;
                    up = low + bump;
                }
            }
            Ok(()) => {
                let mut p: Vec<f64> = gs.iter().map(|v| -v).collect();
                sh.solve_rt(&mut p);
                sh.solve_r(&mut p);
                let pn = norm2(&p);
                let r = radius_at(mu);
                if !pn.is_finite() {
                    low = low.max(mu);
                    mu = 0.5 * (low + up);
                    continue;
                }
                let rp2 = -dot(&gs, &p);
                lower = lower.max(bound_at(rp2, mu));
                let mut w = p.clone();
                sh.solve_rt(&mut w);
                let wn2 = dot(&w, &w);
                if pn > 0.0 && wn2 > 0.0 {
                    newton = match rad_s {
                        Radius::Ball(d) => mu + pn * pn / wn2 * ((pn - d) / d),
                        Radius::Cubic(s) => mu + mu * (pn - mu / s) / (pn + mu / s * (mu * wn2 / (pn * pn))),
                    };
                }
                if pn < r && mu * pn <= (EPS * (gn + 8.0 * (n as f64).sqrt() * bnorm * pn)).min(1e-6 * gn) {
                    let value = -0.5 * rp2 - 0.5 * mu * pn * pn + extra(pn);
                    if inside.as_ref().is_none_or(|b| value < b.1) {
                        inside = Some((p.clone(), value, mu));
                    }
                }
                let full = opt.gap_rtol <= 0.0;
                let mut offer = |p: Vec<f64>, value: f64, residual: f64, t: Option<f64>| {
                    let better = match &best {
                        None => true,
                        Some(b) if full => residual < b.residual,
                        Some(b) => value < b.value,
                    };
                    if better {
                        let (hard, noise) = t.map_or((false, 0.0), |t| (t.abs() > 1e-6 * r, 8.0 * (n as f64).sqrt() * EPS * bnorm * t * t));
                        best = Some(Found { p, mu, value, residual, hard, noise });
                    }
                };
                // p scaled to the boundary has the residual (1 - t) g
                if pn > 0.0 && (pn >= r || (r - pn) <= 1e-3 * r) {
                    let t = if (pn - r).abs() <= EPS * r { 1.0 } else { r / pn };
                    let value = -t * rp2 + 0.5 * t * t * (rp2 - mu * pn * pn) + extra(t * pn);
                    offer(p.iter().map(|v| t * v).collect(), value, (1.0 - t).abs() * gn, None);
                }
                if pn < r || (full && it >= 5) {
                    let rounds = if z.is_empty() { 3 } else { 2 };
                    if z.is_empty() {
                        z = (0..n).map(|_| rng.sym()).collect();
                    }
                    let mut rz2 = f64::INFINITY;
                    for _ in 0..rounds {
                        let zn = norm2(&z);
                        z.iter_mut().for_each(|v| *v /= zn);
                        sh.solve_rt(&mut z);
                        sh.solve_r(&mut z);
                        if !finite(&z) {
                            break;
                        }
                    }
                    let zn = norm2(&z);
                    if zn.is_finite() && zn > 0.0 {
                        z.iter_mut().for_each(|v| *v /= zn);
                        let mut bz = vec![0.0; n];
                        sh.apply(&z, &mut bz);
                        axpy(mu, &z, &mut bz);
                        rz2 = dot(&z, &bz).max(0.0);
                        if let Some(t) = to_sphere(&p, &z, pn, r) {
                            let mut q = p.clone();
                            axpy(t, &z, &mut q);
                            let value = -0.5 * rp2 + 0.5 * t * t * rz2 - 0.5 * mu * r * r + extra(r);
                            offer(q, value, t.abs() * norm2(&bz), Some(t));
                        }
                    } else {
                        z.clear();
                    }
                    if ball && low == 0.0 && dmin > 0.0 && opt.hint > 0.0 && it == 0 {
                        // a guess on the inner side: the minimiser may lie inside
                        let again = solve(m, g, rad, &SubOptions { hint: 0.0, ..*opt })?;
                        return Ok(SubSolution { work: again.work + work, ..again });
                    }
                    if rz2.is_finite() {
                        // (rounding of the quotient: a few units of |B|)
                        low = low.max(mu - rz2 - 8.0 * EPS * (bnorm + mu)).min(mu);
                    }
                }
                if pn > r {
                    low = low.max(mu);
                } else {
                    up = up.min(mu);
                }
                if let Some(b) = &best {
                    let done = if full {
                        b.residual <= 3.0 * EPS * (gn + bnorm * radius_at(b.mu))
                    } else {
                        b.value - lower <= opt.gap_rtol * b.value.abs()
                    };
                    if done {
                        break;
                    }
                }
            }
        }
        let width = up - low;
        if width <= 2.0 * EPS * up + tiny * EPS {
            stuck += 1;
            if stuck > 1 && best.is_some() {
                break;
            }
        }
        let slow = it >= 6 && width > 0.5 * widths[it % 3];
        widths[it % 3] = width;
        mu = if newton > low && newton < up && !slow {
            newton
        } else if newton <= low && !slow {
            // the hard case is likely: just above the lower bound
            low + (1e-4 * width).max(2.0 * EPS * (bnorm + low)).min(0.5 * width)
        } else if low == 0.0 && up > 0.0 && it < 60 {
            (1e-3 * up).max(f64::MIN_POSITIVE)
        } else {
            low + 0.5 * width
        };
    }
    let Some(mut b) = best else {
        // (the rounding-level iteration also tries points that the rough one passes over)
        return if opt.gap_rtol > 0.0 { solve(m, g, rad, &SubOptions { gap_rtol: 0.0, ..*opt }) } else { Err(Error::NotConverged) };
    };
    // for a singular B with g in its range the completed point's value drowns in the rounding of |B| D^2, this one's doesn't
    let mut within = false;
    if let Some((p, value, mu)) = inside.filter(|c| c.1 <= b.value + b.noise) {
        within = true;
        b = Found { p, mu, value, hard: false, ..b };
    }
    if b.value > 0.0 {
        // entries far below the rounding level of |B|: p = 0 is better than what was found
        b = Found { p: vec![0.0; n], value: 0.0, hard: false, ..b };
    }
    let mut p = b.p;
    let mut mu = b.mu;
    let pn = norm2(&p);
    let kind = if b.hard {
        SubKind::HardCase
    } else if within && ball {
        SubKind::Interior
    } else {
        SubKind::Boundary
    };
    let mut comp = 0.0;
    match rad_s {
        Radius::Ball(_) if within => mu = 0.0,
        Radius::Ball(d) => {
            if pn > d {
                p.iter_mut().for_each(|v| *v *= d / pn);
            }
            comp = mu * (d - norm2(&p));
        }
        Radius::Cubic(s) => mu = s * pn,
    }
    let mut res = vec![0.0; n];
    sh.apply(&p, &mut res);
    axpy(mu, &p, &mut res);
    axpy(1.0, &gs, &mut res);
    let rn = norm2(&res);
    let mut gap = (b.value - lower).max(0.0);
    if rn > 1e-6 * gn {
        // not solved, and the values may have underflowed
        gap = gap.max(f64::MIN_POSITIVE);
    }
    let mut cert = Certificate {
        residual: scale2(rn, -kg),
        complementarity: scale2(comp, es - el),
        psd_shift: scale2(b.mu, -kb),
        gap: scale2(gap, es),
    };
    p.iter_mut().for_each(|v| *v = scale2(*v, el));
    if faint {
        // solved with g = 0: that moves the value at p by at most |g| |p| and the least value by |g| R, R a bound of the
        // minimiser's length (for the cubic term the root of s R^2 = L R + |g|, L = max(0, -lo))
        let (gn, low) = (norm2(g), scale2((-lo).max(0.0), -kb));
        let r = match rad {
            Radius::Ball(d) => d,
            Radius::Cubic(s) => 0.5 * (low / s) + (0.25 * (low / s) * (low / s) + gn / s).sqrt(),
        };
        cert.residual = cert.residual.max(gn);
        cert.gap += gn * (r + norm2(&p));
    }
    if !finite(&p) || !scale2(mu, -kb).is_finite() {
        return Err(Error::OutOfRange);
    }
    Ok(SubSolution {
        p,
        mu: scale2(mu, -kb),
        value: scale2(b.value, es),
        kind,
        certificate: Some(cert),
        work,
    })
}

fn check_dense(b: &[f64], g: &[f64]) -> Result<Vec<f64>, Error> {
    let n = g.len();
    if n == 0 || n.checked_mul(n) != Some(b.len()) {
        return Err(Error::Dimension);
    }
    if !finite(b) || !finite(g) {
        return Err(Error::NonFiniteInput);
    }
    symmetric(b, n)
}

/// (B + B')/2, or an error if they differ by more than 1e-8 of the largest entry.
pub(crate) fn symmetric(b: &[f64], n: usize) -> Result<Vec<f64>, Error> {
    let tol = 1e-8 * inf_norm(b);
    let mut a = b.to_vec();
    for i in 0..n {
        for j in 0..i {
            let (u, v) = (b[i * n + j], b[j * n + i]);
            if (u * 0.5 - v * 0.5).abs() > 0.5 * tol {
                return Err(Error::BadHessian("not symmetric"));
            }
            let m = 0.5 * u + 0.5 * v;
            a[i * n + j] = m;
            a[j * n + i] = m;
        }
    }
    Ok(a)
}

fn positive(v: f64, name: &'static str) -> Result<(), Error> {
    if v > 0.0 && v.is_finite() { Ok(()) } else { Err(Error::BadOption(name)) }
}

fn check_sub(o: &SubOptions) -> Result<(), Error> {
    if !(o.gap_rtol >= 0.0 && o.gap_rtol < 1.0) {
        return Err(Error::BadOption("gap_rtol"));
    }
    if !(o.hint >= 0.0 && o.hint.is_finite()) {
        return Err(Error::BadOption("hint"));
    }
    Ok(())
}

/// The global minimiser of g'p + p'Bp/2 over |p| <= radius, B dense and symmetric (row by row).
pub fn trs_exact(b: &[f64], g: &[f64], radius: f64, opt: &SubOptions) -> Result<SubSolution, Error> {
    let a = check_dense(b, g)?;
    positive(radius, "radius")?;
    check_sub(opt)?;
    solve(Matrix::Dense(&a), g, Radius::Ball(radius), opt)
}

/// The global minimiser of g'p + p'Bp/2 + sigma |p|^3 / 3, B dense and symmetric.
pub fn cubic_exact(b: &[f64], g: &[f64], sigma: f64, opt: &SubOptions) -> Result<SubSolution, Error> {
    let a = check_dense(b, g)?;
    positive(sigma, "sigma")?;
    check_sub(opt)?;
    solve(Matrix::Dense(&a), g, Radius::Cubic(sigma), opt)
}

/// The dogleg step; `None` if B isn't positive definite, or if B^-1 g overflows with B and g scaled to entries of size 1.
pub fn trs_dogleg(b: &[f64], g: &[f64], radius: f64) -> Result<Option<SubSolution>, Error> {
    trs_dogleg_until(b, g, radius, None)
}

/// The same, with [`Error::Cancelled`] when `cancel` says so.
pub fn trs_dogleg_until(b: &[f64], g: &[f64], radius: f64, cancel: Option<&dyn Fn() -> bool>) -> Result<Option<SubSolution>, Error> {
    let a = check_dense(b, g)?;
    positive(radius, "radius")?;
    let n = g.len();
    let (bm, gm) = (inf_norm(&a), inf_norm(g));
    if bm == 0.0 {
        return Ok(None);
    }
    // B / 2^eb, g / 2^eg, lengths in units of 2^(eg - eb)
    let (eb, eg) = (exponent(bm), exponent(gm));
    let mut sh = DenseShift {
        n,
        a: a.iter().map(|v| scale2(*v, -eb)).collect(),
        r: vec![0.0; n * n],
        work: vec![0.0; potrf_work_len(n).ok_or(Error::TooLarge)?],
        kern: Kernel::selected(),
        cancel,
    };
    match sh.factor(0.0) {
        Ok(()) => (),
        Err(t) if t.is_nan() => return Err(Error::Cancelled),
        Err(_) => return Ok(None),
    }
    let gs: Vec<f64> = g.iter().map(|v| scale2(*v, -eg)).collect();
    let d = scale2(radius, eb - eg);
    let mut p: Vec<f64> = gs.iter().map(|v| -v).collect();
    sh.solve_rt(&mut p);
    sh.solve_r(&mut p);
    let mut kind = SubKind::Interior;
    // p in units of 2^ed of those
    let mut ed = 0;
    let pn = norm2(&p);
    if !pn.is_finite() {
        return Ok(None);
    }
    if pn > d {
        kind = SubKind::Boundary;
        let mut bg = vec![0.0; n];
        sh.apply(&gs, &mut bg);
        let gg = dot(&gs, &gs);
        let t = gg / dot(&gs, &bg);
        let un = t * gg.sqrt();
        if un >= d || !un.is_finite() {
            // along -g to the boundary, in units of the radius
            let el = exponent(radius);
            let d = scale2(radius, -el);
            let s = -d / gg.sqrt();
            p = gs.iter().map(|v| s * v).collect();
            let pn = norm2(&p);
            if pn > d {
                p.iter_mut().for_each(|v| *v *= d / pn);
            }
            sh.apply(&p, &mut bg);
            return dogleg_answer(&p, el, dot(&gs, &p), scale2(0.5 * dot(&p, &bg), eb + el - eg), eg + el, kind);
        } else {
            ed = exponent(d);
            let (d, un) = (scale2(d, -ed), scale2(un, -ed));
            let u: Vec<f64> = gs.iter().map(|v| scale2(-t * v, -ed)).collect();
            p.iter_mut().for_each(|v| *v = scale2(*v, -ed));
            let mut z: Vec<f64> = p.iter().zip(&u).map(|(a, b)| a - b).collect();
            let zn = norm2(&z);
            z.iter_mut().for_each(|v| *v /= zn);
            // the forward root of |u + s z| = d (u inside)
            let (b1, c) = (dot(&u, &z), (un - d) * (un + d));
            let q = (b1 * b1 - c).max(0.0).sqrt();
            let s = if b1 > 0.0 { -c / (b1 + q) } else { q - b1 };
            p = u;
            axpy(s, &z, &mut p);
            let pn = norm2(&p);
            if pn > d {
                p.iter_mut().for_each(|v| *v *= d / pn);
            }
        }
    }
    let mut bp = vec![0.0; n];
    sh.apply(&p, &mut bp);
    let ep = eg - eb + ed;
    dogleg_answer(&p, ep, dot(&gs, &p), scale2(0.5 * dot(&p, &bp), ed), eg + ep, kind)
}

/// p 2^ep with the value (gp + pbp) 2^ev: the terms are added before they are scaled back, each alone may overflow.
fn dogleg_answer(p: &[f64], ep: i32, gp: f64, pbp: f64, ev: i32, kind: SubKind) -> Result<Option<SubSolution>, Error> {
    let p: Vec<f64> = p.iter().map(|v| scale2(*v, ep)).collect();
    if !finite(&p) {
        return Err(Error::OutOfRange);
    }
    Ok(Some(SubSolution { p, mu: 0.0, value: scale2(gp + pbp, ev), kind, certificate: None, work: 1 }))
}

/// Steihaug's truncated conjugate gradients: stop when |B p + g| <= tol |g|, at the boundary, or after `max_steps`.
/// A step shorter than about 1e-450 of the radius loses digits.
pub fn trs_steihaug(
    bv: &mut Operator,
    g: &[f64],
    radius: f64,
    tol: f64,
    max_steps: usize,
    cancel: Option<&dyn Fn() -> bool>,
) -> Result<SubSolution, Error> {
    let n = g.len();
    if n == 0 {
        return Err(Error::Dimension);
    }
    if !finite(g) {
        return Err(Error::NonFiniteInput);
    }
    positive(radius, "radius")?;
    if !(tol >= 0.0) {
        return Err(Error::BadOption("tol"));
    }
    let gm = inf_norm(g);
    let mut out =
        SubSolution { p: vec![0.0; n], mu: 0.0, value: 0.0, kind: SubKind::Interior, certificate: None, work: 0 };
    if gm == 0.0 {
        return Ok(out);
    }
    let eg = exponent(gm);
    let mut r: Vec<f64> = g.iter().map(|v| scale2(*v, -eg)).collect();
    // lengths in units of 2^el, gradients in units of 2^eg; a step a d is a 2^k d in units of length
    // (the radius is about 2^500 units: its square is a double, and steps far shorter than it don't underflow)
    let el = exponent(radius) - 500;
    let (k, dlt) = (eg - el, scale2(radius, -el));
    let mut d: Vec<f64> = r.iter().map(|v| -v).collect();
    let mut p = vec![0.0; n];
    let mut hd = vec![0.0; n];
    let mut rr = dot(&r, &r);
    let stop = tol * rr.sqrt();
    let mut value = 0.0;
    out.kind = SubKind::Limit;
    for _ in 0..max_steps {
        if cancelled(cancel) {
            return Err(Error::Cancelled);
        }
        out.work += 1;
        if !bv(&d, &mut hd) || !finite(&hd) {
            return Err(Error::NonFiniteInput);
        }
        let (mut eh, mut c) = (0, dot(&d, &hd));
        if !c.is_finite() || c.abs() < 1e-280 {
            // B d in units of 2^eh
            eh = exponent(inf_norm(&hd));
            hd.iter_mut().for_each(|v| *v = scale2(*v, -eh));
            c = dot(&d, &hd);
        }
        let dd = norm2(&d);
        let a = rr / c;
        let al = scale2(a, k - eh);
        let next: Option<Vec<f64>> = (c > 0.0 && a.is_finite() && al.is_finite()).then(|| {
            let mut q = p.clone();
            axpy(al, &d, &mut q);
            q
        });
        let inside = next.as_ref().is_some_and(|q| norm2(q) < dlt);
        if !inside {
            // the forward root of |p + t d| = D
            let u: Vec<f64> = d.iter().map(|v| v / dd).collect();
            let (b1, pn) = (dot(&p, &u), norm2(&p));
            let q = (b1 * b1 + (dlt - pn).max(0.0) * (dlt + pn)).sqrt();
            let t = if b1 > 0.0 { (dlt - pn).max(0.0) * (dlt + pn) / (b1 + q) } else { q - b1 };
            let s = t / dd;
            let (es, ec) = (exponent(s), exponent(c));
            value += s * (scale2(0.5 * scale2(s, -es) * scale2(c, -ec), es + ec + eh - k) - rr);
            axpy(t, &u, &mut p);
            let pn = norm2(&p);
            if pn > dlt {
                p.iter_mut().for_each(|v| *v *= dlt / pn);
            }
            out.kind = if c > 0.0 { SubKind::Boundary } else { SubKind::NegativeCurvature };
            break;
        }
        if let Some(q) = next {
            p = q;
        }
        value -= 0.5 * al * rr;
        axpy(a, &hd, &mut r);
        let r1 = dot(&r, &r);
        if r1.sqrt() <= stop || r1 == 0.0 {
            out.kind = SubKind::Interior;
            break;
        }
        let beta = r1 / rr;
        rr = r1;
        for (di, ri) in d.iter_mut().zip(&r) {
            *di = beta * *di - ri;
        }
    }
    out.p = p.iter().map(|v| scale2(*v, el)).collect();
    out.value = scale2(value, eg + el);
    Ok(out)
}

/// The minimiser over the Krylov space of the generalised Lanczos method, |p| <= radius.
pub fn trs_lanczos(bv: &mut Operator, g: &[f64], radius: f64, opt: &LanczosOptions) -> Result<SubSolution, Error> {
    positive(radius, "radius")?;
    lanczos(bv, g, Radius::Ball(radius), opt)
}

/// The same with the term sigma |p|^3 / 3 instead of the ball.
pub fn cubic_lanczos(bv: &mut Operator, g: &[f64], sigma: f64, opt: &LanczosOptions) -> Result<SubSolution, Error> {
    positive(sigma, "sigma")?;
    lanczos(bv, g, Radius::Cubic(sigma), opt)
}

/// Orthogonalise w against the rows of q, twice. `cancel` is asked after about every 2^23 numbers.
pub(crate) fn orthogonalise(q: &[Vec<f64>], w: &mut [f64], cancel: Option<&dyn Fn() -> bool>) -> Result<(), Error> {
    let every = (1 << 23) / w.len().max(1) + 1;
    for _ in 0..2 {
        for (k, v) in q.iter().enumerate() {
            if k % every == every - 1 && cancelled(cancel) {
                return Err(Error::Cancelled);
            }
            let c = dot(v, w);
            axpy(-c, v, w);
        }
    }
    Ok(())
}

/// A unit vector orthogonal to the rows of q, if one is found.
pub(crate) fn fresh(q: &[Vec<f64>], n: usize, rng: &mut Rng, cancel: Option<&dyn Fn() -> bool>) -> Result<Option<Vec<f64>>, Error> {
    for _ in 0..3 {
        let mut w: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
        let w0 = norm2(&w);
        orthogonalise(q, &mut w, cancel)?;
        let w1 = norm2(&w);
        if w1 > 1e-10 * w0 {
            w.iter_mut().for_each(|v| *v /= w1);
            orthogonalise(q, &mut w, cancel)?;
            let w2 = norm2(&w);
            w.iter_mut().for_each(|v| *v /= w2);
            return Ok(Some(w));
        }
    }
    Ok(None)
}

/// How a Krylov iteration ended.
#[derive(Clone, Copy, PartialEq)]
enum End {
    /// Steps used up.
    Limit,
    Converged,
    /// The basis spans the whole space.
    Whole,
}

fn lanczos(bv: &mut Operator, g: &[f64], rad: Radius, opt: &LanczosOptions) -> Result<SubSolution, Error> {
    let n = g.len();
    if n == 0 {
        return Err(Error::Dimension);
    }
    if !finite(g) {
        return Err(Error::NonFiniteInput);
    }
    if !norm2(g).is_finite() {
        // |g| overflows though g doesn't: the same problem divided by 2^40 (|g| <= sqrt(n) times the largest entry)
        const K: i32 = 40;
        let small: Vec<f64> = g.iter().map(|v| scale2(*v, -K)).collect();
        let rad = if let Radius::Cubic(s) = rad { Radius::Cubic(scale2(s, -K).max(f64::MIN_POSITIVE)) } else { rad };
        let mut op = |v: &[f64], o: &mut [f64]| {
            let ok = bv(v, o);
            o.iter_mut().for_each(|t| *t = scale2(*t, -K));
            ok
        };
        let s = lanczos(&mut op, &small, rad, opt)?;
        return Ok(SubSolution { mu: scale2(s.mu, K), value: scale2(s.value, K), ..s });
    }
    if !(opt.tol >= 0.0) {
        return Err(Error::BadOption("tol"));
    }
    if opt.max_steps == 0 {
        return Err(Error::BadOption("max_steps"));
    }
    // vectors that may be kept at one time
    let kept = n.min(opt.max_doubles / n);
    if kept == 0 || !fits(n) {
        return Err(Error::TooLarge);
    }
    let (mut sol, end) = krylov(bv, g, rad, opt, kept.min(opt.max_steps), None)?;
    if !opt.restart || end != End::Converged {
        return Ok(sol);
    }
    // The answer is right in the Krylov space of g. It is right everywhere if B + mu I has no negative eigenvalue, which
    // that space can't tell: look for the lowest one from another vector.
    let left = opt.max_steps - sol.work;
    let mu = sol.mu;
    // (lambda, residual, size of B): clearly above -mu, or as accurate as doubles allow
    let settled = |l: f64, r: f64, size: f64| r <= 1e-12 * size || r <= 1e-9 * size && r <= 1e-3 * (l + mu);
    let low = if left == 0 { None } else { lowest(bv, n, kept.min(left), opt.cancel, &settled)? };
    let Some(low) = low else {
        sol.kind = SubKind::Limit;
        return Ok(sol);
    };
    sol.work += low.steps;
    if !settled(low.lambda, low.residual, low.size) {
        sol.kind = SubKind::Limit;
        return Ok(sol);
    }
    if low.lambda >= -mu - 1e-14 * low.size {
        return Ok(sol);
    }
    // once more with that eigenvector split off: the shift is now at least -lambda
    let left = opt.max_steps - sol.work;
    if left == 0 {
        sol.kind = SubKind::Limit;
        return Ok(sol);
    }
    let (mut better, _) = krylov(bv, g, rad, opt, kept.min(left), Some((low.lambda, low.vector)))?;
    better.work += sol.work;
    if better.value > sol.value {
        // (only with too few steps or a coarse tol)
        better = SubSolution { work: better.work, kind: SubKind::Limit, ..sol };
    }
    Ok(better)
}

/// Lanczos from g. With an eigenpair of B split off, from the rest of g, orthogonal to that vector; the matrix of the model
/// is then that eigenvalue beside the tridiagonal one.
fn krylov(
    bv: &mut Operator,
    g: &[f64],
    rad: Radius,
    opt: &LanczosOptions,
    kmax: usize,
    pair: Option<(f64, Vec<f64>)>,
) -> Result<(SubSolution, End), Error> {
    let n = g.len();
    let gn = norm2(g);
    let e0 = exponent(gn);
    let mut first: Vec<f64> = g.iter().map(|v| scale2(*v, -e0)).collect();
    let (mut q, mut d, mut e): (Vec<Vec<f64>>, Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new(), Vec::new());
    // g in the basis: along the eigenvector, then along the first Lanczos vector
    let mut gt: Vec<f64> = Vec::new();
    let mut scale = 0.0f64;
    if let Some((lambda, u)) = pair {
        gt.push(scale2(dot(&u, &first), e0));
        d.push(lambda);
        scale = lambda.abs();
        q.push(u);
        orthogonalise(&q, &mut first, opt.cancel)?;
    }
    let split = q.len();
    let rest = norm2(&first);
    // (what is left of g may be its rounding; then the eigenvector alone is the space)
    // (a basis of the zero vector spans nothing, also for n = 1)
    let empty = split == 0 && rest == 0.0;
    let alone = split == 1 && (rest <= 1e-15 * scale2(gn, -e0) || n == 1 || gn == 0.0);
    if !alone {
        if rest > 0.0 {
            first.iter_mut().for_each(|v| *v /= rest);
        }
        orthogonalise(&q, &mut first, opt.cancel)?;
        gt.push(scale2(rest, e0));
        if split == 1 {
            e.push(0.0);
        }
        q.push(first);
    }
    let mut w = vec![0.0; n];
    let mut hint = 0.0;
    loop {
        let k = q.len();
        let mut beta = 0.0;
        if cancelled(opt.cancel) {
            return Err(Error::Cancelled);
        }
        if !alone {
            if !bv(&q[k - 1], &mut w) || !finite(&w) {
                return Err(Error::NonFiniteInput);
            }
            let dk = dot(&q[k - 1], &w);
            d.push(dk);
            orthogonalise(&q, &mut w, opt.cancel)?;
            beta = norm2(&w);
            scale = scale.max(dk.abs()).max(beta);
        }
        gt.resize(k, 0.0);
        let sub = SubOptions { gap_rtol: 0.0, hint, cancel: opt.cancel };
        let mut sol = solve(Matrix::Tri(&d, &e), &gt, rad, &sub)?;
        hint = sol.mu;
        let resid = if k == n { 0.0 } else { beta * sol.p[k - 1].abs() };
        let done = beta <= 1e-12 * scale || resid <= opt.tol * gn;
        if !done && k - split < kmax && k < n {
            e.push(beta);
            q.push(w.iter().map(|v| v / beta).collect());
            continue;
        }
        let y = std::mem::replace(&mut sol.p, vec![0.0; n]);
        let ey = exponent(inf_norm(&y));
        for (c, v) in y.iter().zip(&q) {
            axpy(scale2(*c, -ey), v, &mut sol.p);
        }
        if let Radius::Ball(r) = rad {
            let (pn, r) = (norm2(&sol.p), scale2(r, -ey));
            if pn > r {
                sol.p.iter_mut().for_each(|v| *v *= r / pn);
            }
        }
        sol.p.iter_mut().for_each(|v| *v = scale2(*v, ey));
        if !finite(&sol.p) {
            return Err(Error::OutOfRange);
        }
        let end = if k == n && !empty { End::Whole } else if done { End::Converged } else { End::Limit };
        if end == End::Limit {
            sol.kind = SubKind::Limit;
        }
        // evidence about the Krylov space only
        sol.certificate = None;
        sol.work = d.len() - split;
        return Ok((sol, end));
    }
}

/// The lowest Ritz pair of a symmetric operator.
pub(crate) struct Low {
    pub lambda: f64,
    pub residual: f64,
    /// The largest |B q| met over the unit Lanczos vectors q.
    pub size: f64,
    pub steps: usize,
    pub vector: Vec<f64>,
}

/// Lanczos with full reorthogonalisation from a fixed pseudo-random vector until `settled(lambda, residual, size)`, which is asked
/// at every fifth step, or for `max_steps` products. `None`: no start vector was found.
pub(crate) fn lowest(
    bv: &mut Operator,
    n: usize,
    max_steps: usize,
    cancel: Option<&dyn Fn() -> bool>,
    settled: &dyn Fn(f64, f64, f64) -> bool,
) -> Result<Option<Low>, Error> {
    let mut rng = Rng(1);
    let mut q: Vec<Vec<f64>> = Vec::new();
    let Some(v) = fresh(&q, n, &mut rng, cancel)? else { return Ok(None) };
    q.push(v);
    let (mut d, mut e): (Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new());
    let mut w = vec![0.0; n];
    let mut size = 0.0f64;
    loop {
        let k = q.len();
        if cancelled(cancel) {
            return Err(Error::Cancelled);
        }
        if !bv(&q[k - 1], &mut w) || !finite(&w) {
            return Err(Error::NonFiniteInput);
        }
        let a = dot(&q[k - 1], &w);
        size = size.max(norm2(&w));
        if !a.is_finite() || !size.is_finite() {
            // (a finite product whose norm overflows)
            return Err(Error::NonFiniteInput);
        }
        d.push(a);
        orthogonalise(&q, &mut w, cancel)?;
        let mut beta = norm2(&w);
        let exhausted = beta <= 1e-14 * size;
        if exhausted {
            beta = 0.0;
        }
        let last = k == n || k >= max_steps;
        if last || (k % 5 == 0 && !exhausted) {
            let (lambda, y) = ritz_vector(&d, &e);
            let residual = if k == n { 0.0 } else { beta * y.last().map_or(0.0, |v| v.abs()) };
            if last || settled(lambda, residual, size) {
                let mut v = vec![0.0; n];
                for (c, qi) in y.iter().zip(&q) {
                    axpy(*c, qi, &mut v);
                }
                // (products near the smallest double leave the q less than orthogonal)
                let len = norm2(&v);
                v.iter_mut().for_each(|t| *t /= len);
                return Ok(Some(Low { lambda, residual, size, steps: k, vector: v }));
            }
        }
        let next = if exhausted {
            match fresh(&q, n, &mut rng, cancel)? {
                Some(v) => v,
                None => return Ok(None),
            }
        } else {
            w.iter().map(|v| v / beta).collect()
        };
        e.push(beta);
        q.push(next);
    }
}

/// Smallest eigenvalue (bisection with Sturm counts) and its eigenvector (inverse iteration).
pub(crate) fn ritz_vector(d: &[f64], e: &[f64]) -> (f64, Vec<f64>) {
    let n = d.len();
    if n == 1 {
        return (d[0], vec![1.0]);
    }
    // in units of 2^unit, so that neither the shift nor its inverse leaves the range of doubles
    let big = inf_norm(d).max(inf_norm(e));
    if big == 0.0 {
        let mut v = vec![0.0; n];
        v[0] = 1.0;
        return (0.0, v);
    }
    let unit = exponent(big);
    let small = |v: &[f64]| v.iter().map(|t| scale2(*t, -unit)).collect::<Vec<f64>>();
    let mut sh = TriShift { d: small(d), e: small(e), r: vec![0.0; n], s: vec![0.0; n] };
    let (lo, hi, dmin) = sh.spectrum();
    let size = lo.abs().max(hi.abs());
    // T - l I is positive definite exactly for l < lambda_1
    let (mut a, mut b) = (lo - EPS * size, dmin);
    for _ in 0..200 {
        let m = 0.5 * (a + b);
        if b - a <= 2.0 * EPS * size || m <= a || m >= b {
            break;
        }
        if sh.factor(-m).is_ok() { a = m } else { b = m }
    }
    let mut shift = 4.0 * EPS * size;
    while sh.factor(shift - a).is_err() {
        shift *= 2.0;
    }
    let mut rng = Rng(5);
    let mut v: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
    for _ in 0..4 {
        sh.solve_rt(&mut v);
        sh.solve_r(&mut v);
        let s = norm2(&v);
        v.iter_mut().for_each(|x| *x /= s);
    }
    (scale2(0.5 * (a + b), unit), v)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// G G' + n I, or with the diagonal entry of column `bad` lowered so far that its pivot is negative.
    fn matrix(n: usize, bad: Option<usize>) -> Vec<f64> {
        let mut rng = Rng(9);
        let g: Vec<f64> = (0..n * 5).map(|_| rng.sym()).collect();
        let mut a = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                a[i * n + j] = dot(&g[i * 5..][..5], &g[j * 5..][..5]);
            }
            a[i * n + i] += n as f64;
        }
        if let Some(k) = bad {
            a[k * n + k] = -1.0;
        }
        a
    }

    #[test]
    fn blocks_give_the_factor_of_one_call() {
        let kern = Kernel::selected();
        for n in [513, 640, 700] {
            let mut work = vec![0.0; potrf_work_len(n).unwrap()];
            for bad in [None, Some(0), Some(127), Some(128), Some(300), Some(n - 1)] {
                let a = matrix(n, bad);
                let (mut r, mut want) = (a.clone(), a.clone());
                let k = potrf(kern, &mut want, n, n, &mut work).ok().unwrap();
                assert_eq!(k, bad);
                match (cholesky(kern, &mut r, n, &mut work, None), bad) {
                    (Pivot::Fine, None) => (),
                    (Pivot::Bad(j), Some(k)) => assert_eq!(j, k),
                    _ => panic!("{n} {bad:?}"),
                }
                for j in 0..bad.unwrap_or(n) {
                    for i in 0..=j {
                        assert!((r[j * n + i] - want[j * n + i]).abs() < 1e-12 * n as f64, "{n} {bad:?} {i} {j}");
                    }
                }
            }
        }
    }

    /// Stop inside a factorisation, asked at the k-th question only: never taken for an answer.
    #[test]
    fn stop_inside() {
        let n = 600;
        let a = matrix(n, None);
        let g = vec![1.0; n];
        for k in 0..14 {
            let asked = std::cell::Cell::new(0);
            let cancel = || {
                asked.set(asked.get() + 1);
                asked.get() == k + 1
            };
            assert_eq!(trs_dogleg_until(&a, &g, 1.0, Some(&cancel)), Err(Error::Cancelled), "{k}");
            asked.set(0);
            let o = SubOptions { gap_rtol: 0.01, hint: 0.0, cancel: Some(&cancel) };
            assert_eq!(trs_exact(&a, &g, 1e-3, &o), Err(Error::Cancelled), "{k}");
        }
        // the reorthogonalisation: 2^23 numbers are eight vectors of 2^20
        let q = vec![vec![0.0; 1 << 20]; 9];
        assert_eq!(orthogonalise(&q, &mut vec![0.0; 1 << 20], Some(&|| true)), Err(Error::Cancelled));
        assert_eq!(orthogonalise(&q[..8], &mut vec![0.0; 1 << 20], Some(&|| true)), Ok(()));
    }
}
