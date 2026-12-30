//! The trust-region Levenberg-Marquardt iteration (More 1978) for min sum s^2 rho((r_i/s)^2) in a box,
//! with an active set for the bounds and the geodesic acceleration of Transtrum and Sethna as an option.

use crate::linalg::{dot, norm, qr, reflect_back, svd, Matrix, Svd};
use crate::Error;

/// Loss functions rho(z) of z = (r/s)^2, all with rho(0) = 0 and rho'(0) = 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Loss {
    /// rho = z: least squares.
    Squared,
    /// rho = 2 (sqrt(1 + z) - 1).
    SoftL1,
    /// rho = z for z <= 1, else 2 sqrt(z) - 1.
    Huber,
    /// rho = ln(1 + z).
    Cauchy,
    /// rho = (1 - (1 - z)^3)/3 for z <= 1, else 1/3 (Tukey's biweight).
    Bisquare,
}

impl Loss {
    /// rho, rho', rho'' at z >= 0.
    pub fn at(self, z: f64) -> [f64; 3] {
        match self {
            Loss::Squared => [z, 1.0, 0.0],
            Loss::SoftL1 => {
                let t = (1.0 + z).sqrt();
                [2.0 * z / (t + 1.0), 1.0 / t, -0.5 / (t * t * t)]
            }
            Loss::Huber if z <= 1.0 => [z, 1.0, 0.0],
            Loss::Huber => {
                let t = z.sqrt();
                [2.0 * t - 1.0, 1.0 / t, -0.5 / (z * t)]
            }
            Loss::Cauchy => {
                let t = 1.0 / (1.0 + z);
                [z.ln_1p(), t, -t * t]
            }
            Loss::Bisquare if z <= 1.0 => {
                let t = 1.0 - z;
                [z * (1.0 - z + z * z / 3.0), t * t, -2.0 * t]
            }
            Loss::Bisquare => [1.0 / 3.0, 0.0, 0.0],
        }
    }
    /// The usual tuning constant (in units of the standard deviation) for this loss.
    pub fn tuning(self) -> f64 {
        match self {
            Loss::Squared | Loss::SoftL1 => 1.0,
            Loss::Huber => 1.345,
            Loss::Cauchy => 2.385,
            Loss::Bisquare => 4.685,
        }
    }
}

/// A residual vector r(t) with its Jacobian.
pub(crate) trait Residuals {
    fn len(&self) -> usize;
    fn dim(&self) -> usize;
    /// False if a residual is not finite.
    fn resid(&mut self, t: &[f64], r: &mut [f64]) -> Result<bool, Error>;
    /// `r` holds the residuals at `t`; `None` if a derivative is not finite.
    fn jac(&mut self, t: &[f64], r: &[f64]) -> Result<Option<Matrix>, Error>;
    /// Forget the difference steps; false if there are none.
    fn refresh(&mut self) -> bool;
}

/// How good a point is as a stationary point of the problem.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Certificate {
    /// The relative offset of Bates and Watts: (|r_T|/sqrt(p)) / (|r_N|/sqrt(n - p)), where r_T is the
    /// component of the residual vector in the tangent space (of the parameters free to move) and r_N the
    /// one orthogonal to it. NaN when n <= p, and when no parameter has any effect (rank 0).
    pub relative_offset: f64,
    /// cos of the angle between residual vector and tangent space: |r_T| / |r|.
    pub cos_angle: f64,
    /// max over the free parameters of |J_j' r| / (|J_j| |r|): the scaled projected gradient.
    pub scaled_gradient: f64,
    /// Rounding errors of the residuals explain r_T: errors e of the rows with J'e = J'r exist whose size is, in the root
    /// mean square, not above 4 eps (|y_i| + |f_i| + sum_k |b_k df_i/db_k|)/sy_i. J is the Jacobian in use: the errors of a derivative by
    /// differences are not in this judgement.
    pub at_rounding_level: bool,
}

impl Certificate {
    /// The point passes: relative offset below `tol`, or nothing left but rounding errors.
    pub fn passes(&self, tol: f64) -> bool {
        self.at_rounding_level || self.relative_offset < tol || (self.relative_offset.is_nan() && self.cos_angle < tol)
    }
}

/// The Jacobian at a point, with unit columns, factored: J diag(1/size) = Q R, R = U S V'.
pub(crate) struct Factored {
    /// The norms of the columns of J (1 for a zero column).
    pub size: Vec<f64>,
    r: Matrix,
    /// The first p entries of Q'r.
    qtr: Vec<f64>,
    /// The norm of the part of r orthogonal to the range of Q.
    rest: f64,
    pub svd: Svd,
    /// The number of rows.
    n: usize,
    /// The reflectors that make up Q.
    q: Matrix,
}

pub(crate) fn factor(mut j: Matrix, r: &[f64], stop: &dyn Fn() -> bool) -> Result<Factored, Error> {
    let (n, p) = (j.rows, j.cols);
    let size: Vec<f64> = (0..p).map(|k| norm(j.col(k))).map(|s| if s > 0.0 { s } else { 1.0 }).collect();
    let mut rhs = r.to_vec();
    if j.rows < p {
        let mut k = Matrix::zeros(p, p)?;
        for c in 0..p {
            k.col_mut(c)[..j.rows].copy_from_slice(j.col(c));
        }
        rhs.resize(p, 0.0);
        j = k;
    }
    for (k, s) in size.iter().enumerate() {
        for v in j.col_mut(k) {
            *v /= s;
        }
    }
    let r = qr(&mut j, &mut rhs, stop)?;
    let svd = svd(&r, stop)?;
    let rest = norm(&rhs[p..]);
    rhs.truncate(p);
    Ok(Factored { size, r, qtr: rhs, rest, svd, n, q: j })
}

/// A singular value counts only above this multiple of what the estimated errors of the columns can make of a 0.
const DOUBT: f64 = 3.0;

impl Factored {
    /// Rank at the relative tolerance `tol`, which counts as at least max(n, p) eps: below that there is noise only.
    /// `errors` holds the norms of the errors of the columns of J: they move a singular value of the scaled matrix by at most the
    /// root of the sum of (error/size)^2, so that one below that may be 0.
    pub fn rank(&self, tol: f64, errors: &[f64]) -> usize {
        let tol = tol.max(self.n.max(self.svd.s.len()) as f64 * f64::EPSILON);
        let doubt = DOUBT * norm(&errors.iter().zip(&self.size).map(|(e, s)| e / s).collect::<Vec<_>>());
        self.svd.s.iter().take(self.n).take_while(|&&s| s > tol * self.svd.s[0] && s > doubt).count()
    }

    /// Component of Q'r along the left singular vector m.
    pub fn projection(&self, m: usize) -> f64 {
        dot(self.svd.u.col(m), &self.qtr)
    }

    /// Can errors of r of the sizes `u`, row by row, explain the part of r in the range of J? Among the errors with the same part in
    /// that range the least is taken, in the root mean square of its entries in units of `u`. `rank` directions count.
    pub fn explained(&self, u: &[f64], rank: usize, stop: &dyn Fn() -> bool) -> Result<bool, Error> {
        let z: Vec<f64> = (0..rank).map(|m| self.projection(m)).collect();
        let (n, len) = (self.n, norm(&z));
        if len == 0.0 {
            return Ok(true);
        }
        // what cannot be, by the size of the rows alone, needs no work
        if len > ((n * rank) as f64).sqrt() * norm(u) {
            return Ok(false);
        }
        // the rows u_i U_i: z = A'e, least |e|
        let mut a = Matrix::zeros(n.max(rank), rank)?;
        for m in 0..rank {
            if stop() {
                return Err(Error::Cancelled);
            }
            let mut left = self.svd.u.col(m).to_vec();
            left.resize(self.q.rows, 0.0);
            reflect_back(&self.q, &mut left);
            for ((a, l), u) in a.col_mut(m).iter_mut().zip(&left[..n]).zip(u) {
                *a = l * u;
            }
        }
        let r = qr(&mut a, &mut vec![0.0; n.max(rank)], stop)?;
        let sv = svd(&r, stop)?;
        let e: Vec<f64> = (0..rank)
            .map(|m| {
                let t = dot(sv.v.col(m), &z);
                if t == 0.0 { 0.0 } else { t / sv.s[m] }
            })
            .collect();
        Ok(norm(&e) <= (n as f64).sqrt())
    }

    /// The certificate and the rank. `errors` holds the errors of the columns, `u` the rounding errors of r, `whole` the
    /// residuals before any reweighting with their rounding errors.
    pub fn certificate(&self, tol: f64, errors: &[f64], u: &[f64], whole: (&[f64], &[f64]), stop: &dyn Fn() -> bool) -> Result<(Certificate, usize), Error> {
        let (n, p) = (self.n, self.qtr.len());
        if p == 0 {
            return Ok((Certificate { relative_offset: 0.0, cos_angle: 0.0, scaled_gradient: 0.0, at_rounding_level: false }, 0));
        }
        let rank = self.rank(tol, errors);
        if rank == 0 {
            // no direction can be judged; only a fit without residuals needs no judgement
            let c = Certificate { relative_offset: f64::NAN, cos_angle: f64::NAN, scaled_gradient: f64::NAN, at_rounding_level: within(whole.0, whole.1) };
            return Ok((c, 0));
        }
        let z: Vec<f64> = (0..rank).map(|k| self.projection(k)).collect();
        let tangent = norm(&z);
        let len = self.rest.hypot(norm(&self.qtr));
        // the normal part: what the QR left over, and the directions given up by the rank decision
        // (a direction of singular value 0 has no column in U, so it is what remains of Q'r)
        let mut left = self.qtr.clone();
        for (m, z) in z.iter().enumerate() {
            left.iter_mut().zip(self.svd.u.col(m)).for_each(|(x, u)| *x -= z * u);
        }
        let normal = if rank == p { self.rest } else { self.rest.hypot(norm(&left)) };
        let grad = (0..p).map(|k| dot(self.r.col(k), &self.qtr).abs()).fold(0.0, f64::max);
        let over = |x: f64| if x == 0.0 { 0.0 } else { x / len };
        let relative_offset = if n > rank {
            if tangent == 0.0 {
                0.0
            } else {
                (tangent / (rank as f64).sqrt()) / (normal / ((n - rank) as f64).sqrt())
            }
        } else {
            f64::NAN
        };
        // a sum of squares that is 0 cannot be made smaller
        let at_rounding_level = dot(whole.0, whole.0) == 0.0 || self.explained(u, rank, stop)?;
        Ok((Certificate { relative_offset, cos_angle: over(tangent), scaled_gradient: over(grad), at_rounding_level }, rank))
    }
}

/// Is r, measured by its rounding errors u row by row, at most 1 in the root mean square?
pub(crate) fn within(r: &[f64], u: &[f64]) -> bool {
    let e: Vec<f64> = r.iter().zip(u).map(|(r, u)| if *r == 0.0 { 0.0 } else { r / u }).collect();
    norm(&e) <= (r.len() as f64).sqrt()
}

#[derive(Clone, Copy)]
pub(crate) struct Settings<'a> {
    pub loss: Loss,
    /// The scale s of the loss, in the units of r.
    pub scale: f64,
    pub geodesic: bool,
    pub max_iter: usize,
    /// First trust radius, as a multiple of |D t|.
    pub radius: f64,
    /// The rounding errors in r, row by row.
    pub floor: &'a [f64],
    pub bounds: Option<&'a [(f64, f64)]>,
    pub stop: &'a dyn Fn() -> bool,
}

pub(crate) struct Outcome {
    pub t: Vec<f64>,
    pub iterations: usize,
    /// The limit on iterations ended the search.
    pub exhausted: bool,
}

/// sum s^2 rho((r/s)^2); infinite if it overflows.
pub(crate) fn cost(r: &[f64], loss: Loss, scale: f64) -> f64 {
    if loss == Loss::Squared {
        return dot(r, r);
    }
    r.iter().map(|v| loss.at((v / scale) * (v / scale))[0]).sum::<f64>() * scale * scale
}

/// Scale rows so that the Gauss-Newton model of |r~|^2 has the gradient of the cost and, up to the lifting
/// of small or negative weights, its curvature in r (SPEC.md, section 3).
/// The rounding errors `u` of r are scaled along, so that they enter the gradient as they should.
pub(crate) fn reweight(j: &mut Matrix, r: &mut [f64], u: &mut [f64], loss: Loss, scale: f64) {
    if loss == Loss::Squared {
        return;
    }
    for i in 0..r.len() {
        let z = (r[i] / scale) * (r[i] / scale);
        let [_, d, dd] = loss.at(z);
        if d <= 0.0 {
            (r[i], u[i]) = (0.0, 0.0);
            for c in 0..j.cols {
                j.data[c * j.rows + i] = 0.0;
            }
            continue;
        }
        let h = (d + 2.0 * dd * z).max(0.01 * d).sqrt();
        r[i] *= d / h;
        u[i] *= h;
        for c in 0..j.cols {
            j.data[c * j.rows + i] *= h;
        }
    }
}

/// min |z + diag(s) q| subject to |q| <= delta, for the coordinates q; returns q and the multiplier.
fn trust_step(s: &[f64], z: &[f64], delta: f64) -> (Vec<f64>, f64) {
    let p = s.len();
    let cut = s.first().map_or(0.0, |s0| s0 * p as f64 * f64::EPSILON);
    let at = |a: f64| -> Vec<f64> {
        s.iter().zip(z).map(|(&s, &z)| if s <= cut { 0.0 } else { -z * s / (s * s + a) }).collect()
    };
    let q = at(0.0);
    if norm(&q) <= delta || delta <= 0.0 {
        return (q, 0.0);
    }
    // phi(a) = |q(a)| - delta is convex and decreasing: Hebden's iteration with safeguards (More, (5.5))
    let slope = |a: f64, q: &[f64]| -> f64 {
        let len = norm(q);
        -s.iter().zip(q).filter(|(&s, _)| s > cut).map(|(&s, &q)| (q / len) * (q / (s * s + a))).sum::<f64>()
    };
    let g = norm(&s.iter().zip(z).map(|(s, z)| s * z).collect::<Vec<_>>());
    let mut hi = g / delta;
    let mut lo = ((norm(&q) - delta) / -slope(0.0, &q)).max(0.0);
    if !lo.is_finite() {
        lo = 0.0;
    }
    let mut a = lo;
    let mut best = q;
    for _ in 0..40 {
        if !(a > lo && a < hi) {
            a = (0.001 * hi).max((lo * hi).sqrt());
        }
        best = at(a);
        let len = norm(&best);
        let phi = len - delta;
        if phi.abs() <= 0.1 * delta {
            break;
        }
        if phi < 0.0 {
            hi = a;
        } else {
            lo = a;
        }
        a -= (len / delta) * (phi / slope(a, &best));
    }
    (best, a)
}

/// The step of the subproblem: min |r + J d| over |D d| <= delta and lo <= t + d <= hi (approximately: the
/// bounds that the step hits are fixed there, and the rest is solved again). Returns d and J d in the
/// coordinates of Q, and the multiplier.
struct Step {
    d: Vec<f64>,
    jd: Vec<f64>,
    lambda: f64,
    /// The bound that a parameter reaches by this step: t + d may miss it by a rounding error.
    hit: Vec<Option<f64>>,
}

fn subproblem(f: &Factored, frozen: &[bool], weight: &[f64], t: &[f64], bounds: Option<&[(f64, f64)]>, delta: f64, stop: &dyn Fn() -> bool) -> Result<Step, Error> {
    let p = t.len();
    let mut fixed = frozen.to_vec();
    let mut d = vec![0.0; p];
    let mut lambda = 0.0;
    let mut wall = vec![None; p];
    for _round in 0..=p {
        let free: Vec<usize> = (0..p).filter(|&k| !fixed[k]).collect();
        // residual in the coordinates of Q, with the fixed part of the step taken
        let mut rhs = f.qtr.clone();
        for k in (0..p).filter(|&k| fixed[k] && d[k] != 0.0) {
            for (x, y) in rhs.iter_mut().zip(f.r.col(k)) {
                *x += y * d[k] * f.size[k];
            }
        }
        if !free.is_empty() {
            let whole = free.len() == p && (0..p).all(|k| f.size[k] == weight[k]);
            let small;
            let sv = if whole {
                &f.svd
            } else {
                let mut a = Matrix::zeros(p, p)?;
                for (c, &k) in free.iter().enumerate() {
                    for (x, y) in a.col_mut(c).iter_mut().zip(f.r.col(k)) {
                        *x = y * (f.size[k] / weight[k]);
                    }
                }
                small = svd(&a, stop)?;
                &small
            };
            let z: Vec<f64> = (0..p).map(|k| dot(sv.u.col(k), &rhs)).collect();
            let used2: f64 = (0..p).filter(|&k| fixed[k]).map(|k| (d[k] * weight[k]).powi(2)).sum();
            let room = if used2 == 0.0 { delta } else { (delta * delta - used2).max(0.01 * delta * delta).sqrt() };
            let (q, a) = trust_step(&sv.s, &z, room);
            lambda = a;
            for (c, &k) in free.iter().enumerate() {
                d[k] = (0..p).map(|m| sv.v.get(c, m) * q[m]).sum::<f64>() / weight[k];
            }
        }
        let mut hit = false;
        if let Some(w) = bounds {
            for &k in &free {
                let (lo, hi) = w[k];
                if t[k] + d[k] < lo {
                    d[k] = lo - t[k];
                    wall[k] = Some(lo);
                } else if t[k] + d[k] > hi {
                    d[k] = hi - t[k];
                    wall[k] = Some(hi);
                } else {
                    continue;
                }
                fixed[k] = true;
                hit = true;
            }
        }
        if !hit {
            break;
        }
    }
    let mut jd = vec![0.0; p];
    for k in 0..p {
        for (x, y) in jd.iter_mut().zip(f.r.col(k)) {
            *x += y * (d[k] * f.size[k]);
        }
    }
    Ok(Step { d, jd, lambda, hit: wall })
}

/// Which parameters sit at a bound that the gradient pushes them against.
pub(crate) fn active(t: &[f64], grad: &[f64], bounds: Option<&[(f64, f64)]>) -> Vec<bool> {
    let Some(w) = bounds else { return vec![false; t.len()] };
    (0..t.len()).map(|k| (t[k] <= w[k].0 && grad[k] > 0.0) || (t[k] >= w[k].1 && grad[k] < 0.0)).collect()
}

/// J'r, by columns, computed so that nothing overflows needlessly.
pub(crate) fn gradient(j: &Matrix, r: &[f64]) -> Vec<f64> {
    (0..j.cols).map(|k| dot(j.col(k), r)).collect()
}

/// Minimise from `start`, which must lie inside the bounds and have finite residuals and derivatives.
pub(crate) fn minimise(f: &mut dyn Residuals, start: &[f64], set: &Settings) -> Result<Outcome, Error> {
    let first = descend(f, start, set)?;
    // the difference steps may date from far away: once more with new ones, unless there are none
    if first.exhausted || first.t.is_empty() || !f.refresh() {
        return Ok(first);
    }
    let left = Settings { max_iter: (set.max_iter - first.iterations).max(1), ..*set };
    match descend(f, &first.t, &left) {
        Ok(last) => Ok(Outcome { iterations: first.iterations + last.iterations, ..last }),
        Err(Error::NonFiniteStart) => Ok(first),
        Err(e) => Err(e),
    }
}

fn descend(f: &mut dyn Residuals, start: &[f64], set: &Settings) -> Result<Outcome, Error> {
    let (n, p) = (f.len(), f.dim());
    let mut t = start.to_vec();
    let mut r = vec![0.0; n];
    if !f.resid(&t, &mut r)? {
        return Err(Error::NonFiniteStart);
    }
    let mut c = cost(&r, set.loss, set.scale);
    if !c.is_finite() {
        return Err(Error::NonFiniteStart);
    }
    if p == 0 {
        return Ok(Outcome { t, iterations: 0, exhausted: false });
    }
    let mut j = f.jac(&t, &r)?.ok_or(Error::NonFiniteStart)?;
    let mut weight = vec![0.0f64; p];
    let mut delta = 0.0;
    let mut polished = 0;
    let mut offset_before = f64::INFINITY;
    let mut trial = vec![0.0; p];
    let mut rt = vec![0.0; n];
    // how many steps in a row went towards a bound of each parameter
    let mut towards = vec![0u8; p];
    for iteration in 0..set.max_iter {
        // the weighted model at t
        // (j itself is only needed again for the acceleration)
        let mut jw = if set.geodesic { j.clone() } else { std::mem::replace(&mut j, Matrix::zeros(0, 0)?) };
        let (mut rw, mut uw) = (r.clone(), set.floor.to_vec());
        reweight(&mut jw, &mut rw, &mut uw, set.loss, set.scale);
        let frozen = active(&t, &gradient(&jw, &rw), set.bounds);
        let fac = factor(jw, &rw, set.stop)?;
        for (w, s) in weight.iter_mut().zip(&fac.size) {
            *w = w.max(*s);
        }
        let scaled = |v: &[f64]| norm(&v.iter().zip(&weight).map(|(x, w)| x * w).collect::<Vec<_>>());
        if delta == 0.0 {
            let len = scaled(&t);
            delta = if len > 0.0 && len.is_finite() { set.radius * len } else { set.radius };
        }
        // the full Gauss-Newton step in the free variables; its J d is the tangent part of the residual
        let gn = subproblem(&fac, &frozen, &weight, &t, set.bounds, f64::INFINITY, set.stop)?;
        let tangent = norm(&gn.jd);
        let len = norm(&rw);
        for u in &mut uw {
            *u *= 0.1;
        }
        let done = tangent <= 1e-11 * len || frozen.iter().all(|f| !f) && fac.explained(&uw, p.min(n), set.stop)?;
        // a step that reaches a bound is made however short it is: a parameter a rounding error away from its bound is not free
        let lands = gn.hit.iter().zip(&t).any(|(h, t)| h.is_some_and(|h| h != *t));
        if done && !lands {
            return Ok(Outcome { t, iterations: iteration, exhausted: false });
        }
        // below this, the change of the cost is lost in the errors of the values: polish by plain steps, judged by
        // the tangent part itself
        let lost = r.iter().zip(set.floor).map(|(r, u)| r.abs() * u).sum::<f64>();
        let fine = done || tangent * tangent <= (1e-13 * c + 0.1 * lost).max(f64::MIN_POSITIVE);
        if fine {
            if polished >= 60 || tangent >= 0.9 * offset_before {
                return Ok(Outcome { t, iterations: iteration, exhausted: false });
            }
            polished += 1;
            offset_before = tangent;
        }
        let mut accepted = false;
        let mut refused = false;
        for _attempt in 0..200 {
            let step = if fine { None } else { Some(subproblem(&fac, &frozen, &weight, &t, set.bounds, delta, set.stop)?) };
            let step = step.as_ref().unwrap_or(&gn);
            let mut d = step.d.clone();
            let dlen = scaled(&d);
            if set.geodesic && !fine && dlen > 0.0 {
                if let Some(a) = acceleration(f, &t, &r, &j, &fac, step, &weight, set)? {
                    let alen = scaled(&a);
                    if 2.0 * alen <= 0.75 * dlen {
                        for (x, y) in d.iter_mut().zip(&a) {
                            *x += 0.5 * y;
                        }
                    }
                }
            }
            for k in 0..p {
                trial[k] = match step.hit[k] {
                    // The first steps to a bound end nine tenths of the way there: on it a model may have no derivative with
                    // respect to another parameter (k in x^n / (k^n + x^n) at k = 0), and the search would stay there.
                    Some(b) if !fine && towards[k] < 4 => t[k] + 0.9 * (b - t[k]),
                    Some(b) => b,
                    None => t[k] + d[k],
                };
                if let Some(w) = set.bounds {
                    trial[k] = trial[k].clamp(w[k].0, w[k].1);
                    if frozen[k] {
                        trial[k] = t[k];
                    }
                }
            }
            if dlen == 0.0 || (trial == t && (fine || refused || step.lambda == 0.0)) {
                return Ok(Outcome { t, iterations: iteration, exhausted: false });
            }
            // predicted decrease: |r|^2 - |r + J d|^2 = -J d . (2 r + J d)
            let predicted = -step.jd.iter().zip(&fac.qtr).map(|(x, q)| x * (2.0 * q + x)).sum::<f64>();
            if !fine && !refused && step.lambda > 0.0 && predicted <= 1e-14 * c {
                // the radius (after a start of tiny numbers) is so small that the cost cannot show the decrease
                delta *= 100.0;
                continue;
            }
            let ok = trial.iter().all(|v| v.is_finite()) && f.resid(&trial, &mut rt)?;
            let ct = if ok { cost(&rt, set.loss, set.scale) } else { f64::INFINITY };
            let actual = c - ct;
            let ratio = if ct.is_finite() && predicted > 0.0 { actual / predicted } else { -1.0 };
            let good = if fine { ct.is_finite() && actual >= -(1e-12 * c + 2.0 * lost) } else { ratio > 1e-4 };
            if ratio < 0.25 && !fine {
                let shrink = if ct.is_finite() && ct < 100.0 * c {
                    // the minimiser of the parabola through the cost at both ends with the slope at t
                    let g = step.jd.iter().zip(&fac.qtr).map(|(x, q)| x * q).sum::<f64>();
                    (if actual >= 0.0 { 0.5 } else { g / (2.0 * g + actual) }).clamp(0.1, 0.5)
                } else {
                    0.1
                };
                delta = shrink * delta.min(10.0 * dlen);
            } else if (ratio >= 0.75 || step.lambda == 0.0) && !fine {
                delta = delta.max(2.0 * dlen);
            }
            if good {
                if let Some(jt) = f.jac(&trial, &rt)? {
                    j = jt;
                    std::mem::swap(&mut t, &mut trial);
                    std::mem::swap(&mut r, &mut rt);
                    c = ct;
                    for (n, hit) in towards.iter_mut().zip(&step.hit) {
                        *n = if hit.is_some() { n.saturating_add(1) } else { 0 };
                    }
                    accepted = true;
                    break;
                }
                delta = 0.1 * delta.min(10.0 * dlen);
            }
            refused = true;
            if fine {
                break;
            }
            if delta <= 1e-15 * scaled(&t) || delta == 0.0 {
                break;
            }
        }
        if !accepted {
            return Ok(Outcome { t, iterations: iteration, exhausted: false });
        }
        if c == 0.0 {
            return Ok(Outcome { t, iterations: iteration + 1, exhausted: false });
        }
    }
    Ok(Outcome { t, iterations: set.max_iter, exhausted: true })
}

/// The geodesic acceleration a = -(J'J + lambda D^2)^-1 J' r_vv for the velocity v = step.d, where r_vv is the
/// second derivative of r along v, by one more evaluation (Transtrum and Sethna 2012, section 3).
#[allow(clippy::too_many_arguments)]
fn acceleration(
    f: &mut dyn Residuals,
    t: &[f64],
    r: &[f64],
    j: &Matrix,
    fac: &Factored,
    step: &Step,
    weight: &[f64],
    set: &Settings,
) -> Result<Option<Vec<f64>>, Error> {
    let (n, p) = (r.len(), t.len());
    let h = 0.1;
    let near: Vec<f64> = t.iter().zip(&step.d).map(|(x, v)| x + h * v).collect();
    if let Some(w) = set.bounds {
        if near.iter().zip(w).any(|(x, w)| *x < w.0 || *x > w.1) {
            return Ok(None);
        }
    }
    let mut rh = vec![0.0; n];
    if !f.resid(&near, &mut rh)? {
        return Ok(None);
    }
    let mut jv = vec![0.0; n];
    for k in 0..p {
        for (x, y) in jv.iter_mut().zip(j.col(k)) {
            *x += y * step.d[k];
        }
    }
    // J' rho' r_vv, the weight rho' being that of the loss
    let second: Vec<f64> = (0..n)
        .map(|i| {
            let z = (r[i] / set.scale) * (r[i] / set.scale);
            let d = if set.loss == Loss::Squared { 1.0 } else { set.loss.at(z)[1] };
            2.0 / h * ((rh[i] - r[i]) / h - jv[i]) * d
        })
        .collect();
    let g = gradient(j, &second);
    let mut a = Matrix::zeros(p, p)?;
    for k in 0..p {
        for (x, y) in a.col_mut(k).iter_mut().zip(fac.r.col(k)) {
            *x = y * (fac.size[k] / weight[k]);
        }
    }
    let sv = svd(&a, set.stop)?;
    let cut = sv.s[0] * p as f64 * f64::EPSILON;
    let mut out = vec![0.0; p];
    for m in 0..p {
        let s = sv.s[m];
        if s <= cut {
            continue;
        }
        let w: f64 = (0..p).map(|k| sv.v.get(k, m) * (g[k] / weight[k])).sum::<f64>() / (s * s + step.lambda);
        for k in 0..p {
            out[k] -= sv.v.get(k, m) * w / weight[k];
        }
    }
    Ok(out.iter().all(|v| v.is_finite()).then_some(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rank_is_not_above_the_rows() {
        // one row, two parameters; singular values set by hand, as rounding errors might leave them
        let mut j = Matrix::zeros(1, 2).unwrap();
        j.data.copy_from_slice(&[1.0, 2.0]);
        let mut f = factor(j, &[1.0], &crate::never).unwrap();
        assert_eq!(f.rank(1e-10, &[0.0; 2]), 1);
        f.svd.s = vec![1.0, 0.5];
        assert_eq!(f.rank(1e-10, &[0.0; 2]), 1);
    }

    #[test]
    fn the_judge_asks_whether_to_stop() {
        // 60 columns: a question for each in the QR, for each on the way back, and for each in a sweep of the SVD
        let (n, p) = (90, 60);
        let mut j = Matrix::zeros(n, p).unwrap();
        for (i, v) in j.data.iter_mut().enumerate() {
            *v = ((i * i % 1009) as f64).sin();
        }
        let r: Vec<f64> = (0..n).map(|i| (i as f64).cos()).collect();
        let u = vec![1.0; n];
        let f = factor(j, &r, &crate::never).unwrap();
        let asked = std::cell::Cell::new(0);
        let count = || {
            asked.set(asked.get() + 1);
            false
        };
        f.certificate(1e-10, &[0.0; 60], &u, (&r, &u), &count).unwrap();
        assert!(asked.get() >= 4 * p, "{}", asked.get()); // at least two sweeps
        for last in [0, p / 2, p + p / 2, 2 * p + p / 2] {
            asked.set(0);
            let stop = || {
                asked.set(asked.get() + 1);
                asked.get() > last
            };
            assert_eq!(f.certificate(1e-10, &[0.0; 60], &u, (&r, &u), &stop).unwrap_err(), Error::Cancelled);
            assert_eq!(asked.get(), last + 1);
        }
    }

    #[test]
    fn errors_of_the_columns_cost_rank() {
        // columns (1, 0) and (3, 3e-6): the lesser singular value of the scaled ones is 1e-6/sqrt(2). By hand: errors of the norms 0.6e-7 and
        // 0.8e-7 |column 2| allow for 3 * 1e-7, four times as much for 1.2e-6
        let mut j = Matrix::zeros(2, 2).unwrap();
        j.data.copy_from_slice(&[1.0, 0.0, 3.0, 3e-6]);
        let f = factor(j, &[1.0, 1.0], &crate::never).unwrap();
        assert!((f.svd.s[1] - 1e-6 / 2f64.sqrt()).abs() < 1e-12);
        assert_eq!(f.rank(1e-10, &[0.0; 2]), 2);
        assert_eq!(f.rank(1e-10, &[0.6e-7, 2.4e-7]), 2);
        assert_eq!(f.rank(1e-10, &[2.4e-7, 9.6e-7]), 1);
    }
}
