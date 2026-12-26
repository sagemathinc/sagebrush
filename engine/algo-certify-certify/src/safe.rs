//! Certificate (e): a rigorous float lower bound from any approximate dual vector (Neumaier and Shcherbina, section 3).

use crate::certs::reduced_cost;
use crate::lp::{Lp, Side, Var};
use crate::num::{guarded, q_from_f64, q_to_interval, words, Ctl, Error, Tick, Values, Q};
use num_traits::{Signed, Zero};

/// An interval lo <= t <= hi.
type Iv = (f64, f64);

fn down(x: f64) -> f64 {
    if x.is_nan() {
        f64::NEG_INFINITY
    } else {
        x.next_down()
    }
}

fn up(x: f64) -> f64 {
    if x.is_nan() {
        f64::INFINITY
    } else {
        x.next_up()
    }
}

fn add(a: Iv, b: Iv) -> Iv {
    // (a sum with an exact zero is exact)
    if a == (0.0, 0.0) {
        b
    } else if b == (0.0, 0.0) {
        a
    } else {
        (down(a.0 + b.0), up(a.1 + b.1))
    }
}

fn mul(a: Iv, b: Iv) -> Iv {
    let mut r = (f64::INFINITY, f64::NEG_INFINITY);
    for s in [a.0, a.1] {
        for t in [b.0, b.1] {
            // an infinite end stands for large real numbers, and 0 times any of them is 0
            let (l, h) = if s == 0.0 || t == 0.0 { (0.0, 0.0) } else { (down(s * t), up(s * t)) };
            r = (r.0.min(l), r.1.max(h));
        }
    }
    r
}

/// Float enclosures of an LP's data, for many calls of [`safe_bound`] with that LP or a clone of it.
#[derive(Clone, Debug)]
pub struct FloatLp {
    /// The `id` of the LP.
    of: u64,
    val: Vec<Iv>,
    c: Vec<Iv>,
    rl: Vec<Option<Iv>>,
    ru: Vec<Option<Iv>>,
    xl: Vec<Option<Iv>>,
    xu: Vec<Option<Iv>>,
}

impl FloatLp {
    pub fn new(lp: &Lp, ctl: &Ctl) -> Result<FloatLp, Error> {
        guarded(|| {
            let mut tick = Tick::new(ctl);
            let mut all = |v: &[Q]| -> Result<Vec<Iv>, Error> {
                v.iter()
                    .map(|q| {
                        tick.add(3 + words(q.numer()) + words(q.denom()))?;
                        Ok(q_to_interval(q))
                    })
                    .collect()
            };
            let (val, c) = (all(&lp.val)?, all(&lp.c)?);
            let mut side = |v: &[Option<Q>]| -> Result<Vec<Option<Iv>>, Error> {
                v.iter()
                    .map(|b| {
                        let Some(q) = b else { return Ok(None) };
                        tick.add(3 + words(q.numer()) + words(q.denom()))?;
                        Ok(Some(q_to_interval(q)))
                    })
                    .collect()
            };
            Ok(FloatLp { of: lp.id, val, c, rl: side(&lp.rl)?, ru: side(&lp.ru)?, xl: side(&lp.xl)?, xu: side(&lp.xu)? })
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SafeBound {
    /// lower <= c'x for every feasible x; may be -infinity: when a bound is missing (below), or when the float sum overflows.
    pub lower: f64,
    /// The first column whose multiplier needs an infinite bound: then `lower` is -infinity.
    pub missing: Option<(usize, Side)>,
    /// Components of y that were set to 0, as their sign needs an infinite row bound.
    pub projected: usize,
    /// Columns whose multiplier was computed exactly, as its sign was open and an infinite bound at stake.
    pub exact_columns: usize,
}

/// A rigorous lower bound of the optimum from any finite y. `fl` must have been made from `lp` or a clone of it; else the
/// answer is an error.
pub fn safe_bound(lp: &Lp, fl: &FloatLp, y: &[f64], ctl: &Ctl) -> Result<SafeBound, Error> {
    guarded(|| {
        if y.len() != lp.m {
            return Err(Error::Shape("y"));
        }
        if fl.of != lp.id {
            return Err(Error::Shape("float data of another LP"));
        }
        let mut y = y.to_vec();
        let mut out = SafeBound { lower: 0.0, missing: None, projected: 0, exact_columns: 0 };
        let mut total: Iv = (0.0, 0.0);
        let mut tick = Tick::new(ctl);
        for (i, v) in y.iter_mut().enumerate() {
            tick.add(1)?;
            if !v.is_finite() {
                return Err(Error::NotANumber("y"));
            }
            if *v == 0.0 {
                continue;
            }
            match if *v > 0.0 { fl.rl[i] } else { fl.ru[i] } {
                Some(b) => total = add(total, mul((*v, *v), b)),
                None => {
                    *v = 0.0;
                    out.projected += 1;
                }
            }
        }
        let mut exact: Option<Vec<Q>> = None;
        for j in 0..lp.n {
            let r = lp.colptr[j]..lp.colptr[j + 1];
            tick.add(r.len() + 1)?;
            let mut z = fl.c[j];
            for (&i, &a) in lp.rowidx[r.clone()].iter().zip(&fl.val[r]) {
                let v = -y[i as usize];
                if v != 0.0 {
                    z = add(z, mul(a, (v, v)));
                }
            }
            if (z.1 > 0.0 && fl.xl[j].is_none()) || (z.0 < 0.0 && fl.xu[j].is_none()) {
                // an infinite bound may be needed: take the exact multiplier
                ctl.check()?;
                out.exact_columns += 1;
                let ye = exact.get_or_insert_with(|| y.iter().map(|&v| q_from_f64(v).unwrap_or_else(Q::zero)).collect());
                let q = column_exact(lp, j, ye, ctl)?;
                if q.is_zero() {
                    continue;
                }
                let side = if q.is_positive() { Side::Lower } else { Side::Upper };
                if (if q.is_positive() { &fl.xl[j] } else { &fl.xu[j] }).is_none() {
                    out.lower = f64::NEG_INFINITY;
                    out.missing = Some((j, side));
                    return Ok(out);
                }
                z = q_to_interval(&q);
            }
            // the least value of phi(z) over the interval
            let mut t: Iv = if z.0 <= 0.0 && z.1 >= 0.0 { (0.0, 0.0) } else { (f64::INFINITY, f64::INFINITY) };
            if z.1 > 0.0 {
                if let Some(b) = fl.xl[j] {
                    t.0 = t.0.min(mul((z.0.max(0.0), z.1), b).0);
                }
            }
            if z.0 < 0.0 {
                if let Some(b) = fl.xu[j] {
                    t.0 = t.0.min(mul((z.0, z.1.min(0.0)), b).0);
                }
            }
            total = add(total, (t.0, t.0));
        }
        out.lower = total.0;
        Ok(out)
    })
}

/// c_j - (A'y)_j, exactly, touching only the rows of column j.
fn column_exact(lp: &Lp, j: usize, y: &[Q], ctl: &Ctl) -> Result<Q, Error> {
    debug_assert!(matches!(lp.var(j), Var::Col(_)));
    reduced_cost(lp, j, &Values::Each(y), true, ctl)
}
