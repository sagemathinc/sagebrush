//! The first slope, tests for a singular M, and the first step (SPEC.md, "The start").

use crate::index::{singular, Verdict};
use crate::lu::Lu;
use crate::step::{Halt, Stepper};

pub(crate) enum Start {
    /// size of the first step
    Step(f64),
    NonFinite,
    JacobianNotFinite,
    Inconsistent,
    HigherIndex,
}

/// Prepares k_1 and J at the start and proposes the first step's size. `end` != t.
pub(crate) fn start<E>(s: &mut Stepper<E>, end: f64) -> Result<Start, Halt<E>> {
    let (n, t, span) = (s.n, s.t, end - s.t);
    let y = s.y.clone();
    let mut f0 = vec![0.0; n];
    if !s.f(t, &y, &mut f0)? {
        return Ok(Start::NonFinite);
    }
    let massive = s.mass_matrix().is_some();
    let mut mass = None;
    if let (Some(m), cancel) = s.mass_and_cancel() {
        let mut lu = Lu::new(n);
        lu.matrix().copy_from_slice(m);
        // (the factors of a singular M are given back here: `judge` needs the room)
        if lu.factor(singular(n), cancel).ok_or(Halt::Cancelled)? {
            mass = Some(lu);
        }
    }
    let mut k = f0.clone();
    if let Some(lu) = &mass {
        lu.solve(&mut k);
    }
    let regular = mass.is_some() || !massive;
    if regular && k.iter().any(|x| !x.is_finite()) {
        return Ok(Start::NonFinite);
    }
    if !regular {
        k.fill(0.0);
    }
    s.set_first(&f0, &k);
    if !s.jacobian()? {
        return Ok(Start::JacobianNotFinite);
    }
    let mut curve = 0.0;
    if regular {
        // y'' = M^-1 (J y' + f_t), times the square of the span, in an order that doesn't overflow
        let mut dt = span.signum() * (1e-7 * span.abs()).max(64.0 * f64::EPSILON * t.abs()).min(span.abs());
        let later = t + dt;
        dt = later - t;
        let mut ft = vec![0.0; n];
        if dt == 0.0 || !s.f(later, &y, &mut ft)? {
            ft.copy_from_slice(&f0);
            dt = 1.0;
        }
        let mut second: Vec<f64> = ft.iter().zip(&f0).map(|(a, b)| (a - b) / (dt / span)).collect();
        for (x, row) in second.iter_mut().zip(s.jac.chunks_exact(n)) {
            *x = (*x + row.iter().zip(&k).map(|(a, b)| a * (b * span)).sum::<f64>()) * span;
        }
        if let Some(lu) = &mass {
            lu.solve(&mut second);
        }
        curve = s.measure(&second);
    } else {
        s.slope_unknown = true;
        match s.judge(&f0)? {
            Verdict::Higher => return Ok(Start::HigherIndex),
            Verdict::One(change) => {
                let size = s.measure(&change);
                if size.is_nan() || size > 1.0 {
                    return Ok(Start::Inconsistent);
                }
            }
        }
        // a slope good enough for the first guesses: implicit Euler, linearised, over a tiny step
        let e = 1e-12 * span;
        if !s.factor(e)? {
            return Ok(Start::HigherIndex);
        }
        k.iter_mut().zip(&f0).for_each(|(k, f)| *k = e * f);
        s.back(&mut k);
        k.iter_mut().for_each(|k| *k /= e);
        if k.iter().any(|x| !x.is_finite()) {
            return Ok(Start::NonFinite);
        }
        s.set_first(&f0, &k);
    }
    // the second-order term within half a tolerance; no unknown moves by more than a tenth
    let mut h = 1e-3 * span.abs();
    if curve > 0.0 && curve.is_finite() {
        h = h.min(span.abs() * (1.0 / curve).sqrt());
    }
    for ((k, y), w) in s.first_slope().iter().zip(&y).zip(s.weights()) {
        if *k != 0.0 {
            h = h.min(0.1 * (y.abs() + 1e3 * w) / k.abs());
        }
    }
    Ok(Start::Step(h))
}
