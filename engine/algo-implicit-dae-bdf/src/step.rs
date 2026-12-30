//! One step of the fixed-leading-coefficient BDF of variable order.
//! Step and order control, Newton iteration and difference Jacobian are
//! adapted from SLATEC's DDASTP and DDAJAC (public domain).

use crate::lu::{Lu, Shape};
use crate::{poll, Cancel, Cancelled, Filled, Jacobian, Norm, Stats, Stop};

pub(crate) type Fun<'a, E> = dyn FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a;

pub(crate) enum Halt<E> {
    User(E),
    Why(Stop),
    /// (at the start only) F_y' can't be had from the user's F_y + a F_y'
    Mixed,
    Cancelled,
}
impl<E> From<Cancelled> for Halt<E> {
    fn from(_: Cancelled) -> Self {
        Halt::Cancelled
    }
}
impl<E> From<Stop> for Halt<E> {
    fn from(s: Stop) -> Self {
        Halt::Why(s)
    }
}

pub(crate) const KMAX: usize = 5;

/// The numbers of a step of order k to `now` from the points hist[0], hist[1], ...
#[derive(Clone, Debug, PartialEq)]
pub struct Coefficients {
    /// beta_i, i = 1..=k+1: the differences phi_i of the old points,
    /// multiplied by them, are the terms of the predictor
    pub beta: Vec<f64>,
    /// gamma_i, i = 1..=k+1: y'(now) of the predictor = sum gamma_i beta_i phi_i
    pub gamma: Vec<f64>,
    /// sigma_i, i = 1..=k+1, for the error estimates of orders i - 1
    pub sigma: Vec<f64>,
    /// C'(now) = P'(now) + a (y - P(now))
    pub a: f64,
    /// error constant
    pub c: f64,
}

/// Coefficients of the step from `hist[0]` to `now` with order `k`;
/// `hist` holds the last points, newest first, at least k + 1 of them.
/// None if there are too few, or if they are not strictly in order.
pub fn coefficients(now: f64, hist: &[f64], k: usize) -> Option<Coefficients> {
    if k == 0 || k > KMAX || hist.len() < k + 1 {
        return None;
    }
    let h = now - hist[0];
    let ok = |d: f64| d.is_finite() && d != 0.0 && (d > 0.0) == (h > 0.0);
    if !ok(h) || !hist[..=k].windows(2).all(|w| ok(w[0] - w[1])) {
        return None;
    }
    let (mut beta, mut gamma, mut sigma) = (vec![1.0], vec![0.0], vec![1.0]);
    let (mut lead, mut alpha0, mut alpha) = (0.0, 0.0, 1.0);
    for i in 1..=k {
        // psi_i now and one step ago
        let new = now - hist[i - 1];
        let old = hist[0] - hist[i];
        beta.push(beta[i - 1] * (new / old));
        gamma.push(gamma[i - 1] + 1.0 / new);
        lead += 1.0 / i as f64;
        alpha0 += h / new;
        alpha = h / (now - hist[i]);
        sigma.push(i as f64 * sigma[i - 1] * alpha);
    }
    Some(Coefficients { beta, gamma, sigma, a: lead / h, c: alpha.max((alpha - lead + alpha0).abs()) })
}

/// A finished step, for the interpolation: y at hist[0] >= t >= hist[1].
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Piece {
    pub k: usize,
    /// the last k + 1 points, newest first
    pub hist: Vec<f64>,
    /// k + 1 rows of n: the scaled differences
    pub phi: Vec<f64>,
}

impl Piece {
    /// y = sum_i phi_i prod_{j <= i} (t - t_{n+1-j}) / (t_n - t_{n-j}) and its
    /// derivative by the product rule.
    pub fn eval(&self, t: f64, y: &mut [f64], yp: &mut [f64]) {
        let n = y.len();
        y.copy_from_slice(&self.phi[..n]);
        yp.fill(0.0);
        let (mut p, mut d) = (1.0, 0.0);
        for i in 1..=self.k {
            let w = self.hist[0] - self.hist[i];
            let q = (t - self.hist[i - 1]) / w;
            d = d * q + p / w;
            p *= q;
            for ((y, z), f) in y.iter_mut().zip(yp.iter_mut()).zip(&self.phi[i * n..(i + 1) * n]) {
                *y += p * f;
                *z += d * f;
            }
        }
    }
}

pub(crate) struct Stepper<'a, 'b, E> {
    pub f: &'a mut Fun<'b, E>,
    pub jac: Jacobian<'b, E>,
    pub shape: Shape,
    pub rtol: Vec<f64>,
    pub atol: Vec<f64>,
    pub norm: Norm,
    pub kinds: Option<Vec<u8>>,
    pub kmax: usize,
    pub hmin: f64,
    pub hmax: f64,
    /// Newton's tolerance in the error norm
    pub newton: f64,
    pub stats: Stats,
    pub cancel: &'a Cancel<'a>,

    pub t: f64,
    pub y: Vec<f64>,
    pub yp: Vec<f64>,
    /// nominal size (signed) and order of the next step
    pub h: f64,
    pub k: usize,
    pub hist: Vec<f64>,
    pub phi: Vec<Vec<f64>>,
    last: (f64, usize),
    same: usize,
    rising: bool,
    lu: Lu,
    /// a at which `lu` was made, if any
    lu_a: Option<f64>,
    /// F_y and F_y', when they are known apart
    pub parts: Option<(Vec<f64>, Vec<f64>)>,
    /// what the user's `Parts` filled last
    pub filled: Filled,
    /// whether y'_j doesn't occur in F (a column of zeros in F_y' at the start)
    pub absent: Vec<bool>,
    rate: f64,
    a_last: f64,
    seed: u64,
    /// factor of the increments, changed when Newton's method fails with differences
    boost: f64,
    /// steps taken at the smallest size against the step control, less a tenth of the others
    held: f64,
    going: Going,
    w: Vec<f64>,
}

/// How a run gets on, by blocks of `BLOCK` accepted steps: SPEC.md, "A solution that ends".
struct Going {
    /// accepted steps in this block, Newton failures before it, and where it began
    steps: usize,
    failures: usize,
    from: f64,
    y: Vec<f64>,
    /// sum of |y'_j| over the steps of this block
    slope: Vec<f64>,
    /// the largest slope of y_j so far: at the start, and on average over a block that got on
    usual: Vec<f64>,
    /// blocks in a row that got nowhere, and the way of the first of them
    stuck: usize,
    way: f64,
}

const BLOCK: usize = 256;
/// Newton failures from which on a block may count as stuck: one for eight steps
const BLOCK_FAILURES: usize = BLOCK / 8;
/// ... if what is left would take more than this many blocks like it
const BLOCKS_LEFT: f64 = 1024.0;
/// ... and some y'_j is on average this many times as large as it used to be
const STEEP: f64 = 16.0;
const STUCK_BLOCKS: usize = 16;

impl Going {
    fn new(t: f64, y: &[f64], yp: &[f64]) -> Going {
        let usual = yp.iter().map(|z| z.abs()).collect();
        Going { steps: 0, failures: 0, from: t, y: y.to_vec(), slope: vec![0.0; y.len()], usual, stuck: 0, way: 0.0 }
    }

    /// One more accepted step, to `now`, with `failures` Newton failures in the run so far. True: no use to go on.
    fn stuck(&mut self, now: f64, end: f64, y: &[f64], yp: &[f64], failures: usize) -> bool {
        self.steps += 1;
        self.slope.iter_mut().zip(yp).for_each(|(s, z)| *s += z.abs());
        if self.steps < BLOCK {
            return false;
        }
        let way = (now - self.from).abs();
        let slow = failures - self.failures >= BLOCK_FAILURES && way * BLOCKS_LEFT < (end - now).abs();
        // (a y_j that never moved before says nothing)
        let steep = self.slope.iter().zip(&self.usual).any(|(s, u)| *u > 0.0 && *s > STEEP * BLOCK as f64 * u);
        // (a run whose steps grow is getting out: it begins anew)
        if slow && steep && self.stuck > 0 && way <= 2.0 * self.way {
            self.stuck += 1;
        } else {
            (self.stuck, self.way) = (usize::from(slow && steep), way);
        }
        if !slow {
            for (u, (a, b)) in self.usual.iter_mut().zip(y.iter().zip(&self.y)) {
                *u = u.max((a - b).abs() / way);
            }
        }
        (self.steps, self.failures, self.from) = (0, failures, now);
        self.y.copy_from_slice(y);
        self.slope.fill(0.0);
        self.stuck >= STUCK_BLOCKS
    }
}

/// Do three differences at steps h, 8h, 64h show the same derivative, not 0, to a tenth?
/// Rounding errors can't: they grow like 1/h. Neither can a term in h^2.
pub(crate) fn plateau(a: f64, b: f64, c: f64) -> bool {
    let big = a.abs().max(b.abs()).max(c.abs());
    a != 0.0 && b != 0.0 && c != 0.0 && big.is_finite() && (a - b).abs() <= 0.1 * big && (b - c).abs() <= 0.1 * big && (a - c).abs() <= 0.1 * big
}

const MAX_HELD: f64 = 20.0;
/// An atol from here on means that the unknown has none
pub const NO_TOLERANCE: f64 = 1e100;
/// (sqrt(5) - 1)/2: the fractional parts of its multiples are far apart
const GOLDEN: f64 = 0.618_033_988_749_894_9;

pub(crate) enum Fail {
    Singular,
    Diverged,
    NotFinite,
}

fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

impl<'a, 'b, E> Stepper<'a, 'b, E> {
    #[allow(clippy::too_many_arguments)]
    pub fn new(f: &'a mut Fun<'b, E>, jac: Jacobian<'b, E>, shape: Shape, t: f64, y: &[f64], yp: &[f64], h: f64, cancel: &'a Cancel<'a>) -> Self {
        let n = y.len();
        let mut phi = vec![vec![0.0; n]; KMAX + 2];
        phi[0].copy_from_slice(y);
        Stepper {
            f,
            jac,
            shape,
            rtol: vec![1e-3; n],
            atol: vec![1e-6; n],
            norm: Norm::Rms,
            kinds: None,
            kmax: KMAX,
            hmin: 0.0,
            hmax: f64::INFINITY,
            newton: 0.33,
            stats: Stats::default(),
            cancel,
            t,
            y: y.to_vec(),
            yp: yp.to_vec(),
            h,
            k: 1,
            hist: vec![t],
            phi,
            last: (0.0, 0),
            same: 0,
            rising: true,
            lu: Lu::new(shape),
            lu_a: None,
            parts: None,
            filled: Filled::Both,
            absent: vec![],
            rate: 100.0,
            a_last: 0.0,
            seed: 0x9E3779B97F4A7C15,
            boost: 1.0,
            held: 0.0,
            going: Going::new(t, y, yp),
            w: vec![1.0; n],
        }
    }

    pub fn call(&mut self, t: f64, y: &[f64], yp: &[f64], r: &mut [f64]) -> Result<bool, Halt<E>> {
        r.fill(f64::NAN);
        self.stats.f_evals += 1;
        poll(self.cancel)?;
        (self.f)(t, y, yp, r).map_err(Halt::User)?;
        Ok(finite(r))
    }

    /// Error weights 1 / (rtol |y_i| + atol_i) (or by |y|_2, for
    /// Norm::Whole), divided by |h|^-(kind - 1). False if one is 0.
    pub fn weigh(&mut self, h: f64) -> bool {
        let y = &self.phi[0];
        let whole = match self.norm {
            Norm::Whole => Some(norm2(y)),
            _ => None,
        };
        for i in 0..y.len() {
            let w = self.rtol[i] * whole.unwrap_or(y[i].abs()) + self.atol[i];
            if !(w > 0.0 && w.is_finite()) {
                return false;
            }
            self.w[i] = 1.0 / w;
            if let Some(q) = &self.kinds {
                for _ in 1..q[i] {
                    self.w[i] *= h.abs();
                }
            }
        }
        true
    }

    pub fn size(&self, v: impl Iterator<Item = f64>) -> f64 {
        let (mut big, mut sum) = (0.0f64, 0.0);
        for (x, w) in v.zip(&self.w) {
            let q = (x * w).abs();
            if q.is_nan() {
                return f64::INFINITY;
            }
            big = big.max(q);
            sum += q * q;
        }
        match self.norm {
            Norm::Max => big,
            Norm::Rms => (sum / self.w.len() as f64).sqrt(),
            Norm::Whole => sum.sqrt(),
        }
    }

    /// atol_j where it says something of the size of y_j. From `NO_TOLERANCE` on it does not: then as if y_j were as large
    /// as the largest unknown, or 1.
    pub(crate) fn telling(&self, y: &[f64], j: usize) -> f64 {
        if self.atol[j] < NO_TOLERANCE {
            self.atol[j]
        } else {
            self.rtol[j] * y.iter().fold(1.0f64, |m, y| m.max(y.abs()))
        }
    }

    /// The increment of y_j, or of y'_j if not `in_y`, for differences.
    fn increment(&self, y: &[f64], yp: &[f64], h: f64, j: usize, in_y: bool, sign: f64) -> f64 {
        // (atol / rtol is the size of y_j below which its relative value no longer matters)
        let a = self.telling(y, j);
        let q = a / self.rtol[j];
        let w = if a == self.atol[j] { 1.0 / self.w[j] } else { self.rtol[j] * y[j].abs() + a };
        let least = w.max(if q < 1.0 { q } else { 1.0 });
        let (c, size) = if in_y { (y[j], y[j].abs().max((h * yp[j]).abs()).max(least)) } else { (yp[j], yp[j].abs().max(least / h.abs())) };
        // (a boosted one no larger than 2^-10 of max(|c|, 1), unless it was before)
        let d = f64::EPSILON.sqrt() * size;
        let d = (d * self.boost).min(d.max(c.abs().max(1.0) / 1024.0));
        (c + sign * d.copysign(h * yp[j])) - c
    }

    /// Does the user's matrix m = p F_y + q F_y' agree with F along one direction
    /// (p d, q d), d_j = +- 1/2 to 1 increment? False only if a row of F shows another derivative,
    /// or doesn't move where m says it must. `terms`:
    /// the size of the terms of F. SPEC.md, "The user's Jacobian".
    #[allow(clippy::too_many_arguments)]
    fn agrees(&mut self, t: f64, y: &[f64], yp: &[f64], r: &[f64], h: f64, m: &[f64], p: f64, q: f64, terms: &[f64]) -> Result<bool, Halt<E>> {
        let (s, n) = (self.shape, y.len());
        let mut d = vec![0.0; n];
        for (j, x) in d.iter_mut().enumerate() {
            self.seed ^= self.seed << 13;
            self.seed ^= self.seed >> 7;
            self.seed ^= self.seed << 17;
            // (all lengths different: equal entries of a row must not cancel, whatever their signs)
            let part = 1.0 - 0.5 * (j as f64 * GOLDEN).fract();
            *x = self.increment(y, yp, h, j, p != 0.0, if self.seed >> 63 == 0 { part } else { -part });
        }
        // M d, and how far from it a derivative of F may be: relative to M d itself, and beside it to the size that a sum of
        // terms like these has when their signs are random, never to the sum of their moduli, which M d can be far below
        let (mut g, mut allowed) = (vec![0.0; n], vec![0.0; n]);
        for i in 0..n {
            let (mut sum, mut top, mut squares) = (0.0f64, 0.0f64, 0.0f64);
            for j in s.cols(i) {
                sum += m[s.at(i, j)] * d[j];
                top = top.max((m[s.at(i, j)] * d[j]).abs());
            }
            if top > 0.0 {
                squares = s.cols(i).map(|j| (m[s.at(i, j)] * d[j] / top).powi(2)).sum();
            }
            g[i] = sum;
            allowed[i] = 0.1 * sum.abs() + 0.01 * top * squares.sqrt();
        }
        let shifted = |s: &mut Self, c: f64| -> Result<Vec<f64>, Halt<E>> {
            let y1: Vec<f64> = y.iter().zip(&d).map(|(a, d)| a + c * p * d).collect();
            let z1: Vec<f64> = yp.iter().zip(&d).map(|(a, d)| a + c * q * d).collect();
            let mut out = vec![0.0; n];
            s.call(t, &y1, &z1, &mut out)?;
            Ok(out)
        };
        let r1 = shifted(self, 1.0)?;
        let near = |i: usize| (r1[i] - r[i] - g[i]).abs() <= allowed[i] + 64.0 * f64::EPSILON * (terms[i] + r[i].abs() + r1[i].abs());
        let mut open: Vec<usize> = (0..n).filter(|&i| !near(i)).collect();
        if open.is_empty() {
            return Ok(true);
        }
        // Those rows at the scales 8^k d. Only a derivative seen at three scales in a row, or none at
        // the largest three, can contradict the user; rounding or curvature can't.
        let top = d.iter().enumerate().map(|(j, d)| if p != 0.0 { y[j].abs().max(1.0) / d.abs() } else { yp[j].abs().max(1.0) / d.abs() }).fold(0.0f64, |a, b| if b.is_finite() { a.max(b) } else { a }) / 128.0;
        let mut seen: Vec<Vec<[f64; 3]>> = vec![];
        let mut c = 8f64.powi(-8);
        while !open.is_empty() && (c <= 8.0 || c <= top) && seen.len() < 40 {
            poll(self.cancel)?;
            let (hi, lo) = (shifted(self, c)?, shifted(self, -c)?);
            seen.push((0..n).map(|i| [(hi[i] - lo[i]) / (2.0 * c), (hi[i] - r[i]) / c, (r[i] - lo[i]) / c]).collect());
            c *= 8.0;
            if let [.., d0, d1, d2] = &seen[..] {
                let mut against = false;
                open.retain(|&i| {
                    if !plateau(d0[i][0], d1[i][0], d2[i][0]) {
                        return true;
                    }
                    // (either side will do where F has a corner)
                    against |= d1[i].iter().all(|q| (q - g[i]).abs() > allowed[i] + 0.2 * q.abs());
                    false
                });
                if against {
                    return Ok(false);
                }
            }
        }
        // Rows without a plateau where F doesn't move at all, though M says it must. If M were right,
        // rounding could hide c g only in a unit of at least that size, and then F would move by 0 or by
        // such units; so a change below 2^-30 |c g| at the three largest scales is against M.
        let still = |i: usize, c: f64, moved: f64| moved.is_finite() && g[i] != 0.0 && moved <= (c * g[i]).abs() / 1073741824.0;
        if seen.len() < 3 {
            return Ok(true);
        }
        let last = &seen[seen.len() - 3..];
        open.retain(|&i| {
            let moved = last.iter().zip([c / 512.0, c / 64.0, c / 8.0]).map(|(q, c)| q[i][1].abs().max(q[i][2].abs()) * c);
            // (a sum keeps what isn't a number, max doesn't)
            let bad = last.iter().any(|q| q[i].iter().any(|x| !x.is_finite()));
            !bad && still(i, c / 512.0, moved.sum())
        });
        if open.is_empty() {
            return Ok(true);
        }
        // y_j can be meant to be much larger than it is now: atol / rtol shows it. So once more there.
        let far = (0..n).map(|j| self.telling(y, j) / self.rtol[j] / if p != 0.0 { 1.0 } else { h.abs() } / d[j].abs()).filter(|x| x.is_finite()).fold(0.0, f64::max) / 128.0;
        if far > c / 8.0 {
            let (hi, lo) = (shifted(self, far)?, shifted(self, -far)?);
            open.retain(|&i| still(i, far, (hi[i] - r[i]).abs() + (lo[i] - r[i]).abs()));
        }
        Ok(open.is_empty())
    }

    /// sum_j |m_ij| |v_j|
    fn terms(&self, m: &[f64], v: &[f64]) -> Vec<f64> {
        let s = self.shape;
        (0..v.len()).map(|i| s.cols(i).map(|j| (m[s.at(i, j)] * v[j]).abs()).sum()).collect()
    }

    /// From now on differences instead of the user's Jacobian.
    fn reject(&mut self) {
        self.stats.jac_rejected += 1;
        self.jac = Jacobian::Differences;
        self.parts = None;
    }

    /// Columns by differences in the direction (dy, dyp) = (p, q) e_j; bands
    /// by groups of columns that share no row.
    fn differences(&mut self, t: f64, y: &[f64], yp: &[f64], r: &[f64], h: f64, p: f64, q: f64) -> Result<Option<Vec<f64>>, Halt<E>> {
        let (s, n) = (self.shape, y.len());
        let mut m = vec![0.0; s.len()];
        let group = if s.dense { n } else { s.width().min(n) };
        let (mut y1, mut z1, mut e) = (y.to_vec(), yp.to_vec(), vec![0.0; n]);
        for g in 0..group {
            poll(self.cancel)?;
            let mut good = false;
            for flip in [1.0, -1.0] {
                for j in (g..n).step_by(group) {
                    let d = self.increment(y, yp, h, j, p != 0.0, flip);
                    y1[j] = y[j] + p * d;
                    z1[j] = yp[j] + q * d;
                    e[j] = d;
                }
                let mut r1 = vec![0.0; n];
                good = self.call(t, &y1, &z1, &mut r1)?;
                for j in (g..n).step_by(group) {
                    y1[j] = y[j];
                    z1[j] = yp[j];
                    good &= e[j] != 0.0;
                    for i in s.rows(j) {
                        m[s.at(i, j)] = (r1[i] - r[i]) / e[j];
                    }
                }
                if good {
                    break;
                }
            }
            if !good {
                return Ok(None);
            }
        }
        Ok(Some(m))
    }

    /// Evaluates the Jacobian. Leaves G = F_y + a F_y' in the result; or,
    /// when the two are known apart, in `parts`, and returns nothing.
    #[allow(clippy::type_complexity)]
    pub fn evaluate(&mut self, t: f64, y: &[f64], yp: &[f64], r: &[f64], h: f64, a: f64) -> Result<Result<Option<Vec<f64>>, Fail>, Halt<E>> {
        self.stats.jac_evals += 1;
        let len = self.shape.len();
        match &mut self.jac {
            Jacobian::Differences => Ok(self.differences(t, y, yp, r, h, 1.0, a)?.map(Some).ok_or(Fail::NotFinite)),
            Jacobian::Combined(j) => {
                let mut m = vec![0.0; len];
                j(t, y, yp, a, &mut m).map_err(Halt::User)?;
                if finite(&m) {
                    let mut terms = self.terms(&m, y);
                    if a != 0.0 {
                        terms.iter_mut().zip(self.terms(&m, yp)).for_each(|(x, z)| *x += z / a.abs());
                    }
                    if !self.agrees(t, y, yp, r, h, &m, 1.0, a, &terms)? {
                        self.reject();
                        return self.evaluate(t, y, yp, r, h, a);
                    }
                }
                Ok(Ok(Some(m)))
            }
            Jacobian::Parts(j) => {
                let (mut fy, mut fp) = (vec![0.0; len], vec![0.0; len]);
                let which = j(t, y, yp, &mut fy, &mut fp).map_err(Halt::User)?;
                self.filled = which;
                let missing = match which {
                    Filled::Both => Ok(()),
                    Filled::Fy => self.differences(t, y, yp, r, h, 0.0, 1.0)?.map(|m| fp = m).ok_or(Fail::NotFinite),
                    Filled::Fyp => self.differences(t, y, yp, r, h, 1.0, 0.0)?.map(|m| fy = m).ok_or(Fail::NotFinite),
                };
                if missing.is_ok() && finite(&fy) && finite(&fp) {
                    let terms: Vec<f64> = self.terms(&fy, y).iter().zip(self.terms(&fp, yp)).map(|(a, b)| a + b).collect();
                    for (part, p, q, own) in [(&fy, 1.0, 0.0, Filled::Fyp), (&fp, 0.0, 1.0, Filled::Fy)] {
                        if !self.agrees(t, y, yp, r, h, part, p, q, &terms)? {
                            self.reject();
                            if which == own {
                                // (this part came from differences: not the user's fault)
                                self.stats.jac_rejected -= 1;
                            }
                            return self.evaluate(t, y, yp, r, h, a);
                        }
                    }
                }
                Ok(missing.map(|()| {
                    self.parts = Some((fy, fp));
                    None
                }))
            }
        }
    }

    fn factor(&mut self, m: Option<Vec<f64>>, a: f64) -> Result<Result<(), Fail>, Cancelled> {
        let g = match (m, &self.parts) {
            (Some(m), _) => m,
            (None, Some((fy, fp))) => fy.iter().zip(fp).map(|(x, y)| x + a * y).collect(),
            _ => return Ok(Err(Fail::Singular)),
        };
        if !finite(&g) {
            return Ok(Err(Fail::NotFinite));
        }
        self.stats.lu += 1;
        self.lu_a = None;
        if !self.lu.factor(&g, self.cancel)? {
            return Ok(Err(Fail::Singular));
        }
        self.lu_a = Some(a);
        self.rate = 100.0;
        Ok(Ok(()))
    }

    /// Solves F(t, y, P' + a (y - P)) = 0 from the predictor; returns y - P, y'.
    #[allow(clippy::type_complexity)]
    fn corrector(&mut self, t: f64, p: &[f64], pp: &[f64], h: f64, a: f64) -> Result<Result<(Vec<f64>, Vec<f64>, Vec<f64>), Fail>, Halt<E>> {
        let n = p.len();
        let mut r0 = vec![0.0; n];
        if !self.call(t, p, pp, &mut r0)? {
            return Ok(Err(Fail::NotFinite));
        }
        if (a / self.a_last - 1.0).abs() > 1e-8 || self.a_last == 0.0 {
            self.rate = 100.0;
        }
        self.a_last = a;
        let mut current = false;
        // (the matrix is kept while a changes by at most a factor 5/3)
        let mut stale = !self.lu_a.is_some_and(|b| (0.6..=1.0 / 0.6).contains(&(a / b)));
        let floor = 100.0 * f64::EPSILON * self.size(p.iter().copied());
        loop {
            if stale {
                let m = if self.parts.is_some() && !current {
                    None
                } else {
                    current = true;
                    match self.evaluate(t, p, pp, &r0, h, a)? {
                        Ok(m) => m,
                        Err(e) => return Ok(Err(e)),
                    }
                };
                if let Err(e) = self.factor(m, a)? {
                    if current {
                        return Ok(Err(e));
                    }
                    current = true;
                    continue;
                }
            }
            let speed = 2.0 / (1.0 + a / self.lu_a.unwrap_or(a));
            let (mut y, mut yp, mut e, mut r) = (p.to_vec(), pp.to_vec(), vec![0.0; n], r0.clone());
            let mut first = 0.0;
            let mut fail = Fail::Diverged;
            for m in 0..4 {
                if m > 0 && !self.call(t, &y, &yp, &mut r)? {
                    fail = Fail::NotFinite;
                    break;
                }
                r.iter_mut().for_each(|x| *x *= speed);
                self.lu.solve(&mut r);
                self.stats.solves += 1;
                for i in 0..n {
                    e[i] -= r[i];
                    y[i] = p[i] + e[i];
                    yp[i] = pp[i] + a * e[i];
                }
                let d = self.size(r.iter().copied());
                if !d.is_finite() || !finite(&y) || !finite(&yp) {
                    break;
                }
                if d <= floor {
                    return Ok(Ok((e, y, yp)));
                }
                if m == 0 {
                    first = d;
                } else {
                    let q = root(d / first, m);
                    if q > 0.9 {
                        break;
                    }
                    self.rate = q / (1.0 - q);
                }
                if self.rate * d <= self.newton {
                    return Ok(Ok((e, y, yp)));
                }
            }
            if current {
                return Ok(Err(fail));
            }
            stale = true;
            if self.parts.is_some() {
                // the parts are old: evaluate them again here
                current = true;
            }
        }
    }

    /// Takes one step, no further than `end`; `free` false: to `end`
    /// exactly with order k, without error control.
    pub fn step(&mut self, end: f64, free: bool) -> Result<Piece, Halt<E>> {
        let n = self.y.len();
        let (mut newton_fails, mut error_fails) = (0, 0);
        // what to say if the step becomes too small
        let mut reason = Stop::StepTooSmall;
        let mut at_least = false;
        // the step control wanted a clearly smaller step than the smallest
        let mut held = false;
        loop {
            poll(self.cancel)?;
            let t = self.t;
            let least = self.hmin.max(16.0 * f64::EPSILON * t.abs()).max(f64::MIN_POSITIVE);
            let mut to = if free { t + self.h } else { end };
            if free {
                self.h = self.h.clamp(-self.hmax, self.hmax);
                let rest = end - t;
                if self.h.abs() >= rest.abs() {
                    self.h = rest;
                    to = end;
                } else {
                    if self.h.abs() < least {
                        // (first the smallest step itself, once)
                        if at_least {
                            return Err(reason.into());
                        }
                        at_least = true;
                        held = self.h.abs() < 0.95 * least;
                        self.h = least.copysign(rest);
                    }
                    if 2.0 * self.h.abs() > rest.abs() {
                        // (no last piece shorter than the smallest step, unless a longer one would exceed hmax)
                        self.h = if rest.abs() < 2.0 * least && rest.abs() <= self.hmax { rest } else { 0.5 * rest };
                    }
                    to = if self.h == rest { end } else { t + self.h };
                }
            }
            if self.last.1 == 0 && free {
                // the start: y0 and y0' as two points h apart
                self.hist = vec![t, t - (to - t)];
                for i in 0..n {
                    self.phi[1][i] = (to - t) * self.yp[i];
                }
            }
            let k = self.k;
            let Some(c) = coefficients(to, &self.hist, k) else {
                return Err(reason.into());
            };
            let h = to - t;
            // (the smallest step, 16 rounding units of t, changes a little with t)
            if k != self.last.1 || !((self.h - self.last.0).abs() <= 1e-9 * self.h.abs()) {
                self.same = 0;
            }
            self.same = (self.same + 1).min(self.last.1 + 2);
            if !self.weigh(h) {
                return Err(Stop::ZeroWeight.into());
            }
            if free && 100.0 * f64::EPSILON * self.size(self.phi[0].iter().copied()) > 1.0 {
                return Err(Stop::ToleranceTooSmall.into());
            }
            let star: Vec<Vec<f64>> = (0..=k).map(|i| self.phi[i].iter().map(|x| c.beta[i] * x).collect()).collect();
            let (mut p, mut pp) = (vec![0.0; n], vec![0.0; n]);
            for i in 0..=k {
                for j in 0..n {
                    p[j] += star[i][j];
                    pp[j] += c.gamma[i] * star[i][j];
                }
            }
            let solved = if finite(&p) && finite(&pp) { self.corrector(to, &p, &pp, h, c.a)? } else { Err(Fail::NotFinite) };
            let (e, y, yp) = match solved {
                Ok(x) => x,
                Err(why) => {
                    self.stats.newton_failures += 1;
                    self.rising = false;
                    newton_fails += 1;
                    // (perhaps the increments of the differences were lost in the rounding of F: larger ones)
                    self.boost = if self.boost < 1e6 { self.boost * 1024.0 } else { 1.0 };
                    if !matches!(self.jac, Jacobian::Combined(_)) {
                        self.lu_a = None;
                    }
                    reason = match why {
                        Fail::Singular => Stop::SingularMatrix,
                        Fail::Diverged => Stop::NoConvergence,
                        Fail::NotFinite => Stop::NotFinite,
                    };
                    if newton_fails >= 10 || !free {
                        return Err(reason.into());
                    }
                    self.h *= 0.25;
                    continue;
                }
            };
            // estimates of the error at order k, k - 1, k - 2, times (order + 1)
            let en = self.size(e.iter().copied());
            let term = (k + 1) as f64 * c.sigma[k] * en;
            let mut est = c.sigma[k] * en;
            let mut next = k;
            let mut lower = f64::INFINITY;
            if k > 1 {
                let below = c.sigma[k - 1] * self.size(e.iter().zip(&star[k]).map(|(x, y)| x + y));
                lower = k as f64 * below;
                let down = if k == 2 {
                    lower <= 0.5 * term
                } else {
                    let two = c.sigma[k - 2] * self.size(e.iter().zip(&star[k]).zip(&star[k - 1]).map(|((x, y), z)| x + y + z));
                    lower.max((k - 1) as f64 * two) <= term
                };
                if down {
                    next = k - 1;
                    est = below;
                }
            }
            if free && !(c.c * en <= 1.0) {
                self.stats.error_failures += 1;
                self.rising = false;
                error_fails += 1;
                if error_fails >= 60 {
                    return Err(Stop::StepTooSmall.into());
                }
                if self.last.1 == 0 && self.absent.contains(&true) {
                    // The start: y'_j that F doesn't contain may be given as anything, as 0 by `decic`, and
                    // the first step predicts y_j with it. The slope just found is a better one: SPEC.md, "The start"
                    for j in (0..n).filter(|&j| self.absent[j]) {
                        self.yp[j] = yp[j];
                    }
                    self.h *= 0.25;
                    continue;
                }
                match error_fails {
                    1 => {
                        self.k = next;
                        self.h *= (0.9 / root(2.0 * est + 1e-4, next + 1)).clamp(0.25, 0.9);
                    }
                    2 => {
                        self.k = next;
                        self.h *= 0.25;
                    }
                    _ => {
                        self.k = 1;
                        self.h *= 0.25;
                    }
                }
                continue;
            }
            // The test passed, but a run that goes on at the smallest step against the step control uses up to a
            // tolerance in each step, all perhaps of one sign: an error, not a success (SPEC.md, "Order and step")
            self.held = if held { self.held + 1.0 } else { (self.held - 0.1).max(0.0) };
            if free && self.held > MAX_HELD {
                return Err(Stop::StepTooSmall.into());
            }
            if free && self.going.stuck(to, end, &y, &yp, self.stats.newton_failures) {
                return Err(Stop::NoConvergence.into());
            }
            // accepted: order and size of the next step
            self.stats.steps += 1;
            let grew = k > self.last.1;
            self.last = (self.h, k);
            if free {
                if next < k || k == self.kmax {
                    self.rising = false;
                }
                if self.rising {
                    self.k = k + 1;
                    self.h *= 2.0;
                } else {
                    if next < k {
                        self.k = next;
                    } else if k < self.kmax && k + 1 < self.same && !grew {
                        let above = self.size(e.iter().zip(&self.phi[k + 1]).map(|(x, y)| x - y)) / (k + 2) as f64;
                        let upper = (k + 2) as f64 * above;
                        if k > 1 && lower <= term.min(upper) {
                            self.k = k - 1;
                            est = lower / k as f64;
                        } else if upper < if k == 1 { 0.5 * term } else { term } {
                            self.k = k + 1;
                            est = above;
                        }
                    }
                    let r = 1.0 / root(2.0 * est + 1e-4, self.k + 1);
                    if r >= 2.0 {
                        self.h *= 2.0;
                    } else if r <= 1.0 {
                        self.h *= r.clamp(0.5, 0.9);
                    }
                }
            }
            // new differences
            self.phi[0].copy_from_slice(&y);
            for i in (1..=k).rev() {
                for j in 0..n {
                    let up = if i == k { e[j] } else { self.phi[i + 1][j] };
                    self.phi[i][j] = star[i][j] + up;
                }
            }
            if k < KMAX {
                self.phi[k + 1].copy_from_slice(&e);
            }
            self.hist.insert(0, to);
            self.hist.truncate(KMAX + 2);
            self.t = to;
            self.y = y;
            self.yp = yp;
            return Ok(Piece { k, hist: self.hist[..=k].to_vec(), phi: self.phi[..=k].concat() });
        }
    }
}

pub(crate) fn norm2(v: &[f64]) -> f64 {
    let big = v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    big * v.iter().map(|x| (x / big) * (x / big)).sum::<f64>().sqrt()
}

/// x^(1/m) for x >= 0, 1 <= m <= 7, by Newton's method from above with + * / only, so that the
/// step sizes are the same on every machine (`powf` may differ in the last bit).
fn root(x: f64, m: usize) -> f64 {
    if !(x > 0.0 && x.is_finite()) || m <= 1 {
        return x;
    }
    // y >= the root: the power of two above it
    let e = ((x.to_bits() >> 52) as i32 - 1023).max(-1022);
    let mut y = 2f64.powi(e.div_euclid(m as i32) + 1);
    for _ in 0..100 {
        let p = (1..m).fold(1.0, |p, _| p * y);
        let z = y - (y - x / p) / m as f64;
        if !(z < y) {
            break;
        }
        y = z;
    }
    y
}

#[cfg(test)]
mod tests {
    /// Each of the three comparisons decides alone.
    #[test]
    fn plateaus() {
        use super::plateau;
        assert!(plateau(1.0, 0.95, 0.91) && plateau(-1.0, -0.95, -0.91));
        assert!(!plateau(1.0, 0.84, 0.92) && !plateau(0.92, 1.0, 0.84) && !plateau(1.0, 0.92, 0.84));
        assert!(!plateau(0.0, 0.0, 0.0) && !plateau(1.0, -1.0, 1.0) && !plateau(f64::NAN, 1.0, 1.0) && !plateau(1.0, 1.0, f64::INFINITY));
    }
    /// SPEC.md, "Newton": 2^-26 max(|y_j|, |h y'_j|, w_j, min(1, atol_j / rtol_j)), 2^10 and 2^20 times as large after failures,
    /// but no more than 2^-10 max(|y_j|, 1); for y'_j the same divided by h. All powers of 2, by hand.
    #[test]
    fn increments() {
        let p = |k: i32| 2f64.powi(k);
        let mut f = |_: f64, _: &[f64], _: &[f64], _: &mut [f64]| Ok::<(), ()>(());
        let shape = crate::lu::Shape { n: 1, lo: 0, up: 0, dense: true };
        let mut s = super::Stepper::new(&mut f, crate::Jacobian::Differences, shape, 0.0, &[0.0], &[0.0], 1.0, &|| false);
        let mut at = |boost: f64, atol: f64, y: f64, yp: f64, in_y: bool, sign: f64| {
            (s.boost, s.rtol, s.atol, s.phi[0]) = (boost, vec![p(-10)], vec![atol], vec![y]);
            assert!(s.weigh(0.25));
            s.increment(&[y], &[yp], 0.25, 0, in_y, sign)
        };
        // the largest is y, h y', atol / rtol, 1, w = rtol |y| + atol
        assert_eq!(at(1.0, p(-30), 8.0, 1.0, true, 1.0), p(-23));
        assert_eq!(at(1.0, p(-30), 0.0, -64.0, true, 1.0), -p(-22));
        assert_eq!(at(1.0, p(-30), 0.0, 64.0, true, -1.0), -p(-22));
        assert_eq!(at(1.0, p(-14), 0.0, 0.0, true, 1.0), p(-30));
        assert_eq!(at(1.0, p(-4), 0.0, 0.0, true, 1.0), p(-26));
        assert_eq!(at(1.0, 16.0, 0.0, 0.0, true, 1.0), p(-22));
        // y': |y'|, or the least divided by h
        assert_eq!(at(1.0, p(-14), 0.0, 64.0, false, 1.0), p(-20));
        assert_eq!(at(1.0, p(-14), 0.0, 0.0, false, 1.0), p(-28));
        // after failures
        assert_eq!(at(p(10), p(-4), 0.0, 0.0, true, 1.0), p(-16));
        assert_eq!(at(p(20), p(-4), 0.0, 0.0, true, 1.0), p(-10));
        assert_eq!(at(p(20), p(-4), 8.0, 0.0, true, 1.0), p(-7));
    }
    #[test]
    fn roots() {
        for m in 1..=7 {
            for i in -300..=300 {
                let x = 10f64.powi(i) * 1.7;
                let y = super::root(x, m);
                assert!((y / x.powf(1.0 / m as f64) - 1.0).abs() < 1e-13, "{x} {m}");
            }
            assert_eq!(super::root(0.0, m), 0.0);
        }
    }
}
