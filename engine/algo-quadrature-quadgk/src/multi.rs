//! integral2 and integral3: nested integrals, SPEC.md "Iterated method"
use crate::adapt::{run, Settings};
use crate::path::real_path;
use crate::tiled::{tiled, Options2, Region};
use crate::value::Value;
use crate::{raise, Error, Status, Stop};

/// An integrand of several variables: `f(&[x, y, ..], values)`, slices of the same length
pub type Nodes<'a, V> = &'a mut dyn FnMut(&[&[f64]], &mut [V]) -> Result<(), Stop>;

/// A limit of an inner integral: a number, or a function of the outer variables (x; or x, y)
pub enum Limit<'a> {
    Const(f64),
    Fn(&'a mut dyn FnMut(&[&[f64]], &mut [f64]) -> Result<(), Stop>),
}
impl Limit<'_> {
    pub(crate) fn fill(&mut self, args: &[&[f64]], out: &mut [f64]) -> Result<(), Error> {
        match self {
            Limit::Const(c) => out.fill(*c),
            Limit::Fn(f) => f(args, out)?,
        }
        if out.iter().any(|v| v.is_nan()) {
            return Err(Error::Domain);
        }
        Ok(())
    }
    /// a number that is not finite
    fn unbounded(&self) -> bool {
        matches!(self, Limit::Const(c) if !c.is_finite())
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Method {
    /// tiled if all limits that are numbers are finite
    Auto,
    Tiled,
    Iterated,
}

/// A double or triple integral
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Nested<V> {
    pub q: V,
    /// estimated bound of the error
    pub err: f64,
    pub status: Status,
    /// calls of the integrand
    pub calls: u64,
    /// points
    pub evals: u64,
    /// inner integrals that did not converge
    pub inner_failures: u64,
}

struct Level<'c> {
    /// levels in all
    of: usize,
    /// the two innermost by the tiled method
    tiles: bool,
    opts: Options2,
    cancel: &'c dyn Fn() -> bool,
}
const INTERVALS: usize = 650;

/// The integral over [lo, hi] of the integrals inside; `before` has the values of the outer variables
fn nested<'b, V: Value<f64>>(f: Nodes<'_, V>, lims: &mut [(Limit<'b>, Limit<'b>)], before: &mut Vec<f64>, ends: (f64, f64), tols: (f64, f64), l: &Level<'_>) -> Result<Nested<V>, Error> {
    let left = lims.len() + 1;
    if l.tiles && left == 2 {
        let opts = Options2 { abs_tol: tols.0, rel_tol: tols.1, ..l.opts.clone() };
        let (low, high) = &mut lims[0];
        return tiled(f, &mut Region { a: ends.0, b: ends.1, low, high, before }, &opts, l.cancel);
    }
    let path = real_path(ends.0, ends.1, &[], l.cancel)?;
    let (mut calls, mut evals, mut inner_failures) = (0, 0, 0);
    if left == 1 {
        let set = Settings { abs_tol: tols.0, rel_tol: raise(tols.1, l.opts.single), max_intervals: INTERVALS, dim: 1, tested: 1 };
        let mut args: Vec<Vec<f64>> = vec![Vec::new(); before.len()];
        let r = run(
            &mut |x: &[f64], _: &[f64], y: &mut [V]| {
                for (a, b) in args.iter_mut().zip(before.iter()) {
                    a.resize(x.len(), *b);
                }
                let mut slices: Vec<&[f64]> = args.iter().map(|a| a.as_slice()).collect();
                slices.push(x);
                Ok(f(&slices, y)?)
            },
            &path,
            &set,
            l.cancel,
        );
        let r = r.map_err(|e| match (e, before.last()) {
            (Error::NonFinite { at }, Some(x)) => Error::NonFinite { at: [*x, at[0]] },
            _ => e,
        })?;
        return Ok(Nested { q: r.q[0], err: r.err, status: r.status, calls: r.calls, evals: r.evals, inner_failures: 0 });
    }
    // this level's part of the tolerances; a tiled pair counts as one level
    let parts = if l.tiles { left - 1 } else { left } as f64;
    let own = (tols.0 / parts, tols.1 / parts);
    let rest = (own.0 * (parts - 1.0), own.1 * (parts - 1.0));
    let set = Settings { abs_tol: own.0, rel_tol: raise(own.1, l.opts.single), max_intervals: INTERVALS, dim: 2, tested: 1 };
    let mut first = before.is_empty();
    let (head, tail) = lims.split_at_mut(1);
    let (low, high) = &mut head[0];
    let mut inside = |x: &[f64], share: &[f64], y: &mut [V]| {
        let (mut lo, mut hi) = (vec![0.0; x.len()], vec![0.0; x.len()]);
        {
            let args: Vec<Vec<f64>> = before.iter().map(|b| vec![*b; x.len()]).collect();
            let mut slices: Vec<&[f64]> = args.iter().map(|a| a.as_slice()).collect();
            slices.push(x);
            low.fill(&slices, &mut lo)?;
            high.fill(&slices, &mut hi)?;
        }
        let mut hopeless = std::mem::take(&mut first);
        for i in 0..x.len() {
            // (an infinite tolerance stays one, also where the share is 0)
            let abs_tol = if rest.0.is_finite() { rest.0 * share[i] } else { rest.0 };
            before.push(x[i]);
            let r = nested(f, tail, before, (lo[i], hi[i]), (abs_tol, rest.1), l);
            before.pop();
            let r = r?;
            calls += r.calls;
            evals += r.evals;
            inner_failures += r.inner_failures + u64::from(r.status != Status::Converged);
            hopeless &= r.status != Status::Converged && r.err > 0.5 * r.q.abs();
            y[2 * i] = r.q;
            y[2 * i + 1] = V::from_re(r.err);
        }
        if hopeless {
            return Err(Error::Hopeless);
        }
        Ok(())
    };
    let r = run(&mut inside, &path, &set, l.cancel)?;
    // (with a > b the sum has the sign of the reversed interval)
    let err = r.err + r.q[1].re().abs();
    let full = tols.0.max(raise(tols.1, l.opts.single) * r.q[0].abs());
    let status = if r.status == Status::Converged && !(err <= full) { Status::Inner } else { r.status };
    Ok(Nested { q: r.q[0], err, status, calls, evals, inner_failures })
}

fn outermost<'b, V: Value<f64>>(f: Nodes<'_, V>, a: f64, b: f64, lims: &mut [(Limit<'b>, Limit<'b>)], method: Method, opts: &Options2, cancel: &dyn Fn() -> bool) -> Result<Nested<V>, Error> {
    opts.check()?;
    if a.is_nan() || b.is_nan() || opts.sector {
        return Err(Error::Domain);
    }
    let unbounded = !a.is_finite() || !b.is_finite() || lims.iter().any(|(l, h)| l.unbounded() || h.unbounded());
    let tiles = match method {
        Method::Auto => !unbounded,
        Method::Tiled if unbounded => return Err(Error::Domain),
        Method::Tiled => true,
        Method::Iterated => false,
    };
    let l = Level { of: lims.len() + 1, tiles, opts: opts.clone(), cancel };
    nested(f, lims, &mut Vec::with_capacity(l.of), (a, b), (opts.abs_tol, opts.rel_tol), &l)
}

/// The integral of f(x, y) over a <= x <= b, y.0(x) <= y <= y.1(x): MATLAB's integral2
pub fn integral2<'b, V: Value<f64>>(
    f: Nodes<'_, V>,
    a: f64,
    b: f64,
    y: (Limit<'b>, Limit<'b>),
    method: Method,
    opts: &Options2,
    cancel: &dyn Fn() -> bool,
) -> Result<Nested<V>, Error> {
    outermost(f, a, b, &mut [y], method, opts, cancel)
}

/// The integral of f(x, y, z) over a <= x <= b, y.0(x) <= y <= y.1(x), z.0(x, y) <= z <= z.1(x, y): MATLAB's integral3
#[allow(clippy::too_many_arguments)]
pub fn integral3<'b, V: Value<f64>>(
    f: Nodes<'_, V>,
    a: f64,
    b: f64,
    y: (Limit<'b>, Limit<'b>),
    z: (Limit<'b>, Limit<'b>),
    method: Method,
    opts: &Options2,
    cancel: &dyn Fn() -> bool,
) -> Result<Nested<V>, Error> {
    outermost(f, a, b, &mut [y, z], method, opts, cancel)
}
