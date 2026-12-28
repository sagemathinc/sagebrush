//! Certificate (a): the basic solution of a basis, exactly, and its verdict.

use crate::certs::{column_violation, multiplier, objective, outside, DualViolation, PrimalViolation};
use crate::lift::{factor, Csr, Factored, Regular};
use crate::lp::{Lp, Var};
use crate::num::{canonical_vec, common_den, guarded, scaled, words, Ctl, Error, Room, Tick, Values, Vector, Q};
use num_integer::Integer;
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::{rational, BigInt};
use std::borrow::Cow;

/// The status of a column or of a row's activity. A nonbasic variable has the value its status names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Basic,
    AtLower,
    AtUpper,
    /// Nonbasic at the value 0, as a free variable.
    Zero,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BasisVerdict {
    /// The basic solution x is optimal, y is a dual solution, `objective` the optimum.
    ProvedOptimal { objective: Q, x: Vector, y: Vector },
    /// The basic solution violates a bound; `dual` names a wrong-signed multiplier too, if there is one.
    NotPrimalFeasible { primal: PrimalViolation, dual: Option<DualViolation> },
    /// The basic solution is feasible, but a multiplier has the wrong sign.
    NotDualFeasible(DualViolation),
    /// `null` != 0 is zero outside the basic columns, and A null is zero on every nonbasic row.
    Singular { null: Vec<Q> },
}

/// The kernel A[nonbasic rows, basic columns], factored.
pub(crate) struct Kernel {
    pub rows: Vec<u32>,
    pub cols: Vec<u32>,
    /// M = diag(rs) K diag(1/cg) is the integer matrix that is factored.
    rs: Vec<Q>,
    cg: Vec<BigInt>,
    m: Regular,
}

pub(crate) enum Built {
    Regular(Kernel),
    Singular {
        null: Vec<Q>,
        /// Basic columns and nonbasic rows without a pivot modulo the prime in use (equally many): without them the kernel is
        /// regular.
        cols: Vec<usize>,
        rows: Vec<usize>,
    },
}

/// Check the statuses against the LP.
fn validate(lp: &Lp, cs: &[Status], rs: &[Status]) -> Result<(), Error> {
    if cs.len() != lp.n {
        return Err(Error::Shape("column statuses"));
    }
    if rs.len() != lp.m {
        return Err(Error::Shape("row statuses"));
    }
    if cs.iter().chain(rs).filter(|&&s| s == Status::Basic).count() != lp.m {
        return Err(Error::BadStatus("the number of basic variables is not the number of rows"));
    }
    for (k, s) in cs.iter().chain(rs).enumerate() {
        let v = lp.var(k);
        if (*s == Status::AtLower && lp.lower(v).is_none()) || (*s == Status::AtUpper && lp.upper(v).is_none()) {
            return Err(Error::BadStatus("a variable is at an infinite bound"));
        }
    }
    Ok(())
}

/// The value of a nonbasic variable.
pub(crate) fn resting(lp: &Lp, v: Var, s: Status) -> Q {
    match s {
        Status::AtLower => lp.lower(v).cloned().unwrap_or_else(Q::zero),
        Status::AtUpper => lp.upper(v).cloned().unwrap_or_else(Q::zero),
        _ => Q::zero(),
    }
}

/// Build and factor the kernel of a basis with the right number of basic variables.
pub(crate) fn build(lp: &Lp, cs: &[Status], rs: &[Status], ctl: &Ctl) -> Result<Built, Error> {
    let index = |v: &[Status], basic: bool| -> Vec<u32> {
        v.iter().enumerate().filter(|(_, s)| (**s == Status::Basic) == basic).map(|(i, _)| i as u32).collect()
    };
    let (cols, rows) = (index(cs, true), index(rs, false));
    let k = cols.len();
    if rows.len() != k {
        return Err(Error::BadStatus("the number of basic variables is not the number of rows"));
    }
    let mut at = vec![u32::MAX; lp.n];
    for (t, &j) in cols.iter().enumerate() {
        at[j as usize] = t as u32;
    }
    // integer rows: times the common denominator, over the content
    let mut tick = Tick::new(ctl);
    let (mut ptr, mut idx, mut val) = (vec![0usize], Vec::<u32>::new(), Vec::<BigInt>::new());
    let mut scale = Vec::with_capacity(k);
    let mut used = 0u64;
    for &i in &rows {
        ctl.check()?;
        let ent = || lp.row(i as usize).filter(|(j, _)| at[*j] != u32::MAX);
        let len = ent().count() as u64;
        let cap = ctl.limits.max_bits / (len + 1);
        let l = common_den(ent().map(|e| e.1), cap, ctl)?.ok_or(Error::TooLarge("common denominator of a row"))?;
        used = used.saturating_add(l.bits());
        let mut g = BigInt::zero();
        for (j, q) in ent() {
            let v = scaled(q, &l, &mut tick)?;
            tick.pair(&g, &v)?;
            used = used.saturating_add(v.bits() + 64);
            if used > ctl.limits.max_bits {
                return Err(Error::TooLarge("scaled basis kernel"));
            }
            if !g.is_one() {
                g = g.gcd(&v);
            }
            idx.push(at[j]);
            val.push(v);
        }
        if g.is_zero() {
            g = BigInt::one();
        }
        if !g.is_one() {
            for v in &mut val[ptr[ptr.len() - 1]..] {
                tick.pair(v, &g)?;
                *v = &*v / &g;
            }
        }
        ptr.push(idx.len());
        scale.push(Q::new(l, g));
    }
    let mut cg = vec![BigInt::zero(); k];
    for (&j, v) in idx.iter().zip(&val) {
        let g = &mut cg[j as usize];
        tick.pair(g, v)?;
        if !g.is_one() {
            *g = g.gcd(v);
        }
    }
    for g in &mut cg {
        if g.is_zero() {
            *g = BigInt::one();
        }
    }
    for (&j, v) in idx.iter().zip(&mut val) {
        let g = &cg[j as usize];
        if !g.is_one() {
            tick.pair(v, g)?;
            *v = &*v / g;
        }
    }
    Ok(match factor(Csr::new(ptr, idx, val), ctl)? {
        Factored::Regular(m) => Built::Regular(Kernel { rows, cols, rs: scale, cg, m: *m }),
        Factored::Singular { null, rows: pr, cols: pc } => {
            let mut v = vec![Q::zero(); lp.n];
            let mut room = Room::new(ctl, "null vector");
            for ((n, g), &j) in null.into_iter().zip(&cg).zip(&cols) {
                tick.pair(&n, g)?;
                let q = Q::new(n, g.clone());
                room.add_q(&q)?;
                v[j as usize] = q;
            }
            let rest = |all: &[u32], piv: &[u32]| {
                let mut free = vec![true; k];
                for &t in piv {
                    free[t as usize] = false;
                }
                all.iter().zip(free).filter(|t| t.1).map(|t| *t.0 as usize).collect::<Vec<_>>()
            };
            Built::Singular { null: v, cols: rest(&cols, &pc), rows: rest(&rows, &pr) }
        }
    })
}

impl Kernel {
    /// The solution of K x = b (b by `rows`, x by `cols`).
    pub fn solve(&self, b: &[Q], ctl: &Ctl) -> Result<Vector, Error> {
        let mut tick = Tick::new(ctl);
        let mut room = Room::new(ctl, "scaled right-hand side");
        let b = b
            .iter()
            .zip(&self.rs)
            .map(|(q, r)| {
                tick.rats(q, r)?;
                let t = rational::mul(q, r);
                room.add_q(&t)?;
                Ok(t)
            })
            .collect::<Result<Vec<Q>, Error>>()?;
        let v = self.integers(&b, false, ctl)?;
        if self.cg.iter().all(|g| g.is_one()) {
            return Ok(v);
        }
        let s: Vec<Q> = self.cg.iter().map(|g| Q::new_raw(BigInt::one(), g.clone())).collect();
        rescale(v, &s, ctl)
    }

    /// The solution of K'y = c (c by `cols`, y by `rows`).
    pub fn solve_t(&self, c: &[Q], ctl: &Ctl) -> Result<Vector, Error> {
        let mut tick = Tick::new(ctl);
        let mut room = Room::new(ctl, "scaled right-hand side");
        let c = c
            .iter()
            .zip(&self.cg)
            .map(|(q, g)| {
                tick.add((words(q.numer()) + words(q.denom())).saturating_mul(words(g)))?;
                let t = if g.is_one() { q.clone() } else { q / Q::from_integer(g.clone()) };
                room.add_q(&t)?;
                Ok(t)
            })
            .collect::<Result<Vec<Q>, Error>>()?;
        rescale(self.integers(&c, true, ctl)?, &self.rs, ctl)
    }

    fn integers(&self, b: &[Q], transposed: bool, ctl: &Ctl) -> Result<Vector, Error> {
        let cap = ctl.limits.max_bits / (b.len() as u64 + 1);
        let l = common_den(b.iter(), cap, ctl)?.ok_or(Error::TooLarge("common denominator of a right-hand side"))?;
        let mut tick = Tick::new(ctl);
        let mut room = Room::new(ctl, "integer right-hand side");
        let b = b
            .iter()
            .map(|q| {
                let t = scaled(q, &l, &mut tick)?;
                room.add(&t)?;
                Ok(t)
            })
            .collect::<Result<Vec<BigInt>, Error>>()?;
        let (num, den) = self.m.solve(&b, transposed, ctl)?;
        Ok(Vector { num, den: den * l })
    }
}

/// The vector with the components v_i s_i.
fn rescale(mut v: Vector, s: &[Q], ctl: &Ctl) -> Result<Vector, Error> {
    let cap = ctl.limits.max_bits / (v.len() as u64 + 1);
    let l = common_den(s.iter(), cap, ctl)?.ok_or(Error::TooLarge("common denominator of a solution"))?;
    let mut tick = Tick::new(ctl);
    let mut room = Room::new(ctl, "solution");
    for (n, q) in v.num.iter_mut().zip(s) {
        let t = scaled(q, &l, &mut tick)?;
        tick.pair(n, &t)?;
        *n *= t;
        room.add(n)?;
    }
    v.den *= l;
    Ok(v)
}

/// x of the basic solution: the resting values, and the kernel's solution on the basic columns.
pub(crate) fn primal_point(lp: &Lp, cs: &[Status], rs: &[Status], ker: &Kernel, ctl: &Ctl) -> Result<Vector, Error> {
    let x: Vec<Q> = cs.iter().enumerate().map(|(j, &s)| resting(lp, Var::Col(j), s)).collect();
    let b = {
        let vals = Values::new(&x, ctl)?;
        let mut room = Room::new(ctl, "right-hand side");
        ker.rows
            .iter()
            .map(|&i| {
                let i = i as usize;
                let t = rational::add(&resting(lp, Var::Row(i), rs[i]), &-lp.activity(i, &vals, ctl)?.to_q());
                room.add_q(&t)?;
                Ok(t)
            })
            .collect::<Result<Vec<Q>, Error>>()?
    };
    let s = ker.solve(&b, ctl)?;
    // everything over the common denominator of the resting values and the solution
    let too = Error::TooLarge("common denominator of the basic solution");
    let cap = ctl.limits.max_bits / (lp.n as u64 + 1);
    let l = common_den(x.iter(), cap, ctl)?.ok_or(too.clone())?;
    let f = &l / l.gcd(&s.den);
    let den = &s.den * &f;
    if den.bits() > cap {
        return Err(too);
    }
    let mut tick = Tick::new(ctl);
    let mut room = Room::new(ctl, "basic solution");
    let mut num = Vec::with_capacity(lp.n);
    for q in &x {
        let v = scaled(q, &den, &mut tick)?;
        room.add(&v)?;
        num.push(v);
    }
    for (&j, v) in ker.cols.iter().zip(s.num) {
        tick.pair(&v, &f)?;
        let v = if f.is_one() { v } else { v * &f };
        room.add(&v)?;
        num[j as usize] = v;
    }
    Ok(Vector { num, den })
}

/// What a basis determines.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BasicSolution {
    Regular { x: Vector, y: Vector },
    Singular { null: Vec<Q> },
}

/// The basic solution (x, y) of a basis, or the vector that proves it singular; no verdict on it.
pub fn basic_solution(lp: &Lp, cols: &[Status], rows: &[Status], ctl: &Ctl) -> Result<BasicSolution, Error> {
    guarded(|| {
        validate(lp, cols, rows)?;
        solution(lp, cols, rows, ctl)
    })
}

fn solution(lp: &Lp, cs: &[Status], rs: &[Status], ctl: &Ctl) -> Result<BasicSolution, Error> {
    let ker = match build(lp, cs, rs, ctl)? {
        Built::Regular(k) => k,
        Built::Singular { null, .. } => return Ok(BasicSolution::Singular { null }),
    };
    let x = primal_point(lp, cs, rs, &ker, ctl)?;
    let c: Vec<Q> = ker.cols.iter().map(|&j| lp.c[j as usize].clone()).collect();
    let s = ker.solve_t(&c, ctl)?;
    let mut y = Vector { num: vec![BigInt::zero(); lp.m], den: s.den };
    for (&i, v) in ker.rows.iter().zip(s.num) {
        y.num[i as usize] = v;
    }
    Ok(BasicSolution::Regular { x, y })
}

/// Decide whether a basis is optimal. `cols` and `rows` are the statuses, with exactly m basic ones in total.
pub fn check_basis(lp: &Lp, cols: &[Status], rows: &[Status], ctl: &Ctl) -> Result<BasisVerdict, Error> {
    guarded(|| {
        validate(lp, cols, rows)?;
        let (x, y) = match solution(lp, cols, rows, ctl)? {
            BasicSolution::Regular { x, y } => (x, y),
            BasicSolution::Singular { null } => {
                let null = canonical_vec(&null, lp.n, "null", ctl)?;
                let vals = Values::new(&null, ctl)?;
                for (i, s) in rows.iter().enumerate() {
                    if *s != Status::Basic && !lp.activity(i, &vals, ctl)?.n.is_zero() {
                        return Err(Error::Internal("null vector"));
                    }
                }
                return Ok(BasisVerdict::Singular { null });
            }
        };
        // from here on only x and y count, and what is said about them is checked by substitution
        let vx = Values::Common(Cow::Borrowed(&x));
        let mut primal = column_violation(lp, &x, ctl)?;
        let mut dual = column_dual_violation(lp, &x, &y, ctl)?;
        // one pass over the rows, one activity at a time
        for (i, s) in rows.iter().enumerate() {
            let var = Var::Row(i);
            let r = lp.activity(i, &vx, ctl)?;
            if *s != Status::Basic && r.cmp_q(&resting(lp, var, *s)).is_ne() {
                return Err(Error::Internal("basic solution"));
            }
            if primal.is_none() {
                primal = outside(&r, lp.lower(var), lp.upper(var)).map(|(side, amount)| PrimalViolation { var, side, amount });
            }
            let t = &y.num[i];
            if dual.is_none() && !t.is_zero() && !needed(lp, var, t.is_positive()).is_some_and(|b| r.cmp_q(b).is_eq()) {
                dual = Some(DualViolation { var, multiplier: y.get(i).unwrap_or_else(Q::zero) });
            }
        }
        Ok(match (primal, dual) {
            (Some(primal), dual) => BasisVerdict::NotPrimalFeasible { primal, dual },
            (None, Some(d)) => BasisVerdict::NotDualFeasible(d),
            (None, None) => {
                let objective = objective(lp, &vx, ctl)?;
                BasisVerdict::ProvedOptimal { objective, x, y }
            }
        })
    })
}

/// The bound at which a multiplier of this sign is allowed.
fn needed(lp: &Lp, v: Var, positive: bool) -> Option<&Q> {
    if positive {
        lp.lower(v)
    } else {
        lp.upper(v)
    }
}

/// The first column whose multiplier is positive away from its lower bound, or negative away from its upper bound.
fn column_dual_violation(lp: &Lp, x: &Vector, y: &Vector, ctl: &Ctl) -> Result<Option<DualViolation>, Error> {
    let vy = Values::Common(Cow::Borrowed(y));
    for j in 0..lp.n {
        ctl.check()?;
        let var = Var::Col(j);
        let z = multiplier(lp, j, &vy, true, ctl)?;
        if !z.n.is_zero() && !needed(lp, var, z.n.is_positive()).is_some_and(|b| x.cmp_at(j, b).is_eq()) {
            return Ok(Some(DualViolation { var, multiplier: z.to_q() }));
        }
    }
    Ok(None)
}
