//! Consistent initial values for F(t, y, y') = 0, n equations: see SPEC.md.
//!
//! [`consistent`] serves MATLAB's `decic` and the start of `ode15i`;
//! [`semi_explicit`] serves problems y_d' = f, 0 = g (a singular diagonal
//! mass matrix), where the differential components are kept.

mod core;
mod index;
mod qr;

use crate::core::{Jac, Out, Problem, Res};

/// Absolute tolerance on y (and on y'), one for all or one for each component.
#[derive(Clone, Debug, PartialEq)]
pub enum Atol {
    Scalar(f64),
    Vector(Vec<f64>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    /// relative tolerance, >= 0
    pub rtol: f64,
    /// absolute tolerance, >= 0
    pub atol: Atol,
    /// at most this many Gauss-Newton steps
    pub max_iter: usize,
    /// up to this many further steps once the test is passed, while the
    /// residual is above rounding level
    pub polish: usize,
    /// typical sizes of the components of y, and of y' (default 1): a step
    /// is measured relative to max(|value|, size), and differences use it;
    /// without them differences also try the scale of the tolerances
    pub size_y: Option<Vec<f64>>,
    pub size_yp: Option<Vec<f64>>,
    /// also find out whether the index is at most 1 at the solution (O(n^3))
    pub index_test: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options { rtol: 1e-3, atol: Atol::Scalar(1e-6), max_iter: 50, polish: 3, size_y: None, size_yp: None, index_test: true }
    }
}

/// Which partial Jacobians a Jacobian function has filled in; the others
/// are found by differences.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Filled {
    Both,
    Fy,
    Fyp,
}

/// The index of the linearised system at the solution, by numerical ranks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LocalIndex {
    Zero,
    One,
    /// 2 or more, or a singular pencil: hidden constraints may exist that
    /// this solution violates
    Higher,
    NotTested,
}

/// Why no consistent point was found.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    /// `max_iter` steps were taken
    Iterations,
    /// the free columns of the Jacobian have rank below the number of
    /// equations and the residual can't be reduced
    Singular,
    /// no step along the Gauss-Newton direction reduces the residual
    Stagnation,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadInput {
    /// n = 0, or 2 n^2 numbers are more than one array can hold
    Size,
    /// an argument or option whose length is not n
    Length,
    /// more kept components than equations; the number kept
    TooManyKept(usize),
    /// a guess, t0, tolerance or size that is not finite, or negative, or a zero size
    Value,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Consistent {
    pub y: Vec<f64>,
    pub yp: Vec<f64>,
    /// F(t0, y, yp)
    pub residual: Vec<f64>,
    /// the s_i of the test |residual_i| <= s_i
    pub scale: Vec<f64>,
    /// max |residual_i| / s_i, with 0/0 = 0; at most 1 on success
    pub ratio: f64,
    /// 2-norm of the residual (MATLAB's `resnrm`)
    pub resnorm: f64,
    /// 2-norm of the change of (y, yp), each component divided by
    /// max(|guess|, size)
    pub change: f64,
    pub iterations: usize,
    pub f_evals: usize,
    pub jac_evals: usize,
    /// numerical rank of the Jacobian in the free components; below the
    /// number of equations solved (`equations`) it is a warning
    pub rank: usize,
    pub equations: usize,
    /// free components on which F does not depend here: the guess is returned
    pub undetermined_y: Vec<bool>,
    pub undetermined_yp: Vec<bool>,
    pub index: LocalIndex,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error<E> {
    /// the user's function returned this
    User(E),
    Input(BadInput),
    /// `cancel` gave true
    Cancelled,
    /// F is not finite at the guess
    NonFinite,
    /// a Jacobian is not finite, or no difference step stays in the domain of F
    NonFiniteJacobian,
    /// the last point reached is included; it fails the test
    NotConverged(Reason, Box<Consistent>),
}

impl<E> From<qr::Stopped> for Error<E> {
    fn from(_: qr::Stopped) -> Self {
        Error::Cancelled
    }
}

/// The user's Jacobian: `jac(t, y, yp, fy, fyp)`, row-major n by n (zero on entry).
pub type JacFn<'a, E> = dyn FnMut(f64, &[f64], &[f64], &mut [f64], &mut [f64]) -> Result<Filled, E> + 'a;
/// The Jacobian of the right-hand side in [`semi_explicit`]: `jac(t, y, fy)`.
pub type RhsJacFn<'a, E> = dyn FnMut(f64, &[f64], &mut [f64]) -> Result<(), E> + 'a;

fn sizes(v: &Option<Vec<f64>>, n: usize) -> Result<Vec<f64>, BadInput> {
    match v {
        None => Ok(vec![1.0; n]),
        Some(v) if v.len() != n => Err(BadInput::Length),
        Some(v) if v.iter().all(|x| x.is_finite() && *x > 0.0) => Ok(v.clone()),
        _ => Err(BadInput::Value),
    }
}

fn inputs(t0: f64, n: usize, guesses: &[&[f64]], o: &Options) -> Result<(Vec<f64>, Vec<f64>, Vec<f64>), BadInput> {
    if n == 0 || n.checked_mul(2 * size_of::<f64>()).and_then(|k| k.checked_mul(n)).is_none_or(|k| k > isize::MAX as usize) {
        return Err(BadInput::Size);
    }
    if guesses.iter().any(|g| g.len() != n) {
        return Err(BadInput::Length);
    }
    let ok = |x: f64| x.is_finite() && x >= 0.0;
    let atol = match &o.atol {
        Atol::Scalar(a) => vec![*a; n],
        Atol::Vector(a) if a.len() != n => return Err(BadInput::Length),
        Atol::Vector(a) => a.clone(),
    };
    if !t0.is_finite() || !ok(o.rtol) || !atol.iter().all(|&a| ok(a)) || guesses.iter().any(|g| g.iter().any(|x| !x.is_finite())) {
        return Err(BadInput::Value);
    }
    Ok((atol, sizes(&o.size_y, n)?, sizes(&o.size_yp, n)?))
}

fn change(z: &[f64], z0: &[f64], size: &[f64]) -> f64 {
    qr::norm2(&z.iter().zip(z0).zip(size).map(|((a, b), s)| (a - b) / b.abs().max(*s)).collect::<Vec<_>>())
}

/// Finds (y, yp) with F(t0, y, yp) = 0 near the guesses, `f(t, y, yp, out)`.
/// Components with `keep_y[i]` or `keep_yp[i]` are returned bit for bit; an
/// empty mask keeps nothing. At most n components can be kept in all.
/// It polls `sagebrush_interrupt::check`; a WebAssembly module has no unwinding, so there
/// [`consistent_until`] is the one to call.
#[allow(clippy::too_many_arguments)]
pub fn consistent<E>(
    f: impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E>,
    jac: Option<&mut JacFn<'_, E>>,
    t0: f64,
    y0: &[f64],
    keep_y: &[bool],
    yp0: &[f64],
    keep_yp: &[bool],
    opt: &Options,
) -> Result<Consistent, Error<E>> {
    consistent_until(f, jac, t0, y0, keep_y, yp0, keep_yp, opt, &mut unwinding)
}

/// For native callers: a stop unwinds from here.
fn unwinding() -> bool {
    sagebrush_interrupt::check();
    false
}

/// [`consistent`], ended with [`Error::Cancelled`] once `cancel` gives true.
#[allow(clippy::too_many_arguments)]
pub fn consistent_until<E>(
    mut f: impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E>,
    jac: Option<&mut JacFn<'_, E>>,
    t0: f64,
    y0: &[f64],
    keep_y: &[bool],
    yp0: &[f64],
    keep_yp: &[bool],
    opt: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Consistent, Error<E>> {
    let n = y0.len();
    let (mut atol, mut size, size_p) = inputs(t0, n, &[y0, yp0], opt).map_err(Error::Input)?;
    let mut keep = vec![false; 2 * n];
    for (m, at) in [(keep_y, 0), (keep_yp, n)] {
        if m.len() == n {
            keep[at..at + n].copy_from_slice(m);
        } else if !m.is_empty() {
            return Err(Error::Input(BadInput::Length));
        }
    }
    let kept = keep.iter().filter(|&&k| k).count();
    if kept > n {
        return Err(Error::Input(BadInput::TooManyKept(kept)));
    }
    atol.extend_from_within(..);
    size.extend(size_p);
    let mut z0 = y0.to_vec();
    z0.extend_from_slice(yp0);
    let mut res = |z: &[f64], out: &mut [f64]| f(t0, &z[..n], &z[n..], out);
    let user: Option<Box<Jac<E>>> = match jac {
        None => None,
        Some(j) => {
            let (mut a, mut b) = (vec![0.0; n * n], vec![0.0; n * n]);
            Some(Box::new(move |z: &[f64], out: &mut [f64]| {
                a.fill(0.0);
                b.fill(0.0);
                let which = j(t0, &z[..n], &z[n..], &mut a, &mut b)?;
                for i in 0..n {
                    out[i * 2 * n..i * 2 * n + n].copy_from_slice(&a[i * n..(i + 1) * n]);
                    out[i * 2 * n + n..(i + 1) * 2 * n].copy_from_slice(&b[i * n..(i + 1) * n]);
                }
                Ok(match which {
                    Filled::Both => vec![(0, 2 * n)],
                    Filled::Fy => vec![(0, n)],
                    Filled::Fyp => vec![(n, 2 * n)],
                })
            }))
        }
    };
    let given: Vec<bool> = (0..2 * n).map(|j| if j < n { opt.size_y.is_some() } else { opt.size_yp.is_some() }).collect();
    let p = Problem { rows: n, keep: &keep, atol: &atol, size: &size, given: &given, opt };
    let mut o = crate::core::solve(&p, &mut res as &mut Res<E>, user, z0.clone(), cancel)?;
    let und: Vec<bool> = (0..2 * n).map(|j| !keep[j] && (0..n).all(|i| o.at.jac[i * 2 * n + j] == 0.0)).collect();
    let index = if opt.index_test { {
        let half = |at: usize| (0..n * n).map(|k| o.at.jac[k / n * 2 * n + at + k % n]).collect::<Vec<_>>();
        let (fy, mut fp) = (half(0), half(n));
        // (not used again, and the index test needs the room)
        o.at.jac = vec![];
        if !o.last_known {
            let (y, yp) = o.at.z.split_at(n);
            let (mut z, mut calls) = (o.at.z.clone(), 0);
            let mut h = index::first_steps(yp, |j| size[n + j]);
            index::feel(&fy, &mut fp, y, yp, &o.at.r, &mut h, &mut |p: &[f64], out: &mut [f64]| {
                z[n..].copy_from_slice(p);
                out.fill(f64::NAN);
                calls += 1;
                res(&z, out).map(|()| out.iter().all(|x| x.is_finite())).map_err(Error::User)
            }, cancel)?;
            o.f_evals += calls;
        }
        index::local_index(&fy, &fp, n, if o.differences { 1e-7 } else { 1e-10 }, if o.differences { index::ETA_DIFF } else { f64::EPSILON }, cancel)?
    } } else { LocalIndex::NotTested };
    let c = change(&o.at.z, &z0, &size);
    let (y, yp) = (o.at.z[..n].to_vec(), o.at.z[n..].to_vec());
    finish(o, y, yp, c, und[..n].to_vec(), und[n..].to_vec(), index, n)
}

#[allow(clippy::too_many_arguments)]
fn finish<E>(o: Out, y: Vec<f64>, yp: Vec<f64>, change: f64, uy: Vec<bool>, uyp: Vec<bool>, index: LocalIndex, equations: usize) -> Result<Consistent, Error<E>> {
    let c = Consistent {
        y,
        yp,
        resnorm: qr::norm2(&o.at.r),
        residual: o.at.r,
        scale: o.at.scale,
        ratio: o.at.ratio,
        change,
        iterations: o.iterations,
        f_evals: o.f_evals,
        jac_evals: o.jac_evals,
        rank: o.rank,
        equations,
        undetermined_y: uy,
        undetermined_yp: uyp,
        index,
    };
    match o.failed {
        None => Ok(c),
        Some(why) => Err(Error::NotConverged(why, Box::new(c))),
    }
}

/// y_i' = rhs_i(t, y) where `algebraic[i]` is false, 0 = rhs_i(t, y) where
/// it is true. The differential components are returned bit for bit, the
/// algebraic ones solve their equations, y' = rhs in the differential ones
/// and 0, marked undetermined, in the algebraic ones. `residual`, `scale`
/// and `rank` are those of the algebraic equations, in order.
pub fn semi_explicit<E>(
    mut rhs: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>,
    jac: Option<&mut RhsJacFn<'_, E>>,
    t0: f64,
    y0: &[f64],
    algebraic: &[bool],
    opt: &Options,
) -> Result<Consistent, Error<E>> {
    let n = y0.len();
    let (atol, size, _) = inputs(t0, n, &[y0], opt).map_err(Error::Input)?;
    if algebraic.len() != n {
        return Err(Error::Input(BadInput::Length));
    }
    let alg: Vec<usize> = (0..n).filter(|&i| algebraic[i]).collect();
    let na = alg.len();
    let keep: Vec<bool> = algebraic.iter().map(|a| !a).collect();
    let mut full = vec![0.0; n];
    let user: Option<Box<Jac<E>>> = match jac {
        None => None,
        Some(j) => {
            let (alg, mut a) = (alg.clone(), vec![0.0; n * n]);
            Some(Box::new(move |z: &[f64], out: &mut [f64]| {
                a.fill(0.0);
                j(t0, z, &mut a)?;
                for (k, &i) in alg.iter().enumerate() {
                    out[k * n..(k + 1) * n].copy_from_slice(&a[i * n..(i + 1) * n]);
                }
                Ok(vec![(0, n)])
            }))
        }
    };
    let given = vec![opt.size_y.is_some(); n];
    let p = Problem { rows: na, keep: &keep, atol: &atol, size: &size, given: &given, opt };
    let mut res = |z: &[f64], out: &mut [f64]| {
        full.fill(f64::NAN);
        rhs(t0, z, &mut full)?;
        for (o, &i) in out.iter_mut().zip(&alg) {
            *o = full[i];
        }
        Ok(())
    };
    let mut o = crate::core::solve(&p, &mut res as &mut Res<E>, user, y0.to_vec(), &mut unwinding)?;
    let mut yp = vec![f64::NAN; n];
    rhs(t0, &o.at.z, &mut yp).map_err(Error::User)?;
    o.f_evals += 1;
    for &i in &alg {
        yp[i] = 0.0;
    }
    if o.failed.is_none() && yp.iter().any(|x| !x.is_finite()) {
        return Err(Error::NonFinite);
    }
    let und: Vec<bool> = (0..n).map(|j| algebraic[j] && (0..na).all(|k| o.at.jac[k * n + j] == 0.0)).collect();
    let index = match (na, o.rank) {
        (0, _) => LocalIndex::Zero,
        (a, r) if a == r => LocalIndex::One,
        _ => LocalIndex::Higher,
    };
    let c = change(&o.at.z, y0, &size);
    let y = o.at.z.clone();
    finish(o, y, yp, c, und, algebraic.to_vec(), index, na)
}
