//! The infeasible predictor-corrector iteration.

use crate::dense::{backward, chol_ok, dot, forward, lanczos_min, norm, poll, symmetrize, zeros, zeros_square, Cancel, Gemm, Sum2};
use crate::depend::independence;
use crate::problem::{add_sparse, fro, inner, scale, sparse_inner, zero_mat, Block, BlockMat, Item, Problem, Scaled};
use crate::schur::Schur;
use crate::Error;

/// The largest order of a dense block: positions in it are kept in 32 bits (schur.rs).
pub const MAX_BLOCK: usize = 65_536;

/// Settings of [`solve`].
#[derive(Debug, Clone)]
pub struct Options {
    /// the tolerance of OPTIMAL and of the certificates, 1e-12..=1e-2 (default 1e-8)
    pub tolerance: f64,
    /// the largest number of iterations (default: no limit; the iteration ends by itself when it stops improving)
    pub max_iterations: usize,
    /// refuse a problem whose estimated memory is above this many bytes (default: no limit)
    pub memory_cap: u64,
}

impl Default for Options {
    fn default() -> Self {
        Options { tolerance: 1e-8, max_iterations: usize::MAX, memory_cap: u64::MAX }
    }
}

/// How the iteration ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// all tolerances hold, and both objectives were compared with bounds for the optimal value of the given problem
    /// (SPEC.md, sections 3 and 5)
    Optimal,
    /// the residuals and the gap are small, but the bounds for the optimal value are missing or too wide: the values
    /// are those of a problem near the given one, and may be wrong for the given one
    IllPosed,
    /// `certificate` holds y with b'y = 1 and -sum y_i A_i psd up to its shortfall. Only with `proved: true` does it
    /// mean that no feasible X exists; otherwise a problem whose feasible X are all very large can end like this,
    /// also one with strictly feasible points on both sides
    PrimalInfeasible,
    /// `certificate` holds X psd with <C, X> = -1 and <A_i, X> = 0 up to its shortfall
    DualInfeasible,
    /// no further progress before the tolerances were reached; the best iterate is returned
    Stalled,
    /// `max_iterations` was reached; the best iterate is returned
    IterationLimit,
}

/// The quality of (X, y, S), computed from the original data. The residuals and the gap are evaluated in twofold
/// precision, so that they show the rounding errors in X, y and S.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Measures {
    /// the six DIMACS error measures. The second and fourth (negative part of the least eigenvalue of X and S) are
    /// 0 whenever the Cholesky factorizations complete, which is so for every X and S returned.
    pub dimacs: [f64; 6],
    /// ||(<A_i, X> - b_i) / a_i|| / ||(b_i / a_i)|| with a_i = ||A_i|| (divided by 1 if b = 0)
    pub primal_residual: f64,
    /// ||C - sum y_i A_i - S|| / ||C|| (divided by 1 if C = 0)
    pub dual_residual: f64,
    /// ||X|| in units of ||(b_i / a_i)||
    pub primal_size: f64,
    /// ||S|| in units of ||C||
    pub dual_size: f64,
}

/// What proves (up to `shortfall`) that there is no feasible point.
#[derive(Debug, Clone, PartialEq)]
pub enum Certificate {
    /// b'y = 1 and -sum y_i A_i + shortfall I psd: every feasible X has trace X >= 1 / shortfall.
    /// `proved`: a verified computation showed b'y > 0 and -sum y_i A_i psd, so there is no feasible X at all.
    Primal { y: Vec<f64>, shortfall: f64, proved: bool },
    /// X positive definite, <C, X> = -1, ||(<A_i, X> / ||A_i||)|| = shortfall: every feasible y has
    /// ||(y_i ||A_i||)|| >= 1 / shortfall.
    Dual { x: Vec<Vec<f64>>, shortfall: f64 },
}

/// The result of [`solve`]. X and S are lists of blocks: column-major n x n, or the diagonal of a `Diag` block.
#[derive(Debug, Clone)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<Vec<f64>>,
    pub y: Vec<f64>,
    pub s: Vec<Vec<f64>>,
    /// <C, X>
    pub primal_objective: f64,
    /// b'y
    pub dual_objective: f64,
    pub measures: Measures,
    /// numerical evidence, **not a proof**, that (P) has a positive definite feasible point: an iterate, moved towards
    /// A(X) = b, was positive definite with a margin above its computed distance from there
    pub primal_interior: bool,
    /// a y for which C - sum y_i A_i is proved, rounding included, to be positive definite for the exact data. When it
    /// is there, (P) and (D) have no duality gap.
    pub dual_interior: Option<Vec<f64>>,
    pub certificate: Option<Certificate>,
    pub iterations: usize,
}

/// bytes the solver needs, roughly
fn memory(p: &Problem) -> Option<u64> {
    let m = p.b.len() as u64;
    let mut cells: u64 = 0;
    let mut largest: u64 = 0;
    for b in &p.blocks {
        let l = b.len()? as u64;
        cells = cells.checked_add(l)?;
        largest = largest.max(l);
    }
    let nnz: u64 = p.mats.iter().map(|l| l.len() as u64).sum();
    // two m x m matrices; 18 block matrices; work space in the largest block; the entries, several times
    let f = m.checked_mul(m)?.checked_mul(2)?.checked_add(cells.checked_mul(18)?)?.checked_add(largest.checked_mul(6)?)?;
    // and 1 KiB per block for its many small vectors
    let small = (p.blocks.len() as u64).checked_mul(1024)?;
    f.checked_mul(8)?.checked_add(nnz.checked_mul(200)?)?.checked_add(small)?.checked_add(1 << 24)
}

/// The iteration's state and tools, in scaled units.
struct Work<'a> {
    blocks: &'a [Block],
    d: Scaled,
    /// Cholesky factor of the Gram matrix of the A_i
    gram: Vec<f64>,
    g: Gemm,
    cancel: Cancel<'a>,
    n: f64,
    /// the matrices of the given problem, for residuals that show the rounding in `d`
    mats: &'a [Vec<Item>],
    given: &'a [f64],
    /// is `gram` accurate enough to measure distances from { A(X) = b }?
    measurable: bool,
}

#[derive(Clone)]
struct Iterate {
    x: BlockMat,
    y: Vec<f64>,
    s: BlockMat,
}

struct Resid {
    rp: Vec<f64>,
    rd: BlockMat,
    pobj: f64,
    dobj: f64,
    xs: f64,
    /// the largest of all measures that must be below the tolerance
    worst: f64,
    /// the residuals times the size of the iterate
    risk: f64,
    e1: f64,
    frozen: Option<Vec<f64>>,
}

impl Work<'_> {
    fn a_of(&self, u: &BlockMat) -> Vec<f64> {
        self.d.a.iter().map(|l| sparse_inner(self.blocks, l, u)).collect()
    }

    fn add_astar(&self, t: f64, y: &[f64], u: &mut BlockMat) {
        for (l, &v) in self.d.a.iter().zip(y) {
            if v != 0.0 {
                add_sparse(self.blocks, t * v, l, u);
            }
        }
    }

    /// Cholesky factors of a block matrix; `None` if it is not positive definite.
    fn chol(&mut self, a: &BlockMat) -> Result<Option<BlockMat>, Error> {
        // the cheap necessary conditions first
        for (b, a) in self.blocks.iter().zip(a) {
            let ok = match *b {
                Block::Dense(n) => (0..n).all(|i| chol_ok(a[i * (n + 1)])),
                Block::Diag(_) => a.iter().all(|&v| chol_ok(v)),
            };
            if !ok {
                return Ok(None);
            }
        }
        let mut l = Vec::with_capacity(a.len());
        for (b, a) in self.blocks.iter().zip(a) {
            match *b {
                Block::Dense(n) => {
                    let mut c = zeros(n * n)?;
                    c.copy_from_slice(a);
                    if self.g.chol(&mut c, n, self.cancel)?.is_some() {
                        return Ok(None);
                    }
                    l.push(c);
                }
                Block::Diag(_) => l.push(a.iter().map(|v| v.sqrt()).collect()),
            }
        }
        Ok(Some(l))
    }

    fn inverse(&mut self, l: &BlockMat) -> Result<BlockMat, Error> {
        let mut out = Vec::with_capacity(l.len());
        for (b, l) in self.blocks.iter().zip(l) {
            out.push(match *b {
                Block::Dense(n) => self.g.inverse(l, n, self.cancel)?,
                Block::Diag(_) => l.iter().map(|v| 1.0 / (v * v)).collect(),
            });
        }
        Ok(out)
    }

    /// A B blockwise (not symmetric in general)
    fn mul(&mut self, a: &BlockMat, b: &BlockMat) -> Result<BlockMat, Error> {
        let mut out = Vec::with_capacity(a.len());
        for ((k, a), b) in self.blocks.iter().zip(a).zip(b) {
            out.push(match *k {
                Block::Dense(n) => {
                    let mut c = zeros(n * n)?;
                    self.g.mul(a, b, &mut c, n, n, n, self.cancel)?;
                    c
                }
                Block::Diag(_) => a.iter().zip(b).map(|(x, y)| x * y).collect(),
            });
        }
        Ok(out)
    }

    /// the largest t with M + t D psd, from M's Cholesky factor (estimated; infinite if D is psd)
    fn max_step(&mut self, l: &BlockMat, d: &BlockMat) -> Result<f64, Error> {
        let mut low = 0.0f64;
        for ((k, l), d) in self.blocks.iter().zip(l).zip(d) {
            match *k {
                Block::Dense(n) => {
                    let mut t = vec![0.0; n];
                    let e = lanczos_min(n, 60, 3e-3, self.cancel, |v, w| {
                        t.copy_from_slice(v);
                        backward(l, n, n, &mut t);
                        crate::dense::matvec(d, n, &t, w);
                        forward(l, n, n, w);
                    })?;
                    if e.is_nan() {
                        return Ok(0.0);
                    }
                    low = low.min(e);
                }
                Block::Diag(_) => {
                    for (l, d) in l.iter().zip(d) {
                        low = low.min(d / (l * l));
                    }
                }
            }
        }
        Ok(if low < 0.0 { -1.0 / low } else { f64::INFINITY })
    }

    fn residuals(&self, z: &Iterate) -> Result<Resid, Error> {
        let d = &self.d;
        let ax = self.a_of(&z.x);
        let rp: Vec<f64> = d.b.iter().zip(&ax).map(|(b, a)| b - a).collect();
        let mut rd = d.c.clone();
        self.add_astar(-1.0, &z.y, &mut rd);
        for (r, s) in rd.iter_mut().zip(&z.s) {
            for (r, s) in r.iter_mut().zip(s) {
                *r -= s;
            }
        }
        let (pobj, dobj, xs) = (inner(&d.c, &z.x), dot(&d.b, &z.y), inner(&z.x, &z.s));
        let (np, nd) = (norm(&rp), fro(&rd));
        let units = d.beta * d.gamma;
        // the DIMACS measures in the original units
        let bmax = d.b.iter().zip(&d.anorm).fold(0.0f64, |m, (b, a)| m.max((b * a * d.beta).abs()));
        let rmax = rp.iter().zip(&d.anorm).fold(0.0f64, |m, (r, a)| m.max((r * a * d.beta).abs()));
        let e1 = if rmax > 0.0 { rmax * norm(&rp.iter().zip(&d.anorm).map(|(r, a)| r * a * d.beta / rmax).collect::<Vec<_>>()) / (1.0 + bmax) } else { 0.0 };
        let cmax = d.c.iter().flatten().fold(0.0f64, |m, v| m.max(v.abs())) * d.gamma;
        let e3 = d.gamma * rd.iter().map(|r| norm(r)).sum::<f64>() / (1.0 + cmax);
        let gap = (pobj - dobj).abs().max(xs.abs());
        let g1 = gap / (1.0 + pobj.abs() + dobj.abs());
        let g2 = gap * units / (1.0 + (pobj.abs() + dobj.abs()) * units);
        let list = [np, nd, e1, e3, g1, g2];
        let worst = if list.iter().all(|v| v.is_finite()) { list.iter().fold(0.0, |m: f64, v| m.max(*v)) } else { f64::INFINITY };
        let risk = (np * (1.0 + fro(&z.x))).max(nd * (1.0 + fro(&z.s)));
        Ok(Resid { rp, rd, pobj, dobj, xs, worst, risk, e1, frozen: None })
    }

    /// X + A*(G^-1 r): the nearest matrix with A(X) increased by r
    fn correct(&self, x: &mut BlockMat, r: &[f64]) {
        let m = r.len();
        let mut w = r.to_vec();
        forward(&self.gram, m, m, &mut w);
        backward(&self.gram, m, m, &mut w);
        self.add_astar(1.0, &w, x);
    }
}

/// Does the factor of the Gram matrix G give the norm of G^-1/2 r within a factor of 2? The rounding errors E in it are
/// taken as 1e-15 (m + 10); then r'G^-1 r is at most 1 / (1 - |E| |G^-1|) times the computed value. |G^-1| is an estimate
/// by the Lanczos method.
fn trusted(l: &[f64], m: usize, cancel: Cancel) -> Result<bool, Error> {
    let low = lanczos_min(m, 60, 1e-2, cancel, |v, w| {
        w.copy_from_slice(v);
        forward(l, m, m, w);
        backward(l, m, m, w);
        w.iter_mut().for_each(|v| *v = -*v);
    })?;
    Ok(-low * 1e-15 * (m as f64 + 10.0) <= 0.5)
}

/// The Schur complement with its factor: M in the upper triangle and `diag`, L in the lower triangle.
struct Factor {
    a: Vec<f64>,
    diag: Vec<f64>,
    m: usize,
}

impl Factor {
    fn new(m: usize) -> Result<Factor, Error> {
        Ok(Factor { a: zeros_square(m)?, diag: vec![0.0; m], m })
    }

    /// Factors the M in the lower triangle, adding a small multiple of its diagonal if it has to. False: hopeless.
    fn factor(&mut self, g: &mut Gemm, cancel: Cancel) -> Result<bool, Error> {
        let m = self.m;
        for j in 0..m {
            self.diag[j] = self.a[j * (m + 1)];
            for i in j + 1..m {
                self.a[j + i * m] = self.a[i + j * m];
            }
        }
        if !self.diag.iter().all(|&v| chol_ok(v)) {
            return Ok(false);
        }
        let mut shift = 0.0;
        for _ in 0..6 {
            for j in 0..m {
                self.a[j * (m + 1)] = self.diag[j] * (1.0 + shift);
            }
            if g.chol(&mut self.a, m, cancel)?.is_none() {
                return Ok(true);
            }
            shift = if shift == 0.0 { 1e-15 } else { shift * 30.0 };
            for j in 0..m {
                for i in j + 1..m {
                    self.a[i + j * m] = self.a[j + i * m];
                }
            }
        }
        Ok(false)
    }

    /// M x = r by the factor and iterative refinement
    fn solve(&self, r: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let m = self.m;
        let mut x = vec![0.0; m];
        let mut e = r.to_vec();
        let mut best = f64::INFINITY;
        let mut keep = x.clone();
        for _ in 0..6 {
            poll(cancel)?;
            let mut t = e.clone();
            forward(&self.a, m, m, &mut t);
            backward(&self.a, m, m, &mut t);
            for (x, t) in x.iter_mut().zip(&t) {
                *x += t;
            }
            // e = r - M x, M from the upper triangle
            e.copy_from_slice(r);
            for j in 0..m {
                let col = &self.a[j * m..j * m + j];
                let s = dot(col, &x[..j]) + self.diag[j] * x[j];
                crate::dense::axpy(-x[j], col, &mut e[..j]);
                e[j] -= s;
            }
            let now = norm(&e);
            if !(now < 0.5 * best) {
                if now < best {
                    keep.copy_from_slice(&x);
                }
                break;
            }
            best = now;
            keep.copy_from_slice(&x);
            if now <= 1e-16 * norm(r) {
                break;
            }
        }
        Ok(keep)
    }
}

fn add_scaled(a: &mut BlockMat, t: f64, d: &BlockMat) {
    for (a, d) in a.iter_mut().zip(d) {
        crate::dense::axpy(t, d, a);
    }
}

fn all_finite(a: &BlockMat) -> bool {
    a.iter().flatten().all(|v| v.is_finite())
}

/// Solves the problem. `cancel` is asked often; when it answers true the call returns [`Error::Cancelled`].
pub fn solve(p: &Problem, opt: &Options, cancel: &dyn Fn() -> bool) -> Result<Solution, Error> {
    if !(opt.tolerance >= 1e-12 && opt.tolerance <= 1e-2) {
        return Err(Error::BadArgument("tolerance must be in 1e-12..=1e-2"));
    }
    let needed = memory(p).unwrap_or(u64::MAX);
    if needed > opt.memory_cap || p.blocks.iter().any(|b| matches!(b, Block::Dense(n) if *n > MAX_BLOCK)) {
        return Err(Error::Memory { needed, cap: opt.memory_cap });
    }
    poll(cancel)?;
    let tol = opt.tolerance;
    let mut g = Gemm::new()?;
    // the A_i before the first one that is 0: a dependent one among them is refused first
    let zero = p.mats[1..].iter().position(Vec::is_empty);
    let count = zero.unwrap_or(p.b.len());
    let d = scale(p, count)?;
    let gram = independence(&p.blocks, &p.mats[..=count], &d, &mut g, cancel)?;
    if let Some(i) = zero {
        return Err(Error::Dependent { index: i + 1, distance: 0.0 });
    }
    let schur = Schur::new(&p.blocks, &d.a)?;
    let m = d.b.len();
    let n: f64 = p.blocks.iter().map(|b| b.size() as f64).sum();
    let measurable = trusted(&gram, m, cancel)?;
    let mut w = Work { blocks: &p.blocks, d, gram, g, cancel, n, mats: &p.mats, given: &p.b, measurable };
    let mut z = start(&w)?;
    let mut lx = w.chol(&z.x)?.ok_or(Error::Internal)?;
    let mut ls = w.chol(&z.s)?.ok_or(Error::Internal)?;
    let mut fac = Factor::new(m)?;
    let mut best: Option<(f64, Iterate)> = None;
    let mut since_best = 0;
    let mut frac = 0.9;
    let mut pending: Option<(Certificate, usize)> = None;
    let mut status = Status::IterationLimit;
    let mut iterations = 0;
    // when the first run stalls, a second one starts at the first point with a small primal residual and keeps that
    // residual where it is: if (P) has no interior, its perturbation still has one, and S stays bounded
    let mut inner_points = Interior { x: None, y: None };
    let mut found = None;
    let mut freeze = false;
    let mut stalled = false;
    let mut checkpoint: Option<Iterate> = None;
    loop {
        poll(cancel)?;
        if stalled {
            status = Status::Stalled;
            match checkpoint.take() {
                Some(c) if !freeze && iterations < opt.max_iterations => {
                    let (Some(a), Some(b)) = (w.chol(&c.x)?, w.chol(&c.s)?) else { break };
                    (z, lx, ls) = (c, a, b);
                    (freeze, stalled, since_best, frac) = (true, false, 0, 0.9);
                    status = Status::IterationLimit;
                }
                _ => break,
            }
        }
        let r = w.residuals(&z)?;
        if !r.worst.is_finite() {
            stalled = true;
            continue;
        }
        // strictly feasible points: one on either side excludes a duality gap, both together give bounds for the
        // optimal value. The latest X is the best one, its value is nearest to the optimum
        if norm(&r.rp) <= 1e-3 {
            if let Some(x) = primal_inside(&mut w, &z.x)? {
                inner_points.x = Some(x);
            }
        }
        if inner_points.y.is_none() && fro(&r.rd) <= 1e-3 {
            inner_points.y = dual_inside(&mut w, p, &z.y)?;
        }
        if r.worst <= tol {
            let both = inner_points.x.is_some() && inner_points.y.is_some();
            // with residuals down at the rounding errors an interior point will not turn up any more
            let settled = !both && r.risk <= tol && norm(&r.rp).max(fro(&r.rd)) <= 1e-5 * tol;
            if both || settled {
                let a = answer(&mut w, p, &z, &inner_points, tol)?;
                if a.optimal || settled && a.small {
                    found = Some(a);
                    break;
                }
            }
        }
        // among iterates within the tolerance the one with the smaller risk is the better one
        let merit = merit(r.worst, r.risk, tol);
        if fits(&w, &z) && best.as_ref().is_none_or(|(b, _)| merit < 0.9 * *b) {
            best = Some((merit, z.clone()));
            since_best = 0;
        } else {
            since_best += 1;
        }
        if r.worst > tol {
            if let Some(c) = primal_certificate(&mut w, p, &z, &r, tol)? {
                let proved = matches!(c, Certificate::Primal { proved: true, .. });
                if proved || pending.as_ref().is_some_and(|(_, k)| *k >= 5) {
                    pending = Some((c, 9));
                    status = Status::PrimalInfeasible;
                    break;
                }
                let k = pending.map_or(0, |(_, k)| k + 1);
                pending = Some((c, k));
            }
            if let Some(c) = dual_certificate(&mut w, p, &z, &r, tol)? {
                pending = Some((c, 9));
                status = Status::DualInfeasible;
                break;
            }
        }
        if iterations >= opt.max_iterations {
            break;
        }
        if since_best >= 20 {
            stalled = true;
            continue;
        }
        iterations += 1;

        // --- the direction
        let mut r = r;
        if norm(&r.rp) * (1.0 + fro(&z.x)) <= tol && r.e1 <= tol {
            if freeze {
                r.rp.iter_mut().for_each(|v| *v = 0.0);
                r.frozen = Some(w.a_of(&z.x));
            } else if checkpoint.is_none() {
                checkpoint = Some(z.clone());
            }
        }
        let sinv = w.inverse(&ls)?;
        if !all_finite(&sinv) {
            stalled = true;
            continue;
        }
        schur.form(&mut w.g, &z.x, &sinv, &mut fac.a, cancel)?;
        if !fac.factor(&mut w.g, cancel)? {
            stalled = true;
            continue;
        }
        let mu = r.xs / w.n;
        let xrd = w.mul(&z.x, &r.rd)?;
        let (dx, _, ds) = direction(&mut w, &z, &r, &sinv, &fac, &xrd, None, 0.0)?;
        let ap = (frac * w.max_step(&lx, &dx)?).min(1.0);
        let ad = (frac * w.max_step(&ls, &ds)?).min(1.0);
        let ahead = r.xs + ap * inner(&dx, &z.s) + ad * inner(&z.x, &ds) + ap * ad * inner(&dx, &ds);
        let e = if mu > 1e-6 { (3.0 * ap.min(ad).powi(2)).max(1.0) } else { 1.0 };
        let ratio = (ahead / r.xs).clamp(0.0, 1.0);
        let sigma = ratio.powf(e).clamp(1e-6, 1.0);
        let corr = w.mul(&dx, &ds)?;
        frac = 0.9 + 0.09 * ap.min(ad);
        let (dx, dy, ds) = direction(&mut w, &z, &r, &sinv, &fac, &xrd, Some(&corr), sigma * mu)?;
        if !(all_finite(&dx) && all_finite(&ds)) {
            stalled = true;
            continue;
        }
        // --- the steps, confirmed by Cholesky factorizations
        let ap = (frac * w.max_step(&lx, &dx)?).min(1.0);
        let ad = (frac * w.max_step(&ls, &ds)?).min(1.0);
        let (ap, nx) = take(&mut w, &z.x, &dx, ap)?;
        let (ad, ns) = take(&mut w, &z.s, &ds, ad)?;
        if ap.max(ad) < 1e-7 {
            stalled = true;
            continue;
        }
        if let Some((x, l)) = nx {
            // drift of A(X) by rounding: undo it as far as that is harmless for X
            let before = w.a_of(&z.x);
            let e: Vec<f64> = before.iter().zip(&r.rp).zip(w.a_of(&x)).map(|((a, r), n)| a + ap * r - n).collect();
            z.x = x;
            lx = l;
            if let Some((x, l)) = undo(&mut w, &z.x, &lx, &e)? {
                z.x = x;
                lx = l;
            }
        }
        if let Some((s, l)) = ns {
            z.s = s;
            ls = l;
            crate::dense::axpy(ad, &dy, &mut z.y);
        }
        frac = 0.9 + 0.09 * ap.min(ad);
    }
    let a = match found {
        Some(a) => a,
        None => {
            best_answer(&mut w, p, best.map(|(_, z)| z), &inner_points, tol)?
        }
    };
    let e = &a.measures;
    // what is not proved must not contradict the point in hand: an X (or a y, S) that is feasible to the tolerance
    let certificate = pending.map(|(c, _)| c).filter(|c| match c {
        _ if a.optimal => false,
        Certificate::Primal { proved, .. } => *proved || !(e.primal_residual <= tol && e.dimacs[0] <= tol),
        Certificate::Dual { .. } => !(e.dual_residual <= tol && e.dimacs[2] <= tol),
    });
    let status = match certificate {
        Some(Certificate::Primal { .. }) => Status::PrimalInfeasible,
        Some(Certificate::Dual { .. }) => Status::DualInfeasible,
        None if a.optimal => Status::Optimal,
        None if a.small => Status::IllPosed,
        None if status == Status::IterationLimit => status,
        None => Status::Stalled,
    };
    if certificate.is_some() {
        inner_points = Interior { x: None, y: None };
    }
    let Answer { x, y, s, measures, primal_objective, dual_objective, .. } = a;
    Ok(Solution { status, x, y, s, primal_objective, dual_objective, measures, primal_interior: inner_points.x.is_some(), dual_interior: inner_points.y, certificate, iterations })
}

/// What the iterates are compared by; less is better, and every one within the tolerance is better than all others.
fn merit(worst: f64, risk: f64, tol: f64) -> f64 {
    if worst <= tol { tol * risk / (1.0 + risk) } else { worst }
}

/// Are X, y and S in the given units far from the ends of the range of the doubles? (An iterate can grow or shrink without limit
/// where nothing in the data holds it.) The start always is: the scale
/// factors are between 1e-200 and about 1e200 (X), 1e-100 and about 1e100 (S), and y = 0.
fn fits(w: &Work, z: &Iterate) -> bool {
    let good = |v: f64| (1e-280..=1e280).contains(&v);
    let y = z.y.iter().zip(&w.d.anorm).fold(0.0f64, |m, (y, a)| m.max((y * w.d.gamma / a).abs()));
    good(fro(&z.x) * w.d.beta) && good(fro(&z.s) * w.d.gamma) && y <= 1e280
}

/// X = xi I, S = eta I, y = 0 (Toh, Tutuncu, Todd 2001, "Initial iterates", for data of norm 1, times 10: that factor is ours)
fn start(w: &Work) -> Result<Iterate, Error> {
    let mut x = zero_mat(w.blocks)?;
    let mut s = zero_mat(w.blocks)?;
    let m = w.d.b.len();
    let k = w.blocks.len();
    // the largest (1 + |b_i|) / (1 + ||A_i restricted to the block||), and the norms of the restrictions
    let mut small = vec![0.0f64; k];
    let mut large = vec![0.0f64; k];
    let mut part = vec![0.0f64; k];
    for (l, b) in w.d.a.iter().zip(&w.d.b) {
        poll(w.cancel)?;
        part.fill(0.0);
        for i in l {
            let twice = if i.row != i.col { 2.0 } else { 1.0 };
            part[i.block] += twice * i.v * i.v;
        }
        for j in 0..k {
            let q = part[j].sqrt();
            small[j] = small[j].max((1.0 + b.abs()) / (1.0 + q));
            large[j] = large[j].max(q);
        }
    }
    for (j, b) in w.blocks.iter().enumerate() {
        let c = norm(&w.d.c[j]);
        let size = b.size() as f64;
        match *b {
            Block::Dense(n) => {
                let r = size.sqrt();
                let xi = r * (r * small[j]).max(1.0);
                let eta = r * ((1.0 + large[j].max(c)) / r).max(1.0);
                for i in 0..n {
                    x[j][i * (n + 1)] = 10.0 * xi;
                    s[j][i * (n + 1)] = 10.0 * eta;
                }
            }
            Block::Diag(_) => {
                x[j].fill(10.0 * small[j].max(1.0));
                s[j].fill(10.0 * ((1.0 + large[j].max(c)) / size.sqrt()).max(1.0));
            }
        }
    }
    Ok(Iterate { x, y: vec![0.0; m], s })
}

/// The right-hand side of M dy = b - mu A(S^-1) + A((X Rd + corr) S^-1). (An error here would only cost accuracy: `direction`
/// refines through M.)
fn right_side(w: &mut Work, r: &Resid, sinv: &BlockMat, xrd: &BlockMat, corr: Option<&BlockMat>, mu: f64) -> Result<Vec<f64>, Error> {
    let mut t = xrd.clone();
    if let Some(c) = corr {
        add_scaled(&mut t, 1.0, c);
    }
    let u = w.mul(&t, sinv)?;
    let au = w.a_of(&u);
    drop(u);
    let ai = if mu > 0.0 { w.a_of(sinv) } else { vec![0.0; au.len()] };
    let b = r.frozen.as_ref().unwrap_or(&w.d.b);
    Ok((0..au.len()).map(|i| b[i] - mu * ai[i] + au[i]).collect())
}

/// The HKM direction for the target mu, with the second-order term `corr` = dX_a dS_a of the predictor.
#[allow(clippy::too_many_arguments)]
fn direction(w: &mut Work, z: &Iterate, r: &Resid, sinv: &BlockMat, fac: &Factor, xrd: &BlockMat, corr: Option<&BlockMat>, mu: f64) -> Result<(BlockMat, Vec<f64>, BlockMat), Error> {
    let rhs = right_side(w, r, sinv, xrd, corr, mu)?;
    let dy = fac.solve(&rhs, w.cancel)?;
    // dS = Rd - A*(dy)
    let mut ds = r.rd.clone();
    w.add_astar(-1.0, &dy, &mut ds);
    // dX = mu S^-1 - X - sym((X dS + corr) S^-1)
    let mut t = w.mul(&z.x, &ds)?;
    if let Some(c) = corr {
        add_scaled(&mut t, 1.0, c);
    }
    let mut dx = w.mul(&t, sinv)?;
    for (((b, dx), x), si) in w.blocks.iter().zip(dx.iter_mut()).zip(&z.x).zip(sinv) {
        if let Block::Dense(n) = *b {
            symmetrize(dx, n);
        }
        for ((d, x), si) in dx.iter_mut().zip(x).zip(si) {
            *d = mu * si - x - *d;
        }
    }
    // rounding in S^-1 spoils A(dX) = r_p. Refine through M: the change of dX then has the shape X (..) S^-1 and
    // does no harm where X is nearly singular
    let mut dy = dy;
    let mut last = f64::INFINITY;
    for _ in 0..3 {
        let adx = w.a_of(&dx);
        let e: Vec<f64> = r.rp.iter().zip(&adx).map(|(r, a)| r - a).collect();
        let now = norm(&e);
        if !(now < 0.5 * last) || now < 1e-17 {
            break;
        }
        last = now;
        let v = fac.solve(&e, w.cancel)?;
        let mut t = zero_mat(w.blocks)?;
        w.add_astar(1.0, &v, &mut t);
        for (d, t) in ds.iter_mut().flatten().zip(t.iter().flatten()) {
            *d -= t;
        }
        crate::dense::axpy(1.0, &v, &mut dy);
        let u = w.mul(&z.x, &t)?;
        let mut u = w.mul(&u, sinv)?;
        for (b, u) in w.blocks.iter().zip(u.iter_mut()) {
            if let Block::Dense(n) = *b {
                symmetrize(u, n);
            }
        }
        add_scaled(&mut dx, 1.0, &u);
    }
    Ok((dx, dy, ds))
}

/// The accepted matrix with its Cholesky factors.
type Accepted = Option<(BlockMat, BlockMat)>;

/// M + t D for the first t = t0, 0.8 t0, ... that is positive definite; t = 0 with `None` if there is none.
fn take(w: &mut Work, m: &BlockMat, d: &BlockMat, t0: f64) -> Result<(f64, Accepted), Error> {
    let mut t = t0;
    for _ in 0..30 {
        if !(t > 1e-9) {
            break;
        }
        let mut c = m.clone();
        add_scaled(&mut c, t, d);
        if let Some(l) = w.chol(&c)? {
            return Ok((t, Some((c, l))));
        }
        t *= 0.8;
    }
    Ok((0.0, None))
}

/// X with A(X) increased by e, or by as much of it as goes a tenth of the way to the boundary; `l` is the factor of X.
fn undo(w: &mut Work, x: &BlockMat, l: &BlockMat, e: &[f64]) -> Result<Accepted, Error> {
    if !(norm(e) > 0.0) {
        return Ok(None);
    }
    let mut c = zero_mat(w.blocks)?;
    w.correct(&mut c, e);
    let t = (0.1 * w.max_step(l, &c)?).min(1.0);
    if !(t > 0.0) {
        return Ok(None);
    }
    c.iter_mut().flatten().for_each(|v| *v *= t);
    add_scaled(&mut c, 1.0, x);
    Ok(w.chol(&c)?.map(|l| (c, l)))
}

/// y / b'y, when -A*(y) / b'y + tol I is positive definite
fn primal_certificate(w: &mut Work, p: &Problem, z: &Iterate, r: &Resid, tol: f64) -> Result<Option<Certificate>, Error> {
    if !(r.dobj > 0.0) {
        return Ok(None);
    }
    let yh: Vec<f64> = z.y.iter().map(|y| y / r.dobj).collect();
    let mut q = zero_mat(w.blocks)?;
    w.add_astar(-1.0, &yh, &mut q);
    if !all_finite(&q) {
        return Ok(None);
    }
    let shifted = |t: f64| {
        let mut c = q.clone();
        shift(&p.blocks, &mut c, t);
        c
    };
    // the rounding errors of A*(y) count as shortfall
    let round = 1e-15 * norm(&yh);
    // 0.9: room for the rounding of the factorization and of a later check
    let mut t = 0.9 * tol;
    if !(round <= 0.1 * t) || w.chol(&shifted(t - round))?.is_none() {
        return Ok(None);
    }
    // a smaller shortfall, if there is one
    while 0.1 * t > 2.0 * round && t > 1e-15 && w.chol(&shifted(0.1 * t - round))?.is_some() {
        t *= 0.1;
    }
    // original units, b'y = 1
    let y: Vec<f64> = yh.iter().zip(&w.d.anorm).map(|(y, a)| y / a / w.d.beta).collect();
    let mut by = Sum2::default();
    p.b.iter().zip(&y).for_each(|(b, y)| by.add_product(*b, *y));
    let by = by.value();
    if !(y.iter().all(|v| v.is_finite()) && (by - 1.0).abs() < 1e-6) {
        return Ok(None);
    }
    let y: Vec<f64> = y.iter().map(|v| v / by).collect();
    let mut by = Sum2::default();
    p.b.iter().zip(&y).for_each(|(b, y)| by.add_product(*b, *y));
    // t <= 0.9 tol, so the shortfall is below the tolerance in scaled units
    let proved = crate::rigor::prove_primal_infeasible(p, &y, w.cancel)?;
    // terms that cancel magnify the rounding of y: what is not proved needs b'y = 1 more exactly
    if !(proved || (by.value() - 1.0).abs() <= 1e-6) {
        return Ok(None);
    }
    Ok(Some(Certificate::Primal { y, shortfall: if proved { 0.0 } else { t * 1.01 / w.d.beta }, proved }))
}

/// X / -<C, X>, moved onto A(X) = 0, when that is still positive definite
fn dual_certificate(w: &mut Work, p: &Problem, z: &Iterate, r: &Resid, tol: f64) -> Result<Option<Certificate>, Error> {
    if !(r.pobj < 0.0) {
        return Ok(None);
    }
    let mut x = z.x.clone();
    for _ in 0..2 {
        let e: Vec<f64> = w.a_of(&x).iter().map(|v| -v).collect();
        w.correct(&mut x, &e);
    }
    let cx = inner(&w.d.c, &x);
    let ok = cx < 0.0 && all_finite(&x) && norm(&w.a_of(&x)) + 1e-15 * fro(&x) <= 0.5 * tol * -cx && w.chol(&x)?.is_some();
    if !ok {
        x = z.x.clone();
    }
    let cx = inner(&w.d.c, &x);
    // rounding in <C, X> and in A(X) counts as shortfall: |<C, X>| must stand out against ||X||
    let short = (norm(&w.a_of(&x)) + 1e-15 * fro(&x)) / -cx;
    if !(cx < 0.0 && short <= 0.9 * tol) {
        return Ok(None);
    }
    // original units: <C, X> = -1, the second time from the original data
    let mut cx = cx * w.d.gamma;
    for _ in 0..2 {
        x.iter_mut().flatten().for_each(|v| *v /= -cx);
        cx = product(&p.blocks, &p.mats[0], &x).value();
        if !(cx < 0.0 && all_finite(&x)) {
            return Ok(None);
        }
    }
    if !((cx + 1.0).abs() <= 1e-6) || w.chol(&x)?.is_none() {
        return Ok(None);
    }
    // from the original data, in twofold precision
    let r: Vec<f64> = p.mats[1..].iter().zip(&w.d.anorm).map(|(l, a)| product(&p.blocks, l, &x).value() / a).collect();
    let shortfall = (norm(&r) * (1.0 + 1e-12)).max(short / w.d.gamma);
    // the condition is decided by the numbers that are returned
    Ok((shortfall * w.d.gamma <= tol).then_some(Certificate::Dual { x, shortfall }))
}

/// Strictly feasible points: X in scaled units, y in original units.
struct Interior {
    x: Option<BlockMat>,
    y: Option<Vec<f64>>,
}

/// An iterate in the original units, with what can be said about it.
struct Answer {
    x: BlockMat,
    y: Vec<f64>,
    s: BlockMat,
    measures: Measures,
    primal_objective: f64,
    dual_objective: f64,
    /// X, y and S are finite, and the Cholesky factorizations of X and S completed
    sound: bool,
    /// the tolerances hold (SPEC.md, section 3)
    small: bool,
    /// and the optimal value is known to be near both objectives
    optimal: bool,
}

/// The answer for the best iterate, or for the start if there is none whose X, y and S are finite and definite in the given units.
fn best_answer(w: &mut Work, p: &Problem, best: Option<Iterate>, inside: &Interior, tol: f64) -> Result<Answer, Error> {
    if let Some(z) = best {
        let a = answer(w, p, &z, inside, tol)?;
        if a.sound {
            return Ok(a);
        }
    }
    let z = start(w)?;
    answer(w, p, &z, inside, tol)
}

/// Back to the original units; the measures and the verdict come from the original data.
fn answer(w: &mut Work, p: &Problem, z: &Iterate, inside: &Interior, tol: f64) -> Result<Answer, Error> {
    let (beta, gamma) = (w.d.beta, w.d.gamma);
    // remove what is left of the primal residual, if X stays positive definite
    let r = w.residuals(z)?;
    let mut x = z.x.clone();
    w.correct(&mut x, &r.rp);
    let mut keep = false;
    if all_finite(&x) && w.chol(&x)?.is_some() {
        let moved = Iterate { x, y: z.y.clone(), s: z.s.clone() };
        keep = w.residuals(&moved)?.worst <= r.worst;
        x = moved.x;
    }
    if !keep {
        x.clone_from(&z.x);
    }
    let y: Vec<f64> = z.y.iter().zip(&w.d.anorm).map(|(y, a)| y * gamma / a).collect();
    x.iter_mut().flatten().for_each(|v| *v *= beta);
    let x_definite = firm(w, &mut x)?;
    // S = C - sum y_i A_i itself, if that is positive definite and the tolerances hold with it; or else the S iterated
    let mut kept = z.s.clone();
    kept.iter_mut().flatten().for_each(|v| *v *= gamma);
    firm(w, &mut kept)?;
    let mut s = slack(p, &y, None, w.cancel)?;
    if !all_finite(&s) || w.chol(&s)?.is_none() {
        s.clone_from(&kept);
    }
    let judge = |w: &mut Work, s: &BlockMat| -> Result<_, Error> {
        poll(w.cancel)?;
        let (m, pobj, dobj, gap) = measure(p, &w.d, &x, &y, s, w.cancel)?;
        let e = &m.dimacs;
        // relative also in the scaled units, where the 1 in the denominator is |b| |C|
        let size = (beta * gamma).min(1.0) + pobj.abs() + dobj.abs();
        let below = [e[0], e[2], e[4].abs(), e[5].abs(), m.primal_residual, m.dual_residual].iter().all(|v| *v <= tol);
        let sound = x_definite && w.chol(s)?.is_some() && y.iter().all(|v| v.is_finite());
        Ok((m, pobj, dobj, size, sound && below && gap <= tol * size, sound))
    };
    let mut verdict = judge(w, &s)?;
    if !verdict.4 && s != kept {
        let other = judge(w, &kept)?;
        if other.4 {
            (s, verdict) = (kept, other);
        }
    }
    let (measures, primal_objective, dual_objective, size, small, sound) = verdict;
    let mut optimal = false;
    if let (true, Some(inner_x), Some(inner_y)) = (small, &inside.x, &inside.y) {
        // the optimal value lies in low..=high; both objectives must be near all of it
        let (least, most) = (primal_objective.min(dual_objective), primal_objective.max(dual_objective));
        let room = 10.0 * tol * size;
        if let Some((low, _)) = crate::rigor::search(p, &y, inner_y, most - room, w.cancel)? {
            let unit = beta * gamma;
            if let Some(high) = upper(w, &z.x, inner_x, (low.min(least) + room) / unit)? {
                optimal = (high * unit).max(most) - low.min(least) <= room;
            }
        }
    }
    Ok(Answer { x, y, s, measures, primal_objective, dual_objective, sound, small, optimal })
}

/// Changing the units rounds every element, and a nearly singular matrix may lose its Cholesky factorization by that:
/// adds the smallest of a few multiples of the rounding error to the diagonal with which it completes.
fn firm(w: &mut Work, x: &mut BlockMat) -> Result<bool, Error> {
    let size = x.iter().map(|v| norm(v)).fold(0.0, f64::hypot);
    let mut t = 0.0f64;
    while t <= 1e-11 && size.is_finite() {
        let mut c = x.clone();
        shift(w.blocks, &mut c, t * size);
        if w.chol(&c)?.is_some() {
            *x = c;
            return Ok(true);
        }
        t = if t == 0.0 { 1e-16 } else { 4.0 * t };
    }
    Ok(false)
}

/// b - A(X) in scaled units, from the given data in twofold precision: the rounding of the scaled data, which nearly
/// parallel A_i magnify, does not enter.
fn off_by(w: &Work, x: &BlockMat) -> Vec<f64> {
    let beta = w.d.beta;
    w.mats[1..].iter().zip(w.given).zip(&w.d.anorm).map(|((l, &b), a)| {
        let mut s = product(w.blocks, l, x);
        // b / beta = q + (b - q beta) / beta, the last bracket exact
        let q = b / beta;
        s.add(-q);
        s.add(q.mul_add(beta, -b) / beta);
        -s.value() / a
    }).collect()
}

/// X moved onto { A(X) = b }, and how far a point there may still be from it (scaled units). Infinite if the A_i are so
/// nearly dependent that this distance can't be measured.
fn onto(w: &Work, x: &BlockMat) -> (BlockMat, f64) {
    let mut x = x.clone();
    for _ in 0..2 {
        let r = off_by(w, &x);
        w.correct(&mut x, &r);
    }
    if !w.measurable {
        return (x, f64::INFINITY);
    }
    let far = margin(w, &x);
    (x, far)
}

/// More than the distance |G^-1/2 r| of X from { A(X) = b }, which is known within a factor of 2 (`trusted`); the rest is for
/// the factorization that follows.
fn margin(w: &Work, x: &BlockMat) -> f64 {
    let mut r = off_by(w, x);
    let m = r.len();
    forward(&w.gram, m, m, &mut r);
    2.0 * norm(&r) + 1e-14 * fro(x) + 1e-290
}

/// X, moved onto { A(X) = b }, if that is positive definite with a margin above its distance from there
fn primal_inside(w: &mut Work, x: &BlockMat) -> Result<Option<BlockMat>, Error> {
    let (x, far) = onto(w, x);
    let mut c = x.clone();
    shift(w.blocks, &mut c, -far);
    Ok((all_finite(&c) && w.chol(&c)?.is_some()).then_some(x))
}

/// An upper bound for the optimal value (scaled units), or `None` if there is none up to `ceiling`: the value of
/// (1 - t) X + t inner, moved onto { A(X) = b }, for the first t = 0, 1e-14, ... for which that is positive definite
/// with the margin of `primal_inside`. Numerical, not verified.
fn upper(w: &mut Work, x: &BlockMat, inner_x: &BlockMat, ceiling: f64) -> Result<Option<f64>, Error> {
    let (x, _) = onto(w, x);
    let mut t = 0.0f64;
    loop {
        let mut c = x.clone();
        for (c, i) in c.iter_mut().flatten().zip(inner_x.iter().flatten()) {
            *c = (1.0 - t) * *c + t * i;
        }
        let (mut c, far) = onto(w, &c);
        // |C| = 1: the feasible point has a value at most `far` away
        let v = inner(&w.d.c, &c) + far;
        if !(v <= ceiling) {
            return Ok(None);
        }
        shift(w.blocks, &mut c, -far);
        if w.chol(&c)?.is_some() {
            return Ok(Some(v));
        }
        if t >= 1.0 {
            return Ok(None);
        }
        t = if t == 0.0 { 1e-14 } else { (t * 6.0).min(1.0) };
    }
}

/// y in original units, if C - A*(y) is proved to be positive definite
fn dual_inside(w: &mut Work, p: &Problem, y: &[f64]) -> Result<Option<Vec<f64>>, Error> {
    // the cheap test first
    let mut s = w.d.c.clone();
    w.add_astar(-1.0, y, &mut s);
    let t = 1e-14 * (1.0 + norm(y));
    shift(w.blocks, &mut s, -t);
    if !all_finite(&s) || w.chol(&s)?.is_none() {
        return Ok(None);
    }
    let y: Vec<f64> = y.iter().zip(&w.d.anorm).map(|(y, a)| y * w.d.gamma / a).collect();
    Ok(crate::rigor::strictly_feasible(p, &y, w.cancel)?.then_some(y))
}

fn shift(blocks: &[Block], x: &mut BlockMat, t: f64) {
    for (b, x) in blocks.iter().zip(x.iter_mut()) {
        match *b {
            Block::Dense(n) => (0..n).for_each(|i| x[i * (n + 1)] += t),
            Block::Diag(_) => x.iter_mut().for_each(|v| *v += t),
        }
    }
}

/// <A, X> for a sparse A, in twofold precision
fn product(blocks: &[Block], l: &[Item], x: &BlockMat) -> Sum2 {
    let mut s = Sum2::default();
    for i in l {
        let x = &x[i.block];
        match blocks[i.block] {
            Block::Dense(n) => {
                s.add_product(i.v, x[i.row + i.col * n]);
                if i.row != i.col {
                    s.add_product(i.v, x[i.col + i.row * n]);
                }
            }
            Block::Diag(_) => s.add_product(i.v, x[i.row]),
        }
    }
    s
}

/// C - sum y_i A_i, minus S if that is given, in twofold precision
fn slack(p: &Problem, y: &[f64], s: Option<&BlockMat>, cancel: Cancel) -> Result<BlockMat, Error> {
    let mut out = Vec::with_capacity(p.blocks.len());
    // the matrices are sorted by block: `at` is the place reached in each
    let mut at = vec![0usize; p.mats.len()];
    let mut sums: Vec<Sum2> = Vec::new();
    for (k, b) in p.blocks.iter().enumerate() {
        if k % 64 == 0 {
            poll(cancel)?;
        }
        let len = b.len().ok_or(Error::OutOfMemory)?;
        sums.clear();
        sums.try_reserve_exact(len).map_err(|_| Error::OutOfMemory)?;
        sums.resize(len, Sum2::default());
        for (j, (l, at)) in p.mats.iter().zip(at.iter_mut()).enumerate() {
            while let Some(i) = l.get(*at).filter(|i| i.block == k) {
                let (place, mirror) = match *b {
                    Block::Dense(n) => (i.row + i.col * n, i.col + i.row * n),
                    Block::Diag(_) => (i.row, i.row),
                };
                if j == 0 {
                    sums[place].add(i.v);
                } else {
                    sums[place].add_product(-y[j - 1], i.v);
                }
                sums[mirror] = sums[place];
                *at += 1;
            }
        }
        if let Some(s) = s {
            sums.iter_mut().zip(&s[k]).for_each(|(r, s)| r.add(-s));
        }
        let mut m = zeros(len)?;
        m.iter_mut().zip(&sums).for_each(|(m, r)| *m = r.value());
        out.push(m);
    }
    Ok(out)
}

/// The measures, both objectives, and the larger of |<C, X> - b'y| and |<X, S>|.
fn measure(p: &Problem, d: &Scaled, x: &BlockMat, y: &[f64], s: &BlockMat, cancel: Cancel) -> Result<(Measures, f64, f64, f64), Error> {
    let minus = |mut s: Sum2, v: f64| {
        s.add(-v);
        s.value()
    };
    let rp: Vec<f64> = p.mats[1..].iter().zip(&p.b).map(|(l, b)| minus(product(&p.blocks, l, x), *b)).collect();
    let rd = slack(p, y, Some(s), cancel)?;
    let (mut dobj, mut xs) = (Sum2::default(), Sum2::default());
    p.b.iter().zip(y).for_each(|(b, y)| dobj.add_product(*b, *y));
    x.iter().flatten().zip(s.iter().flatten()).for_each(|(x, s)| xs.add_product(*x, *s));
    let pobj = product(&p.blocks, &p.mats[0], x);
    let mut diff = pobj;
    p.b.iter().zip(y).for_each(|(b, y)| diff.add_product(-*b, *y));
    let (pobj, dobj, xs, diff) = (pobj.value(), dobj.value(), xs.value(), diff.value());
    let bmax = p.b.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let cmax = p.mats[0].iter().fold(0.0f64, |m, v| m.max(v.v.abs()));
    let den = 1.0 + pobj.abs() + dobj.abs();
    let blocks_norm = |a: &BlockMat| a.iter().map(|v| norm(v)).fold(0.0, f64::hypot);
    let scaled: Vec<f64> = rp.iter().zip(&d.anorm).map(|(r, a)| r / a).collect();
    let m = Measures {
        dimacs: [
            norm(&rp) / (1.0 + bmax),
            0.0,
            rd.iter().map(|v| norm(v)).sum::<f64>() / (1.0 + cmax),
            0.0,
            diff / den,
            xs / den,
        ],
        primal_residual: norm(&scaled) / d.beta,
        dual_residual: blocks_norm(&rd) / d.gamma,
        primal_size: blocks_norm(x) / d.beta,
        dual_size: blocks_norm(s) / d.gamma,
    };
    Ok((m, pobj, dobj, diff.abs().max(xs.abs())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::problem::Entry;

    /// minimise c (x1 + 2 x2), a (x1 + x2) = b
    fn simple(c: f64, a: f64, b: f64) -> Problem {
        let e = |mat, row, value| Entry { mat, block: 0, row, col: row, value };
        Problem::new(&[Block::Diag(2)], &[b], &[e(0, 0, c), e(0, 1, 2.0 * c), e(1, 0, a), e(1, 1, a)]).unwrap()
    }
    fn work<'a>(p: &'a Problem) -> Work<'a> {
        let d = scale(p, p.b.len()).unwrap();
        let mut g = Gemm::new().unwrap();
        let gram = independence(&p.blocks, &p.mats, &d, &mut g, &|| false).unwrap();
        Work { blocks: &p.blocks, d, gram, g, cancel: &|| false, n: 2.0, mats: &p.mats, given: &p.b, measurable: true }
    }

    #[test]
    fn residuals_by_hand() {
        // c = 3, a = 4, b = 12: |A| = 4 r, beta = 3 / r, gamma = 3 sqrt 5 with r = sqrt 2. In given units X = (1, 1), y = 1/2,
        // S = (2, 3): A(X) - b = -4, C - A*(y) - S = (-1, 1), <C, X> = 9, b'y = 6, <X, S> = 5
        let p = simple(3.0, 4.0, 12.0);
        let w = work(&p);
        let (r, g) = (2f64.sqrt(), 3.0 * 5f64.sqrt());
        assert!((w.d.beta - 3.0 / r).abs() < 1e-15 && (w.d.gamma - g).abs() < 1e-14);
        let z = Iterate { x: vec![vec![r / 3.0; 2]], y: vec![0.5 * 4.0 * r / g], s: vec![vec![2.0 / g, 3.0 / g]] };
        let q = w.residuals(&z).unwrap();
        let unit = 3.0 / r * g;
        for (got, want) in [(q.rp[0], 1.0 / 3.0), (q.rd[0][0], -1.0 / g), (q.rd[0][1], 1.0 / g), (q.pobj, 9.0 / unit), (q.dobj, 6.0 / unit), (q.xs, 5.0 / unit), (q.e1, 4.0 / 13.0), (q.worst, 1.0 / 3.0)] {
            assert!((got - want).abs() < 1e-14, "{got} {want}");
        }
        // now the gap is the largest measure
        let z = Iterate { x: vec![vec![1.5 * r / 3.0; 2]], y: z.y, s: vec![vec![1.0 / g, 4.0 / g]] };
        let q = w.residuals(&z).unwrap();
        // <C, X> = 13.5, b'y = 6, <X, S> = 7.5
        assert!((q.worst - 7.5 / 20.5).abs() < 1e-14, "{}", q.worst);
    }

    #[test]
    fn a_gap_is_measured_in_the_units_of_the_data() {
        // c = 1e-6: X = (1 - t, t), y = 1e-6, S = (0, 1e-6): <C, X> = 1e-6 (1 + t). In given units the gap 1e-6 t is always
        // below 1e-8, but the optimal value is 1e-6 and not 1e-6 (1 + t)
        let p = simple(1e-6, 1.0, 1.0);
        let mut w = work(&p);
        let (beta, gamma, a) = (w.d.beta, w.d.gamma, w.d.anorm[0]);
        for (t, small) in [(1e-9, true), (3e-8, true), (6e-8, false), (1e-6, false)] {
            let tiny = 1e-20;
            let z = Iterate { x: vec![vec![(1.0 - t) / beta, t / beta]], y: vec![1e-6 * (1.0 - tiny) * a / gamma], s: vec![vec![1e-6 * tiny / gamma, 1e-6 / gamma]] };
            let q = answer(&mut w, &p, &z, &Interior { x: None, y: None }, 1e-8).unwrap();
            // allowed: 1e-8 (|b / a| |C| + 2e-6), |b / a| = 1 / sqrt 2, |C| = 1e-6 sqrt 5: 1e-14 * 3.58
            assert_eq!(q.small, small, "{t}");
            assert!(q.measures.dimacs[4].abs() < 2e-12);
        }
    }

    #[test]
    fn iterates_out_of_range() {
        // beta = |b| / |A| = 3 / sqrt 2, gamma = 3 sqrt 5, a = 4 sqrt 2; the start in given units: X = 20 beta, as |b| = 1
        let p = simple(3.0, 4.0, 12.0);
        let mut w = work(&p);
        let (beta, gamma, a) = (w.d.beta, w.d.gamma, w.d.anorm[0]);
        let r = 2f64.sqrt();
        let z = |x: f64, y: f64, s: f64| Iterate { x: vec![vec![x / beta / r; 2]], y: vec![y * a / gamma], s: vec![vec![s / gamma / r; 2]] };
        for (x, y, s, good) in [(1.0, 1.0, 1.0, true), (0.9e280, 1.0, 1.0, true), (1.1e280, 1.0, 1.0, false), (1.1e-280, 0.0, 1.0, true), (0.9e-280, 1.0, 1.0, false),
            (1.0, 0.9e280, 1.0, true), (1.0, -1.1e280, 1.0, false), (1.0, 1.0, 0.9e280, true), (1.0, 1.0, 1.1e280, false), (1.0, 1.0, 1.1e-280, true), (1.0, 1.0, 0.9e-280, false)] {
            assert_eq!(fits(&w, &z(x, y, s)), good, "{x:e} {y:e} {s:e}");
        }
        let inside = Interior { x: None, y: None };
        let mut go = |z: Option<Iterate>| best_answer(&mut w, &p, z, &inside, 1e-8).unwrap();
        let begin = go(None);
        assert!(begin.sound && begin.y == [0.0]);
        // an iterate that can be returned; then S = 0 beside an S = C - A*(y) that is not psd, an infinite y, an infinite X
        let good = go(Some(z(3.0, 0.5, 1.0)));
        assert!(good.sound && (good.y[0] - 0.5).abs() < 1e-15);
        for bad in [z(3.0, 5.0, 0.0), z(3.0, f64::INFINITY, 1.0), z(f64::INFINITY, 0.5, 1.0)] {
            let got = go(Some(bad));
            assert!(got.sound && (&got.x, &got.y, &got.s) == (&begin.x, &begin.y, &begin.s));
        }
    }

    #[test]
    fn right_side_by_hand() {
        // A = (1, 1) / r, b = 1 in scaled units, r = sqrt 2; S^-1 = (1/2, 1/4), X Rd = (2, 1), corr = (0, 2), mu = 1/10:
        // 1 - (3/4) / (10 r) + (2/2 + 3/4) / r = 1 + 1.675 / r; without corr 1 + 1.175 / r, also without mu 1 + 1.25 / r
        let p = simple(3.0, 4.0, 12.0);
        let mut w = work(&p);
        let mut r = w.residuals(&Iterate { x: vec![vec![1.0; 2]], y: vec![0.0], s: vec![vec![1.0; 2]] }).unwrap();
        let (si, xrd, corr) = (vec![vec![0.5, 0.25]], vec![vec![2.0, 1.0]], vec![vec![0.0, 2.0]]);
        for (frozen, b) in [(None, 1.0), (Some(vec![5.0]), 5.0)] {
            r.frozen = frozen;
            for (corr, mu, want) in [(Some(&corr), 0.1, 1.675), (None, 0.1, 1.175), (None, 0.0, 1.25)] {
                let got = right_side(&mut w, &r, &si, &xrd, corr, mu).unwrap();
                assert!((got[0] - b - want / 2f64.sqrt()).abs() < 1e-14, "{got:?} {b} {want}");
            }
        }
    }

    #[test]
    fn a_singular_schur_complement() {
        // [[1, 1], [1, 1]]: with the diagonal times 1 + t the second pivot is 2 t (t = 1e-15 in doubles: 5 2^-52, up to rounding)
        let mut f = Factor::new(2).unwrap();
        f.a.copy_from_slice(&[1.0, 1.0, 0.0, 1.0]);
        assert_eq!(f.factor(&mut Gemm::new().unwrap(), &|| false), Ok(true));
        assert!(f.a[3] > 4e-8 && f.a[3] < 5e-8, "{:e}", f.a[3]);
        // and a matrix that is not semidefinite is given up
        f.a.copy_from_slice(&[1.0, 2.0, 0.0, 1.0]);
        assert_eq!(f.factor(&mut Gemm::new().unwrap(), &|| false), Ok(false));
    }

    #[test]
    fn steps_by_hand() {
        let p = simple(3.0, 4.0, 12.0);
        let mut w = work(&p);
        let one = vec![vec![1.0; 2]];
        // 1 - t > 0 for t = 1.2, 0.96; t = 2, 1.6, 1.28, 1.024, 0.8192
        for (t0, want) in [(0.5, 0.5), (1.2, 0.96), (2.0, 0.8192)] {
            let (t, z) = take(&mut w, &one, &vec![vec![-1.0, 0.0]], t0).unwrap();
            let (x, l) = z.unwrap();
            assert!((t - want).abs() < 1e-15 && (x[0][0] - (1.0 - want)).abs() < 1e-15 && x[0][1] == 1.0 && (l[0][0] * l[0][0] - x[0][0]).abs() < 1e-15, "{t}");
        }
        // A = (1, 1) / r, r = sqrt 2: A(X) changes by e with X + e (1, 1) / r. For e = -r / 2 the boundary is at twice that, and
        // a tenth of the way is 1/5 of it: X = 1 - 1/10. For e = -r / 100 all of it is done, for e > 0 too
        let r = 2f64.sqrt();
        for (e, want) in [(-0.5 * r, 0.9), (-0.01 * r, 0.99), (3.0 * r, 4.0)] {
            let (x, _) = undo(&mut w, &one, &one, &[e]).unwrap().unwrap();
            assert!(x[0].iter().all(|v| (v - want).abs() < 1e-14), "{e} {x:?}");
        }
        assert!(undo(&mut w, &one, &one, &[0.0]).unwrap().is_none());
        // the better iterate: outside the tolerance the largest measure, inside it the smaller risk
        assert_eq!((merit(0.5, 9.0, 1e-2), merit(1e-3, 3.0, 1e-2), merit(1e-2, 0.25, 1e-2)), (0.5, 0.0075, 0.002));
    }

    #[test]
    fn a_direction_is_refined() {
        // X = (1, 2), S = (3, 1), y = 0. With a factor of M that is wrong by 1 in 1000 the refinement through M must still give
        // A(X + dX) = b, A*(dy) + dS = C - S, and dX + X dS / S = mu / S - X, up to 1e-3 cubed at the start of the last round
        let p = simple(3.0, 4.0, 12.0);
        let mut w = work(&p);
        let z = Iterate { x: vec![vec![1.0, 2.0]], y: vec![0.0], s: vec![vec![3.0, 1.0]] };
        let r = w.residuals(&z).unwrap();
        let si = vec![vec![1.0 / 3.0, 1.0]];
        let xrd = w.mul(&z.x, &r.rd).unwrap();
        // M = (1/3 + 2) / 2
        let mut f = Factor::new(1).unwrap();
        f.a[0] = 7.0 / 6.0 * 1.001;
        assert_eq!(f.factor(&mut Gemm::new().unwrap(), &|| false), Ok(true));
        let (dx, dy, ds) = direction(&mut w, &z, &r, &si, &f, &xrd, None, 0.1).unwrap();
        let q = 0.5f64.sqrt();
        assert!((q * (3.0 + dx[0][0] + dx[0][1]) - 1.0).abs() < 1e-11, "{dx:?}");
        for i in 0..2 {
            assert!((q * dy[0] + ds[0][i] - w.d.c[0][i] + z.s[0][i]).abs() < 1e-14);
            assert!((dx[0][i] + (z.x[0][i] * ds[0][i] - 0.1) / z.s[0][i] + z.x[0][i]).abs() < 1e-14);
        }
    }

    #[test]
    fn a_value_far_from_the_bounds_is_not_optimal() {
        // minimise x1 + x2 + x3, 1e-9 x1 - x2 = 1e-9, x3 = 1: the optimum is 2, at (1, 0, 1). The point (0, 0, 1) with y = (0, 1)
        // is within all tolerances with the value 1; beside interior points on both sides the bound from above is missing
        let e = |mat, row, value| Entry { mat, block: 0, row, col: row, value };
        let p = Problem::new(&[Block::Diag(3)], &[1e-9, 1.0], &[e(0, 0, 1.0), e(0, 1, 1.0), e(0, 2, 1.0), e(1, 0, 1e-9), e(1, 1, -1.0), e(2, 2, 1.0)]).unwrap();
        let mut w = work(&p);
        let (beta, gamma) = (w.d.beta, w.d.gamma);
        let unit = |x: [f64; 3], s: f64| vec![x.iter().map(|v| v / s).collect::<Vec<_>>()];
        let tiny = 1e-10;
        let z = Iterate { x: unit([tiny, tiny, 1.0], beta), y: vec![0.0, (1.0 - tiny) / gamma], s: unit([1.0, 1.0, tiny], gamma) };
        let inside = Interior { x: Some(unit([1e3, 1e-9 * 999.0, 1.0], beta)), y: Some(vec![0.0, 0.0]) };
        let a = answer(&mut w, &p, &z, &inside, 1e-8).unwrap();
        assert!(a.small && !a.optimal && (a.primal_objective - 1.0).abs() < 1e-8, "{} {} {}", a.small, a.optimal, a.primal_objective);
    }

    #[test]
    fn margin_by_hand() {
        // x1 = 3, x1 + x2 = 7 has the one point (3, 4); beta = |(3, 7 / sqrt 2)|. Twice the distance, and 1e-14 |X|
        let e = |mat, row, value| Entry { mat, block: 0, row, col: row, value };
        let p = Problem::new(&[Block::Diag(2)], &[3.0, 7.0], &[e(1, 0, 1.0), e(2, 0, 1.0), e(2, 1, 1.0)]).unwrap();
        let w = work(&p);
        let beta = 33.5f64.sqrt();
        for (x, distance) in [([3.0, 5.0], 1.0), ([4.0, 4.0], 1.0), ([0.0, 0.0], 5.0), ([9.0, -4.0], 10.0)] {
            let got = margin(&w, &vec![x.iter().map(|v| v / beta).collect()]);
            assert!((got * beta / (2.0 * distance) - 1.0).abs() < 1e-13, "{x:?} {got}");
        }
        let got = margin(&w, &vec![vec![3.0 / beta, 4.0 / beta]]) * beta;
        assert!(got >= 5e-14 && got < 6e-14, "{got:e}");
    }

    #[test]
    fn certificates_whose_terms_cancel() {
        // t of size 1e11: the rounding of the elements is about 1e-5, and b'y = 1 or <C, X> = -1 can't be met to 1e-6. Such a
        // certificate must not be returned (at the tolerance 1e-2 nothing else stops it)
        let e = |mat, row, value| Entry { mat, block: 0, row, col: row, value };
        let mut met = [0; 2];
        for k in 0..400 {
            for (size, exact) in [(1e3, true), (1e11, false)] {
                let t = size * (1.0 + 0.00137 * k as f64);
                // 3 x1 = 3, x1 + x2 / 1000 = 1 - 1/t; y = (t / 3, 1/1000 - t), so that -A*(y) = (-1/1000, ..) proves nothing
                let p = Problem::new(&[Block::Diag(2)], &[3.0, 1.0 - 1.0 / t], &[e(1, 0, 3.0), e(2, 0, 1.0), e(2, 1, 1e-3)]).unwrap();
                let mut w = work(&p);
                let scale = |y: f64, i: usize| y * w.d.anorm[i] / w.d.gamma;
                let z = Iterate { x: vec![vec![1.0; 2]], y: vec![scale(t / 3.0, 0), scale(1e-3 - t, 1)], s: vec![vec![1.0; 2]] };
                let r = w.residuals(&z).unwrap();
                let c = primal_certificate(&mut w, &p, &z, &r, 1e-2).unwrap();
                assert!(c.is_some() || !exact);
                if let Some(Certificate::Primal { y, proved, .. }) = c {
                    let mut by = Sum2::default();
                    p.b.iter().zip(&y).for_each(|(b, y)| by.add_product(*b, *y));
                    assert!(!proved && (by.value() - 1.0).abs() <= 1e-6, "{t} {}", by.value());
                    met[0] += 1;
                }
                // minimise 3 x1 - (1 + 1/t) x2, 3 x1 - x2 = 0: X = (t, 3 t) / 3
                let p = Problem::new(&[Block::Diag(2)], &[0.0], &[e(0, 0, 3.0), e(0, 1, -1.0 - 1.0 / t), e(1, 0, 3.0), e(1, 1, -1.0)]).unwrap();
                let mut w = work(&p);
                let z = Iterate { x: vec![vec![t / 3.0, t]], y: vec![0.0], s: vec![vec![1.0; 2]] };
                let r = w.residuals(&z).unwrap();
                let c = dual_certificate(&mut w, &p, &z, &r, 1e-2).unwrap();
                assert!(c.is_some() || !exact);
                if let Some(Certificate::Dual { x, .. }) = c {
                    assert!((product(&p.blocks, &p.mats[0], &x).value() + 1.0).abs() <= 1e-6, "{t}");
                    met[1] += 1;
                }
            }
        }
        assert!(met[0] >= 400 && met[1] >= 400);
    }
}
