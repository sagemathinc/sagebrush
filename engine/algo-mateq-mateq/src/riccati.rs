//! What CARE and DARE share: input checks, scaling, the elimination of E, Newton's method with the residual of
//! the original equation, the certificate of SPEC.md, and the way back to the given coordinates.

use crate::acc::{Acc, AccScalar};
use crate::dense::{
    add, all_finite, cholesky, ct, ctmul, exponent, flip_ct, flip_rows, fro, herm_norm, hermitize, identity, inverse, ldexp, max_abs, mul, norm1,
    scale_rc, scale_rc_loss, scaled, sub, Lu, TINY, U,
};
use crate::trisyl::{Kind, TriOp};
use crate::types::{balance_powers, entries, poll, Error, Scalar, SchurForm, Which};
use eig_dense::{Cancel, C64};

/// The data of a Riccati equation, column-major: n states, m inputs.
#[derive(Clone, Copy, Debug)]
pub struct RiccatiInput<'a, T> {
    pub n: usize,
    pub m: usize,
    /// n x n
    pub a: &'a [T],
    /// n x m
    pub b: &'a [T],
    /// n x n, Hermitian
    pub q: &'a [T],
    /// m x m, Hermitian; nonsingular for CARE
    pub r: &'a [T],
    /// n x n, nonsingular; None is the identity
    pub e: Option<&'a [T]>,
    /// n x m; None is zero
    pub s: Option<&'a [T]>,
    /// scale the states by powers of 2 first (SciPy's `balanced`); the inputs always are
    pub balance: bool,
}

/// The stabilizing solution of a Riccati equation.
#[derive(Clone, Debug, PartialEq)]
pub struct Riccati<T> {
    /// n x n, exactly Hermitian
    pub x: Vec<T>,
    /// the gain, m x n: R^-1 (B^H X E + S^H) for CARE, (R + B^H X B)^-1 (B^H X A + S^H) for DARE
    pub k: Vec<T>,
    /// the eigenvalues of (A - B K) E^-1
    pub closed_loop: Vec<C64>,
    /// the Frobenius norm of the residual (of X rounded to f64) over the sum of the norms of its terms, in the coordinates X was computed in
    pub residual: f64,
    /// an estimate from above of ||X - X_exact||_2 / ||X||_2 for the X returned (SPEC.md, "Certificate"); at most 1e-3
    pub error_bound: f64,
    /// an estimate from above of ||K - K_exact||_2, not divided by ||K|| (K may be 0); SPEC.md, "The gain"
    pub gain_error: f64,
    /// the certificate's number; below 1 in every result
    pub kappa: f64,
    /// the number of Newton steps that led to X
    pub steps: usize,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Time {
    Continuous,
    Discrete,
}

/// The powers of 2 of one set of coordinates: X = 2^dx X' 2^dx, A' = 2^dx A 2^dc, E' = 2^dx E 2^dc, B' = 2^dx B 2^du,
/// Q' = 2^dc Q 2^dc, R' = 2^du R 2^du, S' = 2^dc S 2^du, K = 2^du K' 2^-dc. (E = I needs dc = -dx.)
#[derive(Clone, PartialEq, Debug)]
pub struct Scaling {
    dx: Vec<i32>,
    dc: Vec<i32>,
    du: Vec<i32>,
}

/// The equation as given, checked.
pub struct Given<T> {
    time: Time,
    n: usize,
    m: usize,
    a: Vec<T>,
    b: Vec<T>,
    q: Vec<T>,
    r: Vec<T>,
    e: Option<Vec<T>>,
    s: Vec<T>,
}

/// The equation in the coordinates of a `Scaling`. What the scaling loses by underflow is bounded entrywise
/// (`la`, `lb`, `ls`, `le`, and in the pairs q and r).
pub struct Problem<'a, T> {
    given: &'a Given<T>,
    pub n: usize,
    pub m: usize,
    pub a: Vec<T>,
    pub b: Vec<T>,
    /// the Hermitian parts of Q and R, exactly, as sums of two numbers
    pub q: Acc<T>,
    pub r: Acc<T>,
    e: Option<Vec<T>>,
    s: Vec<T>,
    la: Option<Vec<f64>>,
    lb: Option<Vec<f64>>,
    ls: Option<Vec<f64>>,
    le: Option<Vec<f64>>,
    /// E^-1, with its error
    ei: Option<Acc<T>>,
    scaling: Scaling,
}

/// A E^-1, E^-H Q E^-1 and E^-H S.
pub struct Reduced<T> {
    pub a: Vec<T>,
    pub q: Vec<T>,
    pub s: Vec<T>,
}

/// A certified solution, not yet judged by its error.
pub struct Candidate<T> {
    out: Riccati<T>,
    /// X in the coordinates it was computed in, before it was rounded
    x: Acc<T>,
    scaling: Scaling,
    /// the error is mostly due to underflow in the last scaling
    lost: bool,
    /// ||K - K_exact||_F over ||K||_F, or 0 if the error is small in the sense of SPEC.md, "The gain"
    gain: f64,
}

impl<T> Candidate<T> {
    /// one number to compare candidates by
    fn error(&self) -> f64 {
        if self.gain <= MAX_ERROR { self.out.error_bound } else { f64::INFINITY }
    }
    fn acceptable(&self) -> bool {
        self.error() <= MAX_ERROR
    }
    fn good(&self) -> bool {
        self.out.error_bound <= GOOD && self.gain <= GOOD_GAIN
    }
    fn refusal(&self) -> Error {
        if self.lost { Error::Underflow } else { Error::Inaccurate { residual: self.out.error_bound.max(self.gain) } }
    }
}

fn hermitian_enough<T: Scalar>(a: &[T], n: usize) -> bool {
    // SciPy's test: ||A - A^H||_1 <= 100 ulp(||A||_1), on A scaled so that the sums don't overflow
    let e = exponent(max_abs(a));
    let a = scaled(a, -e);
    let ulp = (exponent(norm1(&a, n)) - 52).max(-1074 - e);
    norm1(&sub(&a, &ct(&a, n, n)), n) <= 100.0 * ldexp(1.0, ulp)
}

/// E^-1 to about twice the working precision, with a bound of the error of each entry: Y <- Y + Y0 (I - E Y).
fn invert_e<T: AccScalar>(e: &Acc<T>, n: usize, cancel: Cancel) -> Result<Acc<T>, Error> {
    let singular = Error::SingularCoefficient(Which::E);
    let (first, _) = inverse(&e.h, n, cancel)?.ok_or(singular)?;
    let mut y = Acc::tracked(&first);
    let mut last = f64::INFINITY;
    for left in (0..8).rev() {
        // for R = I - E Y, E^-1 - Y = Y (I - R)^-1 R, so |E^-1 - Y|_ij <= max_k |Y_ik| ||R_j||_1 / (1 - ||R||_1)
        let r = Acc::tracked(&identity(n)).plus(-1.0, &e.mul(&y, n, n, n, cancel)?);
        let moduli: Vec<f64> = r.h.iter().zip(&r.l).zip(r.e.as_deref().unwrap_or_default()).map(|((h, l), e)| h.abs() + l.abs() + e).collect();
        let sums: Vec<f64> = moduli.chunks_exact(n).map(|c| c.iter().sum()).collect();
        // (NaN counts as infinity)
        let rho = sums.iter().fold(0.0f64, |m, &s| if s >= 0.0 { m.max(s) } else { f64::INFINITY });
        if !(rho <= 0.5) {
            return Err(singular);
        }
        if left == 0 || rho < 2f64.powi(-95) || !(rho < 0.25 * last) {
            let rows: Vec<f64> = (0..n).map(|i| (0..n).fold(0.0f64, |m, j| m.max(y.h[i + j * n].abs()))).collect();
            y.e = Some((0..n * n).map(|p| 1.001 * rows[p % n] * sums[p / n] / (1.0 - rho)).collect());
            break;
        }
        last = rho;
        y = y.plus(1.0, &Acc::tracked(&mul(&first, &r.round(), n, n, n, cancel)?));
        y.e = Some(vec![0.0; n * n]); // (the next round measures the error of the Y it has)
    }
    Ok(y)
}

/// log2 of the largest entry, rounded down; minus infinity for 0
fn size_exponent<T: Scalar>(a: &[T]) -> f64 {
    let m = max_abs(a);
    if m == 0.0 { f64::NEG_INFINITY } else { f64::from(exponent(m)) }
}

impl<T: AccScalar> Given<T> {
    fn new(time: Time, p: &RiccatiInput<T>) -> Result<Given<T>, Error> {
        let (n, m) = (p.n, p.m);
        let (nn, nm, mm) = (entries(n, n)?, entries(n, m)?, entries(m, m)?);
        let take = |x: &[T], len: usize| -> Result<Vec<T>, Error> {
            let x = x.get(..len).ok_or(Error::BadLength)?;
            if all_finite(x) { Ok(x.to_vec()) } else { Err(Error::NonFinite) }
        };
        let (a, b, q, r) = (take(p.a, nn)?, take(p.b, nm)?, take(p.q, nn)?, take(p.r, mm)?);
        let e = p.e.map(|e| take(e, nn)).transpose()?;
        let s = p.s.map_or(Ok(vec![T::default(); nm]), |s| take(s, nm))?;
        if !hermitian_enough(&q, n) {
            return Err(Error::NotHermitian(Which::Q));
        }
        if !hermitian_enough(&r, m) {
            return Err(Error::NotHermitian(Which::R));
        }
        // (E = 0 has no size to scale by: named here, before the scaling overflows)
        if n > 0 && e.as_ref().is_some_and(|e| max_abs(e) == 0.0) {
            return Err(Error::SingularCoefficient(Which::E));
        }
        Ok(Given { time, n, m, a, b, q, r, e, s })
    }

    /// One power of 2 for all states: X' has entries near 1 if X is what the scalar equation with the sizes of the
    /// matrices suggests, for a stable A (`unstable` false) or for one whose instability dominates.
    fn plain(&self, unstable: bool) -> Scaling {
        let ee = self.e.as_ref().map_or(0.0, |e| size_exponent(e)).max(-1100.0);
        let (la, lb, lr) = (size_exponent(&self.a) - ee, size_exponent(&self.b), size_exponent(&self.r));
        let (mut lq, ls) = (size_exponent(&self.q) - 2.0 * ee, size_exponent(&self.s) - ee);
        let mut lg = f64::NEG_INFINITY;
        if lr.is_finite() {
            lg = 2.0 * lb - lr;
            lq = lq.max(2.0 * ls - lr);
        }
        let (stable, other) = match self.time {
            Time::Continuous => (lq - la.max(0.5 * (lq + lg)), la - lg),
            Time::Discrete => (lq, 2.0 * la.max(0.0) - lg),
        };
        let pick = if unstable { [other, stable] } else { [stable, other] };
        let size = pick.into_iter().find(|x| x.is_finite()).unwrap_or(0.0);
        let dx = vec![(0.5 * size).clamp(-1100.0, 1100.0) as i32; self.n];
        let dc: Vec<i32> = dx.iter().map(|d| -d - ee as i32).collect();
        let du = self.inputs(&dx);
        Scaling { dx, dc, du }
    }

    /// Powers of 2 for the inputs: the diagonal of R near 1, or the column of B if that is 0 (or would exceed 2^300).
    fn inputs(&self, dx: &[i32]) -> Vec<i32> {
        let (n, m) = (self.n, self.m);
        (0..m)
            .map(|j| {
                let col = (0..n).filter(|&i| self.b[i + j * n] != T::default()).map(|i| exponent(self.b[i + j * n].big()) + dx[i]).max();
                let r = self.r[j + j * m].re().abs();
                match (r > 0.0, col) {
                    (true, None) => -exponent(r).div_euclid(2),
                    (true, Some(c)) => (-exponent(r).div_euclid(2)).min(300 - c),
                    (false, c) => -c.unwrap_or(0),
                }
            })
            .collect()
    }
}

/// Solves the equation: `attempt` finds a certified solution in the coordinates it is given.
///
/// With `balance` the balanced coordinates come first. What is found there is judged in the given ones, and if it is not
/// good, refined in coordinates that treat all states alike; those are also tried from the start.
pub fn drive<T: AccScalar>(time: Time, p: &RiccatiInput<T>, cancel: Cancel, attempt: fn(&Problem<T>, Cancel) -> Result<Candidate<T>, Error>) -> Result<Riccati<T>, Error> {
    let given = Given::new(time, p)?;
    if given.n == 0 {
        return Ok(Riccati { x: Vec::new(), k: Vec::new(), closed_loop: Vec::new(), residual: 0.0, error_bound: 0.0, gain_error: 0.0, kappa: 0.0, steps: 0 });
    }
    let plain = given.plain(false);
    let mut todo = vec![plain.clone()];
    let other = given.plain(true);
    // (however near the two are: Laub's start can fail in the first and succeed in the second. It costs nothing when
    // the first is accepted.)
    if other != plain {
        todo.push(other);
    }
    let mut first: Option<Error> = None;
    let mut note = |e: Error| match e {
        Error::Cancelled | Error::SingularCoefficient(Which::E) => Err(e),
        _ => {
            if matches!(first, None | Some(Error::Overflow)) {
                first = Some(e);
            }
            Ok(())
        }
    };
    if p.balance {
        let mut balanced = Err(Error::Overflow);
        for s in &todo {
            balanced = Problem::new(&given, s.clone(), cancel).and_then(|pr| pr.balanced(cancel));
            if balanced != Err(Error::Overflow) {
                break;
            }
        }
        match balanced {
            Ok(s) => {
                todo.retain(|t| *t != s);
                todo.insert(0, s);
            }
            Err(e) => note(e)?,
        }
    }
    let mut best: Option<Candidate<T>> = None;
    for s in todo {
        let mut found = match Problem::new(&given, s, cancel).and_then(|pr| attempt(&pr, cancel)) {
            Ok(c) => c,
            Err(e) => {
                note(e)?;
                continue;
            }
        };
        if !found.good() && found.scaling != plain {
            // once more from there, all states alike
            let again = Problem::new(&given, plain.clone(), cancel).and_then(|pr| {
                let d: Vec<i32> = found.scaling.dx.iter().zip(&plain.dx).map(|(a, b)| a - b).collect();
                pr.refine(found.x.scaled(given.n, &d), cancel)
            });
            match again {
                Ok(c) if c.error() < found.error() => found = c,
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                _ => {}
            }
        }
        if best.as_ref().is_none_or(|b| found.error() < b.error()) {
            best = Some(found);
        }
        if best.as_ref().is_some_and(|b| b.acceptable()) {
            break;
        }
    }
    match best {
        Some(b) if b.acceptable() => Ok(b.out),
        Some(b) => Err(b.refusal()),
        None => Err(first.unwrap_or(Error::NoStabilizingSolution)),
    }
}

impl<'a, T: AccScalar> Problem<'a, T> {
    fn new(given: &'a Given<T>, scaling: Scaling, cancel: Cancel) -> Result<Problem<'a, T>, Error> {
        let (n, m) = (given.n, given.m);
        let Scaling { dx, dc, du } = &scaling;
        let (a, la) = scale_rc_loss(&given.a, n, dx, dc);
        let (b, lb) = scale_rc_loss(&given.b, n, dx, du);
        let (s, ls) = scale_rc_loss(&given.s, n, dc, du);
        let (e, le) = given.e.as_ref().map(|e| scale_rc_loss(e, n, dx, dc)).unzip();
        let (q, r) = (Acc::hermitian(&given.q, n, dc), Acc::hermitian(&given.r, m, du));
        if ![&a, &b, &s, &q.h, &r.h].into_iter().chain(e.as_ref()).all(|x| all_finite(x)) {
            return Err(Error::Overflow);
        }
        let le = le.flatten();
        let ei = e.as_ref().map(|e| invert_e(&Acc::with_error(e, &le), n, cancel)).transpose()?;
        Ok(Problem { given, n, m, a, b, q, r, e, s, la, lb, ls, le, ei, scaling })
    }

    /// Powers of 2 for the states, on top of the present ones. The matrix balanced, and the symmetrized powers
    /// (d_(n+i) - d_i) / 2, are those of SciPy's `_solve_continuous_are` (PROVENANCE.md).
    fn balanced(&self, cancel: Cancel) -> Result<Scaling, Error> {
        let (n, m) = (self.n, self.m);
        let red = self.reduced(cancel)?;
        let nn = 2 * n + m;
        let mut h = vec![0.0; nn * nn];
        for j in 0..n {
            for i in 0..n {
                h[i + j * nn] = red.a[i + j * n].abs();
                h[n + j + (n + i) * nn] = red.a[i + j * n].abs();
                h[n + i + j * nn] = red.q[i + j * n].abs();
            }
        }
        for j in 0..m {
            for i in 0..n {
                h[i + (2 * n + j) * nn] = self.b[i + j * n].abs();
                h[2 * n + j + (n + i) * nn] = self.b[i + j * n].abs();
                h[n + i + (2 * n + j) * nn] = red.s[i + j * n].abs();
                h[2 * n + j + i * nn] = red.s[i + j * n].abs();
            }
            for i in 0..m {
                h[2 * n + i + (2 * n + j) * nn] = self.r.h[i + j * m].abs();
            }
        }
        if !all_finite(&h) {
            return Err(Error::Overflow);
        }
        let d = balance_powers(h, nn, cancel)?;
        let step: Vec<i32> = (0..n).map(|i| (d[n + i] - d[i]).div_euclid(2)).collect();
        let dx: Vec<i32> = self.scaling.dx.iter().zip(&step).map(|(a, b)| a + b).collect();
        let dc: Vec<i32> = match &self.e {
            None => dx.iter().map(|d| -d).collect(),
            Some(e) => (0..n)
                .map(|j| {
                    let top = (0..n).filter(|&i| e[i + j * n] != T::default()).map(|i| exponent(e[i + j * n].big()) + step[i]).max();
                    self.scaling.dc[j] - top.unwrap_or(0)
                })
                .collect(),
        };
        let du = self.given.inputs(&dx);
        Ok(Scaling { dx, dc, du })
    }

    pub fn discrete(&self) -> bool {
        self.given.time == Time::Discrete
    }

    pub fn reduced(&self, cancel: Cancel) -> Result<Reduced<T>, Error> {
        let (n, m) = (self.n, self.m);
        Ok(match &self.ei {
            None => Reduced { a: self.a.clone(), q: self.q.h.clone(), s: self.s.clone() },
            Some(ei) => {
                let ei = &ei.h;
                let mut q = ctmul(ei, &mul(&self.q.h, ei, n, n, n, cancel)?, n, n, n, cancel)?;
                hermitize(&mut q, n);
                Reduced { a: mul(&self.a, ei, n, n, n, cancel)?, q, s: ctmul(ei, &self.s, n, n, m, cancel)? }
            }
        })
    }

    /// X = 0 is the stabilizing solution when Q = 0, S = 0 and A E^-1 is stable (and R regular for DARE).
    fn zero_is_solution(&self) -> bool {
        max_abs(&self.given.q) == 0.0 && max_abs(&self.given.s) == 0.0
    }

    /// Newton's method from X0, and the certificate, in up to three attempts; the first good answer is returned, or else the
    /// best. `Err(NoStabilizingSolution)` if X0 doesn't stabilize.
    ///
    /// X is a matrix of f64 at first. Where that is not enough (the rounding of X is a large change in the directions in
    /// which X is small), it is carried on as a sum of two; then the same in coordinates that balance the closed loop.
    pub fn refine(&self, x0: Acc<T>, cancel: Cancel) -> Result<Candidate<T>, Error> {
        let n = self.n;
        let mut best: Option<Candidate<T>> = None;
        let (mut steps, mut kappa) = (0, f64::INFINITY);
        // takes the result of Newton's method into account; true if there is a good answer
        let mut judge = |pr: &Problem<T>, mut ev: Eval<T>| -> Result<bool, Error> {
            ev.steps += steps;
            steps = ev.steps + 1;
            kappa = kappa.min(ev.kappa);
            if ev.kappa < 1.0 {
                match pr.finish(ev, cancel) {
                    Ok(c) if best.as_ref().is_none_or(|b| c.error() <= b.error()) => best = Some(c),
                    Err(Error::Cancelled) => return Err(Error::Cancelled),
                    Err(e) if best.is_none() => return Err(e),
                    _ => {}
                }
            }
            Ok(best.as_ref().is_some_and(|c| c.good()))
        };
        let ev = self.newton(x0, false, cancel)?;
        // (the last attempt starts from an X that is known to stabilize: Newton's step can be useless where the certificate fails)
        let (next, mut start, mut f) = (ev.next(), ev.x.clone(), ev.f.clone());
        let mut good = judge(self, ev)?;
        if !good {
            match self.newton(next, true, cancel) {
                Ok(ev) => {
                    (start, f) = (ev.x.clone(), ev.f.clone());
                    good = judge(self, ev)?;
                }
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                Err(_) => {}
            }
        }
        let t: Vec<i32> = if good { Vec::new() } else { balance_powers(f.iter().map(|z| z.abs()).collect(), n, cancel)?.iter().map(|d| -d).collect() };
        if t.iter().any(|&d| d != 0) {
            let sum = |a: &[i32], s: i32| a.iter().zip(&t).map(|(x, y)| x + s * y).collect::<Vec<i32>>();
            let mt = sum(&vec![0; n], -1);
            let Scaling { dx, dc, du } = &self.scaling;
            let scaling = Scaling { dx: sum(dx, 1), dc: if self.e.is_some() { dc.clone() } else { sum(dc, -1) }, du: du.clone() };
            let last = Problem::new(self.given, scaling, cancel).and_then(|pr| {
                let ev = pr.newton(start.scaled(n, &mt), true, cancel)?;
                judge(&pr, ev)
            });
            if last == Err(Error::Cancelled) {
                return Err(Error::Cancelled);
            }
        }
        best.ok_or(Error::NotCertified { kappa })
    }

    /// Newton's method: the evaluation with the smallest error estimate. With `pair` X is a sum of two matrices.
    fn newton(&self, x0: Acc<T>, pair: bool, cancel: Cancel) -> Result<Eval<T>, Error> {
        let n = self.n;
        let mut x = x0;
        if self.zero_is_solution() {
            let zero = Acc::from(&vec![T::default(); n * n]);
            match self.evaluate(&zero, cancel) {
                Ok(_) => x = zero,
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                Err(_) => {}
            }
        }
        hermitize(&mut x.h, n);
        hermitize(&mut x.l, n);
        let mut best: Option<Eval<T>> = None;
        let mut last = f64::INFINITY;
        for step in 0..MAX_STEPS {
            poll(cancel)?;
            if !all_finite(&x.h) {
                break;
            }
            let mut ev = match self.evaluate(&x, cancel) {
                Ok(ev) => ev,
                Err(Error::Cancelled) => return Err(Error::Cancelled),
                Err(e) => match best {
                    None => return Err(e),
                    Some(_) => break,
                },
            };
            let (eta1, eta2) = (ev.eta1, ev.eta2);
            let (next, kappa) = (ev.next(), ev.kappa);
            if best.as_ref().is_none_or(|b| eta1 + eta2 < b.eta1 + b.eta2) {
                ev.steps = step;
                best = Some(ev);
            }
            let done = eta1 <= ENOUGH * U * max_abs(&x.h) && (!pair || kappa <= SMALL_KAPPA || eta1 <= eta2);
            if done || !(eta1 < 0.25 * last) {
                break;
            }
            last = eta1;
            x = if pair { next } else { Acc::from(&next.round()) };
        }
        best.ok_or(Error::NoStabilizingSolution)
    }

    /// Back to the given coordinates, with the errors of X and K there. `Err` only if X or K overflows.
    fn finish(&self, ev: Eval<T>, cancel: Cancel) -> Result<Candidate<T>, Error> {
        let (n, m) = (self.n, self.m);
        let Scaling { dx, dc, du } = &self.scaling;
        let minus = |v: &[i32]| v.iter().map(|d| -d).collect::<Vec<i32>>();
        let less = |v: &[i32], t: i32| v.iter().map(|d| d - t).collect::<Vec<i32>>();
        let (mdx, mdc) = (minus(dx), minus(dc));
        let (x, k) = (scale_rc(&ev.x.h, n, dx, dx), scale_rc(&ev.k, m, du, &mdc));
        if !all_finite(&x) || !all_finite(&k) {
            return Err(Error::Overflow);
        }
        // X: every norm is taken after division by 2^top, the size of X
        let top = entry_exponent(&ev.x.h, n, dx, dx);
        let row = less(dx, top);
        let norm = |v: &[T]| -> Result<f64, Error> {
            let v = scale_rc(v, n, &row, dx);
            if all_finite(&v) { herm_norm(&v, n, cancel) } else { Ok(f64::INFINITY) }
        };
        let size = norm(&ev.x.h)?;
        let mut err = norm(&ev.delta)? + norm(&ev.d2)?;
        // (the part of second order: a number times I in these coordinates, or times P)
        let widest = 2 * dx.iter().copied().max().unwrap_or(0) - top;
        let rest_p = if ev.rest_p == 0.0 { 0.0 } else { ev.rest_p * norm(&ev.p)? };
        err += ldexp(ev.rest, widest).min(if rest_p >= 0.0 { rest_p } else { f64::INFINITY });
        if !ev.exact {
            err += ldexp(1.0, widest.saturating_sub(1000));
        }
        let back = scale_rc(&x, n, &mdx, &mdx);
        // (what the X returned lacks: digits lost by underflow, and the second part of a sum of two)
        let loss = fro(&scale_rc(&add(&sub(&ev.x.h, &back), &ev.x.l), n, &row, dx));
        let residual = if max_abs(&ev.x.l) == 0.0 {
            ev.residual
        } else {
            self.at(&Acc::from(&ev.x.h), cancel).map_err(|e| if e == Error::Cancelled { e } else { Error::Inaccurate { residual: f64::INFINITY } })?.residual
        };
        let relative = |e: f64, size: f64| if e == 0.0 { 0.0 } else if size > 0.0 && e >= 0.0 { e / size } else { f64::INFINITY };
        // (the norm of the X returned is at least size - loss)
        // (nothing relative is known of an X = 0 that isn't exact; its bounds can underflow to 0 here)
        let error_bound = if size > 0.0 || ev.exact { SLACK * relative(err + loss, size - loss) } else { f64::INFINITY };
        // K - K_exact = R^^-1 D + (R + B^H X* B)^-1 B^H (X - X*) (A - B K), or R^-1 B^H (X - X*) E
        let factor = if self.discrete() { 2.0 } else { 1.0 };
        let id;
        let right: &[T] = if self.discrete() {
            &ev.acl
        } else if let Some(e) = &self.e {
            e
        } else {
            id = identity(n);
            &id
        };
        let rows = |v: &[T]| -> Vec<f64> {
            let mut r: Vec<f64> = (0..m).map(|i| fro(&(0..n).map(|j| v[i + j * m]).collect::<Vec<T>>())).collect();
            ev.inverse.widen(&mut r, m);
            if max_abs(&self.b) > 0.0 {
                r.iter_mut().for_each(|r| *r += n as f64 * TINY); // (an entry of R^^-1 B^H can underflow)
            }
            r
        };
        let cols = |v: &[T]| -> Vec<f64> { v.chunks_exact(n).map(|c| fro(c)).collect() };
        let (r1, c1) = (rows(&ev.rb), cols(right));
        let in_p = match &ev.zl {
            Some(zl) if ev.bound_p.is_finite() => Some((rows(&mul(&ev.rb, zl, m, n, n, cancel)?), cols(&ctmul(zl, right, n, n, n, cancel)?))),
            _ => None,
        };
        let units = |w: &[T]| -> Vec<f64> { w.iter().map(|v| v.abs()).collect() };
        let mut kerr = ev.kerr;
        for j in 0..n {
            for i in 0..m {
                let mut d = product(&[ev.bound, r1[i], c1[j]]);
                if let Some((r2, c2)) = &in_p {
                    d = d.min(product(&[ev.bound_p, r2[i], c2[j]]));
                }
                kerr[i + j * m] += factor * d + 2.0 * U * ev.k[i + j * m].abs();
            }
        }
        // the size of the products that K is the sum of, before they cancel: ||R^^-1 B^H|| ||X|| ||A or E|| + ||R^^-1 S^H||
        let kabs = units(&ev.k);
        let ktop = entry_exponent(&add(&kabs, &kerr), m, du, &mdc);
        let normx = |v: &[T], rows: usize, r: &[i32], c: &[i32]| -> (f64, i32) {
            let e = entry_exponent(v, rows, r, c);
            (fro(&scale_rc(v, rows, &less(r, e), c)), e)
        };
        let (b1, x1, a1, s1) = (normx(&ev.rb, m, du, &mdx), normx(&ev.x.h, n, dx, dx), normx(if self.discrete() { &self.a } else { right }, n, &mdx, &mdc), normx(&ev.rs, m, du, &mdc));
        let kt = ldexp(b1.0 * x1.0 * a1.0, b1.1 + x1.1 + a1.1 - ktop) + ldexp(s1.0, s1.1 - ktop);
        let krow = less(du, ktop);
        let knorm = |v: &[f64]| fro(&scale_rc(v, m, &krow, &mdc));
        let (ke, ks) = (knorm(&kerr), knorm(&kabs));
        // (an error of a few units of the smallest number is one of underflow, too)
        let unseen = ldexp(ke, ktop) <= 256.0 * TINY;
        let gain = if ke <= SMALL_GAIN * kt || unseen { 0.0 } else { relative(ke, ks) };
        // what K loses by underflow: at most the last bit of the subnormal numbers, in each part of each entry. This is
        // no reason to refuse, unless it can move the closed loop
        let kloss = sub(&ev.k, &scale_rc(&k, m, &minus(du), dc));
        let klost = kloss.iter().filter(|v| **v != T::default()).count();
        let kloss = if unseen { add(&units(&kloss), &kerr) } else { units(&kloss) };
        let mut moved = fro(&mul(&units(&self.b), &kloss, n, m, n, cancel)?);
        if let Some(ei) = &self.ei {
            moved *= fro(&ei.h);
        }
        let shaky = moved > 0.0 && !(ev.beta * moved * 2.0 * (1.0 + fro(&ev.f) + moved) <= MAX_ERROR);
        let gain_error = SLACK * ldexp(ke, ktop) + if klost > 0 || (ke > 0.0 && ldexp(ke, ktop) == 0.0) { TINY * (1.0 + (2.0 * klost as f64).sqrt()) } else { 0.0 };
        let out = Riccati { x, k, closed_loop: ev.w, residual, error_bound, gain_error, kappa: ev.kappa, steps: ev.steps };
        Ok(Candidate { out, x: ev.x, scaling: self.scaling.clone(), lost: shaky || relative(loss, size) > 0.5 * MAX_ERROR, gain: if shaky { f64::INFINITY } else { gain } })
    }

    /// The gain, the residual and the closed loop at X.
    fn at(&self, x: &Acc<T>, cancel: Cancel) -> Result<Point<T>, Error> {
        let (n, m) = (self.n, self.m);
        let discrete = self.discrete();
        // products to twice the working precision (src/acc.rs): X is exactly the matrix, or the sum of two, stored
        let mut xa = x.clone();
        xa.e = Some(vec![0.0; n * n]);
        let (aa, ba) = (Acc::with_error(&self.a, &self.la), Acc::with_error(&self.b, &self.lb));
        let ea = self.e.as_ref().map(|e| Acc::with_error(e, &self.le));
        let xe = match &ea {
            None => xa.clone(),
            Some(e) => xa.mul(e, n, n, n, cancel)?,
        };
        // N = B^H X E + S^H or B^H X A + S^H; R^ = R or R + B^H X B; K = R^-1 N
        let right = if discrete { xa.mul(&aa, n, n, n, cancel)? } else { xe.clone() };
        let bh = ba.ct(n, m);
        let nn = bh.mul(&right, m, n, n, cancel)?.plus(1.0, &Acc::with_error(&self.s, &self.ls).ct(n, m));
        let ra = if discrete { bh.mul(&xa.mul(&ba, n, n, m, cancel)?, m, n, m, cancel)?.plus(1.0, &self.r) } else { self.r.clone() };
        let mut rh = ra.round();
        hermitize(&mut rh, m);
        if !all_finite(&rh) {
            return Err(Error::NoStabilizingSolution);
        }
        let lu = Lu::new(rh.clone(), m, cancel)?;
        if lu.singular {
            return Err(Error::NoStabilizingSolution);
        }
        let units = |w: &[T]| -> Vec<f64> { w.iter().map(|v| v.abs()).collect() };
        // the inverse of R^, and what it is worth: |I - M R^| with all errors
        let ri = lu.solve(&identity(m), m, cancel)?;
        if !all_finite(&ri) {
            return Err(Error::NoStabilizingSolution);
        }
        let inverse = Checked::new(&Acc::tracked(&ri).mul(&ra, m, m, m, cancel)?.plus(-1.0, &Acc::tracked(&identity(m))), &rh, m);
        if !(inverse.q <= 0.5) {
            return Err(Error::NotCertified { kappa: f64::INFINITY }); // (R^ is singular to working precision)
        }
        // K as an unevaluated sum, refined with D = R^ K - N until D no longer matters
        let mut ka = Acc::tracked(&lu.solve(&nn.round(), n, cancel)?);
        let mut last = max_abs(&ka.h);
        let tiny = last * 2f64.powi(-90);
        let (rk, d, dk) = loop {
            let rk = ra.mul(&ka, m, m, n, cancel)?;
            let d = rk.clone().plus(-1.0, &nn);
            let dk = lu.solve(&d.round(), n, cancel)?;
            let step = max_abs(&dk);
            if step <= tiny || !(step <= 0.25 * last) {
                break (rk, d, dk);
            }
            last = step;
            // (K is what this sum rounds to: no error to track)
            ka = ka.untracked().plus(-1.0, &Acc::from(&dk));
            ka.e = Some(vec![0.0; m * n]);
        };
        let k = ka.round();
        let closed = aa.clone().plus(-1.0, &ba.mul(&ka, n, m, n, cancel)?);
        let acl = closed.round();
        // the residual in the form that is stationary in K:
        // A^H X E + E^H X A (or A^H X A - E^H X E) + Q - N^H K - K^H N + K^H R^ K - D^H R^^-1 D, D = R^ K - N
        let ax = aa.ct(n, n).mul(&right, n, n, n, cancel)?;
        let nk = nn.ct(m, n).mul(&ka, n, m, n, cancel)?;
        let krk = ka.ct(m, n).mul(&rk, n, m, n, cancel)?;
        let mut size = fro(&self.q.h) + 2.0 * fro(&nk.h) + fro(&krk.h) + fro(&ax.h);
        let mut res = ax.clone();
        if discrete {
            let exe = match &ea {
                None => xa.clone(),
                Some(e) => e.ct(n, n).mul(&xe, n, n, n, cancel)?,
            };
            size += fro(&exe.h);
            res = res.plus(-1.0, &exe);
        } else {
            size += fro(&ax.h);
            res = res.plus(1.0, &ax.ct(n, n));
        }
        res = res.plus(-1.0, &nk).plus(-1.0, &nk.ct(n, n)).plus(1.0, &krk).plus(1.0, &self.q);
        let last_term = ctmul(&d.round(), &dk, n, m, n, cancel)?;
        let errors = res.e.take().unwrap_or_else(|| vec![f64::INFINITY; n * n]);
        let mut res = sub(&res.round(), &last_term);
        hermitize(&mut res, n);
        // |R^^-1 D| with D's own error; the last term, |D|^T |R^^-1| |D|, is allowed for in full
        let dd: Vec<f64> = d.h.iter().zip(d.e.as_deref().unwrap_or_default()).map(|(v, e)| v.abs() + e).collect();
        let mut kerr = mul(&units(&ri), &dd, m, m, n, cancel)?;
        inverse.widen(&mut kerr, m);
        // (these products, and K itself, can underflow)
        for (col, d) in kerr.chunks_exact_mut(m.max(1)).zip(dd.chunks_exact(m.max(1))) {
            if d.iter().any(|&d| d > 0.0) {
                col.iter_mut().for_each(|e| *e += (m as f64 + 2.0) * TINY);
            }
        }
        let last_error = ctmul(&dd, &kerr, n, m, n, cancel)?;
        let mut allow = vec![0.0; n];
        for (p, ((e, f), w)) in errors.iter().zip(&last_error).zip(&res).enumerate() {
            let v = 0.5 * (e + f) + U * w.abs();
            allow[p % n] += v;
            allow[p / n] += v;
        }
        // (0 is exact only for X = 0, Q = 0, S = 0; otherwise numbers lost by underflow are allowed for)
        let exact = max_abs(&x.h) == 0.0 && max_abs(&res) == 0.0 && allow.iter().all(|&v| v == 0.0);
        if !exact {
            allow.iter_mut().for_each(|v| *v += 2f64.powi(-1000));
        }
        if !all_finite(&res) || !all_finite(&acl) || !all_finite(&allow) {
            return Err(Error::NoStabilizingSolution);
        }
        let residual = if size > 0.0 { fro(&res) / size } else { 0.0 };
        Ok(Point { k, kerr, res, allow, exact, residual, closed, acl, lu, inverse })
    }

    /// All that is known at X: `at`, and the numbers of the certificate.
    fn evaluate(&self, x: &Acc<T>, cancel: Cancel) -> Result<Eval<T>, Error> {
        let (n, m) = (self.n, self.m);
        let discrete = self.discrete();
        let Point { k, kerr, res, allow, exact, residual, closed, acl, lu, inverse } = self.at(x, cancel)?;
        let units = |w: &[T]| -> Vec<f64> { w.iter().map(|v| v.abs()).collect() };
        // with E eliminated: F = (A - B K) E^-1 and the residuals E^-H (.) E^-1
        // (E^-1 to twice the working precision too: the products cancel when E is ill-conditioned)
        let red = |w: &[T], sure: bool| -> Result<(Vec<T>, Vec<f64>), Error> {
            let Some(ei) = &self.ei else { return Ok((w.to_vec(), vec![0.0; n])) };
            let r = ei.ct(n, n).mul(&Acc::tracked(w).mul(ei, n, n, n, cancel)?, n, n, n, cancel)?;
            // the error as a diagonal matrix that bounds it
            let mut sums = vec![0.0; n];
            for (p, e) in r.e.as_deref().unwrap_or_default().iter().enumerate() {
                sums[p % n] += 0.5 * e;
                sums[p / n] += 0.5 * e;
            }
            let mut r = r.round();
            hermitize(&mut r, n);
            if !sure {
                for i in 0..n {
                    r[i + i * n] = r[i + i * n] + T::real(sums[i]);
                }
            }
            Ok((r, sums))
        };
        let f = match &self.ei {
            None => acl.clone(),
            Some(ei) => Acc::tracked(&acl).mul(ei, n, n, n, cancel)?.round(),
        };
        let Some(own) = Loop::new(&f, n, discrete, cancel)? else {
            return Err(Error::NoStabilizingSolution);
        };
        let (sf, ef) = (&own.sf, own.ef);
        // the solution D of F^H D + D F = -W or F^H D F - D = -W, in the Schur basis
        let lyap = |w: &[T]| own.solve(&ctmul(&sf.z, &mul(w, &sf.z, n, n, n, cancel)?, n, n, n, cancel)?, cancel);
        let diagonal = |d: &[f64]| -> Vec<T> { (0..n * n).map(|p| if p % n == p / n { T::real(d[p % n]) } else { T::default() }).collect() };
        let (w, more) = red(&res, true)?;
        let d1 = lyap(&w)?;
        let d2 = lyap(&add(&red(&diagonal(&allow), false)?.0, &diagonal(&more)))?;
        let mut p = lyap(&identity(n))?;
        let ev = T::herm_eigs(&p, n, cancel)?;
        let (least, beta) = (ev.first().copied().unwrap_or(1.0), ev.last().copied().unwrap_or(1.0));
        if !(least > 0.0) {
            return Err(Error::NotCertified { kappa: f64::INFINITY });
        }
        let (eta1, eta2) = (herm_norm(&d1, n, cancel)?, herm_norm(&d2, n, cancel)?);
        let rb = lu.solve(&ct(&self.b, n, m), n, cancel)?;
        let rs = lu.solve(&ct(&self.s, n, m), n, cancel)?;
        let mut g = mul(&self.b, &rb, n, m, n, cancel)?;
        hermitize(&mut g, n);
        if !all_finite(&g) || !all_finite(&rs) {
            return Err(Error::NoStabilizingSolution);
        }
        // (the added numbers are for products that underflow)
        let gamma = herm_norm(&g, n, cancel)? + f64::MIN_POSITIVE;
        // dF = (A - B K) E^-1 - Z T Z^H, the error of the closed loop as computed and decomposed, in the Schur basis
        let t = Acc::from(&scaled(&sf.t, ef));
        let za = Acc::from(&sf.z);
        let mut zt = za.mul(&t, n, n, n, cancel)?.mul(&za.ct(n, n), n, n, n, cancel)?;
        if let Some(e) = &self.e {
            zt = zt.mul(&Acc::from(e), n, n, n, cancel)?;
        }
        // (the errors of A - B K itself, and of E)
        let mut unsure = closed.e.as_deref().map_or(f64::INFINITY, |e| fro(e));
        if let Some(e) = &self.le {
            unsure += fro(&f) * fro(e);
        }
        let off = closed.untracked().plus(-1.0, &zt).round();
        let off = match &self.ei {
            None => off,
            Some(ei) => {
                let off = Acc::tracked(&off).mul(ei, n, n, n, cancel)?;
                unsure = unsure * fro(&ei.h) + off.e.as_deref().map_or(f64::INFINITY, |e| fro(e));
                off.round()
            }
        };
        let off = ctmul(&sf.z, &mul(&off, &sf.z, n, n, n, cancel)?, n, n, n, cancel)?;
        // the number kappa for ||F||^2 <= phi2, and theta >= ||L^-1|| ||L - L_true||
        let numbers = |beta: f64, phi2: f64, d: f64, gamma: f64, eta: f64| {
            let theta = beta * d * if discrete { 2.0 * phi2.sqrt() + d } else { 2.0 };
            if !(theta <= 0.5) {
                return (f64::INFINITY, theta);
            }
            let (be, et) = (beta / (1.0 - theta), eta / (1.0 - theta));
            (if discrete { f64::max(product(&[12.0, be, phi2, gamma, et]), product(&[4.0, gamma, et])) } else { product(&[4.0, be, gamma, et]) }, theta)
        };
        // (the triangular solves act like a further error of T, of a few units of rounding in each entry)
        let eta = eta1 + eta2;
        let (mut kappa, theta) = numbers(beta, (beta - 1.0).max(0.0), fro(&off) + unsure + SOLVES * U * fro(&t.h), gamma, eta);
        // ||X* - X|| <= eta + rest, and in the coordinates of P: X* - X within rest_p P of what is of first order
        let second = |eta: f64, kappa: f64, theta: f64| if kappa < 1.0 { eta * (kappa + theta) / (1.0 - theta) } else { f64::INFINITY };
        let rest = second(eta, kappa, theta);
        let (mut rest_p, mut bound_p, mut zl) = (f64::INFINITY, f64::INFINITY, None);
        // the same in the coordinates of P = L L^H: D -> L^-1 D L^-H, G -> L^H G L, F -> L^H F L^-H, ||F|| <= 1
        if let Some(l) = cholesky(&p, n, cancel)? {
            let lu = Lu::new(l.clone(), n, cancel)?;
            let inner = |d: &[T]| -> Result<f64, Error> {
                let mut d = lu.solve(&ct(&lu.solve(d, n, cancel)?, n, n), n, cancel)?;
                hermitize(&mut d, n);
                if all_finite(&d) { herm_norm(&d, n, cancel) } else { Ok(f64::INFINITY) }
            };
            let eta_p = inner(&d1)? + inner(&d2)?;
            let li = lu.solve(&identity(n), n, cancel)?;
            let off_p = fro(&lu.solve(&ctmul(&off, &l, n, n, n, cancel)?, n, cancel)?); // ||L^H dF L^-H|| = ||L^-1 dF^H L||
            let tl = ctmul(&units(&t.h), &units(&l), n, n, n, cancel)?;
            let rounding = SOLVES * U * fro(&mul(&units(&li), &tl, n, n, n, cancel)?);
            let off_p = off_p + unsure * fro(&l) * fro(&li) + rounding;
            let z = mul(&sf.z, &l, n, n, n, cancel)?;
            let mut gl = ctmul(&z, &mul(&g, &z, n, n, n, cancel)?, n, n, n, cancel)?;
            hermitize(&mut gl, n);
            if all_finite(&gl) {
                let gamma_p = herm_norm(&gl, n, cancel)? + f64::MIN_POSITIVE * beta.max(1.0);
                let (mut kappa_p, mut theta_p) = numbers(beta, 1.0, off_p, gamma_p, eta_p);
                if !(kappa.min(kappa_p) < 1.0) {
                    // ||P|| can be far above what it stands for here, ||L^-1(I)|| for the loop in these coordinates
                    let fp = ct(&lu.solve(&ctmul(&t.h, &l, n, n, n, cancel)?, n, cancel)?, n, n);
                    if let Some((beta_p, d)) = Loop::inverse_norm(&fp, n, discrete, cancel)? {
                        let off_p = off_p + rounding + d;
                        let size = herm_norm(&ctmul(&fp, &fp, n, n, n, cancel)?, n, cancel)?.sqrt() + off_p;
                        (kappa_p, theta_p) = numbers(beta_p, size * size, off_p, gamma_p, eta_p);
                    }
                }
                rest_p = second(eta_p, kappa_p, theta_p);
                bound_p = eta_p + rest_p;
                kappa = kappa.min(kappa_p);
                zl = Some(z);
            }
        }
        let bound = eta + rest.min(beta * rest_p);
        // from the Schur basis back
        let out = |d: &[T]| -> Result<Vec<T>, Error> {
            let mut d = mul(&mul(&sf.z, d, n, n, n, cancel)?, &ct(&sf.z, n, n), n, n, n, cancel)?;
            hermitize(&mut d, n);
            Ok(d)
        };
        let (delta, d2) = (out(&d1)?, out(&d2)?);
        p = out(&p)?;
        let w = sf.w.iter().map(|z| C64 { re: ldexp(z.re, ef), im: ldexp(z.im, ef) }).collect();
        Ok(Eval { x: x.clone(), k, delta, d2, p, w, residual, eta1, eta2, kappa, beta, bound, bound_p, rest, rest_p, exact, f, acl, rb, rs, zl, inverse, kerr, steps: 0 })
    }
}

/// The largest exponent of an entry of 2^r V 2^c (0 for V = 0).
fn entry_exponent<T: Scalar>(v: &[T], rows: usize, r: &[i32], c: &[i32]) -> i32 {
    let size = |p: usize| exponent(v[p].big()) + r[p % rows] + c[p / rows];
    (0..v.len()).filter(|&p| v[p].big() > 0.0).map(size).max().unwrap_or(0)
}

/// A product of nonnegative numbers that is not lost by underflow on the way, and not 0 unless a factor is.
fn product(f: &[f64]) -> f64 {
    if f.contains(&0.0) {
        return 0.0;
    }
    let (p, e) = f.iter().fold((1.0, 0), |(p, e), &x| (p * ldexp(x, -exponent(x)), e + exponent(x)));
    ldexp(p, e) + TINY
}

/// How good an approximate inverse M of R^ is: C = |I - M R^| satisfies C v <= q v for the positive vector v. For q < 1,
/// R^^-1 w = (I - (I - M R^))^-1 M w, so |R^^-1 w| <= y + q / (1 - q) max(y / v) v with y = |M w|.
struct Checked {
    v: Vec<f64>,
    q: f64,
}

impl Checked {
    /// from I - M R^ (or its negative) with its error; v = 1 or 1 / sqrt of the diagonal of R^, whichever gives the smaller q
    fn new<T: Scalar>(c: &Acc<T>, rh: &[T], m: usize) -> Checked {
        let ones = vec![1.0; m];
        let diagonal: Vec<f64> = (0..m).map(|i| 1.0 / rh[i + i * m].abs().sqrt()).map(|x| if x > 0.0 && x.is_finite() { x } else { 1.0 }).collect();
        let errors = c.e.as_deref().unwrap_or_default();
        let mut best = Checked { v: ones.clone(), q: f64::INFINITY };
        for v in [ones, diagonal] {
            let mut s = vec![0.0; m];
            for (p, ((h, l), e)) in c.h.iter().zip(&c.l).zip(errors).enumerate() {
                s[p % m] += (h.abs() + l.abs() + e) * v[p / m];
            }
            // (NaN counts as infinity)
            let q = s.iter().zip(&v).fold(0.0f64, |q, (s, v)| if s / v >= 0.0 { q.max(s / v) } else { f64::INFINITY });
            if q < best.q {
                best = Checked { v, q };
            }
        }
        best
    }
    /// Turns bounds of |M w|, column by column, into bounds of |R^^-1 w|.
    fn widen(&self, y: &mut [f64], m: usize) {
        if m > 0 {
            for col in y.chunks_exact_mut(m) {
                let t = col.iter().zip(&self.v).fold(0.0f64, |t, (y, v)| t.max(y / v)) * self.q / (1.0 - self.q);
                col.iter_mut().zip(&self.v).for_each(|(y, v)| *y += t * v);
            }
        }
    }
}

/// The error allowed for the triangular solves, in units of rounding of each entry of T.
const SOLVES: f64 = 4.0;
/// For the rounding errors of the norms and sums that make up the two error bounds.
const SLACK: f64 = 1.0001;
/// The most evaluations of the residual.
const MAX_STEPS: usize = 20;
/// Newton's method stops when its step is below this many units of rounding of X.
const ENOUGH: f64 = 4.0;
/// ... and, where X is a sum of two, kappa is at most this or the step is within the rounding errors.
const SMALL_KAPPA: f64 = 1e-6;
/// The largest relative error bound returned.
const MAX_ERROR: f64 = 1e-3;
/// An answer with larger error bounds of X or K is refined once more, all states scaled alike.
const GOOD: f64 = 1e-12;
const GOOD_GAIN: f64 = 1e-6;
/// An error of K this small against the products that K is the sum of is accepted even if K itself is smaller still.
const SMALL_GAIN: f64 = 1e-12;

/// A stable closed loop F = Z T Z^H 2^ef, and the operator D -> F^H D + D F or F^H D F - D in the basis Z.
struct Loop<T> {
    sf: SchurForm<T>,
    ef: i32,
    op: TriOp<T>,
    n: usize,
    lift: i32,
}

impl<T: AccScalar> Loop<T> {
    /// None if F is not stable
    fn new(f: &[T], n: usize, discrete: bool, cancel: Cancel) -> Result<Option<Loop<T>>, Error> {
        let ef = if discrete { exponent(max_abs(f)).max(0) } else { exponent(max_abs(f)) };
        let sf = T::schur(&scaled(f, -ef), n, cancel)?;
        let stable = |w: &C64| if discrete { w.re.hypot(w.im) < ldexp(1.0, -ef) } else { w.re < 0.0 };
        if !sf.w.iter().all(stable) {
            return Ok(None);
        }
        let kind = if discrete { Kind::Stein { tau: ldexp(1.0, -2 * ef) } } else { Kind::Sylvester };
        let op = TriOp::new(kind, flip_ct(&sf.t, n), n, sf.t.clone(), n);
        let lift = if discrete { -2 * ef } else { -ef };
        Ok(Some(Loop { sf, ef, op, n, lift }))
    }
    /// D with F^H D + D F = -G or F^H D F - D = -G, both in the basis Z
    fn solve(&self, g: &[T], cancel: Cancel) -> Result<Vec<T>, Error> {
        let mut g = g.to_vec();
        g.iter_mut().for_each(|v| *v = -*v);
        flip_rows(&mut g, self.n);
        let mut d = self.op.solve_any(&scaled(&g, self.lift), cancel).map_err(|e| match e {
            Error::Cancelled => e,
            _ => Error::NotCertified { kappa: f64::INFINITY },
        })?;
        flip_rows(&mut d, self.n);
        hermitize(&mut d, self.n);
        Ok(d)
    }
    /// ||D|| for G = I, and a bound of the change of F that the computation stands for; None if that fails
    fn inverse_norm(f: &[T], n: usize, discrete: bool, cancel: Cancel) -> Result<Option<(f64, f64)>, Error> {
        if !all_finite(f) {
            return Ok(None);
        }
        let Some(own) = Loop::new(f, n, discrete, cancel)? else { return Ok(None) };
        let d = match own.solve(&identity(n), cancel) {
            Ok(d) => herm_norm(&d, n, cancel)?,
            Err(Error::Cancelled) => return Err(Error::Cancelled),
            Err(_) => return Ok(None),
        };
        let (z, t) = (&own.sf.z, scaled(&own.sf.t, own.ef));
        let back = mul(&mul(z, &t, n, n, n, cancel)?, &ct(z, n, n), n, n, n, cancel)?;
        Ok(Some((d, fro(&sub(f, &back)) + (n as f64 + SOLVES) * U * fro(&t))))
    }
}

/// The equation at one X.
struct Point<T> {
    k: Vec<T>,
    kerr: Vec<f64>,
    res: Vec<T>,
    /// a diagonal matrix that bounds the error of `res`
    allow: Vec<f64>,
    exact: bool,
    residual: f64,
    /// A - B K, with its error and rounded
    closed: Acc<T>,
    acl: Vec<T>,
    lu: Lu<T>,
    inverse: Checked,
}

struct Eval<T> {
    x: Acc<T>,
    k: Vec<T>,
    /// Newton's step, what is of first order in X* - X
    delta: Vec<T>,
    /// positive semidefinite: what the rounding errors of the residual can do to X
    d2: Vec<T>,
    p: Vec<T>,
    w: Vec<C64>,
    residual: f64,
    eta1: f64,
    eta2: f64,
    kappa: f64,
    /// ||P||
    beta: f64,
    /// ||X* - X|| <= bound, and in the coordinates of P <= bound_p, when kappa < 1
    bound: f64,
    bound_p: f64,
    /// X* - X - (first order and rounding) is at most rest I, and at most rest_p P
    rest: f64,
    rest_p: f64,
    /// X = 0 solves the equation exactly
    exact: bool,
    /// the closed loop (A - B K) E^-1, and A - B K
    f: Vec<T>,
    acl: Vec<T>,
    /// R^^-1 B^H, R^^-1 S^H
    rb: Vec<T>,
    rs: Vec<T>,
    /// Z L, where P = Z L (Z L)^H
    zl: Option<Vec<T>>,
    inverse: Checked,
    /// a bound of |K - R^^-1 N|
    kerr: Vec<f64>,
    steps: usize,
}

impl<T: AccScalar> Eval<T> {
    /// X after Newton's step
    fn next(&self) -> Acc<T> {
        self.x.clone().plus(1.0, &Acc::from(&self.delta))
    }
}
