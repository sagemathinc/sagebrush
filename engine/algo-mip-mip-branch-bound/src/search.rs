//! The search: nodes, branching, incumbents.

use crate::bound::{balance, far, interior, snap, Eval, Grid};
use crate::exact::Sum;
use crate::types::*;
use lp_dual::{Basis, Options as LpOptions, Problem, Proof, Status as LpStatus};
use std::cmp::Ordering;
use std::collections::BinaryHeap;
use std::rc::Rc;
use std::time::Duration;
#[cfg(not(all(target_family = "wasm", target_os = "unknown")))]
use std::time::Instant;
#[cfg(all(target_family = "wasm", target_os = "unknown"))]
use no_clock::Instant;

/// `std::time::Instant::now` panics on wasm32-unknown-unknown. There `solve` refuses a time limit, and no value of this
/// type exists.
#[cfg(all(target_family = "wasm", target_os = "unknown"))]
mod no_clock {
    #[derive(Clone, Copy, PartialEq, PartialOrd)]
    pub enum Instant {}
}

const INF: f64 = f64::INFINITY;
/// An LP value this close to an integer counts as one.
const INTEGRAL: f64 = 1e-6;
/// Largest violation of an incumbent.
const FEASIBLE: f64 = 1e-7;
/// Bounds of integer variables and branching points beyond this are left alone: k + 1 has to be a double.
const LARGE: f64 = 4503599627370496.0; // 2^52
/// Smallest factor of the product score.
const SCORE: f64 = 1e-6;
/// A dive ends when the node has used up this part of the gap (Achterberg 6.3).
const DIVE: f64 = 0.25;
/// Off the grid a gap target below this times |objective| counts as this: the bound is rounded down, so 0 is out of reach.
const FLOOR: f64 = 1e-9;
/// Costs above this are scaled down for the LP, whose dual tolerance is absolute for costs above 1.
const COST: f64 = 1048576.0; // 2^20

/// The multipliers behind a safe bound.
type Vector = Option<Rc<Vec<f64>>>;

/// What is known about a node.
#[derive(Clone)]
struct Bound {
    /// A theorem, by `y`.
    safe: f64,
    y: Vector,
    /// `safe`, or in the fast mode the value of the LP when that is larger.
    used: f64,
    /// Rounding noise in `used`, an estimate.
    noise: f64,
    infeasible: bool,
}

impl Bound {
    /// The better of two bounds of the same node.
    fn join(self, o: &Bound) -> Bound {
        if self.infeasible {
            return self;
        }
        let used = self.used.max(o.used);
        let noise = if self.used >= o.used { self.noise } else { o.noise };
        let s = if self.safe >= o.safe { self } else { o.clone() };
        Bound { used, noise, ..s }
    }
    fn proved(&self) -> bool {
        self.safe >= self.used
    }
}

struct Open {
    id: usize,
    bound: Bound,
    basis: Option<Rc<Basis>>,
    /// Branching variable, side, distance and value of the LP of the parent: for the pseudocosts.
    from: Option<(usize, bool, f64, f64)>,
}

impl PartialEq for Open {
    fn eq(&self, o: &Open) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Open {}
impl PartialOrd for Open {
    fn partial_cmp(&self, o: &Open) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
/// The largest is the one with the smallest bound, then the newest.
impl Ord for Open {
    fn cmp(&self, o: &Open) -> Ordering {
        o.bound.used.total_cmp(&self.bound.used).then(self.id.cmp(&o.id))
    }
}

struct Record {
    parent: usize,
    cut: Option<Cut>,
    fixing: Option<Box<(Rc<Vec<f64>>, Vec<Cut>)>>,
    body: Option<Leaf>,
    split: Option<(usize, f64, usize, usize)>,
}

struct Leaf {
    y: Vector,
    infeasible: bool,
    bound: f64,
}

/// The end of a time limit from now on; None when it is beyond the range of the clock.
#[cfg(not(all(target_family = "wasm", target_os = "unknown")))]
fn end(limit: Option<Duration>) -> Result<Option<Instant>, MipError> {
    Ok(limit.and_then(|t| Instant::now().checked_add(t)))
}
#[cfg(not(all(target_family = "wasm", target_os = "unknown")))]
fn passed(end: Instant) -> bool {
    Instant::now() >= end
}
#[cfg(all(target_family = "wasm", target_os = "unknown"))]
fn end(limit: Option<Duration>) -> Result<Option<Instant>, MipError> {
    if limit.is_some() { Err(MipError::NoClock) } else { Ok(None) }
}
#[cfg(all(target_family = "wasm", target_os = "unknown"))]
fn passed(end: Instant) -> bool {
    match end {}
}

struct Clock<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    end: Option<Instant>,
    hit: Option<Stop>,
}

impl Clock<'_> {
    fn check(&mut self) -> bool {
        if self.hit.is_none() {
            if (self.cancel)() {
                self.hit = Some(Stop::Cancelled);
            } else if self.end.is_some_and(passed) {
                self.hit = Some(Stop::Time);
            }
        }
        self.hit.is_some()
    }
}

/// A child tried by strong branching.
struct Tried {
    bound: Bound,
    basis: Option<Rc<Basis>>,
}

struct Choice {
    var: usize,
    at: f64,
    down: Option<Tried>,
    up: Option<Tried>,
}

/// The value v of an LP as a bound: rounded up on the grid, but not because of `error`, the error of the LP.
fn up_loose(grid: Option<&Grid>, v: f64, error: f64) -> f64 {
    let low = v - 1e-6f64.min(1e-6 * v.abs()).max(1e-9 * v.abs()).max(error);
    grid.map_or(low, |g| g.up(low)).max(v - error)
}

/// The error of the objective value of an LP answer, to first order. With large terms that cancel it can be far more than
/// 1e-9 of the value.
fn lp_error(s: &lp_dual::Solution) -> f64 {
    let size = |v: &[f64]| v.iter().map(|v| v.abs()).sum::<f64>();
    let error = s.residuals.gap + s.residuals.primal * size(&s.y) + s.residuals.dual * size(&s.x);
    if error.is_finite() { error } else { INF }
}

struct Search<'a, 'b> {
    /// The given problem, with integer bounds rounded; l and u change from node to node.
    p: Problem,
    /// The costs divided by `unit`, a power of two, for the LP.
    scaled: Vec<f64>,
    unit: f64,
    root: (Vec<f64>, Vec<f64>),
    integer: &'a [bool],
    o: &'a Options,
    clock: Clock<'b>,
    grid: Option<Grid>,
    eval: Eval,
    rows: Vec<Sum>,
    nodes: Vec<Record>,
    heap: BinaryHeap<Open>,
    bytes: usize,
    x: Option<Vec<f64>>,
    objective: f64,
    violation: f64,
    /// Sum of |c_j x_j| of the incumbent.
    size: f64,
    /// Sum of |c_j|.
    costs: f64,
    /// Smallest bound of a closed leaf or of a part cut off by reduced costs.
    closed: f64,
    proved: bool,
    solved: usize,
    iterations: usize,
    strong: usize,
    /// For each variable and side: sum of gains per unit, and their number.
    gains: Vec<[(f64, usize); 2]>,
    average: [(f64, usize); 2],
    root_x: Vec<f64>,
    /// Basis of the first LP, which only tells whether the relaxation is unbounded.
    first: Option<Rc<Basis>>,
    /// For c = 0 and for the costs: not tried, or the outcome.
    interior: [Option<Option<Rc<Vec<f64>>>>; 2],
}

impl<'a, 'b> Search<'a, 'b> {
    /// `p` has valid data, with integer bounds rounded.
    fn new(p: Problem, integer: &'a [bool], o: &'a Options, clock: Clock<'b>) -> Search<'a, 'b> {
        let n = p.n;
        let (scaled, unit) = scale(&p.c);
        Search {
            scaled,
            unit,
            root: (p.l.clone(), p.u.clone()),
            grid: Grid::new(&p.c, integer),
            costs: p.c.iter().map(|c| c.abs()).sum::<f64>().min(f64::MAX),
            p,
            integer,
            o,
            clock,
            eval: Eval::default(),
            rows: Vec::new(),
            nodes: Vec::new(),
            heap: BinaryHeap::new(),
            bytes: 0,
            x: None,
            objective: INF,
            violation: 0.0,
            size: 0.0,
            closed: INF,
            proved: true,
            solved: 0,
            iterations: 0,
            strong: 0,
            gains: vec![[(0.0, 0); 2]; n],
            average: [(0.0, 0); 2],
            root_x: Vec::new(),
            first: None,
            interior: [None, None],
        }
    }
}

impl Search<'_, '_> {
    // ---------------------------------------------------------------- bounds

    /// An open node with this bound cannot improve the incumbent by more than the gap targets.
    fn cutoff(&self) -> f64 {
        if self.x.is_none() {
            return INF;
        }
        self.objective - self.tolerance() * (1.0 - 1e-6)
    }

    /// This lower bound meets the gap targets.
    fn reached(&self, bound: f64) -> bool {
        self.x.is_some() && self.objective - bound <= self.tolerance()
    }

    /// Nothing in this node is better than the incumbent up to the targets, or, off the grid, up to the rounding noise of
    /// its bound. Noise only ends the work on a node: OPTIMAL needs the targets.
    fn done(&self, b: &Bound) -> bool {
        let noise = b.noise.min(1e-9 * (self.size + self.costs));
        b.infeasible || self.reached(b.used) || (!self.on_grid() && b.used + noise >= self.objective) // infinite without incumbent
    }

    /// The bounds of better points are rounded up to multiples, so that a gap closes exactly.
    fn on_grid(&self) -> bool {
        self.grid.as_ref().is_some_and(|g| g.holds(self.objective))
    }

    fn tolerance(&self) -> f64 {
        let o = &self.o;
        let asked = o.gap_abs.max(o.gap_rel * self.objective.abs().max(1e-10));
        if self.on_grid() { asked } else { asked.max(FLOOR * self.objective.abs()) }
    }

    fn up(&self, v: f64) -> f64 {
        self.grid.as_ref().map_or(v, |g| g.up(v))
    }

    /// The best safe bound, with its noise (or proof that the node is empty, when `cost` is false) from y and vectors near it.
    fn safe(&mut self, y: &[f64], cost: bool, enough: f64) -> (f64, f64, Vec<f64>) {
        let mut y = y.to_vec();
        let mut best = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut y, cost);
        let mut noise = self.eval.noise;
        if best >= enough || self.p.m == 0 {
            return (best, noise, y);
        }
        let mut t = snap(&y);
        let b = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut t, cost);
        if b > best {
            (best, noise, y) = (b, self.eval.noise, t);
        }
        let free = |(l, u): (&f64, &f64)| l.is_infinite() && u.is_infinite();
        let free = self.p.l.iter().zip(&self.p.u).any(free);
        if free && best < enough {
            let mut t = y.clone();
            balance(&self.p, &self.p.l, &self.p.u, &mut t, cost);
            let b = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut t, cost);
            if b > best {
                (best, noise, y) = (b, self.eval.noise, t);
            }
        }
        if best >= enough || !self.root.0.iter().chain(&self.root.1).any(|&b| far(b)) {
            return (best, noise, y);
        }
        if let Some(w) = self.interior(cost) {
            // The smallest step from y towards w after which no z_j is on the wrong side; z for w first, then for y.
            self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut w.to_vec(), cost);
            let zw = self.eval.z.clone();
            let mut from = y.clone();
            self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut from, cost);
            let mut step = 0.0f64;
            for (j, (&z, &w)) in self.eval.z.iter().zip(&zw).enumerate() {
                // a free column is for `balance`
                if self.p.l[j].is_infinite() && self.p.u[j].is_infinite() {
                    continue;
                }
                let wrong = far(if z > 0.0 { self.p.l[j] } else { self.p.u[j] });
                if z != 0.0 && wrong {
                    let gain = -w * z.signum();
                    // a z_j that is not dust belongs where it is
                    let d = if gain > 0.0 { z.abs() / gain } else { INF };
                    if d < 0.01 || (if z > 0.0 { self.p.l[j] } else { self.p.u[j] }).is_infinite() {
                        step = step.max(d);
                    }
                }
            }
            if step < 0.01 {
                // the new vector is rounded as well, so the least step may be too short
                for e in [-50, -42, -34] {
                    let d = step * 1.001 + 2f64.powi(e);
                    let mut t: Vec<f64> = from.iter().zip(w.iter()).map(|(y, w)| (y + d * w) / if cost { 1.0 + d } else { 1.0 }).collect();
                    if free {
                        balance(&self.p, &self.p.l, &self.p.u, &mut t, cost);
                    }
                    let b = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut t, cost);
                    if b > best {
                        (best, noise, y) = (b, self.eval.noise, t);
                        break;
                    }
                }
            }
        }
        (best, noise, y)
    }

    /// `bound::interior` for the box of the root, computed once.
    fn interior(&mut self, cost: bool) -> Option<Rc<Vec<f64>>> {
        let which = cost as usize;
        if self.interior[which].is_none() {
            std::mem::swap(&mut self.p.c, &mut self.scaled);
            let (p, clock) = (&self.p, &mut self.clock);
            let mut w = interior(p, &self.root.0, &self.root.1, cost, &mut || clock.check());
            std::mem::swap(&mut self.p.c, &mut self.scaled);
            if cost {
                w.iter_mut().flatten().for_each(|v| *v *= self.unit);
            }
            if clock.hit.is_none() {
                self.interior[which] = Some(w.map(Rc::new));
            }
        }
        self.interior[which].clone().flatten()
    }

    /// y is a Farkas vector but for dust in z that meets infinite bounds. When w has z > 0 there, w + s y with a large s
    /// proves a high bound on the objective instead.
    fn high(&mut self, y: &[f64]) -> Option<(f64, Vec<f64>)> {
        let w = self.interior(true)?;
        self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut w.to_vec(), true);
        let zw = self.eval.z.clone();
        let mut y = y.to_vec();
        self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut y, false);
        let mut s = 1e12 / y.iter().fold(0.0f64, |s, v| s.max(v.abs()));
        for (j, (&z, &w)) in self.eval.z.iter().zip(&zw).enumerate() {
            if z != 0.0 && (if z > 0.0 { self.p.l[j] } else { self.p.u[j] }).is_infinite() {
                s = s.min(-w * z.signum() / z.abs() / 2.0);
            }
        }
        if !(s > 0.0 && s.is_finite()) {
            return None;
        }
        let mut t: Vec<f64> = w.iter().zip(&y).map(|(w, y)| w + s * y).collect();
        let b = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut t, true);
        (b > -INF).then_some((b, t))
    }

    /// The bound that an LP answer on the box in `self.p` gives.
    fn assess(&mut self, s: &lp_dual::Solution) -> Bound {
        let none = Bound { safe: -INF, y: None, used: -INF, noise: 0.0, infeasible: false };
        match s.status {
            LpStatus::Infeasible | LpStatus::InfeasibleWithin => {
                if let Proof::Farkas { y, .. } = &s.proof {
                    let (b, _, y) = self.safe(y, false, f64::MIN_POSITIVE);
                    if b > 0.0 {
                        return Bound { safe: INF, y: Some(Rc::new(y)), used: INF, noise: 0.0, infeasible: true };
                    }
                    if let Some((b, y)) = self.high(&y) {
                        if self.o.safe || (self.x.is_some() && b >= self.objective) {
                            return Bound { safe: b, y: Some(Rc::new(y)), used: b, noise: 0.0, infeasible: false };
                        }
                    }
                }
                if self.o.safe { none } else { Bound { used: INF, infeasible: true, ..none } }
            }
            _ => {
                let lp = if s.status == LpStatus::Optimal && s.objective.is_finite() { s.objective } else { -INF };
                let enough = lp - 1e-9 * lp.abs().max(1e-3);
                let (b, noise, y) = self.safe(&s.y, true, enough);
                let mut safe = self.up(b);
                // In the fast mode the LP decides when the safe bound is much weaker.
                let (mut used, mut noise, mut y) = (safe, noise, y);
                if !self.o.safe && b < enough {
                    let error = lp_error(s);
                    (used, noise) = (safe.max(up_loose(self.grid.as_ref(), lp, error)), error.max(1e-9 * lp.abs()));
                }
                // With all costs on fixed variables c'x is known, whatever the rounding errors in y.
                if used < lp && (0..self.p.n).all(|j| self.p.c[j] == 0.0 || self.p.l[j] == self.p.u[j]) {
                    let mut zero = vec![0.0; self.p.m];
                    let b = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut zero, true);
                    let b = self.up(b);
                    if b > safe {
                        (safe, y) = (b, zero);
                        if b >= used {
                            (used, noise) = (b, 0.0);
                        }
                    }
                }
                Bound { safe, y: (safe > -INF).then(|| Rc::new(y)), used, noise, infeasible: false }
            }
        }
    }

    // ---------------------------------------------------------------- the LP

    fn lp(&mut self, start: Option<&Basis>, pivots: Option<usize>) -> Option<lp_dual::Solution> {
        let mut o = LpOptions { dual_tol: 1e-9, max_iterations: pivots.unwrap_or(usize::MAX), ..LpOptions::default() };
        let mut s = self.call(&o, start)?;
        if s.status == LpStatus::Numerical && pivots.is_none() {
            (o.dual_tol, o.seed) = (1e-7, 2);
            s = self.call(&o, None)?;
        }
        Some(s)
    }

    /// Solves the LP of `self.p` with its costs divided by `self.unit`; the answer is for the costs as given.
    fn call(&mut self, o: &LpOptions, start: Option<&Basis>) -> Option<lp_dual::Solution> {
        let clock = &mut self.clock;
        std::mem::swap(&mut self.p.c, &mut self.scaled);
        let s = lp_dual::solve(&self.p, o, start, &mut || clock.check());
        std::mem::swap(&mut self.p.c, &mut self.scaled);
        let mut s = s.ok()?;
        self.iterations = self.iterations.saturating_add(s.iterations);
        let unit = self.unit;
        if unit != 1.0 {
            s.y.iter_mut().chain(&mut s.z).for_each(|v| *v *= unit);
            s.objective *= unit;
            s.residuals.dual *= unit;
            s.residuals.gap *= unit;
            if let Proof::Ray { cost, .. } = &mut s.proof {
                *cost *= unit;
            }
        }
        Some(s)
    }

    /// Puts the box of the node into `self.p`.
    fn enter(&mut self, id: usize) {
        self.p.l.copy_from_slice(&self.root.0);
        self.p.u.copy_from_slice(&self.root.1);
        let mut at = id;
        loop {
            let r = &self.nodes[at];
            let cuts = r.fixing.iter().flat_map(|f| f.1.iter()).chain(&r.cut);
            for c in cuts {
                if c.upper {
                    self.p.u[c.var] = self.p.u[c.var].min(c.at);
                } else {
                    self.p.l[c.var] = self.p.l[c.var].max(c.at);
                }
            }
            if at == 0 {
                return;
            }
            at = r.parent;
        }
    }

    // ---------------------------------------------------------------- incumbents

    /// Takes x as incumbent when it is integral, feasible to 1e-7 and better than the last one.
    fn offer(&mut self, x: Vec<f64>) -> bool {
        let given = (std::mem::take(&mut self.p.l), std::mem::take(&mut self.p.u));
        self.p.l.clone_from(&self.root.0);
        self.p.u.clone_from(&self.root.1);
        let violation = self.eval.violation(&self.p, &mut self.rows, &x);
        (self.p.l, self.p.u) = given;
        let (objective, size) = self.eval.objective(&self.p.c, &x);
        if !(violation <= FEASIBLE) || !objective.is_finite() || !size.is_finite() {
            return false;
        }
        if self.x.is_none() || objective < self.objective {
            self.x = Some(x);
            self.objective = objective + 0.0;
            self.violation = violation;
            self.size = size;
        }
        true
    }

    /// x with integers on I and inside the bounds of the root.
    fn rounded(&self, x: &[f64]) -> Vec<f64> {
        let fit = |j: usize| {
            let v = if self.integer[j] { x[j].round() } else { x[j] };
            v.max(self.root.0[j]).min(self.root.1[j]) + 0.0
        };
        (0..self.p.n).map(fit).collect()
    }

    /// The best point with the integers of x inside the box of the node; false when none was found that is feasible.
    fn complete(&mut self, x: &[f64], basis: Option<&Basis>) -> bool {
        let x = self.rounded(x);
        if !self.integer.contains(&false) {
            return self.offer(x);
        }
        let given = (self.p.l.clone(), self.p.u.clone());
        for j in 0..self.p.n {
            if self.integer[j] {
                (self.p.l[j], self.p.u[j]) = (x[j], x[j]);
            }
        }
        let mut found = false;
        for primal_tol in [1e-7, 1e-9] {
            let Some(s) = self.call(&LpOptions { primal_tol, ..LpOptions::default() }, basis) else { break };
            if s.status != LpStatus::Optimal {
                break;
            }
            let mut y = self.rounded(&s.x);
            (0..self.p.n).filter(|&j| self.integer[j]).for_each(|j| y[j] = x[j]);
            found = self.offer(y);
            if found {
                break;
            }
        }
        (self.p.l, self.p.u) = given;
        found
    }

    /// Tries the nearest integers, without an LP.
    fn round_off(&mut self, x: &[f64]) {
        let x = self.rounded(x);
        // cheap tests first
        let value: f64 = self.p.c.iter().zip(&x).map(|(c, x)| c * x).sum();
        if self.x.is_some() && !(value < self.objective) {
            return;
        }
        let mut row = vec![0.0; self.p.m];
        for j in 0..self.p.n {
            if x[j] != 0.0 {
                for k in self.p.colptr[j]..self.p.colptr[j + 1] {
                    row[self.p.rowind[k]] += self.p.values[k] * x[j];
                }
            }
        }
        let slack = |b: f64| 2.0 * FEASIBLE + 1e-12 * b.abs();
        let p = &self.p;
        if (0..p.m).all(|i| row[i] >= p.rl[i] - slack(p.rl[i]) && row[i] <= p.ru[i] + slack(p.ru[i])) {
            self.offer(x);
        }
    }

    // ---------------------------------------------------------------- branching

    fn gain(&self, j: usize, up: bool) -> f64 {
        let side = up as usize;
        let mean = |(s, n): (f64, usize)| if n > 0 { Some(s / n as f64) } else { None };
        mean(self.gains[j][side]).unwrap_or_else(|| mean(self.average[side]).unwrap_or(1.0))
    }

    fn learn(&mut self, j: usize, up: bool, dist: f64, gain: f64) {
        let g = gain.max(0.0) / dist;
        if g.is_finite() {
            for s in [&mut self.gains[j][up as usize], &mut self.average[up as usize]] {
                *s = (s.0 + g, s.1 + 1);
            }
        }
    }

    /// One side of strong branching, on the box of the node with one bound changed.
    fn attempt(&mut self, j: usize, up: bool, at: f64, basis: &Rc<Basis>) -> Option<(Tried, f64)> {
        let old = (self.p.l[j], self.p.u[j]);
        if up {
            self.p.l[j] = at;
        } else {
            self.p.u[j] = at;
        }
        let before = self.iterations;
        let s = self.lp(Some(basis), Some(self.o.strong_pivots));
        self.strong = self.strong.saturating_add(self.iterations - before);
        let r = s.filter(|s| s.status != LpStatus::Cancelled).map(|s| {
            let bound = self.assess(&s);
            let value = match s.status {
                LpStatus::Optimal => s.objective,
                LpStatus::Limit if s.residuals.dual.is_finite() => s.objective,
                _ => bound.safe,
            };
            (Tried { bound, basis: Some(Rc::new(s.basis)) }, value)
        });
        (self.p.l[j], self.p.u[j]) = old;
        r
    }

    /// Reliability branching among the fractional variables.
    fn choose(&mut self, x: &[f64], value: f64, basis: &Rc<Basis>, node: &Bound) -> Option<Choice> {
        let mut list: Vec<(f64, usize, f64)> = Vec::new();
        let score = |a: f64, b: f64| a.max(SCORE) * b.max(SCORE);
        for j in 0..self.p.n {
            if !self.integer[j] || (x[j] - x[j].round()).abs() <= INTEGRAL || !(x[j].abs() < LARGE) {
                continue;
            }
            let (k, l, u) = (x[j].floor(), self.p.l[j], self.p.u[j]);
            if k < l || k + 1.0 > u {
                continue;
            }
            let f = x[j] - k;
            list.push((score(f * self.gain(j, false), (1.0 - f) * self.gain(j, true)), j, k));
        }
        list.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let mut best: Option<(f64, Choice)> = None;
        let mut idle = 0;
        let budget = 100_000usize.saturating_add((self.iterations - self.strong) / 2);
        for (mut s, j, k) in list {
            let (mut down, mut up) = (None, None);
            let tries = self.gains[j][0].1.min(self.gains[j][1].1);
            if tries < self.o.reliability && self.strong <= budget && idle < self.o.lookahead {
                let f = x[j] - k;
                let a = self.attempt(j, false, k, basis)?;
                let b = self.attempt(j, true, k + 1.0, basis)?;
                if self.done(&a.0.bound) || self.done(&b.0.bound) {
                    let join = |t: Tried| Tried { bound: t.bound.join(node), ..t };
                    return Some(Choice { var: j, at: k, down: Some(join(a.0)), up: Some(join(b.0)) });
                }
                self.learn(j, false, f, a.1 - value);
                self.learn(j, true, 1.0 - f, b.1 - value);
                s = score(a.1 - value, b.1 - value);
                idle += 1;
                (down, up) = (Some(a.0), Some(b.0));
            }
            let better = best.as_ref().is_none_or(|(t, c)| s > *t || (s == *t && j < c.var));
            if better {
                idle = 0;
                best = Some((s, Choice { var: j, at: k, down, up }));
            }
        }
        best.map(|(_, mut c)| {
            for t in [&mut c.down, &mut c.up].into_iter().flatten() {
                t.bound = t.bound.clone().join(node);
            }
            c
        })
    }

    /// Without a fractional value: any integer variable that is not fixed, split at its value or in the middle.
    fn any_split(&self, x: &[f64]) -> Option<Choice> {
        let mut best: Option<(f64, usize, f64)> = None;
        for j in (0..self.p.n).filter(|&j| self.integer[j]) {
            let (l, u) = (self.p.l[j], self.p.u[j]);
            if !(l < u) {
                continue;
            }
            let v = if x[j].is_finite() { x[j].max(l).min(u) } else if l.is_finite() && u.is_finite() { l + (u - l) / 2.0 } else { 0f64.max(l).min(u) };
            if !(v.abs() < LARGE) {
                continue;
            }
            let near = v.round();
            let at = if near < v { near } else if near > v { near - 1.0 } else if near < u { near } else { near - 1.0 };
            let off = (v - near).abs();
            if at >= l && at < u && best.is_none_or(|b| off > b.0) {
                best = Some((off, j, at));
            }
        }
        best.map(|(_, var, at)| Choice { var, at, down: None, up: None })
    }

    /// Tightens integer bounds by reduced costs: beyond them no point is better than the cutoff.
    fn fix(&mut self, id: usize, y: &Rc<Vec<f64>>) {
        let cut = self.cutoff();
        if !(cut < INF) {
            return;
        }
        let mut v = y.to_vec();
        let base = self.eval.lower(&self.p, &self.p.l, &self.p.u, &mut v, true);
        if !base.is_finite() {
            return;
        }
        let mut cuts = Vec::new();
        for j in (0..self.p.n).filter(|&j| self.integer[j]) {
            let (l, u, z) = (self.p.l[j], self.p.u[j], self.eval.z[j]);
            let (from, room) = if z > 0.0 { (l, u - l) } else { (u, u - l) };
            // room >= 1: a fixed variable has nothing to cut off
            if !(z.abs() > 1e-9) || !(room >= 1.0) || !(from.abs() < LARGE) {
                continue;
            }
            let z = z.abs().next_down().next_down();
            let bound = |t: f64| self.up((base + (z * t).next_down()).next_down());
            let mut t = ((cut - base) / z).ceil().max(1.0);
            // on a grid one step less can be enough
            if self.grid.is_some() && t > 1.0 && t < LARGE {
                let g = self.grid.as_ref().map_or(0.0, |g| g.below(cut));
                t = t.min(((g - base) / z).floor().max(0.0) + 1.0);
            }
            if !(t <= room) || !(t < LARGE) {
                continue;
            }
            if bound(t) < cut {
                t += 1.0;
                if !(t <= room) || bound(t) < cut {
                    continue;
                }
            }
            self.closed = self.closed.min(bound(t));
            let upper = self.eval.z[j] > 0.0;
            cuts.push(Cut { var: j, upper, at: if upper { l + t - 1.0 } else { u - t + 1.0 } });
        }
        if cuts.is_empty() {
            return;
        }
        for c in &cuts {
            if c.upper {
                self.p.u[c.var] = c.at;
            } else {
                self.p.l[c.var] = c.at;
            }
        }
        self.bytes = self.bytes.saturating_add(cuts.len() * size_of::<Cut>() + self.vector_bytes());
        self.nodes[id].fixing = Some(Box::new((y.clone(), cuts)));
    }

    // ---------------------------------------------------------------- the tree

    fn vector_bytes(&self) -> usize {
        8 * self.p.m
    }

    fn open_bytes(&self) -> usize {
        size_of::<Open>() + self.p.n + self.p.m + self.vector_bytes()
    }

    fn close(&mut self, id: usize, b: Bound) {
        self.closed = self.closed.min(b.used);
        self.proved &= b.proved();
        self.bytes = self.bytes.saturating_add(if self.o.tree { self.vector_bytes() } else { 0 });
        // a vector that is not asked for is dropped here
        let y = if self.o.tree && b.proved() { b.y } else { None };
        self.nodes[id].body = Some(Leaf { y, infeasible: b.infeasible, bound: b.used });
    }

    fn push(&mut self, n: Open) {
        self.bytes = self.bytes.saturating_add(self.open_bytes());
        self.heap.push(n);
    }

    fn pop(&mut self) -> Option<Open> {
        let n = self.heap.pop();
        if n.is_some() {
            self.bytes = self.bytes.saturating_sub(self.open_bytes());
        }
        n
    }

    /// Makes the two children. The one to dive into is returned, the other goes to the heap.
    fn split(&mut self, id: usize, c: Choice, node: &Bound, basis: &Rc<Basis>, x: Option<(&[f64], f64)>) -> Option<Open> {
        let first = self.nodes.len();
        self.nodes[id].split = Some((c.var, c.at, first, first + 1));
        let dist = x.map(|(x, value)| (x[c.var] - c.at, value));
        // Martin's rule: away from the value at the root
        let up_first = match x {
            Some((x, _)) if self.root_x.len() == x.len() => {
                let (v, r) = (x[c.var], self.root_x[c.var]);
                if v != r { v > r } else { v - c.at > 0.5 }
            }
            _ => false,
        };
        let mut dive = None;
        for (up, tried) in [(false, c.down), (true, c.up)] {
            let child = self.nodes.len();
            let at = if up { c.at + 1.0 } else { c.at };
            self.nodes.push(Record { parent: id, cut: Some(Cut { var: c.var, upper: !up, at }), fixing: None, body: None, split: None });
            self.bytes = self.bytes.saturating_add(size_of::<Record>());
            let from = match (&tried, dist) {
                (None, Some((f, value))) if f > INTEGRAL && f < 1.0 - INTEGRAL => Some((c.var, up, if up { 1.0 - f } else { f }, value)),
                _ => None,
            };
            let t = tried.unwrap_or(Tried { bound: node.clone(), basis: None });
            if self.done(&t.bound) {
                self.close(child, t.bound);
                continue;
            }
            let open = Open { id: child, bound: t.bound, basis: t.basis.or_else(|| Some(basis.clone())), from };
            if up == up_first || dive.is_none() {
                if let Some(old) = dive.replace(open) {
                    self.push(old);
                }
            } else {
                self.push(open);
            }
        }
        dive
    }

    /// Solves the node and closes or splits it. None: nothing to dive into. Err: stopped, the node stays open.
    fn process(&mut self, n: Open) -> Result<Option<Open>, Open> {
        self.enter(n.id);
        let Some(s) = self.lp(n.basis.as_deref(), None) else { return Err(n) };
        if s.status == LpStatus::Cancelled {
            return Err(n);
        }
        self.solved += 1;
        let optimal = s.status == LpStatus::Optimal;
        let mut b = self.assess(&s);
        if self.clock.hit.is_some() {
            return Err(n);
        }
        if let (true, Some((j, up, dist, before))) = (optimal, n.from) {
            self.learn(j, up, dist, s.objective - before);
        }
        b = b.join(&n.bound);
        if self.done(&b) {
            self.close(n.id, b);
            return Ok(None);
        }
        let basis = Rc::new(s.basis);
        if n.id == 0 && optimal {
            self.root_x.clone_from(&s.x);
        }
        let whole = (0..self.p.n).all(|j| !self.integer[j] || (s.x[j] - s.x[j].round()).abs() <= INTEGRAL);
        if optimal {
            if whole {
                self.complete(&s.x, Some(&basis));
            } else {
                self.round_off(&s.x);
            }
            if self.clock.hit.is_some() {
                return Err(Open { bound: b, basis: Some(basis), ..n });
            }
            if self.done(&b) {
                self.close(n.id, b);
                return Ok(None);
            }
            if let Some(y) = b.y.clone() {
                self.fix(n.id, &y);
            }
        }
        let mut choice = None;
        if optimal && !whole {
            choice = self.choose(&s.x, s.objective, &basis, &b);
            if self.clock.hit.is_some() {
                return Err(Open { bound: b, basis: Some(basis), ..n });
            }
        }
        // Safe mode only: the LP says that the node is done, but the proof failed on a variable without bounds. Smaller
        // nodes would fail in the same way, so the node is closed with the bound it has.
        let hopeless = matches!(s.status, LpStatus::Infeasible | LpStatus::InfeasibleWithin)
            || (optimal && b.used == -INF && s.objective >= self.cutoff());
        if choice.is_none() && !hopeless {
            choice = self.any_split(&s.x);
        }
        match choice {
            Some(c) => {
                let x = optimal.then_some((&s.x[..], s.objective));
                Ok(self.split(n.id, c, &b, &basis, x))
            }
            None => {
                self.close(n.id, b);
                Ok(None)
            }
        }
    }

    /// The root: like any node, but here the relaxation can be unbounded.
    fn unbounded(&mut self) -> Option<Solution> {
        let s = self.lp(None, None)?;
        let status = match s.status {
            LpStatus::Unbounded => Status::UnboundedRelaxation,
            LpStatus::NearUnbounded => Status::NearUnbounded,
            _ => {
                self.first = Some(Rc::new(s.basis));
                return None;
            }
        };
        let Proof::Ray { d, cost, defect } = s.proof else { return None };
        let mut r = self.answer(status, -INF, false);
        (r.nodes, r.ray) = (1, Some((d, cost, defect)));
        Some(r)
    }

    fn answer(&mut self, status: Status, bound: f64, proved: bool) -> Solution {
        let objective = if self.x.is_some() { self.objective } else { INF };
        let gap = if self.x.is_none() { INF } else { (objective - bound).max(0.0) / objective.abs().max(1e-10) };
        Solution {
            status,
            x: self.x.take(),
            objective,
            violation: self.violation,
            bound,
            gap,
            proved,
            nodes: self.solved,
            iterations: self.iterations,
            ray: None,
            tree: None,
        }
    }

    fn run(&mut self) -> Solution {
        self.nodes.push(Record { parent: 0, cut: None, fixing: None, body: None, split: None });
        if let Some(x) = &self.o.start {
            let x = x.clone();
            let r = self.rounded(&x);
            if self.integer.contains(&false) {
                self.complete(&x, None);
            }
            self.offer(r);
        }
        if let Some(r) = self.unbounded() {
            return r;
        }
        let none = Bound { safe: -INF, y: None, used: -INF, noise: 0.0, infeasible: false };
        let mut next = Some(Open { id: 0, bound: none, basis: self.first.take(), from: None });
        let mut stop = None;
        let mut steps = 0; // of this dive
        let longest = 100 + self.integer.iter().filter(|&&i| i).count();
        while let Some(n) = next.take().or_else(|| self.pop()) {
            if self.done(&n.bound) {
                self.close(n.id, n.bound);
                continue;
            }
            let least = self.heap.peek().map_or(INF, |t| t.bound.used).min(self.closed);
            // leave a dive that has used up its part of the gap, or is long (unbounded variables)
            steps += 1;
            let n = if steps > longest || (self.x.is_some() && n.bound.used > least + DIVE * (self.objective - least)) {
                steps = 0;
                self.push(n);
                let Some(n) = self.pop() else { break };
                n
            } else {
                n
            };
            match self.step(n) {
                Ok(t) => {
                    steps = if t.is_some() { steps } else { 0 };
                    next = t;
                }
                Err(s) => {
                    stop = Some(s);
                    break;
                }
            }
        }
        self.finish(stop)
    }

    fn step(&mut self, n: Open) -> Result<Option<Open>, Stop> {
        let stop = if self.clock.check() {
            self.clock.hit
        } else if self.solved >= self.o.node_limit {
            Some(Stop::Nodes)
        } else if self.bytes > self.o.memory_limit {
            Some(Stop::Memory)
        } else {
            None
        };
        if let Some(s) = stop {
            self.push(n);
            return Err(s);
        }
        self.process(n).map_err(|n| {
            self.push(n);
            self.clock.hit.unwrap_or(Stop::Cancelled)
        })
    }

    fn finish(&mut self, stop: Option<Stop>) -> Solution {
        // what is still open becomes a leaf with the bound it has
        while let Some(n) = self.pop() {
            self.close(n.id, n.bound);
        }
        let bound = if self.x.is_some() { self.closed.min(self.objective) } else { self.closed };
        let reached = self.reached(bound);
        let status = match stop {
            _ if reached => Status::Optimal,
            Some(s) => Status::Limit(s),
            None if self.x.is_none() && bound == INF => Status::Infeasible,
            None => Status::Unproved,
        };
        let proved = self.proved;
        let mut r = self.answer(status, bound, proved);
        if self.o.tree {
            r.tree = Some(self.tree());
        }
        r
    }

    fn tree(&mut self) -> Tree {
        let mut t = Tree::default();
        let mut last: std::collections::HashMap<*const Vec<f64>, usize> = Default::default();
        let mut keep: Vec<Rc<Vec<f64>>> = Vec::new(); // so that no address is used twice
        let mut index = |y: Rc<Vec<f64>>, t: &mut Tree| {
            *last.entry(Rc::as_ptr(&y)).or_insert_with(|| {
                t.vectors.push(y.to_vec());
                keep.push(y);
                t.vectors.len() - 1
            })
        };
        for r in std::mem::take(&mut self.nodes) {
            let fixing = r.fixing.map(|f| Fixing { y: index(f.0, &mut t), cuts: f.1 });
            let body = match (r.split, r.body) {
                (Some((var, at, down, up)), _) => Body::Split { var, at, down, up },
                (_, Some(l)) => Body::Leaf { y: l.y.map(|y| index(y, &mut t)), infeasible: l.infeasible, bound: l.bound },
                _ => Body::Leaf { y: None, infeasible: false, bound: -INF },
            };
            t.nodes.push(TreeNode { fixing, body });
        }
        t
    }
}

/// c divided by a power of two, so that the largest entry is at most 2^20, and that power; c itself when it is small or a
/// quotient would be rounded.
fn scale(c: &[f64]) -> (Vec<f64>, f64) {
    let most = c.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    let mut unit = 1.0;
    while most / unit > COST {
        unit *= 2.0;
    }
    let t: Vec<f64> = c.iter().map(|v| v / unit).collect();
    if t.iter().zip(c).all(|(t, c)| t * unit == *c) { (t, unit) } else { (c.to_vec(), 1.0) }
}

/// Minimises c'x over the points of `p` whose entries j with `integer[j]` are integers. `cancel` is called at least once
/// in every simplex iteration and returns true to stop.
pub fn solve(p: &Problem, integer: &[bool], o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Solution, MipError> {
    p.validate()?;
    if integer.len() != p.n {
        return Err(MipError::Size("integer"));
    }
    if !(o.gap_rel >= 0.0 && o.gap_rel < 1.0 && o.gap_abs >= 0.0 && o.gap_abs < INF) {
        return Err(MipError::Gap);
    }
    if let Some(x) = &o.start {
        if x.len() != p.n {
            return Err(MipError::Size("start"));
        }
        if let Some(j) = x.iter().position(|v| !v.is_finite()) {
            return Err(MipError::Start(j));
        }
    }
    if let Some(i) = (0..p.m).find(|&i| p.rl[i] > p.ru[i]) {
        return Err(MipError::CrossedRow(i));
    }
    let mut p = p.clone();
    for j in 0..p.n {
        if p.l[j] > p.u[j] {
            return Err(MipError::CrossedCol(j));
        }
        if integer[j] {
            (p.l[j], p.u[j]) = (p.l[j].ceil(), p.u[j].floor());
            if p.l[j] > p.u[j] {
                return Err(MipError::NoInteger(j));
            }
        }
    }
    let end = end(o.time_limit)?;
    Ok(Search::new(p, integer, o, Clock { cancel, end, hit: None }).run())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_node_is_small() {
        assert!(size_of::<Record>() <= 200, "{}", size_of::<Record>()); // SPEC.md, "Cost"
    }

    #[test]
    fn an_lp_value_is_rounded_up_with_care() {
        let g = Grid::new(&[1.0], &[true]);
        let up = |v, e| up_loose(g.as_ref(), v, e);
        assert_eq!((up(7.5, 0.0), up(7.00002, 0.0), up(7.0000000001, 0.0)), (8.0, 8.0, 7.0000000001));
        // 7 may be the true value
        assert_eq!((up(7.00002, 1e-3), up(7.2, 0.1), up(7.2, 0.3), up(7.2, INF)), (7.0, 8.0, 7.0, -INF));
        assert_eq!(up_loose(None, 7.25, 0.25), 7.0);
        // max x + y, x + 2 y <= 4, 3 x + y <= 6: x = (1.6, 1.2), y = (-0.4, -0.2)
        let p = Problem {
            m: 2, n: 2, colptr: vec![0, 2, 4], rowind: vec![0, 1, 0, 1], values: vec![1.0, 3.0, 2.0, 1.0], c: vec![-1.0; 2],
            rl: vec![-INF; 2], ru: vec![4.0, 6.0], l: vec![0.0; 2], u: vec![INF; 2],
        };
        let mut s = lp_dual::solve(&p, &LpOptions::default(), None, &mut || false).unwrap();
        (s.residuals.gap, s.residuals.primal, s.residuals.dual) = (1.0, 10.0, 100.0);
        assert!((lp_error(&s) - (1.0 + 6.0 + 280.0)).abs() < 1e-9);
        s.residuals.primal = INF;
        assert_eq!(lp_error(&s), INF);
    }

    #[test]
    fn the_heap_gives_the_least_bound_first() {
        let open = |id, used| Open { id, bound: Bound { safe: used, y: None, used, noise: 0.0, infeasible: false }, basis: None, from: None };
        let mut h: BinaryHeap<Open> = [open(1, 3.0), open(2, -INF), open(3, 1.0), open(4, 1.0)].into_iter().collect();
        let order: Vec<usize> = std::iter::from_fn(|| h.pop()).map(|n| n.id).collect();
        assert_eq!(order, [2, 4, 3, 1]);
    }

    #[test]
    fn costs_are_scaled_exactly() {
        let top = 2f64.powi(20);
        assert_eq!(scale(&[top, -3.0]), (vec![top, -3.0], 1.0));
        assert_eq!(scale(&[-2.0 * top, 6.0]), (vec![-top, 3.0], 2.0));
        assert_eq!(scale(&[1000.0 * top, 1.0]), (vec![1000.0 / 1024.0 * top, 1.0 / 1024.0], 1024.0));
        // a quotient that would be rounded: nothing is scaled
        assert_eq!(scale(&[1e300, 5e-324]), (vec![1e300, 5e-324], 1.0));
    }

    #[test]
    fn the_better_bound_wins() {
        let b = |safe, used, noise| Bound { safe, y: None, used, noise, infeasible: false };
        let j = b(1.0, 5.0, 0.5).join(&b(2.0, 3.0, 0.25));
        assert_eq!((j.safe, j.used, j.noise, j.proved()), (2.0, 5.0, 0.5, false));
        let j = b(4.0, 4.0, 0.5).join(&b(2.0, 3.0, 0.25));
        assert_eq!((j.safe, j.used, j.noise, j.proved()), (4.0, 4.0, 0.5, true));
    }

    /// min x_1 with x_0 + d x_1 >= 3, x_0 in [0, 1], x_1 >= 0.
    fn with_dust<T>(d: f64, f: impl Fn(&mut Search) -> T) -> T {
        let p = Problem {
            m: 1, n: 2, colptr: vec![0, 1, 2], rowind: vec![0, 0], values: vec![1.0, d], c: vec![0.0, 1.0],
            rl: vec![3.0], ru: vec![INF], l: vec![0.0; 2], u: vec![1.0, INF],
        };
        f(&mut Search::new(p, &[true, true], &Options::default(), Clock { cancel: &mut || false, end: None, hit: None }))
    }

    #[test]
    fn a_high_bound_instead_of_a_farkas_vector() {
        // y = 1 is a Farkas vector but for z_1 = -d. With w = 0 (z_1 = 1) and w + s y: z_1 = 1 - s d, bound 3 s - s.
        let high = |d: f64| {
            with_dust(d, |s| {
                s.interior[1] = Some(Some(Rc::new(vec![0.0])));
                s.high(&[1.0])
            })
        };
        // half of the way to z_1 = 0
        assert_eq!(high(2f64.powi(-30)), Some((2f64.powi(30), vec![2f64.powi(29)])));
        // no more than 1e12
        assert_eq!(high(2f64.powi(-60)), Some((2e12, vec![1e12])));
    }

    #[test]
    fn memory_is_counted_in_bytes() {
        with_dust(1.0, |s| {
            // m = 1, n = 2: a vector of one double, a basis of three bytes
            assert_eq!((s.vector_bytes(), s.open_bytes()), (8, size_of::<Open>() + 3 + 8));
            let none = Bound { safe: -INF, y: None, used: -INF, noise: 0.0, infeasible: false };
            s.push(Open { id: 0, bound: none, basis: None, from: None });
            assert_eq!(s.bytes, s.open_bytes());
            assert!(s.pop().is_some() && s.pop().is_none() && s.bytes == 0);
        });
    }

    #[test]
    fn pseudocosts_are_means() {
        with_dust(1.0, |s| {
            assert_eq!((s.gain(0, false), s.gain(0, true)), (1.0, 1.0));
            s.learn(0, true, 0.5, 3.0);
            s.learn(0, true, 0.25, 1.0);
            // 6 and 4 per unit; the other variable has the mean of all, the other side nothing yet
            assert_eq!((s.gain(0, true), s.gain(1, true), s.gain(0, false)), (5.0, 5.0, 1.0));
            s.learn(1, true, 0.5, -1.0);
            assert_eq!((s.gain(1, true), s.average[1]), (0.0, (10.0, 3)));
        });
    }
}
