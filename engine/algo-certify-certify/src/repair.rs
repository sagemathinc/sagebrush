//! Repair (f): the exact bounded primal simplex method from a given basis. What it returns is certified by (a), (c)
//! or (d).

use crate::basis::{build, check_basis, primal_point, resting, BasisVerdict, Built, Kernel, Status};
use crate::certs::{check_farkas, multiplier, check_ray, FarkasVerdict, RayVerdict};
use crate::lp::{Lp, Var};
use crate::num::{cmp_q, dot, guarded, reduced, Ctl, Error, Frac, Room, Tick, Values, Vector, Q};
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::{rational, BigInt};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug)]
pub struct RepairOptions {
    /// Stop after this many steps (pivots and bound flips); no limit by default.
    pub max_pivots: usize,
    /// Bland's rule after this many degenerate steps in a row, until a step of positive length.
    pub bland_after: usize,
}

impl Default for RepairOptions {
    fn default() -> Self {
        RepairOptions { max_pivots: usize::MAX, bland_after: 20 }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Proved by `check_basis`.
    Optimal { cols: Vec<Status>, rows: Vec<Status>, objective: Q, x: Vector, y: Vector },
    /// Proved by `check_farkas`.
    Infeasible { y: Vec<Q> },
    /// Proved by `check_ray`.
    Unbounded { x: Vec<Q>, ray: Vec<Q> },
    /// This variable's lower bound is above its upper bound.
    CrossedBounds { var: Var },
    /// Not decided; the basis reached.
    PivotLimit { cols: Vec<Status>, rows: Vec<Status> },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Repair {
    pub outcome: Outcome,
    /// Steps made (pivots and bound flips).
    pub pivots: usize,
    /// Of these, steps of length 0.
    pub degenerate: usize,
}

/// The status of a nonbasic variable, the wanted one if it names a finite bound.
fn rest(lp: &Lp, v: Var, want: Status) -> Status {
    match (lp.lower(v).is_some(), lp.upper(v).is_some()) {
        (false, false) => Status::Zero,
        (true, false) => Status::AtLower,
        (false, true) => Status::AtUpper,
        (true, true) if want == Status::AtUpper => Status::AtUpper,
        _ => Status::AtLower,
    }
}

struct State<'l> {
    lp: &'l Lp,
    cs: Vec<Status>,
    rs: Vec<Status>,
    x: Vec<Q>,
    r: Vec<Q>,
}

/// A variable's place relative to its bounds: -1 below, 1 above, 0 within.
fn place(lp: &Lp, v: Var, t: &Q) -> i32 {
    if lp.lower(v).is_some_and(|l| cmp_q(t, l).is_lt()) {
        -1
    } else if lp.upper(v).is_some_and(|u| cmp_q(t, u).is_gt()) {
        1
    } else {
        0
    }
}

enum Next {
    /// No candidate: the multipliers y of the current cost are sign-feasible.
    Done(Vec<Q>),
    /// This variable moves up or down.
    Enter(usize, bool),
}

enum Step {
    Moved { degenerate: bool },
    /// Nothing blocks: the direction on the columns.
    Free(Vec<Q>),
}

impl State<'_> {
    fn status(&mut self, k: usize) -> &mut Status {
        let n = self.lp.n;
        if k < n {
            &mut self.cs[k]
        } else {
            &mut self.rs[k - n]
        }
    }
    fn value(&self, k: usize) -> &Q {
        if k < self.lp.n {
            &self.x[k]
        } else {
            &self.r[k - self.lp.n]
        }
    }
    /// The phase 1 cost on every variable, or None if the point is feasible.
    fn infeasible(&self, ctl: &Ctl) -> Result<Option<Vec<i32>>, Error> {
        let mut tick = Tick::new(ctl);
        let mut w = Vec::with_capacity(self.lp.n + self.lp.m);
        for k in 0..self.lp.n + self.lp.m {
            let t = self.value(k);
            let v = self.lp.var(k);
            tick.add(1)?;
            for b in [self.lp.lower(v), self.lp.upper(v)].into_iter().flatten() {
                tick.rats(t, b)?;
            }
            w.push(place(self.lp, v, t));
        }
        Ok(w.iter().any(|&t| t != 0).then_some(w))
    }

    /// Price with the phase 1 cost w, or with c.
    fn price(&self, ker: &Kernel, w: Option<&[i32]>, bland: bool, ctl: &Ctl) -> Result<Next, Error> {
        let lp = self.lp;
        let int = |t: i32| Q::from_integer(BigInt::from(t));
        let mut y = vec![Q::zero(); lp.m];
        let mut c: Vec<Q> = vec![];
        match w {
            None => c.extend(ker.cols.iter().map(|&j| lp.c[j as usize].clone())),
            Some(w) => {
                // a basic row's multiplier w + y is 0
                for i in 0..lp.m {
                    if self.rs[i] == Status::Basic && w[lp.n + i] != 0 {
                        y[i] = int(-w[lp.n + i]);
                    }
                }
                let vy = Values::new(&y, ctl)?;
                for &j in &ker.cols {
                    ctl.check()?;
                    let a = dot(lp.col(j as usize), &vy, ctl)?.to_q();
                    c.push(int(w[j as usize]) - a);
                }
            }
        }
        for (&i, v) in ker.rows.iter().zip(ker.solve_t(&c, ctl)?.reduced(ctl)?) {
            y[i as usize] = v;
        }
        let vy = Values::new(&y, ctl)?;
        let mut best: Option<(usize, bool, Frac)> = None;
        for k in 0..lp.n + lp.m {
            ctl.check()?;
            let v = lp.var(k);
            let s = if k < lp.n { self.cs[k] } else { self.rs[k - lp.n] };
            if s == Status::Basic || matches!((lp.lower(v), lp.upper(v)), (Some(l), Some(u)) if cmp_q(l, u).is_eq()) {
                continue;
            }
            // (a nonbasic variable is within its bounds: its phase 1 cost is 0)
            let d = match v {
                Var::Row(i) => Frac { n: y[i].numer().clone(), d: y[i].denom().clone() },
                Var::Col(j) => multiplier(lp, j, &vy, w.is_none(), ctl)?,
            };
            let up = d.n.is_negative();
            let candidate = match s {
                Status::AtLower => up,
                Status::AtUpper => d.n.is_positive(),
                _ => !d.n.is_zero(),
            };
            if candidate && best.as_ref().is_none_or(|b| d.cmp_abs(&b.2) == Ordering::Greater) {
                best = Some((k, up, d));
                if bland {
                    break;
                }
            }
        }
        Ok(match best {
            Some((k, up, _)) => Next::Enter(k, up),
            None => Next::Done(y),
        })
    }

    /// Move variable q until something blocks.
    fn step(&mut self, ker: &Kernel, q: usize, up: bool, ctl: &Ctl) -> Result<Step, Error> {
        let lp = self.lp;
        let n = lp.n;
        let one = if up { Q::one() } else { -Q::one() };
        let mut dx = vec![Q::zero(); n];
        if q < n {
            dx[q] = one.clone();
        }
        let b: Vec<Q> = {
            let vd = Values::new(&dx, ctl)?;
            ker.rows
                .iter()
                .map(|&i| {
                    if q >= n {
                        Ok(if i as usize == q - n { one.clone() } else { Q::zero() })
                    } else {
                        Ok(-lp.activity(i as usize, &vd, ctl)?.to_q())
                    }
                })
                .collect::<Result<_, Error>>()?
        };
        for (&j, v) in ker.cols.iter().zip(ker.solve(&b, ctl)?.reduced(ctl)?) {
            dx[j as usize] = v;
        }
        let dr = activities(lp, &dx, ctl)?;
        // the ratio test: (step length, variable, status it gets); the flip of q first, so that it wins ties
        let vq = lp.var(q);
        let mut min: Option<(Q, usize, Status)> = match (lp.lower(vq), lp.upper(vq)) {
            (Some(l), Some(u)) => Some((u - l, q, if up { Status::AtUpper } else { Status::AtLower })),
            _ => None,
        };
        for k in 0..n + lp.m {
            let (s, d) = if k < n { (self.cs[k], &dx[k]) } else { (self.rs[k - n], &dr[k - n]) };
            if s != Status::Basic || d.is_zero() {
                continue;
            }
            ctl.check()?;
            let v = lp.var(k);
            let t = self.value(k);
            let (l, u) = (lp.lower(v), lp.upper(v));
            // the next breakpoint on the way
            let stop = match (place(lp, v, t), d.is_positive()) {
                (0, true) | (1, false) => u.map(|b| (b, Status::AtUpper)),
                (0, false) | (-1, true) => l.map(|b| (b, Status::AtLower)),
                _ => None,
            };
            if let Some((b, st)) = stop {
                let gap = b - t;
                ctl.check()?;
                let len = gap / d;
                if min.as_ref().is_none_or(|m| cmp_q(&len, &m.0).is_lt()) {
                    min = Some((len, k, st));
                }
            }
        }
        let Some((len, k, st)) = min else {
            return Ok(Step::Free(dx));
        };
        let degenerate = len.is_zero();
        if !degenerate {
            let mut room = Room::new(ctl, "point");
            for (t, d) in self.x.iter_mut().zip(&dx).chain(self.r.iter_mut().zip(&dr)) {
                if !d.is_zero() {
                    ctl.check()?;
                    rational::add_mul_assign_q(t, d, &len);
                }
                room.add_q(t)?;
            }
        }
        *self.status(q) = Status::Basic;
        *self.status(k) = st;
        Ok(Step::Moved { degenerate })
    }
}

/// A x, reduced.
fn activities(lp: &Lp, x: &[Q], ctl: &Ctl) -> Result<Vec<Q>, Error> {
    let vx = Values::new(x, ctl)?;
    reduced((0..lp.m).map(|i| lp.activity(i, &vx, ctl)), ctl)
}

/// Make the statuses a regular basis; the kernel of it.
fn start(lp: &Lp, cs: &mut [Status], rs: &mut [Status], ctl: &Ctl) -> Result<Kernel, Error> {
    for _ in 0..2 {
        match build(lp, cs, rs, ctl)? {
            Built::Regular(k) => return Ok(k),
            Built::Singular { cols, rows, .. } => {
                for j in cols {
                    cs[j] = rest(lp, Var::Col(j), Status::AtLower);
                }
                for i in rows {
                    rs[i] = Status::Basic;
                }
            }
        }
    }
    Err(Error::Internal("the regular part of a singular basis is singular"))
}

/// Exact simplex steps from the given basis until the LP is decided, or the limit.
pub fn repair(lp: &Lp, cols: &[Status], rows: &[Status], opts: RepairOptions, ctl: &Ctl) -> Result<Repair, Error> {
    guarded(|| {
        if cols.len() != lp.n {
            return Err(Error::Shape("column statuses"));
        }
        if rows.len() != lp.m {
            return Err(Error::Shape("row statuses"));
        }
        if cols.iter().chain(rows).filter(|&&s| s == Status::Basic).count() != lp.m {
            return Err(Error::BadStatus("the number of basic variables is not the number of rows"));
        }
        let mut done = Repair { outcome: Outcome::PivotLimit { cols: vec![], rows: vec![] }, pivots: 0, degenerate: 0 };
        if let Some(var) = lp.crossed(ctl)? {
            done.outcome = Outcome::CrossedBounds { var };
            return Ok(done);
        }
        let settle = |k: usize, s: Status| if s == Status::Basic { s } else { rest(lp, lp.var(k), s) };
        let mut cs: Vec<Status> = cols.iter().enumerate().map(|(j, &s)| settle(j, s)).collect();
        let mut rs: Vec<Status> = rows.iter().enumerate().map(|(i, &s)| settle(lp.n + i, s)).collect();
        let mut ker = start(lp, &mut cs, &mut rs, ctl)?;
        let x = primal_point(lp, &cs, &rs, &ker, ctl)?.reduced(ctl)?;
        let r = activities(lp, &x, ctl)?;
        let mut st = State { lp, cs, rs, x, r };
        let mut idle = 0usize;
        loop {
            ctl.check()?;
            let w = st.infeasible(ctl)?;
            match st.price(&ker, w.as_deref(), idle >= opts.bland_after, ctl)? {
                Next::Done(y) if w.is_some() => {
                    let FarkasVerdict::ProvedInfeasible { .. } = check_farkas(lp, &y, ctl)? else {
                        return Err(Error::Internal("Farkas vector of phase 1"));
                    };
                    done.outcome = Outcome::Infeasible { y };
                    return Ok(done);
                }
                Next::Done(_) => {
                    let BasisVerdict::ProvedOptimal { objective, x, y } = check_basis(lp, &st.cs, &st.rs, ctl)? else {
                        return Err(Error::Internal("optimal basis"));
                    };
                    done.outcome = Outcome::Optimal { cols: st.cs, rows: st.rs, objective, x, y };
                    return Ok(done);
                }
                Next::Enter(..) if done.pivots >= opts.max_pivots => {
                    done.outcome = Outcome::PivotLimit { cols: st.cs, rows: st.rs };
                    return Ok(done);
                }
                Next::Enter(q, up) => match st.step(&ker, q, up, ctl)? {
                    Step::Free(ray) => {
                        let RayVerdict::ProvedUnbounded { .. } = check_ray(lp, &st.x, &ray, ctl)? else {
                            return Err(Error::Internal("ray"));
                        };
                        done.outcome = Outcome::Unbounded { x: st.x, ray };
                        return Ok(done);
                    }
                    Step::Moved { degenerate } => {
                        done.pivots += 1;
                        done.degenerate += degenerate as usize;
                        idle = if degenerate { idle + 1 } else { 0 };
                        debug_assert!((0..lp.n + lp.m).all(|k| {
                            let s = if k < lp.n { st.cs[k] } else { st.rs[k - lp.n] };
                            s == Status::Basic || cmp_q(st.value(k), &resting(lp, lp.var(k), s)).is_eq()
                        }));
                        ker = match build(lp, &st.cs, &st.rs, ctl)? {
                            Built::Regular(k) => k,
                            Built::Singular { .. } => return Err(Error::Internal("a pivot made the basis singular")),
                        };
                    }
                },
            }
        }
    })
}
