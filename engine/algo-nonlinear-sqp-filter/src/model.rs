//! The subproblems: the quadratic program of the SQP method and that of the restoration phase.

use crate::linalg::{axpy, dot, equations, inf, less_jt, mul};
use crate::{Bounds, Cancel, Counts, Error, Nlp, Side};
use nu_qp_active_set as qp;

/// Function values and derivatives at a point.
#[derive(Clone, Debug)]
pub struct Point {
    pub x: Vec<f64>,
    pub f: f64,
    pub c: Vec<f64>,
    pub h: f64,
    pub g: Vec<f64>,
    pub j: Vec<f64>,
}

/// The step's subproblem without its Hessian: bounds on d and on J d.
pub struct Frame<'a> {
    pub p: &'a Point,
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    pub rl: Vec<f64>,
    pub ru: Vec<f64>,
    /// the bound of d_j is that of x_j, not the trust region's
    own_lo: Vec<bool>,
    own_hi: Vec<bool>,
}

pub struct Step {
    pub d: Vec<f64>,
    pub y: Vec<f64>,
    /// active constraints of the problem
    pub active: Vec<(usize, Side)>,
    /// variables held by the trust region
    pub held: Vec<usize>,
    /// predicted decrease
    pub predicted: f64,
    /// the solver vouches for it; otherwise it is only a trial step, and the filter decides
    pub sure: bool,
}

pub enum Answer {
    Step(Step),
    /// the linearised constraints have no common point in the trust region
    Incompatible,
    Failed,
}

/// g'd + d'Wd/2
pub fn quadratic(w: &[f64], g: &[f64], d: &[f64]) -> f64 {
    dot(g, d) + 0.5 * dot(&mul(w, d), d)
}

impl<'a> Frame<'a> {
    pub fn new(p: &'a Point, b: &Bounds, radius: f64) -> Self {
        let less = |v: &[f64], w: &[f64]| v.iter().zip(w).map(|(a, b)| a - b).collect::<Vec<f64>>();
        let (lo, hi) = (less(b.xl, &p.x), less(b.xu, &p.x));
        Frame {
            p,
            own_lo: lo.iter().map(|&v| v >= -radius).collect(),
            own_hi: hi.iter().map(|&v| v <= radius).collect(),
            lo: lo.iter().map(|v| v.max(-radius)).collect(),
            hi: hi.iter().map(|v| v.min(radius)).collect(),
            rl: less(b.cl, &p.c),
            ru: less(b.cu, &p.c),
        }
    }

    fn n(&self) -> usize {
        self.lo.len()
    }

    /// The minimiser with the constraints in `active` as equations, if it is a strict minimiser of the subproblem: all other
    /// constraints hold, the multipliers have the right sign, and the reduced Hessian is positive definite.
    pub fn reuse(&self, w: &[f64], active: &[(usize, Side)], cancel: Cancel) -> Result<Option<Step>, Error> {
        let n = self.n();
        let (mut fixed, mut rows, mut kept) = (Vec::new(), Vec::new(), Vec::new());
        for &(c, side) in active {
            let (l, u, own) = if c < n { (self.lo[c], self.hi[c], (self.own_lo[c], self.own_hi[c])) } else { (self.rl[c - n], self.ru[c - n], (true, true)) };
            let (v, own, side) = match side {
                _ if l == u => (l, true, Side::Equal),
                Side::Upper => (u, own.1, side),
                _ => (l, own.0, Side::Lower),
            };
            if !v.is_finite() || !own {
                return Ok(None);
            }
            if c < n {
                fixed.push((c, v));
            } else {
                rows.push((c - n, v));
            }
            kept.push((c, side));
        }
        let Some((d, t)) = equations(w, &self.p.g, &self.p.j, &fixed, &rows, cancel)? else { return Ok(None) };
        let mut y = vec![0.0; self.rl.len()];
        rows.iter().zip(&t).for_each(|(&(i, _), &v)| y[i] = v);
        let mut e = mul(w, &d);
        axpy(1.0, &self.p.g, &mut e);
        let z = less_jt(&e, &self.p.j, &y);
        let signs = kept.iter().all(|&(c, side)| {
            let v = if c < n { z[c] } else { y[c - n] };
            match side {
                Side::Lower => v >= 0.0,
                Side::Upper => v <= 0.0,
                Side::Equal => true,
            }
        });
        let inside = (0..n).all(|j| self.lo[j] <= d[j] && d[j] <= self.hi[j]);
        let mut is_row = vec![false; y.len()];
        rows.iter().for_each(|r| is_row[r.0] = true);
        let a = mul(&self.p.j, &d);
        if !(signs && inside && (0..y.len()).all(|i| is_row[i] || self.rl[i] <= a[i] && a[i] <= self.ru[i])) {
            return Ok(None);
        }
        Ok(Some(Step { predicted: -quadratic(w, &self.p.g, &d), d, y, active: kept, held: Vec::new(), sure: true }))
    }

    /// The same by the active-set solver, from d = 0. Constraints that contradict each other by no more than `widen` (repeated
    /// equations do, by rounding errors) are loosened by that much at most. For such rows the solver may say that they are incompatible, or give
    /// a point it does not vouch for, with multipliers that mean nothing: both lead to the loosened rows.
    pub fn solve(&self, w: &[f64], widen: f64, counts: &mut Counts, cancel: Cancel) -> Result<Answer, Error> {
        let (first, miss) = self.attempt(w, 0.0, counts, cancel)?;
        if matches!(&first, Answer::Step(s) if s.sure) || matches!(first, Answer::Incompatible) && miss > widen || self.rl.is_empty() {
            return Ok(first);
        }
        let mut best = first;
        for wide in [1e-5 * widen, widen] {
            match self.attempt(w, wide, counts, cancel)?.0 {
                Answer::Step(s) if s.sure => return Ok(Answer::Step(s)),
                Answer::Step(s) if !matches!(best, Answer::Step(_)) => best = Answer::Step(s),
                _ => {}
            }
        }
        Ok(best)
    }

    /// One quadratic program, the rows loosened by `wide`; if they are incompatible, also a lower bound for the largest violation.
    fn attempt(&self, w: &[f64], wide: f64, counts: &mut Counts, cancel: Cancel) -> Result<(Answer, f64), Error> {
        let (n, m) = (self.n(), self.rl.len());
        let cl: Vec<f64> = self.rl.iter().map(|v| v - wide).collect();
        let cu: Vec<f64> = self.ru.iter().map(|v| v + wide).collect();
        let data = qp::Problem { n, m, h: w, g: &self.p.g, a: &self.p.j, cl: &cl, cu: &cu, l: &self.lo, u: &self.hi, x0: None };
        let Some(s) = call(&data, counts, cancel)? else { return Ok((Answer::Failed, 0.0)) };
        if let qp::Verdict::Infeasible(k) = &s.verdict {
            let sum: f64 = k.y.iter().map(|v| v.abs()).sum();
            return Ok((Answer::Incompatible, k.margin / sum));
        }
        let sure = usable(&s.verdict);
        if !(sure || doubtful(&s.verdict) && s.residuals.rows <= 1e-10 * self.p.h.max(1.0)) {
            return Ok((Answer::Failed, 0.0));
        }
        let (mut active, mut held) = (Vec::new(), Vec::new());
        for &(c, side) in &s.working_set {
            let own = c >= n
                || match side {
                    qp::Side::Lower => self.own_lo[c],
                    qp::Side::Upper => self.own_hi[c],
                    qp::Side::Equal => self.own_lo[c] && self.own_hi[c],
                };
            // a loosened equation has two sides for the solver
            let equation = c >= n && self.rl[c - n] == self.ru[c - n];
            if own {
                active.push((c, if equation { Side::Equal } else { side }));
            } else {
                held.push(c);
            }
        }
        Ok((Answer::Step(Step { predicted: -quadratic(w, &self.p.g, &s.x), d: s.x, y: s.y, active, held, sure }), 0.0))
    }

    /// The second-order correction: the active constraints of `s` again as equations, now with the values `c` found at x + d, the variables
    /// at a bound or held by the trust region where they are. If that fails, the whole subproblem with these values.
    pub fn correct(&self, w: &[f64], s: &Step, c: &[f64], counts: &mut Counts, cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
        let n = self.n();
        // c(x + d) - c(x) - J d
        let bend: Vec<f64> = mul(&self.p.j, &s.d).iter().zip(c.iter().zip(&self.p.c)).map(|(a, (c1, c0))| c1 - c0 - a).collect();
        let mut fixed: Vec<(usize, f64)> = s.held.iter().map(|&j| (j, s.d[j])).collect();
        let mut rows = Vec::new();
        for &(i, side) in &s.active {
            if i < n {
                fixed.push((i, s.d[i]));
            } else {
                let i = i - n;
                rows.push((i, if side == Side::Upper { self.ru[i] } else { self.rl[i] } - bend[i]));
            }
        }
        if !rows.iter().all(|r| r.1.is_finite()) {
            return Ok(None);
        }
        let mut d = match equations(w, &self.p.g, &self.p.j, &fixed, &rows, cancel)? {
            Some((d, _)) => d,
            None => {
                let shifted = Frame {
                    p: self.p,
                    lo: self.lo.clone(),
                    hi: self.hi.clone(),
                    rl: self.rl.iter().zip(&bend).map(|(a, b)| a - b).collect(),
                    ru: self.ru.iter().zip(&bend).map(|(a, b)| a - b).collect(),
                    own_lo: self.own_lo.clone(),
                    own_hi: self.own_hi.clone(),
                };
                match shifted.attempt(w, 0.0, counts, cancel)?.0 {
                    Answer::Step(t) => t.d,
                    _ => return Ok(None),
                }
            }
        };
        for j in 0..n {
            d[j] = d[j].max(self.lo[j]).min(self.hi[j]);
        }
        Ok(Some(d))
    }

    /// The restoration subproblem: minimises sum t + d'Wd/2, t_i >= the violation of the linearised constraint i. A constraint that no d in
    /// the trust region violates is left out. `bend` is subtracted from the constraints' bounds.
    pub fn relieve(&self, w: &[f64], bend: Option<&[f64]>, nlp: &mut dyn Nlp, counts: &mut Counts, cancel: Cancel) -> Result<Option<Relief>, Error> {
        let (n, m) = (self.n(), self.rl.len());
        let shift = |v: &[f64]| -> Vec<f64> { v.iter().enumerate().map(|(i, a)| a - bend.map_or(0.0, |b| b[i])).collect() };
        let (rl, ru) = (shift(&self.rl), shift(&self.ru));
        let row = |i: usize| &self.p.j[i * n..][..n];
        let reach = |i: usize| -> f64 { row(i).iter().zip(self.lo.iter().zip(&self.hi)).map(|(a, (l, u))| a.abs() * u.max(-l)).sum::<f64>() * (1.0 + 1e-10) };
        let used: Vec<usize> = (0..m).filter(|&i| !(reach(i) <= (-rl[i]).min(ru[i]))).collect();
        let big = n + used.len();
        let sides = used.iter().map(|&i| usize::from(rl[i].is_finite()) + usize::from(ru[i].is_finite())).sum();
        if !nlp.room(big, sides) {
            return Err(Error::Cancelled);
        }
        let mut h = vec![0.0; big * big];
        for i in 0..n {
            h[i * big..][..n].copy_from_slice(&w[i * n..][..n]);
        }
        let mut g = vec![0.0; big];
        g[n..].fill(1.0);
        let (mut l, mut u, mut x0) = (self.lo.clone(), self.hi.clone(), vec![0.0; big]);
        l.resize(big, 0.0);
        u.resize(big, f64::INFINITY);
        let mut a = Vec::with_capacity(sides * big);
        let (mut cl, mut cu, mut from) = (Vec::with_capacity(sides), Vec::with_capacity(sides), Vec::with_capacity(sides));
        for (k, &i) in used.iter().enumerate() {
            x0[n + k] = rl[i].max(-ru[i]).max(0.0);
            for (bound, sign) in [(rl[i], 1.0), (ru[i], -1.0)] {
                if bound.is_finite() {
                    a.extend_from_slice(row(i));
                    a.resize(a.len() + used.len(), 0.0);
                    let at = a.len() - used.len() + k;
                    a[at] = sign;
                    cl.push(if sign > 0.0 { bound } else { f64::NEG_INFINITY });
                    cu.push(if sign > 0.0 { f64::INFINITY } else { bound });
                    from.push(i);
                }
            }
        }
        let data = qp::Problem { n: big, m: from.len(), h: &h, g: &g, a: &a, cl: &cl, cu: &cu, l: &l, u: &u, x0: Some(&x0) };
        let Some(s) = call(&data, counts, cancel)? else { return Ok(None) };
        let sure = usable(&s.verdict);
        if !(sure || doubtful(&s.verdict)) {
            return Ok(None);
        }
        let d = s.x[..n].to_vec();
        let mut nu = vec![0.0; m];
        from.iter().zip(&s.y).for_each(|(&i, &v)| nu[i] += v);
        let left: f64 = violations(&mul(&self.p.j, &d), &rl, &ru).sum();
        Ok(Some(Relief { predicted: self.p.h - left - quadratic(w, &vec![0.0; n], &d), d, nu, left, sure }))
    }
}

pub struct Relief {
    pub d: Vec<f64>,
    /// in [-1, 1]
    pub nu: Vec<f64>,
    /// predicted decrease of h
    pub predicted: f64,
    /// sum of the violations of the linearised constraints at d
    pub left: f64,
    /// as in `Step`
    pub sure: bool,
}

pub fn violations<'a>(c: &'a [f64], l: &'a [f64], u: &'a [f64]) -> impl Iterator<Item = f64> + 'a {
    c.iter().zip(l.iter().zip(u)).map(|(&c, (&l, &u))| (l - c).max(c - u).max(0.0))
}

fn usable(v: &qp::Verdict) -> bool {
    matches!(v, qp::Verdict::Global | qp::Verdict::NearGlobal | qp::Verdict::StrictLocal | qp::Verdict::KktPoint)
}

/// The solver found a point, but not that it is a minimiser.
fn doubtful(v: &qp::Verdict) -> bool {
    matches!(v, qp::Verdict::Unresolved | qp::Verdict::IterationLimit { feasible: true })
}

/// A positive definite diagonal matrix that is >= W: the subproblem for want of a better one.
pub fn tame(w: &[f64], n: usize) -> Vec<f64> {
    let mut t = vec![0.0; n * n];
    let least = 1e-8 * inf(w).max(1e-8);
    for (i, row) in w.chunks_exact(n).enumerate() {
        t[i * n + i] = row.iter().map(|v| v.abs()).sum::<f64>().max(least);
    }
    t
}

/// `None` for data the solver does not take: numbers that leave the double range when they are scaled.
fn call(p: &qp::Problem, counts: &mut Counts, cancel: Cancel) -> Result<Option<qp::Solution>, Error> {
    counts.qp += 1;
    match qp::solve(p, &qp::Options::default(), cancel) {
        Ok(s) => Ok(Some(s)),
        Err(qp::Error::Cancelled) => Err(Error::Cancelled),
        Err(_) => Ok(None),
    }
}

/// How far x and its multipliers are from the conditions g - J'y = z.
pub struct Kkt {
    pub z: Vec<f64>,
    pub stationarity: f64,
    pub violation: f64,
    pub complementarity: f64,
}

/// z_j is the whole of (g - J'y)_j where x_j is at a bound that allows its sign, or, if it is more than `tol_stat`, near enough to one;
/// elsewhere z_j = 0 and it counts as residual.
#[allow(clippy::too_many_arguments)]
pub fn kkt(x: &[f64], c: &[f64], g: &[f64], j: &[f64], y: &[f64], b: &Bounds, tol_stat: f64, tol_comp: f64) -> Kkt {
    let mut z = less_jt(g, j, y);
    let mut k = Kkt { z: Vec::new(), stationarity: 0.0, violation: 0.0, complementarity: 0.0 };
    for (i, v) in z.iter_mut().enumerate() {
        if !v.is_finite() {
            // the sum left the double range: no multiplier, wherever x_j is
            k.stationarity = f64::INFINITY;
            *v = 0.0;
            continue;
        }
        if b.xl[i] == b.xu[i] || *v == 0.0 {
            continue;
        }
        let gap = if *v > 0.0 { x[i] - b.xl[i] } else { b.xu[i] - x[i] };
        let part = v.abs() * gap;
        if gap == 0.0 || v.abs() > tol_stat && part <= tol_comp {
            k.complementarity = k.complementarity.max(part);
        } else {
            k.stationarity = k.stationarity.max(v.abs());
            *v = 0.0;
        }
    }
    k.z = z;
    k.violation = violations(c, b.cl, b.cu).fold(0.0, f64::max);
    // no rows here if they are measured by the caller
    for (&v, (&c, (&l, &u))) in y.iter().zip(c.iter().zip(b.cl.iter().zip(b.cu))) {
        if v != 0.0 && l != u {
            k.complementarity = k.complementarity.max(v.abs() * (c - if v > 0.0 { l } else { u }).abs());
        }
    }
    k
}

/// Multipliers with the sign their bounds allow.
pub fn signed(y: &mut [f64], b: &Bounds) {
    for (i, v) in y.iter_mut().enumerate() {
        if !(b.cl[i] > f64::NEG_INFINITY) {
            *v = v.min(0.0);
        }
        if !(b.cu[i] < f64::INFINITY) {
            *v = v.max(0.0);
        }
    }
}

/// The same for the sum of the violations: J'nu + z = 0. `nu` is moved to 1 or -1 where the constraint is violated by more than `tol`.
/// Also gives the largest entry of the gradient of the violated part.
pub fn kkt_restoration(p: &Point, nu: &mut [f64], b: &Bounds, tol: f64, tol_stat: f64, tol_comp: f64) -> (Kkt, f64) {
    let mut comp = 0.0f64;
    let mut hard = vec![0.0; nu.len()];
    for (i, v) in nu.iter_mut().enumerate() {
        let (c, l, u) = (p.c[i], b.cl[i], b.cu[i]);
        *v = v.clamp(-1.0, 1.0);
        if l - c > tol {
            *v = 1.0;
            hard[i] = 1.0;
        } else if c - u > tol {
            *v = -1.0;
            hard[i] = -1.0;
        } else if l != u && *v != 0.0 {
            comp = comp.max(v.abs() * (c - if *v > 0.0 { l } else { u }).abs());
        }
    }
    let zero = vec![0.0; p.x.len()];
    let size = inf(&less_jt(&zero, &p.j, &hard));
    let mut k = kkt(&p.x, &[], &zero, &p.j, nu, &Bounds { cl: &[], cu: &[], ..*b }, tol_stat * (1.0 + size), tol_comp);
    k.complementarity = k.complementarity.max(comp);
    if !size.is_finite() {
        // no scale to measure with
        k.stationarity = f64::INFINITY;
        return (k, 0.0);
    }
    (k, size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multipliers_of_the_violated_rows() {
        // rows 2 <= 1 (violated), 0 >= 1 (violated), 0 >= 0 (active), 5 free; the gradient of the violated part is (4, 0) - (3, 1)
        let p = Point { x: vec![0.0; 2], f: 0.0, c: vec![2.0, 0.0, 0.0, 5.0], h: 2.0, g: vec![0.0; 2], j: vec![3.0, 1.0, 4.0, 0.0, 1.0, -1.0, 7.0, 7.0] };
        let inf = f64::INFINITY;
        let b = Bounds { cl: &[-inf, 1.0, 0.0, -inf], cu: &[1.0, inf, inf, inf], xl: &[0.0, -inf], xu: &[inf; 2] };
        let mut nu = [-0.3, 0.2, 1.7, 0.0];
        let (k, size) = kkt_restoration(&p, &mut nu, &b, 1e-8, 1e-8, 1e-8);
        assert_eq!((nu, size), ([-1.0, 1.0, 1.0, 0.0], 1.0));
        // J'nu = (2, -2): z = (-2, 2), and no bound allows it
        assert_eq!((k.z, k.stationarity, k.complementarity), (vec![0.0, 0.0], 2.0, 0.0));
    }

    #[test]
    fn sums_that_leave_the_double_range() {
        // min -x with x fixed, free, at its upper and at its lower bound; J'y = inf, -inf, NaN: never a multiplier
        let e = f64::INFINITY;
        for (l, u) in [(1.0, 1.0), (-e, e), (0.0, 1.0), (1.0, 2.0)] {
            let b = Bounds { cl: &[0.0; 2], cu: &[0.0; 2], xl: &[l], xu: &[u] };
            for y in [[1e200, 0.0], [-1e200, 0.0], [1e200, 1e200]] {
                let k = kkt(&[1.0], &[0.0; 2], &[-1.0], &[1e200, -1e200], &y, &b, 1e-8, 1e-8);
                assert_eq!((k.stationarity, k.z[0]), (e, 0.0));
            }
        }
        // the gradient of the violated part is inf: nothing is stationary by comparison with it
        let p = Point { x: vec![0.0], f: 0.0, c: vec![0.0; 2], h: 2.0, g: vec![0.0], j: vec![1.7e308; 2] };
        let b = Bounds { cl: &[1.0; 2], cu: &[e; 2], xl: &[-e], xu: &[e] };
        let (k, size) = kkt_restoration(&p, &mut [1.0; 2], &b, 1e-8, 1e-8, 1e-8);
        assert_eq!((k.stationarity, size), (e, 0.0));
    }

    #[test]
    fn tamed() {
        assert_eq!(tame(&[1.0, -3.0, -3.0, 0.0], 2), [4.0, 0.0, 0.0, 3.0]);
        assert_eq!(tame(&[0.0], 1), [1e-8 * 1e-8]);
    }
}
