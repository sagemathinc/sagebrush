//! Best uniform approximation by polynomials and rational functions (engine/algo-minimax-remez), for
//! lib/_packs/minimax_remez.py.

use algohost::*;
use remez::dd::ilogb;
use remez::{best, prove_upper, Approx, Best, Dd, Options, Problem, Status};
use std::cell::Cell;

fn code(e: remez::Error) -> i32 {
    use remez::Error::*;
    match e {
        Cancelled => STOPPED,
        Interval => own(0),
        TooNarrow => own(1),
        Degree => own(2),
        Tolerance => own(3),
        Breakpoint => own(4),
        Range => own(5),
        // (the Python side raises where the function's or the weight's value is made)
        FunctionNotFinite(_) | WeightNotPositive(_) => own(6),
    }
}

/// The caller's functions: f (at x, as a double-double), the weight, and the bound for the derivative.
#[derive(Default)]
struct Caller {
    /// one of them raised, or the host asked to stop: none is called again
    broken: Cell<bool>,
}

impl Caller {
    fn ask<const N: usize>(&self, i: u32, x: &[f64]) -> [f64; N] {
        let mut out = [f64::NAN; N];
        if self.broken.get() || callback(i, x, 1, &mut out).is_none() {
            self.broken.set(true);
            return [f64::NAN; N];
        }
        out
    }

    fn f(&self, x: f64) -> Dd {
        let [hi, lo] = self.ask(0, &[x]);
        Dd { hi, lo }
    }

    fn weight(&self, x: f64) -> f64 {
        self.ask::<1>(1, &[x])[0]
    }

    fn slope(&self, l: f64, r: f64) -> f64 {
        self.ask::<1>(2, &[l, r])[0]
    }

    fn cancelled(&self) -> bool {
        self.broken.get() || stop()
    }

    fn end<T>(&self, r: Result<T, remez::Error>) -> Result<T, i32> {
        if self.broken.get() { Err(STOPPED) } else { r.map_err(code) }
    }
}

fn flat(v: &[Dd]) -> Vec<f64> {
    v.iter().flat_map(|d| [d.hi, d.lo]).collect()
}

fn pairs(v: &[f64]) -> Vec<Dd> {
    v.chunks_exact(2).map(|p| Dd { hi: p[0], lo: p[1] }).collect()
}

/// The approximation of arrays `from`..: the numerator's support and coefficients, the denominator's, the Chebyshev
/// coefficients or None.
fn approximation(call: &mut Call, from: usize, (a, b): (f64, f64), scale: f64) -> Result<Approx, i32> {
    let (s, alpha) = (call.f64s(from)?, pairs(&call.f64s(from + 1)?));
    let (t, beta) = (call.f64s(from + 2)?, pairs(&call.f64s(from + 3)?));
    let cheb = call.f64s_or_none(from + 4)?.map(|c| pairs(&c));
    Approx::from_parts((a, b), scale as i64, (s, alpha), (t, beta), cheb).ok_or(HOST)
}

/// Bytes of an exact number that the certificates compute for degree d on [a,b]: it is a sum of products of a coefficient
/// (at most 2,100 bits from its first to its last) and d differences of doubles in [a,b].  Such a difference has at most as
/// many bits as there are from the largest double there to the last bit of the smallest, and two more.  The rest is for the
/// carries, the function's value and the weight that the number is multiplied by, and the allocation.
fn exact(a: f64, b: f64, d: f64) -> f64 {
    let (small, large) = (a.abs().min(b.abs()), a.abs().max(b.abs()));
    let last = if a <= 0.0 && b >= 0.0 { -1074 } else { (ilogb(small) - 52).max(-1074) };
    let bits = (ilogb(large) + 2 - last).clamp(1, 2200) as f64;
    (d * (bits + 3.0) + 8800.0) / 8.0 + 48.0
}

/// Bytes `pole_free` takes for a denominator of degree k: 16 polynomials whose coefficients were shifted 600 times (its
/// `UNDECIDED`), and beside them the one in hand, its halves and their copies, which may have been shifted as often as
/// there are parts at most.
fn poles(a: f64, b: f64, k: f64) -> f64 {
    let one = |halvings: f64| (k + 1.0) * (exact(a, b, k) + halvings * k / 8.0);
    16.0 * one(600.0) + 6.0 * one((75.0 * k).max(3000.0)) + 40.0 * (k + 1.0) * (k + 1.0)
}

/// Best uniform approximation.  Array: the break points or None.  Numbers: a, b, the degrees m and k, the tolerance, the
/// function's relative error, max_iter, 1 if there is a weight.  Functions: f at x, a double-double (two numbers); the
/// weight at x.
/// Results: [error, lower, upper, defect, status (0 converged, 1 noise limit, 2 not converged, 3 failed), 1 if the
/// denominator is proved to have no zero, iterations, the scale's exponent]; the reference; the errors, f's values and the
/// weights there; the numerator's support and coefficients, the denominator's, and the Chebyshev coefficients (no rows for
/// a rational function).  Values of f and all coefficients are double-doubles, a row each.
pub const BEST: Kernel = Kernel {
    name: "remez",
    what: "Best uniform approximation",
    // The error's samples: 8 for each cut (reference, with up to 4 points more, and break points, each gap in 4 parts, and
    // the mesh of 257), and beside each break point, a and b those that approach it by factors of 8: at most 18 on each side,
    // and 2,800 in all for the gaps that are longer than their ends are large.  Of these there are 24 bytes a sample, its
    // extremum (24), the bracket around it (80) and what sorting takes (24); the extrema of a best iterate are kept (24),
    // for a rational function those of up to 6 more.
    // The points where f was called: 8,000, three times.  By the degree: some 1,800 bytes a point of the reference for the
    // trial step, the iterates kept (8 at most, 64 bytes) and the results, 1,200 for the coefficients as exact numbers.
    // Rational: two bases of the size of the reference by the larger degree, the first references to try (all of them), and
    // the matrices of the eigenproblem.
    // Exact values of p and q at the reference: 8 MB of them are kept (`KEPT`), and one point's; 20 more while computing.
    need: |x, len| {
        let (&[a, b, m, k, ..], &[breaks]) = (x, len) else { return Need::default() };
        let (n, cuts, d) = (m + k + 2.0, breaks + 2.0, m.max(k));
        let samples = 8.0 * (4.0 * (n + 4.0 + cuts) + 257.0) + 36.0 * cuts + 2800.0;
        let number = exact(a, b, d);
        let mut work = 176.0 * samples + 3000.0 * n + 64.0 * cuts + 262144.0;
        work += (2.0 * n * number).min(8.0 * 1048576.0) + 22.0 * number;
        let mut largest = (80.0 * samples).max(number);
        if k > 0.0 {
            work += 144.0 * samples + 40.0 * n * (d + 1.0) + 80.0 * (k + 1.0) * (k + 1.0) + 8.0 * n * (n + 8.0) + poles(a, b, k);
            largest = largest.max(16.0 * n * (d + 1.0));
        }
        Need { work, largest, results: 112.0 * n + 128.0 }
    },
    run: |call| {
        let [a, b, m, k, tol, f_rel_err, max_iter, weighted] = call.numbers()?;
        let breakpoints = call.f64s_or_none(0)?.unwrap_or_default();
        let caller = Caller::default();
        let (f, w, cancel) = (|x: f64| caller.f(x), |x: f64| caller.weight(x), || caller.cancelled());
        let p = Problem {
            f: &f,
            w: if weighted != 0.0 { Some(&w) } else { None },
            a,
            b,
            m: m as usize,
            k: k as usize,
            breakpoints: &breakpoints,
        };
        let r = caller.end(best(&p, &Options { tol, f_rel_err, max_iter: max_iter as usize, cancel: &cancel }))?;
        let status = match r.status {
            Status::Converged => 0.0,
            Status::NoiseLimit => 1.0,
            Status::NotConverged => 2.0,
            Status::Failed => 3.0,
        };
        let proved = if r.pole_free == Some(true) { 1.0 } else { 0.0 };
        call.give_f64s(vec![r.error, r.lower, r.upper, r.defect as f64, status, proved, r.iterations as f64, r.r.scale_exp as f64])?;
        call.give_f64s(r.reference)?;
        call.give_f64s(r.errors)?;
        let rows = |call: &mut Call, v: &[Dd]| call.give(Array::F64(flat(v)), &[v.len(), 2]);
        rows(call, &r.f_values)?;
        call.give_f64s(r.w_values)?;
        call.give_f64s(r.r.num_support)?;
        rows(call, &r.r.alpha)?;
        call.give_f64s(r.r.den_support)?;
        rows(call, &r.r.beta)?;
        rows(call, &r.r.cheb.unwrap_or_default())
    },
};

/// The approximation's values.  Arrays: the points, then the approximation (`approximation`).  Numbers: a, b, the scale's
/// exponent.  Result: a value for each point.
pub const EVAL: Kernel = Kernel {
    name: "remez_eval",
    what: "Evaluating an approximation",
    // (the values; the approximation as pairs, and its points and coefficients once more for each value)
    need: |_, len| {
        let &[x, s, alpha, t, beta, cheb] = len else { return Need::default() };
        let size = 8.0 * (s + alpha + t + beta + cheb);
        Need { work: 8.0 * x + 4.0 * size + 256.0, largest: 8.0 * x, results: 8.0 * x }
    },
    run: |call| {
        let [a, b, scale] = call.numbers()?;
        let mut x = call.f64s(0)?;
        let r = approximation(call, 1, (a, b), scale)?;
        let between = (1 << 16) / (r.m + r.k + 1) + 1;
        for part in x.chunks_mut(between) {
            if stop() {
                return Err(STOPPED);
            }
            part.iter_mut().for_each(|x| *x = r.eval(*x));
        }
        call.give_f64s(x)
    },
};

/// A proved bound for the approximation's error.  Arrays: the approximation.  Numbers: a, b, the scale's exponent, the
/// function's relative error, the bound at which to stop, the number of cells, 1 if there is a weight.  Functions: f and the
/// weight as in `BEST`; at (l, r) a bound for the derivative of the weighted error on [l, r].  Result: the bound.
pub const UPPER: Kernel = Kernel {
    name: "remez_upper",
    what: "Proving an error bound",
    // (a cell has 40 bytes, in a list that doubles; the coefficients as pairs and as exact numbers; two of these for the
    // values, and what computing takes; the denominator)
    need: |x, len| {
        let (&[a, b, _, _, _, cells, _], &[s, _, t, _, _]) = (x, len) else { return Need::default() };
        let number = exact(a, b, s.max(t));
        let poles = if t > 1.0 { poles(a, b, t - 1.0) } else { 0.0 };
        Need { work: 120.0 * cells + 1500.0 * (s + t) + 22.0 * number + poles, largest: (80.0 * cells).max(number), results: 8.0 }
    },
    run: |call| {
        let [a, b, scale, f_rel_err, target, cells, weighted] = call.numbers()?;
        let r = approximation(call, 0, (a, b), scale)?;
        let caller = Caller::default();
        let (f, w, cancel) = (|x: f64| caller.f(x), |x: f64| caller.weight(x), || caller.cancelled());
        let p = Problem { f: &f, w: if weighted != 0.0 { Some(&w) } else { None }, a, b, m: r.m, k: r.k, breakpoints: &[] };
        // (`prove_upper` reads the approximation alone, and proves for itself that it has no pole)
        let known = Best {
            r,
            defect: 0,
            error: 0.0,
            lower: 0.0,
            upper: 0.0,
            reference: Vec::new(),
            errors: Vec::new(),
            f_values: Vec::new(),
            w_values: Vec::new(),
            pole_free: Some(true),
            status: Status::NotConverged,
            iterations: 0,
        };
        let slope = |l: f64, r: f64| caller.slope(l, r);
        let bound = caller.end(prove_upper(&p, &known, f_rel_err, &slope, target, cells as usize, &cancel))?;
        call.give_f64s(vec![bound])
    },
};
