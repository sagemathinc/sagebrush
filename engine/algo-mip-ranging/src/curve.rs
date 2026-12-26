//! The parametric simplex method: face steps and the optimal value along a line of costs or sides.

use crate::core::{apart, before, extreme, largest, negative, ratio, settle, snap, Cond, Hit, MagIfInexact, Problem, Size, State};
use crate::model::{Basis, Error, Ext, Side, Status, Var};
use crate::num::{Num, Scalar};
use crate::range::Ranging;
use std::cmp::Ordering;

/// Why a curve ends before the requested interval does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CurveEnd {
    /// the requested end is reached
    Reached,
    /// no feasible point beyond
    Infeasible,
    /// no finite optimum beyond
    Unbounded,
}

/// A piece of the walk with one basis, optimal for from <= t <= to.
#[derive(Clone, Debug, PartialEq)]
pub struct Leg<T> {
    pub from: T,
    pub to: T,
    pub basis: Basis,
}

/// f(t) on [t[0], t[last]]: values at the breakpoints, slopes between them.
#[derive(Clone, Debug, PartialEq)]
pub struct Curve<T> {
    pub t: Vec<T>,
    pub f: Vec<T>,
    pub slope: Vec<T>,
    pub left: CurveEnd,
    pub right: CurveEnd,
    /// the bases, if asked for
    pub legs: Vec<Leg<T>>,
    pub doubtful: bool,
}

/// The state after a face step: the next basis is optimal a little further on.
pub struct Go<T> {
    /// optimal value of this basis is base + t slope
    pub slope: T,
    pub base: T,
    /// the sizes of the slope and of the base
    pub sizes: (Size, Size),
    /// the first failing condition after t, as distance from t (variable, or its code in `face_sides`)
    pub next: Option<(T, usize)>,
    /// some step had positive length
    pub steps: bool,
    pub pivots: usize,
    pub doubtful: bool,
}

pub enum Face<T> {
    Go(Go<T>),
    /// f is infinite for every larger t; the flag is the doubt
    Dead(bool),
}

fn abs<T: Num>(x: &T) -> T {
    if x.sgn() < 0 {
        x.neg()
    } else {
        x.clone()
    }
}

/// a + t b with the size of its terms
fn along<T: Num>(a: &T, b: &T, t: &T, sa: Size, sb: Size) -> (T, Size) {
    if t.is_zero() || b.is_zero() {
        return (a.clone(), sa);
    }
    (a.add(&t.mul(b)), sa.with(sb.times(t.mag_if_inexact())))
}

pub fn spend(budget: &mut usize) -> Result<(), Error> {
    *budget = budget.checked_sub(1).ok_or(Error::PivotLimit)?;
    Ok(())
}

/// f64 only: does the walk go on to `end` although the next condition fails (just) before it? Then the basis has to be
/// examined there.
fn passes<T: Num>(t: &T, next: Option<&Hit<T>>, end: Option<&T>) -> bool {
    match (next, end) {
        (Some(h), Some(end)) if !T::EXACT => {
            let n = t.add(&h.t);
            smaller(&n, end) && !before(&n, end).0
        }
        _ => false,
    }
}

/// Costs c + t dc: move to a basis that is optimal on [t, t + e]. `force` is a variable known to have price 0 at t, `end`
/// the place where the walk stops. In f64 mode ties and tolerances can lead to a basis that is not optimal: the basic values
/// of every basis on the way are tested (in `face_sides` the prices), and the prices (the values) at `end` if the walk goes
/// that far past a breakpoint. A violation above the rounding noise is a doubt.
pub fn face_cost<T: Num>(p: &Problem<T>, s: &mut State<T>, dc: &[T], t: &T, end: Option<&T>, force: Option<usize>, budget: &mut usize) -> Result<Face<T>, Error> {
    let tol = p.opts.dual_tol;
    let (mut steps, mut pivots, mut doubtful) = (false, 0, false);
    loop {
        let (d0, s0) = p.prices(s, |k| p.cost(k))?;
        let (dd, sd) = p.prices(s, |k| dc[k].clone())?;
        let (z, zs) = p.values(s, |k| p.at(s, k))?;
        doubtful |= p.unsure(s, true, &z, &zs) || p.unsure(s, false, &d0, &s0) || p.unsure(s, false, &dd, &sd);
        // is a price at the place `at` on the wrong side?
        let off = |s: &State<T>, at: &T| {
            !T::EXACT
                && (0..p.total()).any(|k| {
                    let (v, size) = along(&d0[k], &dd[k], at, s0[k], sd[k]);
                    !p.fixed(k) && p.wrong_price(s, k, &v, size)
                })
        };
        doubtful |= outside(p, s, &z, &zs);
        let mut enter = None;
        let mut conds = vec![];
        for k in 0..p.total() {
            if s.st[k] == Status::Basic || p.fixed(k) {
                continue;
            }
            let (rate, du) = snap(dd[k].clone(), sd[k], tol);
            doubtful |= du;
            let bad = match s.st[k] {
                Status::Lower => rate.sgn() < 0,
                Status::Upper => rate.sgn() > 0,
                _ => !rate.is_zero(),
            };
            if !bad {
                continue;
            }
            let (v, size) = along(&d0[k], &dd[k], t, s0[k], sd[k]);
            let (v, du) = snap(v, size, tol);
            doubtful |= du;
            if v.is_zero() || force == Some(k) || s.st[k] == Status::Free {
                enter = Some((k, rate.sgn() < 0));
                break;
            }
            conds.push(Cond { var: k, slack: abs(&v), rate: abs(&rate) });
        }
        let Some((k, up)) = enter else {
            let (hit, du) = ratio(&conds, largest(&dd))?;
            doubtful |= end.is_some_and(|e| passes(t, hit.as_ref(), end) && off(s, e));
            let (slope, a) = p.dot(dc, &z, &zs)?;
            let (slope, dt) = settle(slope, a);
            let (base, b) = p.dot(&p.lp.c, &z, &zs)?;
            return Ok(Face::Go(Go { slope, base, sizes: (a, b), next: hit.map(|h| (h.t, h.var)), steps, pivots, doubtful: doubtful | du | dt }));
        };
        spend(budget)?;
        pivots += 1;
        let (w, du) = p.ftran(s, k)?;
        let (hit, at_upper, dt) = p.primal_step(s, k, up, &w, &z, &zs)?;
        doubtful |= du | dt;
        let Some(h) = hit else { return Ok(Face::Dead(doubtful)) };
        steps |= !h.t.is_zero();
        let side = if at_upper { Status::Upper } else { Status::Lower };
        if h.var == k {
            s.st[k] = side;
        } else {
            let r = s.pos[h.var];
            p.pivot(s, k, r, &w, side)?;
        }
    }
}

/// Bounds L + t dl, U + t du: move to a basis that is optimal on [t, t + e]. `force` is a condition known to be tight
/// at t: 2 i for the lower bound of variable i, 2 i + 1 for the upper one, as returned in `Go::next`; `end` and the doubt as in `face_cost`. The caller sees to it that no lower bound passes an upper one just after t.
pub fn face_sides<T: Num>(p: &Problem<T>, s: &mut State<T>, dl: &[T], du: &[T], t: &T, end: Option<&T>, force: Option<usize>, budget: &mut usize) -> Result<Face<T>, Error> {
    let tol = p.opts.primal_tol;
    let (mut steps, mut pivots, mut doubtful) = (false, 0, false);
    let fixed = |k: usize| p.fixed(k) && dl[k] == du[k];
    loop {
        let (mut d, ds) = p.prices(s, |k| p.cost(k))?;
        let (z0, s0) = p.values(s, |k| p.at(s, k))?;
        let (zd, sd) = p.values(s, |k| match s.st[k] {
            Status::Lower => dl[k].clone(),
            Status::Upper => du[k].clone(),
            _ => T::zero(),
        })?;
        doubtful |= p.unsure(s, false, &d, &ds) || p.unsure(s, true, &z0, &s0) || p.unsure(s, true, &zd, &sd);
        for k in 0..p.total() {
            let (v, dt) = snap(d[k].clone(), ds[k], p.opts.dual_tol);
            d[k] = v;
            doubtful |= dt || !fixed(k) && p.wrong_price(s, k, &d[k], ds[k]);
        }
        // the distance of basic i to a bound at the place `at`, with its size
        let slack = |i: usize, lower: bool, at: &T| {
            let (b, db) = if lower { (&p.lo[i], &dl[i]) } else { (&p.up[i], &du[i]) };
            let gap = |z: &T, b: &T| if lower { z.sub(b) } else { b.sub(z) };
            b.as_ref().map(|b| along(&gap(&z0[i], b), &gap(&zd[i], db), at, s0[i].with_number(b.mag_if_inexact()), sd[i].with_number(db.mag_if_inexact())))
        };
        let off = |s: &State<T>, at: &T| {
            !T::EXACT && s.head.iter().any(|&i| [true, false].iter().any(|&lower| slack(i, lower, at).is_some_and(|(v, size)| negative(&v, size))))
        };
        let mut leave = None;
        let mut conds = vec![];
        'scan: for i in 0..p.total() {
            if s.st[i] != Status::Basic {
                continue;
            }
            for lower in [true, false] {
                let (b, db) = if lower { (&p.lo[i], &dl[i]) } else { (&p.up[i], &du[i]) };
                let Some(b) = b else { continue };
                let gap = |z: &T, b: &T| if lower { z.sub(b) } else { b.sub(z) };
                let (rate, dt) = snap(gap(&zd[i], db), sd[i].with_number(db.mag_if_inexact()), tol);
                doubtful |= dt;
                if rate.sgn() >= 0 {
                    continue;
                }
                let (v, size) = along(&gap(&z0[i], b), &rate, t, s0[i].with_number(b.mag_if_inexact()), sd[i].with_number(db.mag_if_inexact()));
                let (v, dt) = snap(v, size, tol);
                doubtful |= dt;
                let code = 2 * i + usize::from(!lower);
                if v.sgn() <= 0 || force == Some(code) {
                    leave = Some((i, lower));
                    break 'scan;
                }
                conds.push(Cond { var: code, slack: v, rate: rate.neg() });
            }
        }
        let Some((i, lower)) = leave else {
            let (hit, dt) = ratio(&conds, largest(&zd))?;
            doubtful |= end.is_some_and(|e| passes(t, hit.as_ref(), end) && off(s, e));
            let (slope, a) = p.dot(&p.lp.c, &zd, &sd)?;
            let (slope, dg) = settle(slope, a);
            let (base, b) = p.dot(&p.lp.c, &z0, &s0)?;
            return Ok(Face::Go(Go { slope, base, sizes: (a, b), next: hit.map(|h| (h.t, h.var)), steps, pivots, doubtful: doubtful | dt | dg }));
        };
        spend(budget)?;
        pivots += 1;
        let r = s.pos[i];
        let (alpha, da) = p.row(s, r)?;
        doubtful |= da;
        let (hit, dt) = p.dual_step(s, &alpha, lower, &d, fixed)?;
        doubtful |= dt;
        let Some(h) = hit else { return Ok(Face::Dead(doubtful)) };
        steps |= !h.t.is_zero();
        let (w, dt) = p.ftran(s, h.var)?;
        doubtful |= dt;
        p.pivot(s, h.var, r, &w, if lower { Status::Lower } else { Status::Upper })?;
    }
}

/// f64 only: is a basic value outside its bounds, by more than noise?
fn outside<T: Num>(p: &Problem<T>, s: &State<T>, z: &[T], zs: &[Size]) -> bool {
    let below = |a: &T, b: &T, x: &T, i: usize| negative(&b.sub(a), zs[i].with_number(x.mag_if_inexact()));
    !T::EXACT
        && s.head.iter().any(|&i| {
            let (lo, up) = (&p.lo[i], &p.up[i]);
            lo.as_ref().is_some_and(|b| below(b, &z[i], b, i)) || up.as_ref().is_some_and(|b| below(&z[i], b, b, i))
        })
}

enum Dir<T> {
    Cost(Vec<T>),
    Sides(Vec<T>, Vec<T>),
}

/// f = base + slope t for a <= t <= b
struct Seg<T> {
    a: T,
    b: T,
    base: T,
    slope: T,
    /// of the slope and of the base
    sizes: (Size, Size),
    /// the slope is that of the neighbouring piece nearer to t = 0 (or of the first basis): no step of positive length
    /// was made in between
    same: bool,
}

impl<T: Num> Seg<T> {
    /// The value at t, and doubt.
    fn at(&self, t: &T) -> (T, bool) {
        let size = self.sizes.1.with(self.sizes.0.times(t.mag_if_inexact()));
        settle(self.base.add(&t.mul(&self.slope)), size)
    }
}

/// What the two walks of a curve may use together.
struct Budget {
    pivots: usize,
    legs: usize,
}

struct Walk<T> {
    segs: Vec<Seg<T>>,
    legs: Vec<Leg<T>>,
    reach: T,
    dead: bool,
    doubtful: bool,
}

impl<T: Num> Problem<'_, T> {
    /// The value of a nonbasic variable.
    pub fn at(&self, s: &State<T>, k: usize) -> T {
        let b = match s.st[k] {
            Status::Lower => &self.lo[k],
            Status::Upper => &self.up[k],
            _ => &None,
        };
        b.clone().unwrap_or_else(T::zero)
    }

    pub fn cost(&self, k: usize) -> T {
        self.lp.c.get(k).cloned().unwrap_or_else(T::zero)
    }

    pub fn export(&self, s: &State<T>) -> Basis {
        Basis { cols: s.st[..self.n].to_vec(), rows: s.st[self.n..].to_vec() }
    }

    /// From t = 0 to t = end > 0.
    fn walk(&self, s: &State<T>, dir: &Dir<T>, end: &T, keep: bool, budget: &mut Budget) -> Result<Walk<T>, Error> {
        let mut s = s.clone();
        let mut out = Walk { segs: vec![], legs: vec![], reach: T::zero(), dead: false, doubtful: false };
        // the first t after which a lower bound is above an upper one
        let mut cross: Option<T> = None;
        if let Dir::Sides(dl, du) = dir {
            for k in 0..self.total() {
                if let (Some(a), Some(b)) = (&self.lo[k], &self.up[k]) {
                    let rate = dl[k].sub(&du[k]);
                    if rate.sgn() > 0 {
                        let room = b.sub(a);
                        if !rate.is_finite() || !room.is_finite() {
                            return Err(Error::Overflow);
                        }
                        // a quotient that is not finite is beyond every end that can be asked for
                        let t = room.div(&rate);
                        if t.is_finite() && cross.as_ref().is_none_or(|c| t.compare(c) == Ordering::Less) {
                            cross = Some(t);
                        }
                    }
                }
            }
        }
        let (crossed, open) = cross.as_ref().map_or((false, false), |c| before(c, end));
        // f is infinite at `end` itself if the crossing lies a little before it
        out.doubtful |= open || !crossed && cross.as_ref().is_some_and(|c| smaller(c, end) && apart(c, end));
        let stop = cross.filter(|_| crossed).unwrap_or_else(|| end.clone());
        let mut t = T::zero();
        let mut force = None;
        let mut same = true;
        while t.compare(&stop) == Ordering::Less {
            let face = match dir {
                Dir::Cost(dc) => face_cost(self, &mut s, dc, &t, Some(&stop), force, &mut budget.pivots)?,
                Dir::Sides(dl, du) => face_sides(self, &mut s, dl, du, &t, Some(&stop), force, &mut budget.pivots)?,
            };
            let g = match face {
                Face::Go(g) => g,
                Face::Dead(doubt) => {
                    out.doubtful |= doubt;
                    out.dead = true;
                    break;
                }
            };
            out.doubtful |= g.doubtful;
            same &= !g.steps;
            if force.is_some() && g.pivots == 0 {
                // rounding only: the blocking condition does not block; do not go round in circles
                return Err(Error::PivotLimit);
            }
            let mut to = stop.clone();
            force = None;
            if let Some((step, var)) = g.next {
                let n = t.add(&step);
                // f64: differences below 1e-12 of t are rounding; no piece of that length
                let (inside, open) = before(&n, &stop);
                out.doubtful |= open;
                if inside {
                    let (longer, open) = before(&t, &n);
                    out.doubtful |= open;
                    to = if longer { n } else { t.clone() };
                    force = Some(var);
                }
            }
            if t.compare(&to) == Ordering::Less {
                if keep {
                    budget.legs = budget.legs.checked_sub(self.total()).ok_or(Error::TooLarge)?;
                    out.legs.push(Leg { from: t.clone(), to: to.clone(), basis: self.export(&s) });
                }
                out.segs.push(Seg { a: t, b: to.clone(), base: g.base, slope: g.slope, sizes: g.sizes, same });
                same = true;
            }
            t = to;
        }
        out.dead |= crossed;
        out.reach = t;
        Ok(out)
    }
}

fn smaller<T: Num>(a: &T, b: &T) -> bool {
    a.compare(b) == Ordering::Less
}

impl<T: Scalar> Ranging<'_, T> {
    /// f(t) = optimal value for the cost c + t dc, t0 <= t <= t1. The basis is optimal at t = 0.
    pub fn param_cost(&self, dc: &[T], t0: &T, t1: &T, keep_bases: bool) -> Result<Curve<T>, Error> {
        let p = self.problem().0;
        if dc.len() != p.n {
            return Err(Error::Dimension("dc needs one entry per column"));
        }
        let dc: Vec<T::Work> = dc.iter().map(T::up).collect();
        if !dc.iter().all(Num::is_finite) {
            return Err(Error::BadNumber);
        }
        let make = |neg: bool| {
            let mut v: Vec<T::Work> = dc.iter().map(|x| if neg { x.neg() } else { x.clone() }).collect();
            v.resize(p.total(), Num::zero());
            Dir::Cost(v)
        };
        self.curve(make, CurveEnd::Unbounded, (t0.up(), t1.up()), keep_bases, dc.iter().any(extreme))
    }

    /// f(t) = optimal value for moving bounds; `moves` lists (variable, side, rate), rates of the same bound add up.
    pub fn param_sides(&self, moves: &[(Var, Side, T)], t0: &T, t1: &T, keep_bases: bool) -> Result<Curve<T>, Error> {
        let p = self.problem().0;
        let (mut dl, mut du) = (vec![T::Work::zero(); p.total()], vec![T::Work::zero(); p.total()]);
        for (v, side, rate) in moves {
            let k = p.index(*v)?;
            let rate = rate.up();
            if !rate.is_finite() {
                return Err(Error::BadNumber);
            }
            for (on, b, d) in [(*side != Side::Upper, &p.lo[k], &mut dl[k]), (*side != Side::Lower, &p.up[k], &mut du[k])] {
                if on {
                    if b.is_none() {
                        return Err(Error::BadRequest("an infinite bound cannot move"));
                    }
                    *d = d.add(&rate);
                    if !d.is_finite() {
                        return Err(Error::Overflow);
                    }
                }
            }
        }
        let make = |neg: bool| {
            let f = |v: &[T::Work]| v.iter().map(|x| if neg { x.neg() } else { x.clone() }).collect::<Vec<_>>();
            Dir::Sides(f(&dl), f(&du))
        };
        self.curve(make, CurveEnd::Infeasible, (t0.up(), t1.up()), keep_bases, dl.iter().chain(&du).any(extreme))
    }

    fn curve(&self, make: impl Fn(bool) -> Dir<T::Work>, dead: CurveEnd, (t0, t1): (T::Work, T::Work), keep: bool, odd: bool) -> Result<Curve<T>, Error> {
        if !t0.is_finite() || !t1.is_finite() {
            return Err(Error::BadNumber);
        }
        if smaller(&t1, &t0) {
            return Err(Error::BadRequest("t0 is larger than t1"));
        }
        let (p, s) = self.problem();
        let lost = T::Work::losses();
        let mut budget = Budget { pivots: p.opts.max_pivots, legs: p.opts.max_fill };
        let mut segs: Vec<Seg<T::Work>> = vec![];
        let mut legs = vec![];
        let mut joined = false;
        let (mut lo, mut hi) = (T::Work::zero(), T::Work::zero());
        let (mut dead_lo, mut dead_hi) = (false, false);
        let mut doubtful = self.doubtful() || odd || extreme(&t0) || extreme(&t1);
        if t0.sgn() < 0 {
            let w = p.walk(s, &make(true), &t0.neg(), keep, &mut budget)?;
            // read backwards, a piece is joined to the one before it if that one said so
            let mut same = false;
            for g in w.segs.into_iter().rev() {
                segs.push(Seg { a: g.b.neg(), b: g.a.neg(), slope: g.slope.neg(), same, ..g });
                same = g.same;
            }
            joined = same;
            legs.extend(w.legs.into_iter().rev().map(|l| Leg { from: l.to.neg(), to: l.from.neg(), basis: l.basis }));
            lo = w.reach.neg();
            dead_lo = w.dead;
            doubtful |= w.doubtful;
        }
        if t1.sgn() > 0 {
            let w = p.walk(s, &make(false), &t1, keep, &mut budget)?;
            segs.extend(w.segs.into_iter().enumerate().map(|(i, g)| Seg { same: g.same && (i > 0 || joined), ..g }));
            legs.extend(w.legs);
            hi = w.reach;
            dead_hi = w.dead;
            doubtful |= w.doubtful;
        }
        let end = |d: bool| if d { dead } else { CurveEnd::Reached };
        let mut out = Curve { t: vec![], f: vec![], slope: vec![], left: end(dead_lo), right: end(dead_hi), legs: vec![], doubtful };
        // The requested interval, cut to the reach of the walk. Places are compared as in the walk: in f64 mode those that
        // are equal up to a relative 1e-12 are one place, so that rounding leaves no false piece at a cut.
        let single = !before(&t0, &t1).0;
        let mut a = if smaller(&lo, &t0) { t0.clone() } else { lo };
        let mut b = if smaller(&t1, &hi) { t1.clone() } else { hi };
        if before(&b, &a).0 {
            out.left = dead;
            out.right = dead;
            out.doubtful |= T::Work::losses() != lost;
            return Ok(out);
        }
        let (wide, open) = before(&a, &b);
        if smaller(&b, &a) || !wide && !single {
            // f ends where the request begins, seen from 0: the point asked for, or 0 itself
            out.doubtful |= open || smaller(&b, &a) && apart(&b, &a);
            a = if t1.sgn() < 0 {
                t1
            } else if t0.sgn() > 0 {
                t0
            } else {
                T::Work::zero()
            };
            b = a.clone();
        }
        // is a piece from x to y one of the curve, and doubt; a request that is itself so short is a piece
        let piece = |x: &T::Work, y: &T::Work| {
            let x = if smaller(x, &a) { &a } else { x };
            let y = if smaller(&b, y) { &b } else { y };
            if single || !smaller(x, y) {
                (smaller(x, y), false)
            } else {
                // f can change by any amount on a piece that is left out, if its slope is large
                let (long, open) = before(x, y);
                (long, open || !long && apart(x, y))
            }
        };
        // the value from the piece that holds t, or from the last one if rounding has put t beyond it
        let value = |t: &T::Work| {
            let holds = segs.iter().find(|g| !smaller(t, &g.a) && !smaller(&g.b, t));
            let last = if t.sgn() < 0 { segs.first() } else { segs.last() };
            holds.or(last).map_or((self.objective_inside().clone(), false), |g| g.at(t))
        };
        let holds = |l: &Leg<T::Work>| !smaller(&a, &l.from) && !smaller(&l.to, &a);
        let point = legs.iter().find(|l| holds(l)).or(if a.sgn() < 0 { legs.first() } else { legs.last() }).map(|l| l.basis.clone());
        legs.retain(|l| piece(&l.from, &l.to).0);
        if let Some(l) = legs.first_mut() {
            l.from = a.clone();
        }
        if let Some(l) = legs.last_mut() {
            l.to = b.clone();
        }
        if keep && legs.is_empty() {
            // a single point; without a walk it is t = 0
            legs.push(Leg { from: a.clone(), to: b.clone(), basis: point.unwrap_or_else(|| p.export(s)) });
        }
        let down = |l: Leg<T::Work>| Leg { from: T::down(&l.from), to: T::down(&l.to), basis: l.basis };
        out.legs = legs.into_iter().map(down).collect();
        let (start, du) = value(&a);
        out.doubtful |= du;
        let (mut ts, mut fs) = (vec![a.clone()], vec![start]);
        for g in &segs {
            let (long, open) = piece(&g.a, &g.b);
            out.doubtful |= open;
            if !long {
                continue;
            }
            let (f, du) = g.at(&g.b);
            out.doubtful |= du;
            if g.same && !out.slope.is_empty() {
                ts.pop();
                fs.pop();
            } else {
                out.slope.push(T::down(&g.slope));
            }
            ts.push(g.b.clone());
            fs.push(f);
        }
        if !out.slope.is_empty() {
            let (f, du) = value(&b);
            out.doubtful |= du;
            ts.pop();
            fs.pop();
            ts.push(b.clone());
            fs.push(f);
        }
        if fs.iter().chain(&ts).any(|x| !x.is_finite()) {
            return Err(Error::Overflow);
        }
        out.doubtful |= T::Work::losses() != lost;
        out.t = ts.iter().map(T::down).collect();
        out.f = fs.iter().map(T::down).collect();
        Ok(out)
    }
}

/// So that callers can write bounds shortly.
impl<T> From<T> for Ext<T> {
    fn from(x: T) -> Ext<T> {
        Ext::Fin(x)
    }
}
