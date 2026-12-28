//! Certificates that are vectors: a primal-dual pair, a Farkas vector, a ray, a dual bound.

use crate::lp::{Lp, Side, Var};
use crate::num::{canonical_vec, cmp_q, dot, guarded, words, Ctl, Error, Frac, Sum, Tick, Values, Vector, Q};
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::rational;
use std::cmp::Ordering;

/// `var` is outside its bound on `side` by `amount` > 0.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PrimalViolation {
    pub var: Var,
    pub side: Side,
    pub amount: Q,
}

/// The multiplier of `var` has a sign that its value doesn't allow.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DualViolation {
    pub var: Var,
    pub multiplier: Q,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PairVerdict {
    /// x is an optimal solution, y a dual one, and this is the optimum.
    ProvedOptimal { objective: Q },
    NotPrimalFeasible(PrimalViolation),
    /// x is feasible, but this multiplier needs an infinite bound: y gives no lower bound.
    InfiniteSide(DualViolation),
    /// x is feasible, y gives a bound, and the two values differ: the optimum is in [dual, primal].
    Gap { primal: Q, dual: Q },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FarkasVerdict {
    /// The LP has no feasible point.
    ProvedInfeasible { value: Q },
    InfiniteSide(DualViolation),
    /// The value must be > 0.
    NotPositive { value: Q },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RayVerdict {
    /// The objective has no lower bound on the feasible set; `slope` = c'd < 0.
    ProvedUnbounded { slope: Q },
    NotPrimalFeasible(PrimalViolation),
    /// This component of d or Ad moves towards a finite bound.
    NotRecession { var: Var, value: Q },
    NotDescending { slope: Q },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BoundVerdict {
    /// c'x >= bound for every feasible x.
    Bound(Q),
    /// The bound of this y is -infinity.
    InfiniteSide(DualViolation),
}

/// The violation of the bounds l, u by a value, if any.
pub(crate) fn outside(v: &Frac, l: Option<&Q>, u: Option<&Q>) -> Option<(Side, Q)> {
    if let Some(l) = l {
        if v.cmp_q(l) == Ordering::Less {
            return Some((Side::Lower, l - v.to_q()));
        }
    }
    if let Some(u) = u {
        if v.cmp_q(u) == Ordering::Greater {
            return Some((Side::Upper, v.to_q() - u));
        }
    }
    None
}

/// The first bound on a column that x violates.
pub(crate) fn column_violation(lp: &Lp, x: &Vector, ctl: &Ctl) -> Result<Option<PrimalViolation>, Error> {
    let mut tick = Tick::new(ctl);
    for j in 0..lp.n {
        // a comparison multiplies the numerator by the bound's denominator, and the bound's numerator by x.den
        let w = |b: &Option<Q>| b.as_ref().map_or(0, |q| words(q.numer()) + words(q.denom()));
        tick.add(8usize.saturating_add((words(&x.num[j]) + words(&x.den)).saturating_mul(w(&lp.xl[j]) + w(&lp.xu[j]))))?;
        let at = |q: &Q| x.get(j).unwrap_or_else(Q::zero) - q;
        let bad = match (&lp.xl[j], &lp.xu[j]) {
            (Some(l), _) if x.cmp_at(j, l).is_lt() => Some((Side::Lower, -at(l))),
            (_, Some(u)) if x.cmp_at(j, u).is_gt() => Some((Side::Upper, at(u))),
            _ => None,
        };
        if let Some((side, amount)) = bad {
            return Ok(Some(PrimalViolation { var: Var::Col(j), side, amount }));
        }
    }
    Ok(None)
}

/// The first bound that x violates; `vx` holds the same x.
fn primal_violation(lp: &Lp, x: &[Q], vx: &Values, ctl: &Ctl) -> Result<Option<PrimalViolation>, Error> {
    let mut tick = Tick::new(ctl);
    for (j, v) in x.iter().enumerate() {
        let (l, u) = (lp.xl[j].as_ref(), lp.xu[j].as_ref());
        for b in [l, u].into_iter().flatten() {
            tick.rats(v, b)?;
        }
        let bad = match (l, u) {
            (Some(l), _) if cmp_q(v, l).is_lt() => Some((Side::Lower, l - v)),
            (_, Some(u)) if cmp_q(v, u).is_gt() => Some((Side::Upper, v - u)),
            _ => None,
        };
        if let Some((side, amount)) = bad {
            return Ok(Some(PrimalViolation { var: Var::Col(j), side, amount }));
        }
    }
    for i in 0..lp.m {
        if let Some((side, amount)) = outside(&lp.activity(i, vx, ctl)?, lp.rl[i].as_ref(), lp.ru[i].as_ref()) {
            return Ok(Some(PrimalViolation { var: Var::Row(i), side, amount }));
        }
    }
    Ok(None)
}

/// phi(t; l, u): t times the bound its sign asks for; None if that bound is infinite.
fn phi(t: &Q, l: Option<&Q>, u: Option<&Q>) -> Option<Q> {
    if t.is_zero() {
        Some(Q::zero())
    } else if t.is_positive() {
        l.map(|b| rational::mul(t, b))
    } else {
        u.map(|b| rational::mul(t, b))
    }
}

/// c_j - (A'y)_j, or -(A'y)_j.
pub(crate) fn reduced_cost(lp: &Lp, j: usize, y: &Values, with_c: bool, ctl: &Ctl) -> Result<Q, Error> {
    let a = -dot(lp.col(j), y, ctl)?.to_q();
    Ok(if with_c { rational::add(&lp.c[j], &a) } else { a })
}

/// c_j - (A'y)_j, or -(A'y)_j, not reduced.
pub(crate) fn multiplier(lp: &Lp, j: usize, y: &Values, with_c: bool, ctl: &Ctl) -> Result<Frac, Error> {
    let f = dot(lp.col(j), y, ctl)?;
    let c = &lp.c[j];
    Ok(if !with_c || c.is_zero() {
        Frac { n: -f.n, d: f.d }
    } else if c.denom().is_one() {
        Frac { n: c.numer() * &f.d - f.n, d: f.d }
    } else {
        Frac { n: c.numer() * &f.d - f.n * c.denom(), d: f.d * c.denom() }
    })
}

/// The sum of phi over the rows (multipliers y) and the columns (c - A'y, or -A'y).
fn dual_value(lp: &Lp, y: &[Q], with_c: bool, ctl: &Ctl) -> Result<Result<Q, DualViolation>, Error> {
    let mut t = Sum::new(ctl);
    let mut tick = Tick::new(ctl);
    for (i, v) in y.iter().enumerate() {
        let (l, u) = (lp.rl[i].as_ref(), lp.ru[i].as_ref());
        tick.add(8)?;
        if let Some(b) = if v.is_negative() { u } else { l } {
            tick.rats(v, b)?;
        }
        match phi(v, l, u) {
            Some(q) => t.add(q)?,
            None => return Ok(Err(DualViolation { var: Var::Row(i), multiplier: v.clone() })),
        }
    }
    let vals = Values::new(y, ctl)?;
    for j in 0..lp.n {
        ctl.check()?;
        let z = reduced_cost(lp, j, &vals, with_c, ctl)?;
        match phi(&z, lp.xl[j].as_ref(), lp.xu[j].as_ref()) {
            Some(q) => t.add(q)?,
            None => return Ok(Err(DualViolation { var: Var::Col(j), multiplier: z })),
        }
    }
    Ok(Ok(t.finish()?))
}

pub(crate) fn objective(lp: &Lp, x: &Values, ctl: &Ctl) -> Result<Q, Error> {
    let f = dot(lp.c.iter().enumerate(), x, ctl)?;
    ctl.check()?;
    Ok(f.to_q())
}

/// Decide whether x and y prove each other optimal.
pub fn check_pair(lp: &Lp, x: &[Q], y: &[Q], ctl: &Ctl) -> Result<PairVerdict, Error> {
    guarded(|| {
        let x = canonical_vec(x, lp.n, "x", ctl)?;
        let y = canonical_vec(y, lp.m, "y", ctl)?;
        let vx = Values::new(&x, ctl)?;
        if let Some(v) = primal_violation(lp, &x, &vx, ctl)? {
            return Ok(PairVerdict::NotPrimalFeasible(v));
        }
        let primal = objective(lp, &vx, ctl)?;
        Ok(match dual_value(lp, &y, true, ctl)? {
            Err(v) => PairVerdict::InfiniteSide(v),
            Ok(dual) => match cmp_q(&dual, &primal) {
                Ordering::Equal => PairVerdict::ProvedOptimal { objective: primal },
                Ordering::Less => PairVerdict::Gap { primal, dual },
                Ordering::Greater => return Err(Error::Internal("weak duality")),
            },
        })
    })
}

/// Decide whether y proves that the LP is infeasible.
pub fn check_farkas(lp: &Lp, y: &[Q], ctl: &Ctl) -> Result<FarkasVerdict, Error> {
    guarded(|| {
        let y = canonical_vec(y, lp.m, "y", ctl)?;
        Ok(match dual_value(lp, &y, false, ctl)? {
            Err(v) => FarkasVerdict::InfiniteSide(v),
            Ok(value) if value.is_positive() => FarkasVerdict::ProvedInfeasible { value },
            Ok(value) => FarkasVerdict::NotPositive { value },
        })
    })
}

/// Decide whether the point x with the ray d proves that the LP is unbounded.
pub fn check_ray(lp: &Lp, x: &[Q], d: &[Q], ctl: &Ctl) -> Result<RayVerdict, Error> {
    guarded(|| {
        let x = canonical_vec(x, lp.n, "x", ctl)?;
        let d = canonical_vec(d, lp.n, "d", ctl)?;
        if let Some(v) = primal_violation(lp, &x, &Values::new(&x, ctl)?, ctl)? {
            return Ok(RayVerdict::NotPrimalFeasible(v));
        }
        let vd = Values::new(&d, ctl)?;
        let bad = |s: bool, t: bool, v: Var| (s && lp.upper(v).is_some()) || (t && lp.lower(v).is_some());
        for (j, q) in d.iter().enumerate() {
            if bad(q.is_positive(), q.is_negative(), Var::Col(j)) {
                return Ok(RayVerdict::NotRecession { var: Var::Col(j), value: q.clone() });
            }
        }
        for i in 0..lp.m {
            let f = lp.activity(i, &vd, ctl)?;
            if bad(f.n.is_positive(), f.n.is_negative(), Var::Row(i)) {
                return Ok(RayVerdict::NotRecession { var: Var::Row(i), value: f.to_q() });
            }
        }
        let slope = objective(lp, &vd, ctl)?;
        Ok(if slope.is_negative() { RayVerdict::ProvedUnbounded { slope } } else { RayVerdict::NotDescending { slope } })
    })
}

/// The exact lower bound D(y) that any y gives.
pub fn exact_bound(lp: &Lp, y: &[Q], ctl: &Ctl) -> Result<BoundVerdict, Error> {
    guarded(|| {
        let y = canonical_vec(y, lp.m, "y", ctl)?;
        Ok(match dual_value(lp, &y, true, ctl)? {
            Err(v) => BoundVerdict::InfiniteSide(v),
            Ok(q) => BoundVerdict::Bound(q),
        })
    })
}
