//! AAA rational approximation (engine/algo-rational-aaa), for lib/_packs/rational_aaa.py.
//!
//! Complex arrays come and go as float64 with real and imaginary parts in turn.

use ::aaa::{AaaError, CleanUp, Fit, Options, Rational, Scalar, C64};
use algohost::*;

fn code(e: AaaError) -> i32 {
    use AaaError::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        // (the Python file checks the options and makes the arrays)
        Length { .. } | Option(_) => HOST,
        TooFew => own(0),
        NotFinite { .. } => own(1),
        Duplicate { .. } => own(2),
        Spread { .. } => own(3),
        NoWeight => own(4),
        Range => own(5),
        NoConvergence => own(6),
    }
}

/// A sample's or weight's number, and how it lies in an array.
trait Number: Scalar {
    const PARTS: usize;
    fn read(v: &[f64]) -> Self;
    fn write(self, out: &mut Vec<f64>);
}

impl Number for f64 {
    const PARTS: usize = 1;
    fn read(v: &[f64]) -> f64 {
        v[0]
    }
    fn write(self, out: &mut Vec<f64>) {
        out.push(self);
    }
}

impl Number for C64 {
    const PARTS: usize = 2;
    fn read(v: &[f64]) -> C64 {
        C64::new(v[0], v[1])
    }
    fn write(self, out: &mut Vec<f64>) {
        out.extend([self.re, self.im]);
    }
}

fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

fn numbers<T: Number>(call: &mut Call, i: usize) -> Result<Vec<T>, i32> {
    let v = call.f64s(i)?;
    let mut out = room(v.len() / T::PARTS)?;
    for v in v.chunks(T::PARTS << 18) {
        if stop() {
            return Err(STOPPED);
        }
        out.extend(v.chunks_exact(T::PARTS).map(T::read));
    }
    Ok(out)
}

fn give<T: Number>(call: &mut Call, x: &[T]) -> Result<(), i32> {
    let mut out = room(x.len() * T::PARTS)?;
    x.iter().for_each(|x| x.write(&mut out));
    call.give_f64s(out)
}

/// The samples of arrays 0 and 1, sorted and without those SciPy leaves out.
fn samples<T: Number>(call: &mut Call) -> Result<(Vec<T>, Vec<T>), i32> {
    let (x, y) = (numbers::<T>(call, 0)?, numbers::<T>(call, 1)?);
    ::aaa::scipy_samples(&x, &y, &stop).map_err(code)
}

/// The results of FIT and CLEAN.
fn give_fit<T: Number>(call: &mut Call, fit: Fit<T>) -> Result<(), i32> {
    let (what, n) = match fit.clean_up {
        CleanUp::NotRun | CleanUp::Clean => (0, 0),
        CleanUp::Removed(n) => (1, n),
        CleanUp::Undone(n) => (2, n),
        CleanUp::Failed => (3, 0),
    };
    call.give_u32s(fit.support)?;
    give(call, fit.r.points())?;
    give(call, fit.r.values())?;
    give(call, fit.r.weights())?;
    call.give_f64s(fit.errors)?;
    call.give_f64s(vec![fit.reached as u32 as f64, what as f64, n as f64])
}

/// What the poles of a form with m support points need (roots.rs): the pencil, 2 matrices of 16 byte numbers; the polynomials
/// that take out the roots at infinity, one of 32 byte numbers; and lists of m entries, of below 5000 bytes in all.
fn roots_need(m: f64) -> f64 {
    64.0 * m * m + 5000.0 * m
}

/// Beside the matrix, a fit of n samples with m support points (numbers of s bytes) has: the samples as numbers of their own,
/// sorted, and scaled (6 s n), a reflection (s n), the sort's two lists of indices (8 n), the errors twice (16 n) and two lists
/// of marks (2 n); R, R^H or its rotations, R in its columns' order, and room as large again for the pieces the smaller ones of
/// the steps before left (6 s m^2); and the poles for the clean-up.
fn fit_need(n: f64, m: f64, s: f64) -> Need {
    let matrix = s * m * (n - m).max(1.0);
    Need {
        work: matrix + (7.0 * s + 26.0) * n + 6.0 * s * m * m + roots_need(m),
        largest: matrix.max(s * n).max(32.0 * m * m),
        results: (3.0 * s + 12.0) * m,
    }
}

fn fit<T: Number>(call: &mut Call, options: Options) -> Result<(), i32> {
    let (z, f) = samples::<T>(call)?;
    let fit = ::aaa::aaa(&z, &f, options, &stop).map_err(code)?;
    give_fit(call, fit)
}

/// The approximation.  Arrays: the points (finite) and the values.  Numbers: 1 if both are complex, the most support points,
/// the tolerance, that of the clean-up (NaN: none).  Results: which samples are support points (numbers among the sorted
/// samples), their points, values and weights, the error after each step, [1 if the steps reached the tolerance, the clean-up
/// (0 nothing found, 1 removed, 2 found but kept, 3 the poles weren't found), how many].
pub const FIT: Kernel = Kernel {
    name: "aaa",
    what: "AAA approximation",
    need: |x, len| {
        let (&[complex, most, ..], &[n, ..]) = (x, len) else { return Need::default() };
        let n = n / (1.0 + complex);
        fit_need(n, most.min((n / 2.0).ceil()).max(1.0), 8.0 * (1.0 + complex))
    },
    run: |call| {
        let [complex, most, tol, clean] = call.numbers()?;
        let options = Options { tol, mmax: most as usize, clean_up: (!clean.is_nan()).then_some(clean) };
        if complex != 0.0 { fit::<C64>(call, options) } else { fit::<f64>(call, options) }
    },
};

fn clean<T: Number>(call: &mut Call, options: Options) -> Result<(), i32> {
    let support: Vec<usize> = call.u32s(2)?.into_iter().map(|s| s as usize).collect();
    let weights = numbers::<T>(call, 3)?;
    let (z, f) = samples::<T>(call)?;
    let fit = ::aaa::clean_up(&z, &f, &support, &weights, options, &stop).map_err(code)?;
    give_fit(call, fit)
}

/// The clean-up alone.  Arrays: the points and values as for `aaa`, the numbers of the support points, their weights.  Numbers:
/// 1 if complex, the tolerance, that of the clean-up.  Results: those of `aaa`, without errors.
pub const CLEAN: Kernel = Kernel {
    name: "clean",
    what: "AAA clean-up",
    need: |x, len| {
        let (&[complex, ..], &[n, _, m, _]) = (x, len) else { return Need::default() };
        fit_need(n / (1.0 + complex), m.max(1.0), 8.0 * (1.0 + complex))
    },
    run: |call| {
        let [complex, tol, clean_up] = call.numbers()?;
        let options = Options { tol, mmax: 1, clean_up: Some(clean_up) };
        if complex != 0.0 { clean::<C64>(call, options) } else { clean::<f64>(call, options) }
    },
};

/// The form of arrays 0 to 2.
fn form<T: Number>(call: &mut Call) -> Result<Rational<T>, i32> {
    let (z, f, w) = (numbers::<T>(call, 0)?, numbers::<T>(call, 1)?, numbers::<T>(call, 2)?);
    Rational::new_polled(&z, &f, &w, &stop).map_err(code)
}

fn values<X: Number, Y: Number>(call: &mut Call, m: usize, r: impl Fn(X) -> Y) -> Result<(), i32> {
    let x = call.f64s(3)?;
    let mut out = room(x.len() / X::PARTS * Y::PARTS)?;
    // (a value takes some ten operations a support point)
    let every = ((1 << 17) / m).max(1);
    for (i, x) in x.chunks_exact(X::PARTS).enumerate() {
        if i % every == 0 && stop() {
            return Err(STOPPED);
        }
        r(X::read(x)).write(&mut out);
    }
    call.give_f64s(out)
}

/// Values of an approximation.  Arrays: the support points, values and weights, and the points.  Numbers: 1 if the first three
/// are complex, 1 if the points are (they must be where the others are).  Result: the values, complex where the points are.
pub const VALUES: Kernel = Kernel {
    name: "values",
    what: "AAA values",
    // (the form: 3 arrays as given, 7 in it, 3 while they are picked, and a sorted list)
    need: |_, len| {
        let &[m, _, _, x] = len else { return Need::default() };
        Need { work: 8.0 * x + 120.0 * m, largest: 8.0 * x.max(m), results: 8.0 * x }
    },
    run: |call| {
        let [complex, complex_points] = call.numbers()?;
        if complex != 0.0 {
            let r = form::<C64>(call)?;
            return values(call, r.points().len(), |x: C64| r.eval(x));
        }
        let r = form::<f64>(call)?;
        if complex_points != 0.0 { values(call, r.points().len(), |x: C64| r.eval_complex(x).value) } else { values(call, r.points().len(), |x: f64| r.eval(x)) }
    },
};

fn roots<T: Number>(call: &mut Call, zeros: bool) -> Result<(), i32> {
    let r = form::<T>(call)?;
    if zeros {
        let list = r.zeros(&stop).map_err(code)?.list;
        return give(call, &list.iter().map(|z| z.value).collect::<Vec<_>>());
    }
    let list = r.poles(&stop).map_err(code)?.list;
    give(call, &list.iter().map(|p| p.value).collect::<Vec<_>>())?;
    give(call, &list.iter().map(|p| p.residue).collect::<Vec<_>>())
}

/// The poles and their residues, or the zeros.  Arrays: the support points, values and weights.  Numbers: 1 if they are complex,
/// 1 for the zeros.  Results, complex: the poles and the residues, or the zeros.
pub const ROOTS: Kernel = Kernel {
    name: "roots",
    what: "AAA poles and zeros",
    need: |x, len| {
        let (&[complex, _], &[m, ..]) = (x, len) else { return Need::default() };
        let m = m / (1.0 + complex);
        Need { work: roots_need(m) + 240.0 * m, largest: 32.0 * m * m + 96.0 * m, results: 32.0 * m }
    },
    run: |call| {
        let [complex, zeros] = call.numbers()?;
        if complex != 0.0 { roots::<C64>(call, zeros != 0.0) } else { roots::<f64>(call, zeros != 0.0) }
    },
};
