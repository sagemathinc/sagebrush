//! Adaptive piecewise Chebyshev series and their calculus (engine/algo-chebfun-chebfun1d), for
//! lib/_packs/chebfun_chebfun1d.py.
//!
//! A series is five arrays, both as input and as result: the ends of its pieces (one more than pieces), how many
//! coefficients each piece has (uint32), all coefficients in a row, each piece's tolerance and its estimate of the error.
//! Complex numbers are pairs: real part, imaginary part.

use algohost::*;
use sagebrush_chebfun1d::{self as cf, Cheb, Error, Options, Outcome, Piece, Scalar, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::BadInterval => own(0),
        Error::BadOption("eps") => own(1),
        Error::BadOption("max_len") => own(2),
        Error::BadOption(_) => own(3),
        Error::BadBreakpoints => own(4),
        Error::NonFinite { .. } => own(5),
        Error::OutsideDomain => own(6),
        Error::DomainMismatch => own(7),
        Error::TooLarge => own(8),
        Error::Overflow => own(9),
        Error::NoConvergence => own(10),
        Error::Unresolved => own(11),
        Error::Empty => own(12),
    }
}

/// The numbers one S takes in an array.
fn width<S: Scalar>() -> usize {
    1 + S::COMPLEX as usize
}

fn joined<S: Scalar>(v: &[f64]) -> Vec<S> {
    v.chunks_exact(width::<S>()).map(|z| S::from_parts(z[0], z.get(1).copied().unwrap_or(0.0))).collect()
}

fn spread<S: Scalar>(from: &[S], to: &mut [f64]) {
    for (z, to) in from.iter().zip(to.chunks_exact_mut(width::<S>())) {
        to[0] = z.re();
        if S::COMPLEX {
            to[1] = z.im();
        }
    }
}

fn flat<S: Scalar>(v: &[S]) -> Vec<f64> {
    let mut out = vec![0.0; v.len() * width::<S>()];
    spread(v, &mut out);
    out
}

/// The series of the arrays `at` to `at + 4`.
fn series<S: Scalar>(call: &mut Call, at: usize) -> Result<Cheb<S>, i32> {
    let (ends, counts, c, tol, err) = (call.f64s(at)?, call.u32s(at + 1)?, call.f64s(at + 2)?, call.f64s(at + 3)?, call.f64s(at + 4)?);
    let n = counts.len();
    if ends.len() != n + 1 || tol.len() != n || err.len() != n {
        return Err(HOST);
    }
    let mut pieces = Vec::with_capacity(n);
    let mut from = 0;
    for (i, &m) in counts.iter().enumerate() {
        let to = from + m as usize * width::<S>();
        pieces.push(Piece::from_parts(ends[i], ends[i + 1], joined(c.get(from..to).ok_or(HOST)?), tol[i], err[i]));
        from = to;
    }
    if from != c.len() {
        return Err(HOST);
    }
    Cheb::from_pieces(pieces).map_err(code)
}

fn give_series<S: Scalar>(call: &mut Call, p: &Cheb<S>) -> Result<(), i32> {
    let pieces = p.pieces();
    let mut ends = Vec::with_capacity(pieces.len() + 1);
    ends.push(p.domain().0);
    ends.extend(pieces.iter().map(|q| q.interval().1));
    let mut c = vec![0.0; p.len() * width::<S>()];
    let mut from = 0;
    for q in pieces {
        let to = from + q.coeffs().len() * width::<S>();
        spread(q.coeffs(), &mut c[from..to]);
        from = to;
    }
    call.give_f64s(ends)?;
    call.give_u32s(pieces.iter().map(|q| q.coeffs().len()).collect())?;
    call.give_f64s(c)?;
    call.give_f64s(pieces.iter().map(|q| q.tol()).collect())?;
    call.give_f64s(pieces.iter().map(|q| q.err()).collect())
}

/// `code`, or that one of the caller's functions raised: the host has its exception.
fn ended(e: Error, failed: bool) -> i32 {
    if failed { STOPPED } else { code(e) }
}

fn give_outcome<S: Scalar>(call: &mut Call, r: Outcome<S>) -> Result<(), i32> {
    let (p, resolved) = match r {
        Outcome::Resolved(p) => (p, 1.0),
        Outcome::Unresolved(p) => (p, 0.0),
    };
    give_series(call, &p)?;
    call.give_f64s(vec![resolved])
}

/// The caller's function at numbers of a kind, for numbers of another: 0 where it raised, which stops the building at the next question.
fn ask<S: Scalar, T: Scalar>(x: &[S], y: &mut [T], failed: &std::cell::Cell<bool>) {
    let mut out = vec![0.0; y.len() * width::<T>()];
    let given = flat(x);
    if failed.get() || callback(0, &given, x.len(), &mut out).is_none() {
        failed.set(true);
        y.fill(T::from_parts(f64::NAN, 0.0));
        return;
    }
    for (y, z) in y.iter_mut().zip(out.chunks_exact(width::<T>())) {
        *y = T::from_parts(z[0], z.get(1).copied().unwrap_or(0.0));
    }
}

fn building<T: Scalar>(call: &mut Call, a: f64, b: f64, options: &Options) -> Result<(), i32> {
    let failed = std::cell::Cell::new(false);
    let r = cf::build(&mut |x: &[f64], y: &mut [T]| ask(x, y, &failed), a, b, options, &stop).map_err(|e| ended(e, failed.get()))?;
    give_outcome(call, r)
}

fn composing<S: Scalar, T: Scalar>(call: &mut Call, options: &Options) -> Result<(), i32> {
    let p = series::<S>(call, 0)?;
    let failed = std::cell::Cell::new(false);
    let r = p.compose(&mut |x: &[S], y: &mut [T]| ask(x, y, &failed), options, &stop).map_err(|e| ended(e, failed.get()))?;
    give_outcome(call, r)
}

/// What a series of `n` coefficients in `pieces` pieces takes as a `Cheb`, in numbers of `s` bytes: the coefficients, and for each piece
/// 48 bytes and what two allocations cost.  As arrays it takes no more.
fn held(n: f64, pieces: f64, s: f64) -> f64 {
    n * s + 96.0 * pieces
}

/// What building takes, for numbers of `s` bytes from numbers of `from` bytes.  A piece is sampled on grids of up to g points, the
/// largest 2^k + 1 that `max_len` allows, but at least the 257 of the check grid; with splitting at most 129 count.  All grids of a piece
/// together have 2 g points, each with its value and its coefficient: 4 g s.  The largest test holds, a point: the dropped part and
/// a copy (2 s), four lists of sizes (32), a derivative and its copy (2 s), and a transform (56 + s).  A call of f comes with its points and values,
/// twice each (2 from + 2 s).  Then the finished pieces with up to 128 bytes in each of three growing lists, and all pieces a second time as the result.
fn to_build(max_len: f64, split: f64, pieces: f64, s: f64, from: f64) -> Need {
    let most = if split != 0.0 { max_len.min(129.0) } else { max_len };
    let kept = 2f64.powf((most - 1.0).max(16.0).log2().floor()) + 1.0;
    let g = kept.max(257.0);
    let result = held(kept * pieces, pieces, s);
    Need {
        work: 2.0 * result + 1200.0 * pieces + g * (120.0 + 12.0 * s + 2.0 * from),
        largest: (kept * pieces * s).max(16.0 * g).max(384.0 * pieces),
        results: result.max(g * (from + s)),
    }
}

/// The search for the roots of series with n coefficients in all: its samples and candidates.  Measured, not derived: at most 1450 bytes a
/// coefficient for T_n, noise, 1 + T_n, decaying series and narrow bumps, n up to 3000; the sum of the tests of |p| for even roots included.
const SEARCH: f64 = 3200.0;

/// Approximate a function on an interval.  Array: breakpoints or None.  Numbers: a, b, eps, max_len, 1 to split, max_pieces, 1 if its
/// values are complex.  Function: the values at the rows of x.  Results: the series, and 1 if it is resolved.
pub const BUILD: Kernel = Kernel {
    name: "chebfun_build",
    what: "A Chebyshev approximation",
    need: |x, len| {
        let (&[_, _, _, max_len, split, max_pieces, complex], &[breaks]) = (x, len) else { return Need::default() };
        let n = to_build(max_len, split, if split != 0.0 { max_pieces } else { breaks + 1.0 }, 8.0 + 8.0 * complex, 8.0);
        Need { work: n.work + 32.0 * breaks, ..n }
    },
    run: |call| {
        let [a, b, eps, max_len, split, max_pieces, complex] = call.numbers()?;
        let breakpoints = call.f64s_or_none(0)?.unwrap_or_default();
        let options = Options { eps, max_len: max_len as usize, breakpoints, split: split != 0.0, max_pieces: max_pieces as usize };
        if complex != 0.0 { building::<C64>(call, a, b, &options) } else { building::<f64>(call, a, b, &options) }
    },
};

/// Approximate h(p(x)).  Arrays: p, more breakpoints or None.  Numbers: eps, max_len, 1 to split, max_pieces, 1 if p is complex, 1 if the
/// values of h are.  Function and results: as above, the function gets values of p.
pub const COMPOSE: Kernel = Kernel {
    name: "chebfun_compose",
    what: "A Chebyshev approximation of a composition",
    // (p, and for its values at up to g points: their numbers by piece, a growing list each, their t and two copies)
    need: |x, len| {
        let (&[_, max_len, split, max_pieces, complex, to], &[_, pieces, c, _, _, breaks]) = (x, len) else { return Need::default() };
        let (own, s) = (pieces + breaks, 8.0 + 8.0 * complex);
        let g = max_len.min(if split != 0.0 { 129.0 } else { f64::INFINITY }).max(257.0);
        let n = to_build(max_len, split, if split != 0.0 { max_pieces.max(own) } else { own }, 8.0 + 8.0 * to, s);
        Need { work: n.work + 8.0 * c + 250.0 * pieces + 64.0 * breaks + g * (32.0 + 2.0 * s), largest: n.largest.max(8.0 * c), results: n.results }
    },
    run: |call| {
        let [eps, max_len, split, max_pieces, complex, to] = call.numbers()?;
        let breakpoints = call.f64s_or_none(5)?.unwrap_or_default();
        let options = Options { eps, max_len: max_len as usize, breakpoints, split: split != 0.0, max_pieces: max_pieces as usize };
        match (complex != 0.0, to != 0.0) {
            (false, false) => composing::<f64, f64>(call, &options),
            (false, true) => composing::<f64, C64>(call, &options),
            (true, false) => composing::<C64, f64>(call, &options),
            (true, true) => composing::<C64, C64>(call, &options),
        }
    },
};

fn values<S: Scalar>(call: &mut Call) -> Result<(), i32> {
    let (p, x) = (series::<S>(call, 0)?, call.f64s(5)?);
    let y = p.eval_many(&x, &stop).map_err(code)?;
    call.give_f64s(flat(&y))
}

/// Values.  Arrays: p, the points.  Number: 1 if p is complex.  Result: a value for each point.
pub const EVAL: Kernel = Kernel {
    name: "chebfun_eval",
    what: "Values of a Chebyshev series",
    need: |x, len| {
        let (&[complex], &[_, pieces, c, _, _, points]) = (x, len) else { return Need::default() };
        let s = 8.0 + 8.0 * complex;
        Need { work: 8.0 * c + 150.0 * pieces + points * (32.0 + 3.0 * s), largest: (8.0 * c).max(s * points), results: s * points }
    },
    run: |call| {
        let [complex] = call.numbers()?;
        if complex != 0.0 { values::<C64>(call) } else { values::<f64>(call) }
    },
};

/// Values of a real series with a proved bound for the rounding error of each.  Arrays: p, the points.  Results: values, bounds.
pub const BOUND: Kernel = Kernel {
    name: "chebfun_bound",
    what: "Values of a Chebyshev series",
    need: |_, len| {
        let &[_, pieces, c, _, _, points] = len else { return Need::default() };
        Need { work: 8.0 * c + 150.0 * pieces + 16.0 * points, largest: 8.0 * c.max(points), results: 16.0 * points }
    },
    run: |call| {
        let (p, x) = (series::<f64>(call, 0)?, call.f64s(5)?);
        let most = p.pieces().iter().map(|q| q.coeffs().len()).max().unwrap_or(1);
        let (mut y, mut e) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
        for part in x.chunks((1 << 20) / most + 1) {
            if stop() {
                return Err(STOPPED);
            }
            for &x in part {
                let (v, b) = p.eval_bound(x).map_err(code)?;
                y.push(v);
                e.push(b);
            }
        }
        call.give_f64s(y)?;
        call.give_f64s(e)
    },
};

fn combined<S: Scalar>(call: &mut Call, op: f64) -> Result<(), i32> {
    let (p, q) = (series::<S>(call, 0)?, series::<S>(call, 5)?);
    let r = match op as u32 {
        0 => p.add(&q, &stop),
        1 => p.sub(&q, &stop),
        _ => p.mul(&q, &stop),
    };
    give_series(call, &r.map_err(code)?)
}

/// p + q, p - q or p q.  Arrays: p, q (both real or both complex).  Numbers: 0, 1 or 2 for the operation, 1 if they are complex; and on
/// the union of their breakpoints: the number of pieces, the coefficients of p's and q's pieces there in all, and the most of one.
/// Result: the series.
pub const COMBINE: Kernel = Kernel {
    name: "chebfun_combine",
    what: "Arithmetic with Chebyshev series",
    // (p and q; both on every piece of the union, a piece that is cut with room for twice its coefficients; the result, twice.  For
    // the longest: points, values and a transform of up to 2 n; for a product two scaled copies, and three lists and a transform of up to 2 n)
    need: |x, len| {
        let (&[_, complex, cells, all, most], &[_, p, c, _, _, _, q, d, _, _]) = (x, len) else { return Need::default() };
        let s = 8.0 + 8.0 * complex;
        Need {
            work: 8.0 * (c + d) + 100.0 * (p + q) + 4.0 * s * all + 1000.0 * cells + most * (180.0 + 16.0 * s) + 1000.0,
            largest: (8.0 * c.max(d)).max(s * all).max(32.0 * most).max(400.0 * cells),
            results: held(all, cells, s),
        }
    },
    run: |call| {
        let [op, complex, ..] = call.numbers::<5>()?;
        if complex != 0.0 { combined::<C64>(call, op) } else { combined::<f64>(call, op) }
    },
};

fn changed<S: Scalar>(call: &mut Call, op: f64, s: S) -> Result<(), i32> {
    let p = series::<S>(call, 0)?;
    let r = match op as u32 {
        0 => p.antiderivative(),
        1 => p.derivative(),
        _ => p.scale(s),
    };
    give_series(call, &r.map_err(code)?)
}

/// The antiderivative that is 0 at the left end, the derivative of each piece, or a multiple.  Array: p.  Numbers: 0, 1 or 2 for these, 1
/// if p is complex, the factor's two parts.  Result: the series.
pub const CHANGE: Kernel = Kernel {
    name: "chebfun_change",
    what: "Calculus with a Chebyshev series",
    // (p, the result twice, with one coefficient more a piece, and for the longest piece up to three copies)
    need: |x, len| {
        let (&[_, complex, _, _], &[_, pieces, c, _, _]) = (x, len) else { return Need::default() };
        let more = 8.0 * c + pieces * (112.0 + 16.0 * complex);
        Need { work: 6.0 * more + 400.0 * pieces, largest: more, results: more }
    },
    run: |call| {
        let [op, complex, re, im] = call.numbers()?;
        if complex != 0.0 { changed(call, op, C64::new(re, im)) } else { changed(call, op, re) }
    },
};

/// A number of a series.  Array: p.  Numbers: 0 for the integral, 1, 2 for the 1-norm and the 2-norm, 3 for the largest |p|, 4 for the
/// least and largest value of a real p; 1 if p is complex.  Result: the integral's parts; the norm; or x, value, x, value.
pub const MEASURE: Kernel = Kernel {
    name: "chebfun_measure",
    what: "A norm or extremum of a Chebyshev series",
    // (p and a scaled copy; the 2-norm multiplies as above, the others look for roots: of the derivative, or of that of |p|^2, which has
    // twice as many coefficients.  The complex 1-norm builds |p| from up to 10000 pieces of 129 beyond those at the roots)
    need: |x, len| {
        let (&[op, complex], &[_, pieces, c, _, _]) = (x, len) else { return Need::default() };
        let (n, copies) = (c / (1.0 + complex), 24.0 * c + 300.0 * pieces + 2000.0);
        let work = match (op as u32, complex != 0.0) {
            (0, _) => 0.0,
            (2, _) => n * (600.0 + 300.0 * complex),
            (1, true) => {
                let b = to_build(129.0, 1.0, 2.0 * n + 10_001.0, 8.0, 8.0);
                SEARCH * n + b.work + 257.0 * 100.0
            }
            (3, true) => 2.0 * SEARCH * n,
            _ => SEARCH * n,
        };
        Need { work: work + copies + 65536.0, largest: (work + copies).min(400.0 * n + 4e6), results: 32.0 }
    },
    run: |call| {
        let [op, complex] = call.numbers()?;
        if complex != 0.0 {
            let p = series::<C64>(call, 0)?;
            let r = match op as u32 {
                0 => p.integral().map(|z| vec![z.re, z.im]),
                1 => p.norm1(&stop).map(|x| vec![x]),
                2 => p.norm2(&stop).map(|x| vec![x]),
                3 => p.norm_inf(&stop).map(|x| vec![x]),
                _ => return Err(HOST),
            };
            return call.give_f64s(r.map_err(code)?);
        }
        let p = series::<f64>(call, 0)?;
        let r = match op as u32 {
            0 => p.integral().map(|x| vec![x, 0.0]),
            1 => p.norm1(&stop).map(|x| vec![x]),
            2 => p.norm2(&stop).map(|x| vec![x]),
            3 => p.norm_inf(&stop).map(|x| vec![x]),
            4 => p.extrema(&stop).map(|(l, h)| vec![l.x, l.value, h.x, h.value]),
            _ => return Err(HOST),
        };
        call.give_f64s(r.map_err(code)?)
    },
};

/// The roots of a series in its domain, ascending.  Array: p.  Number: 1 if p is complex.  Results: x, and the ends lo and hi of its
/// bracket, a row each; for each the count (uint32); and 1 if it is certified, 2 more if p is numerically zero from lo to hi (uint8).
pub const ROOTS: Kernel = Kernel {
    name: "chebfun_roots",
    what: "The roots of a Chebyshev series",
    need: |x, len| {
        let (&[complex], &[_, pieces, c, _, _]) = (x, len) else { return Need::default() };
        let n = c / (1.0 + complex);
        // (at most a root for each degree and one for each piece or end, as many again if they are numerically zero there)
        let most = 2.0 * (n + pieces);
        Need { work: SEARCH * n + 16.0 * c + 1000.0 * pieces + 200.0 * most + 65536.0, largest: 400.0 * n + 65536.0, results: 32.0 * most }
    },
    run: |call| {
        let [complex] = call.numbers()?;
        let r = if complex != 0.0 { series::<C64>(call, 0)?.roots(&stop) } else { series::<f64>(call, 0)?.roots(&stop) };
        let r = r.map_err(code)?;
        let at = r.iter().flat_map(|c| [c.x, c.lo, c.hi]).collect();
        call.give(Array::F64(at), &[r.len(), 3])?;
        call.give_u32s(r.iter().map(|c| c.count).collect())?;
        call.give(Array::U8(r.iter().map(|c| c.certified as u8 + 2 * c.flat as u8).collect()), &[r.len()])
    },
};

/// Another basis on [-1, 1].  Array: coefficients.  Number: 0 Chebyshev to monomial, 1 back, 2 Chebyshev to Legendre, 3 back.  Results: the
/// coefficients; for 0 and 1 a bound for the rounding error of each too.
pub const CONVERT: Kernel = Kernel {
    name: "chebfun_convert",
    what: "A change of basis",
    // (two runs of two rows of n + 1, the first run's result kept, and the bounds)
    need: |_, len| {
        let &[n] = len else { return Need::default() };
        Need { work: 48.0 * (n + 2.0), largest: 8.0 * (n + 2.0), results: 16.0 * n }
    },
    run: |call| {
        let [op] = call.numbers()?;
        let c = call.f64s(0)?;
        match op as u32 {
            0 | 1 => {
                let (a, e) = if op == 0.0 { cf::cheb_to_monomial(&c, &stop) } else { cf::monomial_to_cheb(&c, &stop) }.map_err(code)?;
                call.give_f64s(a)?;
                call.give_f64s(e)
            }
            2 => call.give_f64s(cf::cheb_to_legendre(&c, &stop).map_err(code)?),
            _ => call.give_f64s(cf::legendre_to_cheb(&c, &stop).map_err(code)?),
        }
    },
};
