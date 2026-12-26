//! Numerical differentiation and difference weights (engine/algo-approx-taylor-diff), for lib/_packs/approx_taylor_diff.py.

use algohost::*;
use taylor_diff::{Complex, Direction, Error, Matrix, Options, Scheme, Status};

fn code<E>(e: Error<E>) -> i32 {
    match e {
        // (a function that raised: the host kept its exception)
        Error::Cancelled | Error::Callback(_) => STOPPED,
        Error::Empty => own(0),
        Error::NotFinite => own(1),
        Error::Duplicate(..) => own(2),
        Error::TooFewPoints => own(3),
        Error::Order => own(4),
        Error::Size => own(5),
        Error::Range => own(6),
        Error::Precision => own(7),
        Error::Bounds => own(8),
        Error::Option(_) => own(9),
    }
}

/// The options that `derivative`, `jacobian` and `hessian` share; the bounds are the interval of a derivative.
fn options([scale, direction, rtol, atol, noise, max_levels]: [f64; 6], lower: f64, upper: f64) -> Result<Options, i32> {
    use Direction::*;
    Ok(Options {
        scale: (!scale.is_nan()).then_some(scale),
        lower,
        upper,
        direction: *[Auto, Central, Forward, Backward].get(direction as usize).ok_or(HOST)?,
        rtol,
        atol,
        noise,
        max_levels: max_levels as usize,
    })
}

fn status(s: Status) -> u32 {
    match s {
        Status::Converged => 0,
        Status::NoiseLimit => 1,
        Status::MaxLevels => 2,
        Status::Inconsistent => 3,
        Status::NotSmooth => 4,
        Status::Unresolved => 5,
        Status::NonFinite => 6,
    }
}

/// The caller's function at x, for `out.len()` numbers.
fn ask(x: &[f64], out: &mut [f64]) -> Result<(), ()> {
    callback(0, x, 1, out).ok_or(())
}

/// The most bytes that `Line::run` (src/line.rs) holds for a function of n outputs with at most `levels` steps in a search.
///
/// A search has r rows, of which each has a step 2^e of its own: at most levels and a half (it may start again at |x|), and never
/// more than the exponents of the doubles.  It keeps, for each output: its rows (`State::all`, 64 bytes each, with 14 to
/// spare); f at six places of a row whose result is checked (`Shared::places`: 6 times a value and two magnitudes);
/// max(256, 2048/n) values from further out, twice for a mixed derivative (`Shared::beyond`, `KEPT`); up to 16 `Row`s of 120
/// bytes; and `State`, the `Probe`s at 9 distances, results and the values in hand, together under 5000 bytes.  And
/// for each array of a value or its magnitudes, and its place in a list that grows by doubling, 160 bytes.
fn line(n: f64, levels: f64) -> f64 {
    let (rows, kept) = ((1.5 * levels).min(2100.0) + 16.0, 2.0 * (2048.0 / n.max(1.0)).max(256.0));
    n * (64.0 * rows + 6.0 * 24.0 * rows + 24.0 * kept + 16.0 * 120.0 + 5000.0) + 160.0 * (6.0 * rows + kept) + 65536.0
}
/// The largest of these arrays: the outputs' `State`s, under 1000 bytes each.
fn widest(n: f64, levels: f64) -> f64 {
    (1000.0 * n).max(64.0 * (1.5 * levels).min(2100.0) + 1024.0)
}

/// Weights w_kj with sum_j w_kj p(x_j) = p^(k)(z), k = 0..=m, for every polynomial p of a degree below the number of nodes.
/// Array: the nodes.  Numbers: z, m, 1 if a repeated node stands for the derivatives there.  Results, a row for each k: the
/// weights, and for each a proved bound of its error.
pub const WEIGHTS: Kernel = Kernel {
    name: "difference-weights",
    what: "Finite-difference weights",
    // (`build` in src/weights.rs, with 24 bytes for a number and its bound, n nodes and w = m + 1 orders: the products before
    // and after each node, 48 n w; weights and bounds, 16 n w; the order of the nodes, their groups, coordinates, differences and
    // exponents, 80 n at most; six rows of w, and three as long as a node's repeats, 24 each, beside k!)
    need: |x, len| {
        let (&[_, m, _], &[n]) = (x, len) else { return Need::default() };
        let w = m + 1.0;
        Need { work: 64.0 * n * w + 160.0 * n + 180.0 * w + 4096.0, largest: 24.0 * n * w, results: 16.0 * n * w }
    },
    run: |call| {
        let [z, m, repeated] = call.numbers()?;
        let (x, m) = (call.f64s(0)?, m as usize);
        let build = if repeated != 0.0 { taylor_diff::hermite_weights } else { taylor_diff::fd_weights };
        let (weights, bounds) = build(z, &x, m, &stop).map_err(code)?.into_parts();
        call.give(Array::F64(weights), &[m + 1, x.len()])?;
        call.give(Array::F64(bounds), &[m + 1, x.len()])
    },
};

/// The derivative of order k <= 8.  Numbers: x, k, the interval, then those of `options` (scale NaN: none).  Function: f.
/// Result: [value, error, status, 0 central 1 forward 2 backward, the smallest step, evaluations].
pub const DERIVATIVE: Kernel = Kernel {
    name: "derivative",
    what: "Numerical differentiation",
    need: |x, _| {
        let &[.., levels] = x else { return Need::default() };
        Need { work: line(1.0, levels), largest: widest(1.0, levels), results: 48.0 }
    },
    run: |call| {
        let [x, k, lower, upper, o @ ..] = call.numbers::<10>()?;
        let mut f = |y: f64| {
            let mut v = [f64::NAN];
            ask(&[y], &mut v).map(|()| v[0])
        };
        let r = taylor_diff::derivative(&mut f, x, k as usize, &options(o, lower, upper)?, &stop).map_err(code)?;
        let scheme = match r.scheme {
            Scheme::Central => 0.0,
            Scheme::Forward => 1.0,
            Scheme::Backward => 2.0,
        };
        call.give_f64s(vec![r.value, r.error, status(r.status) as f64, scheme, r.step, r.nfev as f64])
    },
};

/// The variables and the interval of each (arrays 0 to 2).
fn point(call: &mut Call) -> Result<(Vec<f64>, Vec<(f64, f64)>), i32> {
    let (x, lower, upper) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
    Ok((x, lower.into_iter().zip(upper).collect()))
}

fn give(call: &mut Call, r: Matrix) -> Result<(), i32> {
    let shape = [r.rows, r.cols];
    call.give(Array::F64(r.value), &shape)?;
    call.give(Array::F64(r.error), &shape)?;
    call.give(Array::U8(r.status.iter().map(|s| status(*s) as u8).collect()), &shape)?;
    call.give_f64s(vec![r.nfev as f64])
}

/// First derivatives of n functions of m variables.  Arrays: x, the lower and the upper end for each variable.  Numbers: n, and
/// those of `options`.  Function: all n values at a point.  Results: the n x m derivatives, their errors and status, [evaluations].
pub const JACOBIAN: Kernel = Kernel {
    name: "jacobian",
    what: "A numerical Jacobian",
    // (18 bytes an entry, the status twice; x five times, in the bounds too; f(x); a column's search and results)
    need: |x, len| {
        let (&[n, .., levels], &[m, ..]) = (x, len) else { return Need::default() };
        Need { work: 18.0 * n * m + 40.0 * m + 8.0 * n + line(n, levels), largest: (8.0 * n * m).max(16.0 * m).max(widest(n, levels)), results: (17.0 * n * m).max(8.0 * (n + m)) }
    },
    run: |call| {
        let [n, o @ ..] = call.numbers::<7>()?;
        let (x, bounds) = point(call)?;
        let options = options(o, f64::NEG_INFINITY, f64::INFINITY)?;
        let r = taylor_diff::jacobian(&mut |x, out| ask(x, out), &x, n as usize, Some(&bounds), &options, &stop).map_err(code)?;
        give(call, r)
    },
};

/// Second derivatives of a function of m variables, symmetric.  Arrays as for the Jacobian; numbers: those of `options`.  Function: its value at a point.
/// Results: the m x m derivatives, their errors and status, [evaluations].
pub const HESSIAN: Kernel = Kernel {
    name: "hessian",
    what: "A numerical Hessian",
    need: |x, len| {
        let (&[.., levels], &[m, ..]) = (x, len) else { return Need::default() };
        Need { work: 18.0 * m * m + 48.0 * m + line(1.0, levels), largest: (8.0 * m * m).max(16.0 * m).max(widest(1.0, levels)), results: (17.0 * m * m).max(8.0 * m) }
    },
    run: |call| {
        let o = call.numbers::<6>()?;
        let (x, bounds) = point(call)?;
        let options = options(o, f64::NEG_INFINITY, f64::INFINITY)?;
        let mut f = |x: &[f64]| {
            let mut v = [f64::NAN];
            ask(x, &mut v).map(|()| v[0])
        };
        let r = taylor_diff::hessian(&mut f, &x, Some(&bounds), &options, &stop).map_err(code)?;
        give(call, r)
    },
};

/// f'(x) from f(x + ih), for a function that is analytic at x and real on the real axis.  Numbers: x, 1 to compare it with real
/// values.  Function: f at [re, im], for [re, im].  Result: [value, error, 1 if the real values don't confirm it, evaluations].
pub const COMPLEX_STEP: Kernel = Kernel {
    name: "complex-step",
    what: "Complex-step differentiation",
    // (the comparison is a `derivative` with 64 levels)
    need: |_, _| Need { work: line(1.0, 64.0), largest: widest(1.0, 64.0), results: 32.0 },
    run: |call| {
        let [x, check] = call.numbers()?;
        let mut f = |z: Complex| {
            let mut v = [f64::NAN; 2];
            ask(&[z.re, z.im], &mut v).map(|()| Complex::new(v[0], v[1]))
        };
        let r = taylor_diff::complex_step(&mut f, x, check != 0.0, &stop).map_err(code)?;
        call.give_f64s(vec![r.value, r.error, r.suspect as u32 as f64, r.nfev as f64])
    },
};
