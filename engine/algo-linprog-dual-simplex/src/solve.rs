//! The driver: scaling, the phases, and the tests of the answer on the data as given.

use crate::exact::Sum;
use crate::mat::{Mat, Pace, SVec, Stop};
use crate::problem::*;
use crate::proof;
use crate::simplex::{Core, End, St};

const INF: f64 = f64::INFINITY;
/// The dual tolerance, on the scaled data, of the last clean-up.
const FINE: f64 = 1e-11;
/// Bound of a free variable in the box problem of dual phase 1; table 3.4 of Huangfu's thesis; (4.8) of Koberstein's has 10^4.
const FREE_BOX: f64 = 1000.0;

struct Scaling {
    row: Vec<f64>,
    col: Vec<f64>,
    /// Costs that are all below 1 are multiplied by this power of two, so that the largest one is in [1, 2).
    cost: f64,
}

/// The dual tolerance on the given data: relative to the largest cost when that is below 1, but for c = 0. Rounded down.
fn dual_tol(p: &Problem, o: &Options) -> f64 {
    let most = p.c.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    if most > 0.0 && most < 1.0 { (o.dual_tol * most).next_down().max(0.0) } else { o.dual_tol }
}

/// Four rounds of geometric scaling and one that brings the largest entry of each column near 1, by powers of two.
fn scaling(p: &Problem, on: bool, pace: &mut Pace) -> Result<Scaling, Stop> {
    let most = p.c.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    let cost = if most > 0.0 && most < 1.0 { (-most.log2().floor()).min(1000.0).exp2() } else { 1.0 };
    let mut s = Scaling { row: vec![1.0; p.m], col: vec![1.0; p.n], cost };
    let sizes = p.values.iter().filter(|v| **v != 0.0).map(|v| v.abs());
    let (least, most) = sizes.fold((INF, 0.0f64), |(a, b), v| (a.min(v), b.max(v)));
    if !on || most == 0.0 || (least >= 0.2 && most <= 5.0) {
        return Ok(s);
    }
    let power = |v: f64| if v > 0.0 && v.is_finite() { v.log2().round().clamp(-60.0, 60.0).exp2() } else { 1.0 };
    let mut entries = |f: &mut dyn FnMut(usize, usize, f64)| {
        for j in 0..p.n {
            pace.tick(1 + p.colptr[j + 1] - p.colptr[j])?;
            for k in p.colptr[j]..p.colptr[j + 1] {
                if p.values[k] != 0.0 {
                    f(p.rowind[k], j, p.values[k].abs());
                }
            }
        }
        Ok(())
    };
    let (mut row, mut col) = (vec![1.0f64; p.m], vec![1.0f64; p.n]);
    for _ in 0..4 {
        let mut r = vec![(INF, 0.0f64); p.m];
        entries(&mut |i, j, v| r[i] = (r[i].0.min(v * col[j]), r[i].1.max(v * col[j])))?;
        for i in 0..p.m {
            row[i] = if r[i].1 > 0.0 { 1.0 / (r[i].0.sqrt() * r[i].1.sqrt()) } else { 1.0 };
        }
        let mut c = vec![(INF, 0.0f64); p.n];
        entries(&mut |i, j, v| c[j] = (c[j].0.min(v * row[i]), c[j].1.max(v * row[i])))?;
        for j in 0..p.n {
            col[j] = if c[j].1 > 0.0 { 1.0 / (c[j].0.sqrt() * c[j].1.sqrt()) } else { 1.0 };
        }
    }
    for i in 0..p.m {
        s.row[i] = power(row[i]);
    }
    let mut c = vec![0.0f64; p.n];
    entries(&mut |i, j, v| c[j] = c[j].max(v * s.row[i]))?;
    for j in 0..p.n {
        s.col[j] = if c[j] > 0.0 { power(1.0 / c[j]) } else { 1.0 };
    }
    Ok(s)
}

struct Scaled {
    a: Mat,
    rows: Mat,
    s: Scaling,
    cost: Vec<f64>,
    lo: Vec<f64>,
    up: Vec<f64>,
}

impl Scaled {
    fn new(p: &Problem, on: bool, pace: &mut Pace) -> Result<Scaled, Stop> {
        let s = scaling(p, on, pace)?;
        let mut a = Mat { m: p.m, n: p.n, ptr: Vec::with_capacity(p.n + 1), ind: Vec::with_capacity(p.values.len()), val: Vec::with_capacity(p.values.len()) };
        a.ptr.push(0);
        for j in 0..p.n {
            pace.tick(1 + p.colptr[j + 1] - p.colptr[j])?;
            for k in p.colptr[j]..p.colptr[j + 1] {
                if p.values[k] != 0.0 {
                    a.ind.push(p.rowind[k] as u32);
                    a.val.push(p.values[k] * s.row[p.rowind[k]] * s.col[j]);
                }
            }
            a.ptr.push(a.ind.len());
        }
        let rows = a.transpose();
        // What is finite stays finite, also when the scaled value overflows.
        let keep = |old: f64, new: f64| if old.is_finite() { new.clamp(-f64::MAX, f64::MAX) } else { old };
        let mut cost: Vec<f64> = p.c.iter().zip(&s.col).map(|(&c, t)| keep(c, c * s.cost * t)).collect();
        cost.resize(p.n + p.m, 0.0);
        let bounds = |x: &[f64], r: &[f64]| -> Vec<f64> {
            let x = x.iter().zip(&s.col).map(|(&v, t)| keep(v, v / t));
            x.chain(r.iter().zip(&s.row).map(|(&v, t)| keep(v, v * t))).collect()
        };
        let (lo, up) = (bounds(&p.l, &p.rl), bounds(&p.u, &p.ru));
        Ok(Scaled { a, rows, s, cost, lo, up })
    }
}

/// One step of refinement of the basic variables and one of y, with residuals free of rounding error.
fn refine(c: &mut Core, pace: &mut Pace) -> Result<(), Stop> {
    let (n, m) = (c.n, c.m);
    let mut b = SVec::new(m);
    let mut s = Sum::default();
    for i in 0..m {
        s.clear();
        pace.tick(1 + c.rows.col(i).0.len())?;
        for (j, v) in c.rows.iter(i) {
            s.add_product(-v, c.x[j]);
        }
        s.add(c.x[n + i]);
        let v = s.value();
        // SVec::add drops what is below 1e-14, so the residual is scaled up
        if v != 0.0 {
            b.add(i, v * 1e10);
        }
    }
    if !b.idx.is_empty() {
        c.lu.ftran(&mut b);
        for i in 0..m {
            c.x[c.head[i] as usize] += b.val[i] * 1e-10;
        }
    }
    let mut b = SVec::new(m);
    for i in 0..m {
        let j = c.head[i] as usize;
        pace.tick(1 + if j < n { c.a.col(j).0.len() } else { 0 })?;
        s.clear();
        s.add(c.cost[j]);
        if j >= n {
            s.add(c.y.val[j - n]);
        } else {
            for (t, v) in c.a.iter(j) {
                s.add_product(-v, c.y.val[t]);
            }
        }
        let v = s.value();
        if v != 0.0 {
            b.add(i, v * 1e10);
        }
    }
    if !b.idx.is_empty() {
        c.lu.btran(&mut b);
        for i in 0..m {
            c.y.val[i] += b.val[i] * 1e-10;
        }
    }
    c.y.relist();
    c.reduced_costs();
    Ok(())
}

fn basis_of(c: &Core) -> Basis {
    let f = |j: usize| match c.st[j] {
        St::Basic => VarStatus::Basic,
        St::Upper => VarStatus::AtUpper,
        St::Free => VarStatus::Free,
        St::Lower | St::Fixed => VarStatus::AtLower,
    };
    Basis { cols: (0..c.n).map(f).collect(), rows: (c.n..c.n + c.m).map(f).collect() }
}

/// The answer on the given data with its residuals; the status is left for the caller.
fn extract(p: &Problem, s: &Scaled, c: &Core, pace: &mut Pace) -> Result<Solution, Stop> {
    let basis = basis_of(c);
    let mut x = vec![0.0; p.n];
    for j in 0..p.n {
        x[j] = match c.st[j] {
            St::Basic => c.x[j] * s.s.col[j],
            St::Lower | St::Fixed => p.l[j],
            St::Upper => p.u[j],
            St::Free => 0.0,
        };
    }
    let mut y: Vec<f64> =
        (0..p.m).map(|i| if c.st[p.n + i] == St::Basic { 0.0 } else { c.y.val[i] * s.s.row[i] / s.s.cost }).collect();
    let mut res = Residuals::default();
    let mut gap = Sum::default(); // c'x - dual objective
    let mut objective = Sum::default();
    let mut activity = vec![Sum::default(); p.m];
    let mut overflow = false;
    let mut z = vec![0.0; p.n];
    let mut t = Sum::default();
    let mut side = |st: VarStatus, v: f64, l: f64, u: f64, worst: &mut f64| {
        let wrong = match st {
            _ if l == u => 0.0,
            VarStatus::AtLower => (-v).max(0.0),
            VarStatus::AtUpper => v.max(0.0),
            _ => v.abs(),
        };
        *worst = worst.max(wrong);
        let b = if v > 0.0 { l } else { u };
        if v != 0.0 && b.is_finite() {
            gap.add_product(-v, b);
        }
    };
    for j in 0..p.n {
        t.clear();
        pace.tick(1 + 2 * (p.colptr[j + 1] - p.colptr[j]))?;
        t.add(p.c[j]);
        for k in p.colptr[j]..p.colptr[j + 1] {
            t.add_product(-p.values[k], y[p.rowind[k]]);
            if x[j] != 0.0 {
                activity[p.rowind[k]].add_product(p.values[k], x[j]);
            }
        }
        z[j] = t.value();
        side(basis.cols[j], z[j], p.l[j], p.u[j], &mut res.dual);
        res.primal = res.primal.max(p.l[j] - x[j]).max(x[j] - p.u[j]);
        objective.add_product(p.c[j], x[j]);
    }
    for i in 0..p.m {
        pace.tick(4)?;
        side(basis.rows[i], y[i], p.rl[i], p.ru[i], &mut res.dual);
        // the violation itself without cancellation
        let a = &mut activity[i];
        let v = a.value();
        overflow |= !v.is_finite();
        for (b, sign) in [(p.rl[i], -1.0), (p.ru[i], 1.0)] {
            if b.is_finite() && (v - b) * sign > -1e-3 * b.abs() {
                a.add(-b);
                res.primal = res.primal.max(a.value() * sign);
                a.add(b);
            }
        }
        let at = match basis.rows[i] {
            VarStatus::Basic => continue,
            VarStatus::AtLower => p.rl[i],
            VarStatus::AtUpper => p.ru[i],
            VarStatus::Free => 0.0,
        };
        if at != 0.0 {
            a.add(-at);
        }
        let off = a.value().abs();
        res.primal = res.primal.max(if off.is_finite() { off } else { INF });
    }
    let objective = objective.value();
    for j in 0..p.n {
        gap.add_product(p.c[j], x[j]);
    }
    res.gap = gap.value().abs();
    if !res.gap.is_finite() {
        res.gap = INF;
    }
    let mut objective = objective;
    if overflow || x.iter().chain(&y).chain(&z).any(|v| !v.is_finite()) || !objective.is_finite() {
        res = Residuals { primal: INF, dual: INF, gap: INF };
        // inf - inf is an overflow as well
        for v in x.iter_mut().chain(&mut y).chain(&mut z).chain([&mut objective]).filter(|v| v.is_nan()) {
            *v = INF;
        }
    }
    Ok(Solution {
        status: Status::Numerical,
        x,
        y,
        z,
        objective,
        basis,
        iterations: c.iterations,
        residuals: res,
        proof: Proof::None,
    })
}

/// Is the exact number behind the rounded v at most tol? The residuals are rounded up to twice, by 2^-52 in all.
fn within(v: f64, tol: f64) -> bool {
    v <= tol * (1.0 - 1e-15)
}

fn bare(p: &Problem, status: Status, proof: Proof) -> Solution {
    let side = |(l, u): (&f64, &f64)| match (l.is_finite(), u.is_finite()) {
        (true, _) => VarStatus::AtLower,
        (_, true) => VarStatus::AtUpper,
        _ => VarStatus::Free,
    };
    let cols = p.l.iter().zip(&p.u).map(side).collect();
    Solution {
        status,
        x: vec![0.0; p.n],
        y: vec![0.0; p.m],
        z: p.c.clone(),
        objective: 0.0,
        basis: Basis { cols, rows: vec![VarStatus::Basic; p.m] },
        iterations: 0,
        residuals: Residuals { primal: INF, dual: INF, gap: INF },
        proof,
    }
}

enum Step {
    Done(Box<Solution>),
    /// The answer failed a test or the run broke off: change the strategy.
    Again,
    /// Stopped in a pass over all the data.
    Stop,
}

impl From<Stop> for Step {
    fn from(_: Stop) -> Step {
        Step::Stop
    }
}

struct Run<'a, 'b> {
    p: &'a Problem,
    o: &'a Options,
    s: &'a Scaled,
    cancel: &'b mut dyn FnMut() -> bool,
}

impl Run<'_, '_> {
    fn extract(&mut self, c: &Core) -> Result<Solution, Stop> {
        extract(self.p, self.s, c, &mut Pace::new(self.cancel))
    }

    fn stopped(&mut self, c: &Core, end: End) -> Step {
        let Ok(mut r) = self.extract(c) else { return Step::Stop };
        r.status = if end == End::Cancelled { Status::Cancelled } else { Status::Limit };
        Step::Done(Box::new(r))
    }

    fn unscaled_ray(&mut self, c: &Core, v: &[f64]) -> Result<Option<Proof>, Stop> {
        let d: Vec<f64> = (0..c.n).map(|j| v[j] * self.s.s.col[j]).collect();
        proof::ray(self.p, &d, &mut Pace::new(self.cancel))
    }

    /// Dual simplex; an infeasible end is proved on the given data or the search goes on.
    fn dual(&mut self, c: &mut Core, perturb: bool) -> Result<(), Step> {
        for _ in 0..10 {
            match c.dual(perturb, self.cancel) {
                End::Optimal => return Ok(()),
                End::Infeasible => {
                    let y: Vec<f64> = c.farkas.iter().zip(&self.s.s.row).map(|(y, t)| y * t).collect();
                    if let Some(proof) = proof::farkas(self.p, &y, &mut Pace::new(self.cancel))? {
                        let mut r = self.extract(c)?;
                        let complete = matches!(proof, Proof::Farkas { radius, .. } if radius == INF);
                        r.status = if complete { Status::Infeasible } else { Status::InfeasibleWithin };
                        r.proof = proof;
                        return Err(Step::Done(Box::new(r)));
                    }
                }
                e @ (End::Limit | End::Cancelled) => return Err(self.stopped(c, e)),
                _ => return Err(Step::Again),
            }
        }
        Err(Step::Again)
    }

    /// The box problem (4.7): afterwards the basis is dual feasible for the costs at hand, or a ray is returned.
    fn phase_one(&mut self, c: &mut Core) -> Result<Option<Proof>, Step> {
        let bounds = (c.lo.clone(), c.up.clone());
        for j in 0..c.lo.len() {
            (c.lo[j], c.up[j]) = match (c.lo[j].is_finite(), c.up[j].is_finite()) {
                (true, true) => (0.0, 0.0),
                (true, false) => (0.0, 1.0),
                (false, true) => (-1.0, 0.0),
                (false, false) => (-FREE_BOX, FREE_BOX),
            };
        }
        c.place_all();
        let mut end = c.dual(true, self.cancel);
        // The verdict of the box problem is read off with its own bounds undone: only non-boxed variables count.
        let open = |c: &Core| {
            (0..c.lo.len()).any(|j| {
                let v = match (c.st[j], bounds.0[j].is_finite(), bounds.1[j].is_finite()) {
                    (St::Basic, ..) | (_, true, true) => 0.0,
                    (_, true, false) => -c.d[j],
                    (_, false, true) => c.d[j],
                    _ => c.d[j].abs(),
                };
                v > c.tol_d[j]
            })
        };
        let mut found = None;
        if end == End::Optimal && open(c) {
            if c.cost_changed {
                c.restore_costs();
                end = c.primal(self.cancel);
            }
            if end == End::Optimal && open(c) {
                found = Some(c.x.clone());
            }
        }
        (c.lo, c.up) = bounds;
        c.place_all();
        match end {
            End::Optimal => match found {
                None => Ok(None),
                Some(v) => self.unscaled_ray(c, &v)?.map(Some).ok_or(Step::Again),
            },
            End::Cancelled => Err(self.stopped(c, end)),
            End::Limit => {
                if c.refactor(self.cancel).is_none() {
                    return Err(self.stopped(c, End::Cancelled));
                }
                c.compute_primal();
                c.compute_dual();
                Err(self.stopped(c, end))
            }
            _ => Err(Step::Again),
        }
    }

    fn refined(&mut self, c: &mut Core) -> Result<Solution, Stop> {
        refine(c, &mut Pace::new(self.cancel))?;
        self.extract(c)
    }

    /// There is a ray: unbounded if there is a feasible point, infeasible if not.
    ///
    /// Any feasible point will do. The one reached from the basis at hand can be so large that its rounding errors
    /// exceed the tolerance; then the search starts once more from the logical basis, with all costs 0.
    fn with_ray(&mut self, c: &mut Core, ray: Proof) -> Step {
        for afresh in [false, true] {
            c.true_cost.fill(0.0);
            c.restore_costs();
            c.d.fill(0.0);
            if afresh {
                c.set_basis((0..c.n + c.m).map(|j| if j < c.n { St::Lower } else { St::Basic }).collect());
            } else if self.o.perturb {
                c.perturb();
            }
            match self.dual(c, !afresh) {
                Ok(()) => {}
                Err(Step::Again) => continue,
                Err(s) => return s,
            }
            c.restore_costs();
            c.compute_dual();
            let Ok(mut r) = self.refined(c) else { return Step::Stop };
            if within(r.residuals.primal, self.o.primal_tol) {
                let exact = matches!(ray, Proof::Ray { defect, .. } if defect == 0.0);
                r.status = if exact { Status::Unbounded } else { Status::NearUnbounded };
                r.proof = ray;
                return Step::Done(Box::new(r));
            }
        }
        Step::Again
    }

    /// A wrong-signed multiplier within the tolerance does little harm when the variable cannot move far. Without a
    /// bound on its way it can change the optimum by any amount, so the primal simplex goes on with a small dual
    /// tolerance. What comes out replaces the answer `r` when it passes the same tests.
    fn polish(&mut self, c: &mut Core, r: Solution) -> Solution {
        let open = |c: &Core, j: usize| c.dual_violation(j) > FINE && !(c.lo[j].is_finite() && c.up[j].is_finite());
        if !(0..c.d.len()).any(|j| open(c, j)) {
            return r;
        }
        for t in &mut c.tol_d {
            *t = t.min(FINE);
        }
        let better = match c.primal(self.cancel) {
            End::Optimal => self.refined(c).ok().and_then(|mut s| {
                let good = within(s.residuals.primal, self.o.primal_tol) && within(s.residuals.dual, r.residuals.dual);
                s.status = Status::Optimal;
                good.then_some(s)
            }),
            End::Unbounded => {
                let v = std::mem::take(&mut c.ray);
                match self.unscaled_ray(c, &v).ok().flatten().map(|ray| self.with_ray(c, ray)) {
                    Some(Step::Done(s)) if matches!(s.status, Status::Unbounded | Status::NearUnbounded) => Some(*s),
                    _ => None,
                }
            }
            _ => None,
        };
        better.unwrap_or(Solution { iterations: c.iterations, ..r })
    }

    fn attempt(&mut self, c: &mut Core, warm: bool, perturb: bool) -> Step {
        c.true_cost.copy_from_slice(&self.s.cost);
        c.restore_costs();
        if c.refactor(self.cancel).is_none() {
            return self.stopped(c, End::Cancelled);
        }
        c.compute_dual();
        c.compute_primal();
        let mut perturb = perturb;
        // A warm start that lost dual but not primal feasibility goes to the primal clean-up directly.
        let mut primal_first = warm && c.dual_infeasible() && c.primal_feasible();
        for _ in 0..8 {
            if !primal_first {
                if perturb {
                    c.perturb();
                    c.compute_dual();
                }
                if c.dual_infeasible() {
                    match self.phase_one(c) {
                        Err(s) => return s,
                        Ok(Some(ray)) => return self.with_ray(c, ray),
                        Ok(None) => {}
                    }
                }
                if let Err(s) = self.dual(c, self.o.perturb) {
                    return s;
                }
            }
            primal_first = false;
            perturb = false;
            if c.cost_changed {
                c.restore_costs();
                c.compute_dual();
            }
            if (0..c.d.len()).any(|j| c.dual_violation(j) > c.tol_d[j]) {
                match c.primal(self.cancel) {
                    End::Optimal => {}
                    End::NotFeasible => continue,
                    End::Unbounded => {
                        let v = std::mem::take(&mut c.ray);
                        return match self.unscaled_ray(c, &v) {
                            Ok(Some(ray)) => self.with_ray(c, ray),
                            Ok(None) => Step::Again,
                            Err(Stop) => Step::Stop,
                        };
                    }
                    e @ (End::Limit | End::Cancelled) => return self.stopped(c, e),
                    _ => return Step::Again,
                }
            }
            let Ok(mut r) = self.refined(c) else { return Step::Stop };
            if within(r.residuals.primal, self.o.primal_tol) && within(r.residuals.dual, dual_tol(self.p, self.o)) {
                r.status = Status::Optimal;
                return Step::Done(Box::new(self.polish(c, r)));
            }
            return Step::Again;
        }
        Step::Again
    }
}

/// Solves the problem. `start` is the basis of an earlier solve of a problem of the same size; when it leads to no answer
/// the solve starts again without it. `cancel` is called at least once per iteration and returns true to stop.
pub fn solve(
    p: &Problem,
    o: &Options,
    start: Option<&Basis>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, LpError> {
    p.validate()?;
    for t in [o.primal_tol, o.dual_tol] {
        if !(1e-10..=1e-3).contains(&t) {
            return Err(LpError::Tolerance);
        }
    }
    let mut basis: Option<Vec<St>> = None;
    if let Some(b) = start {
        let basics = b.cols.iter().chain(&b.rows).filter(|s| **s == VarStatus::Basic).count();
        if b.cols.len() != p.n || b.rows.len() != p.m || basics != p.m {
            return Err(LpError::Basis);
        }
        let f = |s: &VarStatus| match s {
            VarStatus::Basic => St::Basic,
            VarStatus::AtUpper => St::Upper,
            _ => St::Lower,
        };
        basis = Some(b.cols.iter().chain(&b.rows).map(f).collect());
    }
    if let Some(i) = (0..p.m).find(|&i| p.rl[i] > p.ru[i]) {
        return Ok(bare(p, Status::Infeasible, Proof::CrossedRow(i)));
    }
    if let Some(j) = (0..p.n).find(|&j| p.l[j] > p.u[j]) {
        return Ok(bare(p, Status::Infeasible, Proof::CrossedCol(j)));
    }

    let mut iterations = 0;
    let mut short = false;
    let dual_tol = dual_tol(p, o);
    // The strategies: with scaling and without; after a start that led nowhere, all of them again from nothing.
    let starts = if basis.is_some() { 2 } else { 1 };
    for (pass, scale) in (0..starts).flat_map(|s| [(s, true), (s, false)]) {
        if scale && !o.scale {
            continue;
        }
        if pass == 1 && scale == o.scale {
            basis = None;
        }
        let Ok(s) = Scaled::new(p, scale, &mut Pace::new(cancel)) else { return Err(LpError::Stopped) };
        let mut c = Core::new(&s.a, &s.rows, s.cost.clone(), s.lo.clone(), s.up.clone(), o.seed);
        c.limit = o.max_iterations;
        c.lu.set_room(o.room);
        c.iterations = iterations;
        for round in 0..4 {
            // Round 0 works to the tolerances in the scaled problem; later ones aim at the given data, with a margin.
            for j in 0..p.n + p.m {
                let t = if j < p.n { s.s.col[j] } else { 1.0 / s.s.row[j - p.n] };
                (c.tol_p[j], c.tol_d[j]) = if round == 0 {
                    (o.primal_tol, o.dual_tol)
                } else {
                    let f = [1.0, 0.3, 0.1, 0.01][round];
                    ((f * o.primal_tol * (1.0f64).min(1.0 / t)).max(1e-11), (f * dual_tol * s.s.cost * t.min(1.0)).max(1e-11))
                };
            }
            if round == 3 {
                c.lu.tau = 0.5;
            }
            let warm = basis.is_some();
            if let Some(b) = basis.take() {
                c.set_basis(b);
            }
            let mut run = Run { p, o, s: &s, cancel: &mut *cancel };
            match run.attempt(&mut c, warm, o.perturb && !warm) {
                Step::Done(r) if r.status == Status::Cancelled && c.lu.short() => return Err(LpError::Room),
                Step::Done(r) => return Ok(*r),
                Step::Stop => return Err(LpError::Stopped),
                Step::Again => {
                    basis = Some(c.st.iter().map(|s| if *s == St::Fixed { St::Lower } else { *s }).collect());
                }
            }
        }
        iterations = c.iterations;
        short |= c.lu.ever_short();
        // the last strategy: its answer is given back as it is
        if pass + 1 == starts && !scale {
            if short {
                return Err(LpError::Room);
            }
            return extract(p, &s, &c, &mut Pace::new(cancel)).map_err(|Stop| LpError::Stopped);
        }
    }
    unreachable!("the last strategy, without scaling, always runs")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scaled(p: &Problem, on: bool) -> Scaling {
        scaling(p, on, &mut Pace::new(&mut || false)).unwrap()
    }

    #[test]
    fn the_dual_tolerance_goes_with_the_largest_cost() {
        let o = Options::default();
        let of = |c: &[f64]| dual_tol(&Problem { c: c.to_vec(), n: c.len(), ..Problem::default() }, &o);
        for (c, right) in [(vec![0.5, -0.25], 0.5e-7), (vec![1e-3, -1e-2], 1e-9), (vec![1.0], 1e-7), (vec![-40.0], 1e-7), (vec![0.0], 1e-7)] {
            assert!(of(&c) <= right * (1.0 + 1e-15) && of(&c) >= right * (1.0 - 1e-15), "{c:?}");
        }
        assert_eq!(of(&[f64::from_bits(1)]), 0.0);
    }

    /// Rows a, equations a x = b, x free.
    fn equations(a: [[f64; 2]; 2], b: [f64; 2], c: [f64; 2]) -> Problem {
        let values = vec![a[0][0], a[1][0], a[0][1], a[1][1]];
        let (l, u) = (vec![-INF; 2], vec![INF; 2]);
        Problem { m: 2, n: 2, colptr: vec![0, 2, 4], rowind: vec![0, 1, 0, 1], values, c: c.to_vec(), rl: b.to_vec(), ru: b.to_vec(), l, u }
    }

    #[test]
    fn scaling_by_hand() {
        let one = |v: [f64; 2], c: [f64; 2]| {
            let mut p = equations([v, [0.0; 2]], [0.0; 2], c);
            p.m = 1;
            (p.colptr, p.rowind, p.values) = (vec![0, 1, 2], vec![0, 0], v.to_vec());
            p
        };
        // the row (1/16, 4) has the geometric mean 1/2: factor 2; then the columns 1/8 and 8 get 8 and 1/8
        let p = one([0.0625, -4.0], [3.0, 0.0]);
        let s = scaled(&p, true);
        assert_eq!((s.row, s.col, s.cost), (vec![2.0], vec![8.0, 0.125], 1.0));
        let s = scaled(&p, false);
        assert_eq!((s.row, s.col, s.cost), (vec![1.0], vec![1.0; 2], 1.0));
        // entries within [0.2, 5] stay
        let s = scaled(&one([0.2, 5.0], [0.0; 2]), true);
        assert_eq!((s.row, s.col, s.cost), (vec![1.0], vec![1.0; 2], 1.0));
        // the largest cost goes to [1, 2): 0.3 * 4; 2^-9 * 2^9
        assert_eq!(scaled(&one([1.0; 2], [-0.3, 0.1]), true).cost, 4.0);
        assert_eq!(scaled(&one([1.0; 2], [0.0, 0.5f64.powi(9)]), true).cost, 512.0);
    }

    #[test]
    fn refinement_repairs_x_and_y() {
        // 2 x1 + x2 = 4, x1 + 3 x2 = 7: x = (1, 2); costs (4, 7): y = (1, 2) as the matrix is symmetric
        let p = equations([[2.0, 1.0], [1.0, 3.0]], [4.0, 7.0], [4.0, 7.0]);
        let s = Scaled::new(&p, true, &mut Pace::new(&mut || false)).unwrap();
        let mut c = Core::new(&s.a, &s.rows, s.cost.clone(), s.lo.clone(), s.up.clone(), 1);
        c.set_basis(vec![St::Basic, St::Basic, St::Lower, St::Lower]);
        c.refactor(&mut || false).unwrap();
        c.compute_dual();
        c.compute_primal();
        for v in [&mut c.x[0], &mut c.y.val[0]] {
            *v += 1e-6;
        }
        for v in [&mut c.x[1], &mut c.y.val[1]] {
            *v -= 3e-6;
        }
        refine(&mut c, &mut Pace::new(&mut || false)).unwrap();
        for v in [&c.x[..2], &c.y.val[..]] {
            assert!((v[0] - 1.0).abs() < 1e-14 && (v[1] - 2.0).abs() < 1e-14, "{v:?}");
        }
    }
}
