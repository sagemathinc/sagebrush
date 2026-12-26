//! Polynomial least squares (engine/algo-polyfit-lsq-polyfit), for lib/_packs/polyfit_lsq_polyfit.py.

use algohost::*;
use lsq_polyfit::{matlab_polyfit, numpy_series_fit, polyval_delta, Basis, Cov, Options, RankDeficient, Scalar, C64};

fn code(e: lsq_polyfit::Error) -> i32 {
    use lsq_polyfit::Error::*;
    match e {
        Cancelled => STOPPED,
        Dimension => own(0),
        Empty => own(1),
        Degrees => own(2),
        TooClose => own(3),
        NotFinite => own(4),
        Domain => own(5),
        Rcond => own(6),
        TooLarge => own(7),
        Range => own(8),
        NoConvergence => own(9),
    }
}

/// Numbers as the pack takes them, real or complex, from an array of real parts and one of imaginary parts.
trait Parts: Scalar {
    fn join(re: Vec<f64>, im: Option<Vec<f64>>) -> Result<Vec<Self>, i32>;
    /// The real parts, and the imaginary ones of complex numbers.
    fn split(v: Vec<Self>) -> (Vec<f64>, Option<Vec<f64>>);
}
impl Parts for f64 {
    fn join(re: Vec<f64>, im: Option<Vec<f64>>) -> Result<Vec<f64>, i32> {
        if im.is_none() { Ok(re) } else { Err(HOST) }
    }
    fn split(v: Vec<f64>) -> (Vec<f64>, Option<Vec<f64>>) {
        (v, None)
    }
}
impl Parts for C64 {
    fn join(re: Vec<f64>, im: Option<Vec<f64>>) -> Result<Vec<C64>, i32> {
        match im {
            None => Ok(re.into_iter().map(|a| C64::new(a, 0.0)).collect()),
            Some(im) if im.len() == re.len() => Ok(re.into_iter().zip(im).map(|(a, b)| C64::new(a, b)).collect()),
            _ => Err(HOST),
        }
    }
    fn split(v: Vec<C64>) -> (Vec<f64>, Option<Vec<f64>>) {
        let im = v.iter().map(|z| z.im).collect();
        (v.iter().map(|z| z.re).collect(), Some(im))
    }
}

/// The next result: numbers in a shape, for complex ones the real and then the imaginary parts.
fn give<S: Parts>(call: &mut Call, v: Vec<S>, shape: &[usize]) -> Result<(), i32> {
    let (re, im) = S::split(v);
    let whole: Vec<usize> = im.iter().map(|_| 2).chain(shape.iter().copied()).collect();
    let all = match im {
        None => re,
        Some(im) => [re, im].concat(),
    };
    call.give(Array::F64(all), &whole)
}

/// Whether a call computes with complex numbers: one of its arrays of imaginary parts is there.
fn complex(call: &mut Call, parts: &[usize]) -> Result<(bool, Vec<Option<Vec<f64>>>), i32> {
    let taken = parts.iter().map(|&i| call.f64s_or_none(i)).collect::<Result<Vec<_>, _>>()?;
    Ok((taken.iter().any(Option::is_some), taken))
}

/// What a fit needs: m nodes (`used` of them with a weight other than 0), p coefficients, the highest degree n, q columns
/// of y, `s` bytes a node (8, or 16 if x is complex) and `t` a number of the results (16 if x or y is complex).
///
/// With k = min(m, n + 1), and in pairs of numbers (2 s bytes), as src/space.rs, numpy.rs, matlab.rs, cut.rs have them:
/// - the orthonormal polynomials on the nodes, m k;
/// - the caller's data once more, up to 16 numbers a node beside its q columns: x three times, w twice, two working
///   columns at a time, and up to 7 numbers where a basis function is evaluated node by node;
/// - matrices of k rows: the basis in the q_k three times (n + 1 columns), and the matrices of the singular values'
///   and the cut's computation, 24 of p columns and 20 of k;
/// - the right-hand sides in the q_k and the coefficients with exponents and errors: 8 (k + p) for each;
/// - 100 bytes a degree for the recurrence and the table of distinct nodes.
///
/// Where the long arithmetic may be asked (`affordable` in src/deep.rs: (m + 2 p) p (p + q) <= 2^23, a quarter of it for
/// complex nodes), its numbers of 176 bytes besides, twice that if complex: the basis on the nodes three times and the
/// reflections of its QR factorisation in a vector that grows (3), y and what is made of it (4), 12 p x p matrices.
fn fit_need(m: f64, used: f64, p: f64, n: f64, q: f64, s: f64, t: f64) -> f64 {
    let (k, parts) = (m.min(n + 1.0), if t > s { 2.0 * q } else { q });
    let wide = 2.0 * s;
    let short = wide * m * k + s * m * (16.0 + 2.0 * parts) + t * m * (1.0 + q) + wide * k * (3.0 * (n + 1.0) + 24.0 * p + 20.0 * k) + 8.0 * wide * parts * (k + p) + 100.0 * (n + 1.0);
    let affordable = (used + 2.0 * p) * p * (p + parts) * (if s > 8.0 { 4.0 } else { 1.0 }) <= (1u32 << 23) as f64;
    let long = if affordable { 22.0 * s * (6.0 * used * p + 4.0 * used * parts + 12.0 * p * p + 6.0 * p * parts) } else { 0.0 };
    short + long
}

/// The largest array of such a fit.
fn fit_largest(m: f64, used: f64, p: f64, n: f64, q: f64, s: f64, t: f64) -> f64 {
    let k = m.min(n + 1.0);
    let long = (used + 2.0 * p) * p * (p + q) <= (1u32 << 23) as f64;
    (s * m * k).max(t * m * q).max(5.0 * s * k * (n + 1.0)).max(t * p * q * 2.0).max(if long { 44.0 * s * used * p.max(2.0 * q) } else { 0.0 })
}

fn size(imaginary: f64) -> f64 {
    if imaginary > 0.0 { 16.0 } else { 8.0 }
}

/// Coefficients by NumPy's rule: the columns scaled to norm 1, singular values up to rcond times the largest cut.
/// Arrays: x and y (a column of y after the other), each its real and its imaginary parts or None; w or None; the degrees
/// (uint32).  Numbers: the basis (0 powers, 1 Chebyshev, 2 Legendre, 3 Laguerre, 4 Hermite, 5 HermiteE), rcond, the
/// columns of y, 1 for the covariance times chi2 / (m - p) or 2 without that factor, how many weights aren't 0, the
/// highest degree, how many degrees differ.  Results, complex ones with a first axis of 2 for the parts: coefficients
/// (columns of y, highest degree + 1), [rank, 1 if they are precise], singular values, the residual sums (none where NumPy has
/// none), and if asked for and known: the covariance's base (p, p) and its factor for each column.
pub const FIT: Kernel = Kernel {
    name: "polyfit",
    what: "The polynomial fit",
    need: |x, len| {
        let (&[_, _, q, cov, used, n, p], &[m, xi, _, yi, ..]) = (x, len) else { return Need::default() };
        let (s, t) = (size(xi), size(xi + yi));
        let results = t * (q * (n + 1.0) + if cov > 0.0 { p * p } else { 0.0 }) + 8.0 * (m.min(p) + 2.0 * q + 2.0);
        Need {
            // (the results twice more, as they are put together)
            work: fit_need(m, used, p, n, q, s, t) + 3.0 * results,
            largest: fit_largest(m, used, p, n, q, s, t).max(results),
            results,
        }
    },
    run: |call| {
        let (is_complex, parts) = complex(call, &[1, 3])?;
        if is_complex { fit::<C64>(call, parts) } else { fit::<f64>(call, parts) }
    },
};

fn fit<S: Parts>(call: &mut Call, mut imaginary: Vec<Option<Vec<f64>>>) -> Result<(), i32> {
    let [basis, rcond, columns, cov, _, highest, distinct] = call.numbers()?;
    let (yi, xi) = (imaginary.pop().flatten(), imaginary.pop().flatten());
    let (x, y) = (S::join(call.f64s(0)?, xi)?, S::join(call.f64s(2)?, yi)?);
    let (w, degrees) = (call.f64s_or_none(4)?, call.u32s(5)?);
    let degrees: Vec<usize> = degrees.into_iter().map(|d| d as usize).collect();
    let basis = *[Basis::Power, Basis::Chebyshev, Basis::Legendre, Basis::Laguerre, Basis::Hermite, Basis::HermiteE].get(basis as usize).ok_or(HOST)?;
    let cov = *[Cov::None, Cov::Scaled, Cov::Unscaled].get(cov as usize).ok_or(HOST)?;
    let (q, n, p) = (columns as usize, highest as usize, distinct as usize);
    // (what `need` was told)
    if degrees.iter().max() != Some(&n) || p > degrees.len() {
        return Err(HOST);
    }
    let same = [S::new(-1.0, 0.0), S::new(1.0, 0.0)]; // (equal domain and window: x as it is)
    let options = Options { rcond: Some(rcond), w: w.as_deref(), cov };
    let fit = numpy_series_fit(basis, &x, &y, q, &degrees, Some(same), Some(same), &options, &stop).map_err(code)?.fit;
    drop((x, y));
    give(call, fit.coef, &[q, n + 1])?;
    call.give_f64s(vec![fit.rank as f64, fit.precise as u32 as f64])?;
    call.give_f64s(fit.singular_values)?;
    call.give_f64s(fit.residuals.unwrap_or_default())?;
    if let Ok(c) = fit.cov {
        // (Hermitian, by columns: the transpose is the conjugate, so it is transposed for a matrix by rows)
        let mut base = c.base;
        for i in 0..p {
            for j in 0..i {
                base.swap(i * p + j, j * p + i);
            }
        }
        give(call, base, &[p, p])?;
        call.give_f64s(c.factor)?;
    }
    Ok(())
}

/// MATLAB's polyfit: the minimiser, however ill-conditioned, with S and mu.  Arrays: x and y as above.  Numbers: the
/// degree, 1 to centre and scale x.  Results: p, highest power first; R by columns, one in each row; [R's rows, normr,
/// rsquared, the real and imaginary parts of mu(1), mu(2), 1 if fewer nodes differ than there are coefficients, 1 if the powers
/// are dependent to about working precision, 1 if all nodes are equal and were to be scaled, 1 if p is precise].
pub const MATLAB: Kernel = Kernel {
    name: "matlab-polyfit",
    what: "polyfit",
    need: |x, len| {
        let (&[n, _], &[m, xi, _, yi]) = (x, len) else { return Need::default() };
        let (s, t, p) = (size(xi), size(xi + yi), n + 1.0);
        // (R; for data that aren't finite it is NaN and square, up to 1024)
        let results = t * (p * m.min(p).max(p.min(1024.0)) + p) + 80.0;
        Need {
            work: fit_need(m, m, p, n, 1.0, s, t) + 3.0 * results,
            largest: fit_largest(m, m, p, n, 1.0, s, t).max(results),
            results,
        }
    },
    run: |call| {
        let (is_complex, parts) = complex(call, &[1, 3])?;
        if is_complex { matlab::<C64>(call, parts) } else { matlab::<f64>(call, parts) }
    },
};

fn matlab<S: Parts>(call: &mut Call, mut imaginary: Vec<Option<Vec<f64>>>) -> Result<(), i32> {
    let [n, normalize] = call.numbers()?;
    let (yi, xi) = (imaginary.pop().flatten(), imaginary.pop().flatten());
    let (x, y) = (S::join(call.f64s(0)?, xi)?, S::join(call.f64s(2)?, yi)?);
    let fit = matlab_polyfit(&x, &y, n as usize, normalize != 0.0, RankDeficient::Basic, &stop).map_err(code)?;
    let (p, rows, mu) = (fit.p.len(), fit.s.rows, fit.mu.0.parts());
    let flags = [fit.rank_deficient, fit.ill_conditioned, fit.degenerate_scale, fit.precise].map(|b| b as u32 as f64);
    let known = [rows as f64, fit.s.normr, fit.s.rsquared, mu.0, mu.1, fit.mu.1];
    give(call, fit.p, &[p])?;
    give(call, fit.s.r, &[p, rows])?;
    call.give_f64s([&known[..], &flags].concat())
}

/// The error estimate delta of `[y, delta] = polyval(p, x, S, mu)`, from S.  Arrays: p and x as above, R (by columns, n x n)
/// likewise.  Numbers: S.df, S.normr, the parts of mu(1), mu(2).  Results: delta; how far it may be off through the
/// rounding of R, infinite if it may have no digit.
pub const DELTA: Kernel = Kernel {
    name: "polyval-delta",
    what: "polyval's delta",
    // (R in pairs of numbers, a few vectors of n, and for each point its value and two results; complex copies of the arrays)
    need: |_, len| {
        let &[n, pi, x, xi, r, ri] = len else { return Need::default() };
        let s = size(pi + xi + ri);
        Need { work: 3.0 * s * r + 16.0 * s * n + (4.0 * s + 32.0) * x, largest: (2.0 * s * r).max(s * x), results: 16.0 * x }
    },
    run: |call| {
        let (is_complex, parts) = complex(call, &[1, 3, 5])?;
        if is_complex { delta::<C64>(call, parts) } else { delta::<f64>(call, parts) }
    },
};

fn delta<S: Parts>(call: &mut Call, mut imaginary: Vec<Option<Vec<f64>>>) -> Result<(), i32> {
    let [df, normr, re, im, sd] = call.numbers()?;
    let (ri, xi, pi) = (imaginary.pop().flatten(), imaginary.pop().flatten(), imaginary.pop().flatten());
    let (p, x, r) = (S::join(call.f64s(0)?, pi)?, S::join(call.f64s(2)?, xi)?, S::join(call.f64s(4)?, ri)?);
    let (_, delta, error) = polyval_delta(&p, &x, &r, df as usize, normr, (S::new(re, im), sd), &stop).map_err(code)?;
    call.give_f64s(delta)?;
    call.give_f64s(error)
}
