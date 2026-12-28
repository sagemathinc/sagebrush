//! Fixed and composite quadrature rules (engine/algo-quadrature-fixed-rules), for lib/_packs/quadrature_fixed_rules.py.

use algohost::*;
use quad_fixed_rules::{Error, Interpolatory, Samples, Spacing};

/// Beside what is counted: an array the heap grows for takes whole pages, and no call here holds more than a few at a time.
const PAGES: f64 = 8.0 * 65536.0;

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        TooLarge => MEMORY,
        Shape | Values => HOST,
        Empty => own(0),
        Domain => own(1),
        RepeatedPoints(_) => own(2),
        NotIncreasing(_) => own(3),
        NonFinite => own(4),
        Overflow => own(5),
    }
}

/// What the calls of samples have in common.  Arrays: 0 the samples in C order, 1 the steps or the points, or None.
/// Numbers: the lines before the axis, the samples along it, the lines after it, what array 1 is (0 None: equal steps,
/// 1 a step for each line, 2 the points of every line, 3 points for each sample), the step.
fn with_samples<T>(call: &mut Call, numbers: [f64; 5], f: impl FnOnce(&Samples, Spacing) -> Result<T, Error>) -> Result<T, i32> {
    let [before, n, after, kind, step] = numbers;
    let (y, x) = (call.f64s(0)?, call.f64s_or_none(1)?);
    let spacing = match (kind as u32, &x) {
        (0, None) => Spacing::Step(step),
        (1, Some(h)) => Spacing::Steps(h),
        (2, Some(x)) => Spacing::Points(x),
        (3, Some(x)) => Spacing::PointsEach(x),
        _ => return Err(HOST),
    };
    f(&Samples { y: &y, shape: &[before as usize, n as usize, after as usize], axis: 1 }, spacing).map_err(code)
}
/// ... and need: 16 lines gathered together where the axis isn't the last, of the points too, and a result of `each` numbers
/// for each line
fn need_samples(x: &[f64], each: f64) -> Need {
    let &[before, n, after, kind, ..] = x else { return Need::default() };
    let gathered = if after > 1.0 { 8.0 * after.min(16.0) * n } else { 0.0 };
    let results = 8.0 * before * after * each;
    Need { work: gathered * if kind == 3.0 { 2.0 } else { 1.0 } + results + PAGES, largest: gathered.max(results).max(4096.0), results }
}

/// The partial sums of Simpson's rule for every line.  As above; array 2: None, or one number or one for each line, put in
/// front and added.  Result: the array in C order, one shorter along the axis without array 2.
pub const CUMULATIVE_SIMPSON: Kernel = Kernel {
    name: "fixed-rules-cumulative-simpson",
    what: "The cumulative Simpson rule",
    need: |x, _| need_samples(x, x.get(1).copied().unwrap_or(0.0)),
    run: |call| {
        let numbers = call.numbers()?;
        let initial = call.f64s_or_none(2)?;
        let r = with_samples(call, numbers, |s, h| quad_fixed_rules::cumulative_simpson(s, h, initial.as_deref(), &stop))?;
        call.give_f64s(r)
    },
};

/// Romberg's value of every line, for 2^k + 1 samples and equal steps (array 1: None or a step for each line).  As above.
pub const ROMB: Kernel = Kernel {
    name: "fixed-rules-romb",
    what: "Romberg's rule",
    // (a line's table: at most 33 rows, below 64 kB)
    need: |x, _| need_samples(x, 1.0),
    run: |call| {
        let numbers = call.numbers()?;
        let r = with_samples(call, numbers, |s, h| match h {
            Spacing::Step(h) => quad_fixed_rules::romb(s, &[h], &stop),
            Spacing::Steps(h) => quad_fixed_rules::romb(s, h, &stop),
            _ => Err(Error::Shape),
        })?;
        call.give_f64s(r)
    },
};
/// Romberg's table for one line.  Array: the samples.  Number: the step.  Result: the rows, of 1, 2, 3 .. numbers, in one.
pub const ROMB_TABLE: Kernel = Kernel {
    name: "fixed-rules-romb-table",
    what: "Romberg's rule",
    need: |_, _| Need { work: PAGES, largest: 65536.0, results: 8192.0 },
    run: |call| {
        let [step] = call.numbers()?;
        let y = call.f64s(0)?;
        let rows = quad_fixed_rules::romb_table(&y, step, &stop).map_err(code)?;
        call.give_f64s(rows.concat())
    },
};

/// The Newton-Cotes rule for n + 1 positions from 0 to n.  Array: the positions, or None for 0, 1, .., n.  Numbers: n and the
/// bits of the largest position, all written as whole numbers over one power of 2.  Results: the weights, [the degree, the error constant].
pub const NEWTON_COTES: Kernel = Kernel {
    name: "fixed-rules-newton-cotes",
    what: "The Newton-Cotes rule",
    // (two lists of n + 2 whole numbers, the coefficients of a product of n + 1 factors (t - t_i): each has at most
    // (n + 1)(bits + 1) bits, an eighth more is reserved, and a word at each end; half again for the numbers on the way)
    need: |x, _| {
        let &[n, bits] = x else { return Need::default() };
        let (n, one) = (n + 2.0, (n + 2.0) * (bits + 2.0) / 8.0);
        Need { work: 1.8 * n * one + 400.0 * n + PAGES, largest: 4.0 * one + 128.0 * n + 4096.0, results: 8.0 * (n + 1.0) }
    },
    run: |call| {
        let [n, _] = call.numbers()?;
        let Interpolatory { w, degree, constant } = match call.f64s_or_none(0)? {
            None => quad_fixed_rules::newton_cotes(n as usize, &stop),
            Some(at) => quad_fixed_rules::newton_cotes_at(&at, &stop),
        }
        .map_err(code)?;
        call.give_f64s(w)?;
        call.give_f64s(vec![degree as f64, constant])
    },
};
