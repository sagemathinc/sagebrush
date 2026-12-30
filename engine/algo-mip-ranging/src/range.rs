//! Ranges of single data, derivatives, uniqueness, the 100 percent rule.

use crate::core::{before, extreme, largest, ratio, settle, Cond, Hit, MagIfInexact, Problem, Size, State};
use crate::curve::{face_cost, face_sides, spend, Face};
use crate::lu::Stop;
use crate::model::{Basis, Error, Ext, Lp, Options, Side, Status, Var};
use crate::num::{Num, Scalar};
use std::cmp::Ordering;

/// What ends an interval.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Block {
    /// the interval is infinite on this side
    Nothing,
    /// the optimality condition of this variable
    Var(Var),
    /// the moving bound meets the other bound of the same variable
    Crossing,
}

#[derive(Clone, Debug, PartialEq)]
pub struct End<T> {
    pub value: Ext<T>,
    /// the optimal value of the program at this end (its limit at an infinite end)
    pub objective: Ext<T>,
    pub block: Block,
    /// the exchange that leads to the next basis (`Options::exchange`)
    pub enter: Option<Var>,
    pub leave: Option<Var>,
}

impl<T> End<T> {
    fn map<U>(&self, f: impl Fn(&T) -> U + Copy) -> End<U> {
        End { value: self.value.map(f), objective: self.objective.map(f), block: self.block, enter: self.enter, leave: self.leave }
    }
}

/// The interval of one datum on which the basis stays optimal.
#[derive(Clone, Debug, PartialEq)]
pub struct Range<T> {
    pub current: Ext<T>,
    pub lo: End<T>,
    pub hi: End<T>,
    /// slope of the optimal value on the interval
    pub slope: T,
    /// f64 only: a decision within the tolerances may have mattered
    pub doubtful: bool,
}

impl<T> Range<T> {
    fn map<U>(&self, f: impl Fn(&T) -> U + Copy) -> Range<U> {
        Range { current: self.current.map(f), lo: self.lo.map(f), hi: self.hi.map(f), slope: f(&self.slope), doubtful: self.doubtful }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Derivatives<T> {
    pub left: Ext<T>,
    pub right: Ext<T>,
    pub two_sided: bool,
    pub doubtful: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unique {
    pub primal: bool,
    pub dual: bool,
    pub doubtful: bool,
}

/// One datum of the program.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Param {
    Cost(usize),
    Side(Var, Side),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hundred<T> {
    /// the sums of |change| / allowable change; infinite if a datum that cannot move does
    pub cost: Ext<T>,
    pub sides: Ext<T>,
    /// both sums are at most 1: the basis is optimal after all changes together
    pub within: bool,
    pub doubtful: bool,
}

/// An optimal basis, checked and factored.
pub struct Ranging<'a, T: Scalar> {
    p: Problem<'a, T::Work>,
    s: State<T::Work>,
    a: Analysis<T::Work>,
    /// the same as numbers of the caller: the optimal value, (x, A x) and (c - A'y, y)
    objective: T,
    z: Vec<T>,
    d: Vec<T>,
}

/// Values and prices of the basis in the arithmetic used inside.
struct Analysis<W> {
    z: Vec<W>,
    zs: Vec<Size>,
    d: Vec<W>,
    objective: W,
    size: Size,
    doubtful: bool,
}

/// The result of a computation inside, and the doubt.
type Doubt<W> = Result<(W, bool), Error>;

impl<'a, T: Scalar> Ranging<'a, T> {
    /// Checks the data and that the basis is optimal. `stop` is polled; `true` ends the computation with `Cancelled`.
    pub fn new(lp: &Lp<T>, basis: &Basis, opts: Options, stop: Stop<'a>) -> Result<Ranging<'a, T>, Error> {
        let lost = T::Work::losses();
        Self::analyse(lp, basis, opts, stop, lost).map_err(|e| match e {
            // a verdict on the basis from numbers that lost their digits is worth nothing
            Error::Singular | Error::PrimalInfeasible(..) | Error::DualInfeasible(_) if T::Work::losses() != lost => Error::Overflow,
            e => e,
        })
    }

    fn analyse(lp: &Lp<T>, basis: &Basis, opts: Options, stop: Stop<'a>, lost: u64) -> Result<Ranging<'a, T>, Error> {
        let p = Problem::new(lp.up(), opts, stop)?;
        let mut s = p.state(basis)?;
        let (mut z, zs) = p.values(&s, |k| p.at(&s, k))?;
        let (mut d, ds) = p.prices(&s, |k| p.cost(k))?;
        let mut doubtful = p.validate(&s, &mut z, &zs, &mut d, &ds)? || p.extreme();
        for k in 0..p.total() {
            if s.st[k] != Status::Basic && p.fixed(k) {
                match d[k].sgn() {
                    1 => s.st[k] = Status::Lower,
                    -1 => s.st[k] = Status::Upper,
                    _ => {}
                }
            }
        }
        let (f, size) = p.dot(&p.lp.c, &z, &zs)?;
        let (f, du) = settle(f, size);
        doubtful |= du || T::Work::losses() != lost;
        let down = |v: &[T::Work]| v.iter().map(T::down).collect();
        Ok(Ranging { objective: T::down(&f), z: down(&z), d: down(&d), p, s, a: Analysis { z, zs, d, objective: f, size, doubtful } })
    }

    pub(crate) fn problem(&self) -> (&Problem<'a, T::Work>, &State<T::Work>) {
        (&self.p, &self.s)
    }

    /// The optimal value.
    pub fn objective(&self) -> &T {
        &self.objective
    }

    pub(crate) fn objective_inside(&self) -> &T::Work {
        &self.a.objective
    }

    /// The optimal x.
    pub fn x(&self) -> &[T] {
        &self.z[..self.p.n]
    }

    /// The row activities A x.
    pub fn activity(&self) -> &[T] {
        &self.z[self.p.n..]
    }

    /// The row multipliers y.
    pub fn y(&self) -> &[T] {
        &self.d[self.p.n..]
    }

    /// The reduced costs c - A'y.
    pub fn reduced_costs(&self) -> &[T] {
        &self.d[..self.p.n]
    }

    /// f64 only: the optimality of the basis was decided within the tolerances, or the optimal value may be inaccurate.
    pub fn doubtful(&self) -> bool {
        self.a.doubtful
    }

    /// The basis as used, with the statuses of nonbasic variables of equal bounds set by the sign of the reduced cost.
    pub fn basis(&self) -> Basis {
        self.p.export(&self.s)
    }

    /// The value at an end and the objective there.
    #[allow(clippy::type_complexity)]
    fn end(&self, value: Option<T::Work>, up: bool, current: Option<&T::Work>, slope: &T::Work) -> Doubt<(Ext<T::Work>, Ext<T::Work>)> {
        let inf = |pos: bool| if pos { Ext::PosInf } else { Ext::NegInf };
        let f0 = &self.a.objective;
        Ok(match value {
            None if slope.is_zero() => ((inf(up), Ext::Fin(f0.clone())), false),
            None => ((inf(up), inf((slope.sgn() > 0) == up)), false),
            Some(v) => {
                let (f, doubt) = match current {
                    Some(c) if !slope.is_zero() => {
                        let change = slope.mul(&v.sub(c));
                        settle(f0.add(&change), self.a.size.with_number(change.mag_if_inexact()))
                    }
                    _ => (f0.clone(), false),
                };
                if !v.is_finite() || !f.is_finite() {
                    return Err(Error::Overflow);
                }
                ((Ext::Fin(v), Ext::Fin(f)), doubt)
            }
        })
    }

    /// The datum b after the step t.
    fn moved(b: &T::Work, t: &T::Work, up: bool) -> (T::Work, bool) {
        let size = Size::NONE.with_number(b.mag_if_inexact()).with_number(t.mag_if_inexact());
        settle(if up { b.add(t) } else { b.sub(t) }, size)
    }

    /// The interval of the cost of column j.
    pub fn cost(&self, j: usize) -> Result<Range<T>, Error> {
        Ok(self.cost_range(j, self.p.opts.exchange)?.map(T::down))
    }

    fn cost_range(&self, j: usize, exchange: bool) -> Result<Range<T::Work>, Error> {
        if j >= self.p.n {
            return Err(Error::BadIndex);
        }
        let (p, s) = (&self.p, &self.s);
        p.check()?;
        let lost = T::Work::losses();
        let c = &p.lp.c[j];
        let slope = self.a.z[j].clone();
        let mut doubtful = self.a.doubtful;
        // d_k changes by -alpha_k (basic j) per unit of c_j
        let alpha = if s.st[j] == Status::Basic {
            let (alpha, du) = p.row(s, s.pos[j])?;
            doubtful |= du;
            Some(alpha)
        } else {
            None
        };
        let mut ends = vec![];
        for up in [false, true] {
            // the first k whose reduced cost gets the wrong sign, and whether k would then rise
            let hit: Option<(Hit<T::Work>, bool)> = match &alpha {
                None => match s.st[j] {
                    _ if p.fixed(j) => None,
                    Status::Lower if !up => Some((Hit { t: self.a.d[j].clone(), var: j }, true)),
                    Status::Upper if up => Some((Hit { t: self.a.d[j].neg(), var: j }, false)),
                    Status::Free => Some((Hit { t: T::Work::zero(), var: j }, !up)),
                    _ => None,
                },
                Some(alpha) => {
                    let mut conds = vec![];
                    for (k, a) in alpha.iter().enumerate() {
                        if a.is_zero() || s.st[k] == Status::Basic || p.fixed(k) {
                            continue;
                        }
                        let falls = (a.sgn() > 0) == up;
                        let tight = match s.st[k] {
                            Status::Lower => falls,
                            Status::Upper => !falls,
                            _ => true,
                        };
                        if tight {
                            let slack = if self.a.d[k].sgn() < 0 { self.a.d[k].neg() } else { self.a.d[k].clone() };
                            conds.push(Cond { var: k, slack, rate: if a.sgn() < 0 { a.neg() } else { a.clone() } });
                        }
                    }
                    let (h, du) = ratio(&conds, largest(alpha))?;
                    doubtful |= du;
                    h.map(|h| {
                        let rises = (alpha[h.var].sgn() > 0) == up;
                        (h, rises)
                    })
                }
            };
            let v = hit.as_ref().map(|(h, _)| {
                let (v, du) = Self::moved(c, &h.t, up);
                doubtful |= du;
                v
            });
            let ((value, objective), du) = self.end(v, up, Some(c), &slope)?;
            doubtful |= du;
            let (mut block, mut enter, mut leave) = (Block::Nothing, None, None);
            if let Some((h, rises)) = hit {
                block = Block::Var(p.var(h.var));
                if exchange {
                    enter = Some(p.var(h.var));
                    let (w, du) = p.ftran(s, h.var)?;
                    doubtful |= du;
                    let (out, _, du) = p.primal_step(s, h.var, rises, &w, &self.a.z, &self.a.zs)?;
                    doubtful |= du;
                    leave = out.map(|o| p.var(o.var));
                }
            }
            ends.push(End { value, objective, block, enter, leave });
        }
        self.finish(Ext::Fin(c.clone()), ends, slope, doubtful || T::Work::losses() != lost)
    }

    fn finish(&self, current: Ext<T::Work>, mut ends: Vec<End<T::Work>>, slope: T::Work, doubtful: bool) -> Result<Range<T::Work>, Error> {
        match (ends.pop(), ends.pop()) {
            (Some(hi), Some(lo)) => Ok(Range { current, lo, hi, slope, doubtful }),
            _ => Err(Error::BadRequest("no ends")),
        }
    }

    /// The interval of a bound of a column or a side of a row.
    pub fn side(&self, v: Var, side: Side) -> Result<Range<T>, Error> {
        Ok(self.side_range(v, side, self.p.opts.exchange)?.map(T::down))
    }

    fn side_range(&self, v: Var, side: Side, exchange: bool) -> Result<Range<T::Work>, Error> {
        let (p, s) = (&self.p, &self.s);
        let k = p.index(v)?;
        p.check()?;
        let lost = T::Work::losses();
        if side == Side::Both && !p.fixed(k) {
            return Err(Error::BadRequest("Side::Both needs equal bounds"));
        }
        let bound = if side == Side::Upper { &p.up[k] } else { &p.lo[k] };
        let mut doubtful = self.a.doubtful;
        let active = match side {
            Side::Lower => s.st[k] == Status::Lower,
            Side::Upper => s.st[k] == Status::Upper,
            Side::Both => s.st[k] != Status::Basic,
        };
        let (w, du) = if active { p.ftran(s, k)? } else { (vec![], false) };
        doubtful |= du;
        let slope = if active { self.a.d[k].clone() } else { T::Work::zero() };
        let current = match (bound, side) {
            (Some(b), _) => Ext::Fin(b.clone()),
            (None, Side::Upper) => Ext::PosInf,
            (None, _) => Ext::NegInf,
        };
        let mut ends = vec![];
        for up in [false, true] {
            // the value at the end, what blocks, and for a basic variable that leaves whether it does so at its lower bound
            let mut hit: Option<(T::Work, Block, Option<(usize, bool)>)> = None;
            if let (true, Some(b)) = (active, bound) {
                let mut conds = vec![];
                for (r, wr) in w.iter().enumerate() {
                    if wr.is_zero() {
                        continue;
                    }
                    let i = s.head[r];
                    let falls = (wr.sgn() > 0) == up;
                    if let Some((slack, du)) = p.gap(i, falls, &self.a.z, &self.a.zs) {
                        doubtful |= du;
                        conds.push(Cond { var: i, slack, rate: if wr.sgn() < 0 { wr.neg() } else { wr.clone() } });
                    }
                }
                let (h, du) = ratio(&conds, largest(&w))?;
                doubtful |= du;
                let step = h.as_ref().map(|h| h.t.clone());
                if let Some(h) = h {
                    let falls = (w[s.pos[h.var]].sgn() > 0) == up;
                    let (v, du) = Self::moved(b, &h.t, up);
                    doubtful |= du;
                    hit = Some((v, Block::Var(p.var(h.var)), Some((h.var, falls))));
                }
                let other = match side {
                    Side::Lower if up => p.up[k].as_ref(),
                    Side::Upper if !up => p.lo[k].as_ref(),
                    _ => None,
                };
                if let Some(o) = other {
                    let room = if up { o.sub(b) } else { b.sub(o) };
                    let (first, du) = step.map_or((false, false), |t| before(&t, &room));
                    doubtful |= du;
                    if !first {
                        hit = Some((o.clone(), Block::Crossing, None));
                    }
                }
            } else {
                // the inward end of a side that does not carry the variable: the present value
                let inward = match side {
                    Side::Lower => up,
                    Side::Upper => !up,
                    Side::Both => true,
                };
                if inward {
                    let at_lower = if side == Side::Both { up } else { side == Side::Lower };
                    let (block, out) = match s.st[k] {
                        Status::Basic => (Block::Var(v), Some((k, at_lower))),
                        Status::Free => (Block::Var(v), None),
                        _ => (Block::Crossing, None),
                    };
                    hit = Some((self.a.z[k].clone(), block, out));
                }
            }
            let block = hit.as_ref().map_or(Block::Nothing, |h| h.1);
            let (mut enter, mut leave) = (None, None);
            if let (true, Some((_, _, Some((i, at_lower))))) = (exchange, &hit) {
                leave = Some(p.var(*i));
                let (alpha, du) = p.row(s, s.pos[*i])?;
                doubtful |= du;
                // the moved variable has equal bounds afterwards only if both moved
                let fixed = |q: usize| if q == k { side == Side::Both } else { p.fixed(q) };
                let (h, du) = p.dual_step(s, &alpha, *at_lower, &self.a.d, fixed)?;
                doubtful |= du;
                enter = h.map(|h| p.var(h.var));
            }
            let ((value, objective), du) = self.end(hit.map(|h| h.0), up, bound.as_ref(), &slope)?;
            doubtful |= du;
            ends.push(End { value, objective, block, enter, leave });
        }
        self.finish(current, ends, slope, doubtful || T::Work::losses() != lost)
    }

    /// The left and the right derivative of the optimal value with respect to one datum.
    pub fn derivatives(&self, param: Param) -> Result<Derivatives<T>, Error> {
        let p = &self.p;
        let mut got = vec![];
        let lost = T::Work::losses();
        let mut doubtful = self.a.doubtful;
        let mut two_sided = true;
        // the slope of this basis: the derivative on each side where the face step has only zero steps
        let own = match param {
            Param::Cost(j) => self.a.z.get(j).cloned(),
            Param::Side(v, side) => {
                let k = p.index(v)?;
                let active = match side {
                    Side::Lower => self.s.st[k] == Status::Lower,
                    Side::Upper => self.s.st[k] == Status::Upper,
                    Side::Both => true,
                };
                active.then(|| self.a.d[k].clone())
            }
        }
        .unwrap_or_else(T::Work::zero);
        let mut budget = p.opts.max_pivots;
        for up in [false, true] {
            let one = if up { T::Work::one() } else { T::Work::one().neg() };
            let zero = vec![T::Work::zero(); p.total()];
            let mut s = self.s.clone();
            let face = match param {
                Param::Cost(j) if j < p.n => {
                    let mut dc = zero;
                    dc[j] = one;
                    face_cost(p, &mut s, &dc, &T::Work::zero(), None, None, &mut budget)?
                }
                Param::Cost(_) => return Err(Error::BadIndex),
                Param::Side(v, side) => {
                    let k = p.index(v)?;
                    if side == Side::Both && !p.fixed(k) {
                        return Err(Error::BadRequest("Side::Both needs equal bounds"));
                    }
                    let (mut dl, mut du) = (zero.clone(), zero);
                    if side != Side::Upper && p.lo[k].is_some() {
                        dl[k] = one.clone();
                    }
                    if side != Side::Lower && p.up[k].is_some() {
                        du[k] = one;
                    }
                    if p.fixed(k) && dl[k].compare(&du[k]) == Ordering::Greater {
                        Face::Dead(false)
                    } else {
                        face_sides(p, &mut s, &dl, &du, &T::Work::zero(), None, None, &mut budget)?
                    }
                }
            };
            got.push(match face {
                Face::Dead(doubt) => {
                    doubtful |= doubt;
                    two_sided = false;
                    // f = +inf (sides) or -inf (costs) at once in this direction
                    if matches!(param, Param::Side(..)) == up {
                        Ext::PosInf
                    } else {
                        Ext::NegInf
                    }
                }
                Face::Go(g) => {
                    doubtful |= g.doubtful;
                    // a step of positive length changes the slope strictly (SPEC, P3)
                    two_sided &= !g.steps;
                    Ext::Fin(match (g.steps, up) {
                        (false, _) => own.clone(),
                        (true, true) => g.slope,
                        (true, false) => g.slope.neg(),
                    })
                }
            });
        }
        doubtful |= T::Work::losses() != lost;
        match (got.pop(), got.pop()) {
            (Some(right), Some(left)) => Ok(Derivatives { left: left.map(T::down), right: right.map(T::down), two_sided, doubtful }),
            _ => Err(Error::BadRequest("no ends")),
        }
    }

    /// Is the optimal (x, Ax) unique, are the optimal multipliers unique?
    pub fn unique(&self) -> Result<Unique, Error> {
        let mut budget = self.p.opts.max_pivots;
        let lost = T::Work::losses();
        let (primal, a) = self.unique_primal(&mut budget)?;
        let (dual, b) = self.unique_dual(&mut budget)?;
        Ok(Unique { primal, dual, doubtful: self.a.doubtful | a | b | (T::Work::losses() != lost) })
    }

    fn unique_primal(&self, budget: &mut usize) -> Result<(bool, bool), Error> {
        let p = &self.p;
        let mut s = self.s.clone();
        let mut doubtful = false;
        for k in 0..p.total() {
            if s.st[k] == Status::Free {
                let (w, du) = p.ftran(&s, k)?;
                doubtful |= du;
                // the present values do not change as long as the steps are zero
                let (hit, at_upper, du) = p.primal_step(&s, k, true, &w, &self.a.z, &self.a.zs)?;
                doubtful |= du;
                match hit {
                    Some(h) if h.t.is_zero() => {
                        spend(budget)?;
                        let r = s.pos[h.var];
                        p.pivot(&mut s, k, r, &w, if at_upper { Status::Upper } else { Status::Lower })?;
                    }
                    _ => return Ok((false, doubtful)),
                }
            }
        }
        let mut dc = vec![T::Work::zero(); p.total()];
        let mut any = false;
        for k in 0..p.total() {
            if s.st[k] != Status::Basic && self.a.d[k].is_zero() && !p.fixed(k) {
                dc[k] = if s.st[k] == Status::Lower { T::Work::one().neg() } else { T::Work::one() };
                any = true;
            }
        }
        if !any {
            return Ok((true, doubtful));
        }
        Ok(unmoved(face_cost(p, &mut s, &dc, &T::Work::zero(), None, None, budget)?, doubtful))
    }

    fn unique_dual(&self, budget: &mut usize) -> Result<(bool, bool), Error> {
        let p = &self.p;
        let mut s = self.s.clone();
        let mut doubtful = false;
        for i in 0..p.total() {
            if s.st[i] == Status::Basic && p.fixed(i) {
                let (alpha, du) = p.row(&s, s.pos[i])?;
                doubtful |= du;
                let (hit, du) = p.dual_step(&s, &alpha, true, &self.a.d, |k| p.fixed(k))?;
                doubtful |= du;
                match hit {
                    Some(h) if h.t.is_zero() => {
                        spend(budget)?;
                        let (w, du) = p.ftran(&s, h.var)?;
                        doubtful |= du;
                        let r = s.pos[i];
                        p.pivot(&mut s, h.var, r, &w, Status::Lower)?;
                    }
                    _ => return Ok((false, doubtful)),
                }
            }
        }
        let (mut dl, mut du) = (vec![T::Work::zero(); p.total()], vec![T::Work::zero(); p.total()]);
        let mut any = false;
        for k in 0..p.total() {
            if s.st[k] != Status::Basic {
                continue;
            }
            for lower in [true, false] {
                if let Some((g, dt)) = p.gap(k, lower, &self.a.z, &self.a.zs) {
                    doubtful |= dt;
                    if g.is_zero() {
                        any = true;
                        if lower {
                            dl[k] = T::Work::one();
                        } else {
                            du[k] = T::Work::one().neg();
                        }
                    }
                }
            }
        }
        if !any {
            return Ok((true, doubtful));
        }
        Ok(unmoved(face_sides(p, &mut s, &dl, &du, &T::Work::zero(), None, None, budget)?, doubtful))
    }

    /// The 100 percent rule for several changes (datum, change of its value).
    pub fn hundred_percent(&self, changes: &[(Param, T)]) -> Result<Hundred<T>, Error> {
        let lost = T::Work::losses();
        let changes: Vec<(Param, T::Work)> = changes.iter().map(|(q, d)| (*q, d.up())).collect();
        let any_cost = changes.iter().any(|(q, d)| matches!(q, Param::Cost(_)) && !d.is_zero());
        let mut sums = [Some(T::Work::zero()), Some(T::Work::zero())];
        let mut doubtful = self.a.doubtful;
        for (param, delta) in &changes {
            if !delta.is_finite() {
                return Err(Error::BadNumber);
            }
            let (which, range) = match param {
                Param::Cost(j) => (0, self.cost_range(*j, false)?),
                Param::Side(v, side) => {
                    let k = self.p.index(*v)?;
                    // a basic variable has no sign condition, whatever its bounds are
                    let equation = self.p.fixed(k) && self.s.st[k] != Status::Basic;
                    if any_cost && *side != Side::Both && equation && !delta.is_zero() {
                        return Err(Error::BadRequest("one side of an equation cannot be combined with cost changes"));
                    }
                    (1, self.side_range(*v, *side, false)?)
                }
            };
            doubtful |= range.doubtful || extreme(delta);
            let Ext::Fin(cur) = &range.current else {
                return Err(Error::BadRequest("an infinite bound has no change"));
            };
            let end = match delta.sgn() {
                0 => continue,
                1 => &range.hi.value,
                _ => &range.lo.value,
            };
            if let Ext::Fin(e) = end {
                let room = e.sub(cur);
                sums[which] = match sums[which].take() {
                    Some(t) if !room.is_zero() => {
                        let t = t.add(&delta.div(&room));
                        if !room.is_finite() || !t.is_finite() {
                            return Err(Error::Overflow);
                        }
                        Some(t)
                    }
                    _ => None,
                };
            }
        }
        doubtful |= T::Work::losses() != lost;
        // f64: a sum that is 1 up to rounding
        doubtful |= !T::Work::EXACT && sums.iter().flatten().any(|t| t.sub(&T::Work::one()).mag() <= 1e-12);
        let small = |t: &Option<T::Work>| t.as_ref().is_some_and(|t| t.compare(&T::Work::one()) != Ordering::Greater);
        let within = sums.iter().all(small);
        let ext = |t: Option<T::Work>| t.map_or(Ext::PosInf, |t| Ext::Fin(T::down(&t)));
        let [a, b] = sums;
        Ok(Hundred { cost: ext(a), sides: ext(b), within, doubtful })
    }
}

/// Unique if the face step never made a step of positive length; and doubt.
fn unmoved<W>(face: Face<W>, doubtful: bool) -> (bool, bool) {
    match face {
        Face::Dead(doubt) => (false, doubtful | doubt),
        Face::Go(g) => (!g.steps, doubtful | g.doubtful),
    }
}
