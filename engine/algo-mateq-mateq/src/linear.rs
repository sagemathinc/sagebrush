//! The linear equations: Schur forms, the triangular kernel, back transformation, and a residual.

use crate::acc::{Acc, AccScalar};
use crate::dense::{add, all_finite, ct, ctmul, exponent, flip_cols, flip_ct, fro, hermitize, is_hermitian, ldexp, max_abs, mul, scale_rc, scale_rc_loss, scaled, sub, U};
use crate::trisyl::{mixed, Kind, TriOp};
use crate::types::{balance_powers, entries, Error, Scalar};
use eig_dense::{Cancel, C64};

/// The solution of a linear matrix equation.
#[derive(Clone, Debug, PartialEq)]
pub struct Linear<T> {
    /// m x n, column-major
    pub x: Vec<T>,
    /// ||residual||_F / (size ||X||_F + ||C||_F), with size = ||A||_F + ||B||_F (Sylvester) or
    /// ||A||_F ||B||_F + 1 (Stein), for the X returned, computed in f64
    pub residual: f64,
    /// an estimate of the reciprocal condition number: sep / size, from above, by inverse iteration. Where balancing was
    /// used this describes the balanced equation, and is lowered to 2^-53 / c if a perturbation of size 2^-53 of that
    /// equation was seen to change X by c in the given coordinates (SPEC.md). Infinite for an empty equation.
    pub rcond: f64,
}

/// A residual above this is refused (`Error::Inaccurate`).
const MAX_RESIDUAL: f64 = 1e-11;
/// An equation whose estimated rcond is below this is refused as singular: 8 units of 2^-52.
const MIN_RCOND: f64 = 8.0 * f64::EPSILON;

/// An equation with rcond below this is refined (at most MAX_REFINE steps).
const REFINE_BELOW: f64 = 1e-4;
const MAX_REFINE: usize = 8;

fn take<T: Scalar>(a: &[T], m: usize, n: usize) -> Result<&[T], Error> {
    let a = a.get(..entries(m, n)?).ok_or(Error::BadLength)?;
    if all_finite(a) {
        Ok(a)
    } else {
        Err(Error::NonFinite)
    }
}

/// Which equation the shared driver solves, and how it gets B.
#[derive(Clone, Copy, PartialEq)]
enum Eq<'a, T> {
    /// A X + X B = C
    Sylvester(&'a [T]),
    /// A X + X A^H = C
    Lyapunov,
    /// A X B - X = -C
    Stein(&'a [T]),
    /// A X A^H - X = -C
    SteinH,
}

/// A balanced form is used when it makes A or B at least this many times smaller.
const WORTH_IT: f64 = 4.0;
/// A solution found in balanced coordinates with a residual above this (in the given ones) is compared with the
/// solution found without balancing.
const GOOD_RESIDUAL: f64 = 1e-13;

/// A solution found in balanced coordinates is dropped if a perturbation of the balanced equation of relative size 2^-53
/// changes it by more than this, seen in the given coordinates.
const SENSITIVE: f64 = 1e-5;

/// The powers d and D^-1 A D, D = diag(2^d), if that is much smaller than A and no entry underflows.
fn balance<T: Scalar>(a: &[T], n: usize, cancel: Cancel) -> Result<Option<(Vec<i32>, Vec<T>)>, Error> {
    let d = balance_powers(a.iter().map(|x| x.abs()).collect(), n, cancel)?;
    let minus: Vec<i32> = d.iter().map(|x| -x).collect();
    let (b, lost) = scale_rc_loss(a, n, &minus, &d);
    Ok(if lost.is_none() && all_finite(&b) && fro(&b) * WORTH_IT <= fro(a) { Some((d, b)) } else { None })
}

/// ||residual||_F over its scale, for a solution in the given coordinates.
fn relative<T: AccScalar>(eq: Eq<T>, a: &[T], m: usize, n: usize, c: &[T], x: &[T], cancel: Cancel) -> Result<f64, Error> {
    // (a zero matrix has no say in the common exponent)
    let unit = |v: &[T]| {
        let top = max_abs(v);
        let e = exponent(top);
        (scaled(v, -e), if top == 0.0 { -100_000 } else { e })
    };
    let b = match eq {
        Eq::Sylvester(b) | Eq::Stein(b) => b.to_vec(),
        _ => ct(a, m, m),
    };
    let ((a, ea), (b, eb), (c, ec), (x, ex)) = (unit(a), unit(&b), unit(c), unit(x));
    let ax = mul(&a, &x, m, m, n, cancel)?;
    // the two terms with X, their exponents and norms
    let (t1, e1, s1, t2, e2, s2) = if matches!(eq, Eq::Stein(_) | Eq::SteinH) {
        (mul(&ax, &b, m, n, n, cancel)?, ea + eb + ex, fro(&a) * fro(&b), x.iter().map(|&v| -v).collect(), ex, 1.0)
    } else {
        (ax, ea + ex, fro(&a), mul(&x, &b, m, n, n, cancel)?, eb + ex, fro(&b))
    };
    let c = if matches!(eq, Eq::Stein(_) | Eq::SteinH) { c } else { c.iter().map(|&v| -v).collect() };
    let top = e1.max(e2).max(ec);
    let sum = add(&add(&scaled(&t1, e1 - top), &scaled(&t2, e2 - top)), &scaled(&c, ec - top));
    let den = (ldexp(s1, e1 - top) + ldexp(s2, e2 - top)) * fro(&x) + ldexp(fro(&c), ec - top);
    Ok(if den > 0.0 { fro(&sum) / den } else { 0.0 })
}

/// Checks the input, balances A and B if that helps, and solves.
fn drive<T: AccScalar>(eq: Eq<T>, a: &[T], m: usize, n: usize, c: &[T], cancel: Cancel) -> Result<Linear<T>, Error> {
    let a = take(a, m, m)?;
    let c = take(c, m, n)?;
    let (eq, b) = match eq {
        Eq::Sylvester(b) => take(b, n, n).map(|b| (Eq::Sylvester(b), Some(b)))?,
        Eq::Stein(b) => take(b, n, n).map(|b| (Eq::Stein(b), Some(b)))?,
        _ => (eq, None),
    };
    if m == 0 || n == 0 {
        return Ok(Linear { x: Vec::new(), residual: 0.0, rcond: f64::INFINITY });
    }
    let ba = balance(a, m, cancel)?;
    let bb = b.map_or(Ok(None), |b| balance(b, n, cancel))?;
    if ba.is_some() || bb.is_some() {
        // X = D X' F^-1 with A' = D^-1 A D, B' = F^-1 B F, C' = D^-1 C F; F = D^-1 when B = A^H
        let minus = |d: &[i32]| d.iter().map(|x| -x).collect::<Vec<i32>>();
        let d = ba.as_ref().map_or_else(|| vec![0; m], |x| x.0.clone());
        let f = if b.is_none() { minus(&d) } else { bb.as_ref().map_or_else(|| vec![0; n], |x| x.0.clone()) };
        let a1 = ba.as_ref().map_or(a, |x| &x.1);
        let (c1, lost) = scale_rc_loss(c, m, &minus(&d), &f);
        let eq1 = match eq {
            Eq::Sylvester(b) => Eq::Sylvester(bb.as_ref().map_or(b, |x| &x.1)),
            Eq::Stein(b) => Eq::Stein(bb.as_ref().map_or(b, |x| &x.1)),
            other => other,
        };
        let s = if lost.is_none() && all_finite(&c1) { solve(eq1, a1, m, n, &c1, Some((&d, &minus(&f))), cancel) } else { Err(Error::Overflow) };
        if s == Err(Error::Cancelled) {
            return s;
        }
        if let Ok(mut s) = s {
            s.x = scale_rc(&s.x, m, &d, &minus(&f));
            if all_finite(&s.x) {
                s.residual = relative(eq, a, m, n, c, &s.x, cancel)?;
                if s.residual <= GOOD_RESIDUAL {
                    return Ok(s);
                }
                return match solve(eq, a, m, n, c, None, cancel) {
                    Err(Error::Cancelled) => Err(Error::Cancelled),
                    Ok(t) if t.residual < s.residual || !(s.residual <= MAX_RESIDUAL) => Ok(t),
                    Err(e) if !(s.residual <= MAX_RESIDUAL) => Err(e),
                    _ => Ok(s),
                };
            }
        }
    }
    solve(eq, a, m, n, c, None, cancel)
}

/// The solver proper, for checked input with m, n > 0. If X stands for 2^r X 2^c, (r, c) = `seen`, its sensitivity is
/// tested there (SENSITIVE).
#[allow(clippy::too_many_arguments)]
fn solve<T: AccScalar>(eq: Eq<T>, a: &[T], m: usize, n: usize, c: &[T], seen: Option<(&[i32], &[i32])>, cancel: Cancel) -> Result<Linear<T>, Error> {
    let b = match eq {
        Eq::Sylvester(b) | Eq::Stein(b) => Some(b),
        _ => None,
    };
    let hermitian = b.is_none() && is_hermitian(c, n);
    // Scaling by powers of 2. Sylvester: A and B by the same 2^-ea. Stein: A by 2^-ea, B by 2^-eb, which leaves
    // 2^(ea+eb) A' X B' - X = -C; the larger of the two coefficients is brought to 1.
    let two_sided = matches!(eq, Eq::Stein(_) | Eq::SteinH);
    let (ma, mb) = (max_abs(a), b.map_or(max_abs(a), max_abs));
    let (ea, eb) = if two_sided { (exponent(ma), exponent(mb)) } else { (exponent(ma.max(mb)), exponent(ma.max(mb))) };
    let a1 = scaled(a, -ea);
    let b1 = match b {
        Some(b) => scaled(b, -eb),
        None => ct(&a1, m, m),
    };
    let ec = exponent(max_abs(c));
    let c1 = scaled(c, -ec);
    let both = ea + eb;
    let (alpha, tau) = if both <= 0 { (both, 0) } else { (0, -both) };
    // the equation solved: a1 X1 + X1 b1 = c1, or 2^alpha a1 X1 b1 - 2^tau X1 = -c1

    let fa = T::schur(&a1, m, cancel)?;
    let (s, v) = match b {
        Some(_) => {
            let fb = T::schur(&b1, n, cancel)?;
            (fb.t, fb.z)
        }
        // B = A^H = U T^H U^H = (U J) (J T^H J) (U J)^H, and J T^H J is upper triangular again
        None => {
            let mut uj = fa.z.clone();
            flip_cols(&mut uj, m);
            (flip_ct(&fa.t, m), uj)
        }
    };
    let mut f = mul(&ctmul(&fa.z, &c1, m, m, n, cancel)?, &v, m, n, n, cancel)?;
    let kind = if two_sided {
        f.iter_mut().for_each(|x| *x = -*x);
        Kind::Stein { tau: ldexp(1.0, tau) }
    } else {
        Kind::Sylvester
    };
    let r = if two_sided { scaled(&fa.t, alpha) } else { fa.t };
    let op = TriOp::new(kind, r, m, s, n);
    let mut rcond = op.sep(cancel)? / op.size();
    if !(rcond >= MIN_RCOND) {
        return Err(Error::Singular);
    }
    let ef = exponent(max_abs(&f));
    let mut y = scaled(&f, -ef);
    let down = op.solve(&mut y, cancel)?;
    // y is the solution for 2^(-down) 2^(-ef) f; normalize it to entries near 1
    let ey = exponent(max_abs(&y));
    let y = scaled(&y, -ey);
    let mut x1 = mul(&mul(&fa.z, &y, m, m, n, cancel)?, &ct(&v, n, n), m, n, n, cancel)?;
    if hermitian {
        hermitize(&mut x1, n);
    }
    // x1 solves the scaled equation with right-hand side 2^-up c1
    let up = down + i64::from(ef) + i64::from(ey);
    let c2 = scaled(&c1, (-up).clamp(-5000, 5000) as i32);
    if rcond < REFINE_BELOW {
        // iterative refinement, the residual formed to twice the working precision
        let (pa, pb, pc) = (Acc::from(&scaled(&a1, alpha)), Acc::from(&b1), Acc::from(&c2));
        let mut last = max_abs(&x1);
        for _ in 0..MAX_REFINE {
            let px = Acc::from(&x1);
            let ax = pa.mul(&px, m, m, n, cancel)?;
            let r = if two_sided {
                pc.clone().plus(-1.0, &Acc::from(&scaled(&x1, tau))).plus(1.0, &ax.mul(&pb, m, n, n, cancel)?)
            } else {
                pc.clone().plus(-1.0, &ax).plus(-1.0, &px.mul(&pb, m, n, n, cancel)?)
            };
            let mut g = mul(&ctmul(&fa.z, &r.round(), m, m, n, cancel)?, &v, m, n, n, cancel)?;
            if two_sided {
                g.iter_mut().for_each(|x| *x = -*x);
            }
            let d = match op.solve_any(&g, cancel) {
                Ok(d) => mul(&mul(&fa.z, &d, m, m, n, cancel)?, &ct(&v, n, n), m, n, n, cancel)?,
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                Err(_) => break,
            };
            let step = max_abs(&d);
            // (a correction that does not shrink is not applied: the equation is too ill-conditioned)
            if !(step <= 0.25 * last) {
                break;
            }
            last = step;
            x1 = add(&x1, &d);
            if hermitian {
                hermitize(&mut x1, n);
            }
            if step <= 1e-10 * max_abs(&x1) {
                break; // (the next one would be below the rounding of x1)
            }
        }
    }
    let (res, size) = if two_sided {
        let ax = scaled(&mul(&mul(&a1, &x1, m, m, n, cancel)?, &b1, m, n, n, cancel)?, alpha);
        let tx = scaled(&x1, tau);
        let r = add(&sub(&ax, &tx), &c2);
        (fro(&r), ldexp(fro(&a1) * fro(&b1), alpha) + ldexp(1.0, tau))
    } else {
        let r = sub(&add(&mul(&a1, &x1, m, m, n, cancel)?, &mul(&x1, &b1, m, n, n, cancel)?), &c2);
        (fro(&r), fro(&a1) + fro(&b1))
    };
    if let Some((r, c)) = seen {
        // one perturbation with entries of both signs, about u size ||X||, carried through the equation
        let e = mixed::<T>(m * n);
        let y = op.solve_any(&mul(&ctmul(&fa.z, &e, m, m, n, cancel)?, &v, m, n, n, cancel)?, cancel)?;
        let y = mul(&mul(&fa.z, &y, m, m, n, cancel)?, &ct(&v, n, n), m, n, n, cancel)?;
        // (2^top is the size of X there)
        let top = (0..m * n).filter(|&p| x1[p] != T::default()).map(|p| exponent(x1[p].big()) + r[p % m] + c[p / m]).max().unwrap_or(0);
        let r: Vec<i32> = r.iter().map(|d| d - top).collect();
        let (moved, there) = (fro(&scale_rc(&y, m, &r, c)), fro(&scale_rc(&x1, m, &r, c)));
        let change = U * size * fro(&x1) / fro(&e) * moved / there;
        if there > 0.0 && !(change <= SENSITIVE) {
            return Err(Error::Inaccurate { residual: change });
        }
        if change > 0.0 {
            rcond = rcond.min(U / change);
        }
    }
    let den = size * fro(&x1) + fro(&c2);
    let mut residual = if den > 0.0 { res / den } else { 0.0 };
    if !(residual <= MAX_RESIDUAL) {
        return Err(Error::Inaccurate { residual });
    }
    // undo the scalings: X = 2^(up + ec - ea) x1 for Sylvester, 2^(up + ec + tau) x1 for Stein (the equation
    // was multiplied by 2^tau)
    let back = up + i64::from(ec) + if two_sided { i64::from(tau) } else { -i64::from(ea) };
    let back = back.clamp(-5000, 5000) as i32;
    let (x, lost) = scale_rc_loss(&x1, m, &vec![back; m], &vec![0; n]);
    if !all_finite(&x) {
        return Err(Error::Overflow);
    }
    if lost.is_some() {
        // some entries are now subnormal or 0: the residual of what is returned
        residual = relative(eq, a, m, n, c, &x, cancel)?;
        if !(residual <= MAX_RESIDUAL) {
            return Err(Error::Underflow);
        }
    }
    Ok(Linear { x, residual, rcond })
}

macro_rules! public {
    ($t:ty, $syl:ident, $stein:ident, $lyap:ident, $dlyap:ident) => {
        /// Solves A X + X B = C: A is m x m, B is n x n, C and X are m x n (scipy.linalg.solve_sylvester,
        /// MATLAB sylvester and lyap(A, B, -C)).
        pub fn $syl(a: &[$t], m: usize, b: &[$t], n: usize, c: &[$t], cancel: Cancel) -> Result<Linear<$t>, Error> {
            drive(Eq::Sylvester(b), a, m, n, c, cancel)
        }
        /// Solves the Stein equation A X B - X + C = 0: A is m x m, B is n x n, C and X are m x n
        /// (MATLAB dlyap(A, B, C)).
        pub fn $stein(a: &[$t], m: usize, b: &[$t], n: usize, c: &[$t], cancel: Cancel) -> Result<Linear<$t>, Error> {
            drive(Eq::Stein(b), a, m, n, c, cancel)
        }
        /// Solves the continuous Lyapunov equation A X + X A^H = Q (scipy.linalg.solve_continuous_lyapunov;
        /// MATLAB lyap(A, -Q)). X is exactly Hermitian when Q is.
        pub fn $lyap(a: &[$t], n: usize, q: &[$t], cancel: Cancel) -> Result<Linear<$t>, Error> {
            drive(Eq::Lyapunov, a, n, n, q, cancel)
        }
        /// Solves the discrete Lyapunov equation A X A^H - X + Q = 0 (scipy.linalg.solve_discrete_lyapunov,
        /// both methods; MATLAB dlyap(A, Q)). X is exactly Hermitian when Q is.
        pub fn $dlyap(a: &[$t], n: usize, q: &[$t], cancel: Cancel) -> Result<Linear<$t>, Error> {
            drive(Eq::SteinH, a, n, n, q, cancel)
        }
    };
}
public!(f64, sylvester, stein, lyap, dlyap);
public!(C64, zsylvester, zstein, zlyap, zdlyap);
