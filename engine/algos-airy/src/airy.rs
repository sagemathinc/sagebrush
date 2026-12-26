//! Airy functions (engine/algo-airy-airy), for lib/_packs/airy_airy.py.

use algohost::*;
use spf_airy::users::{matlab, scipy};
use spf_airy::{Error, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Stopped => STOPPED,
        Error::Memory => MEMORY,
        Error::Range => own(0),
    }
}

/// Room for the results of a call: K arrays of n numbers.
fn room<const K: usize>(n: usize) -> Result<[Vec<f64>; K], i32> {
    let mut all = [const { Vec::new() }; K];
    for v in &mut all {
        v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    }
    Ok(all)
}

/// `f` at each of n points, its K numbers added to the K results.  `stop` is asked after every 16th value, of some 10 microseconds as a
/// rule.  One beside a zero may take a second, so the pack's slow loops ask as well; a value they gave up is never handed out: the host
/// goes on saying so until the call has ended, and it is asked again after the last.
fn each<const K: usize>(call: &mut Call, n: usize, f: impl Fn(usize) -> Result<[f64; K], i32>) -> Result<(), i32> {
    let mut out = room::<K>(n)?;
    spf_airy::set_stop(Some(stop));
    for i in 0..n {
        let values = f(i)?;
        if (i % 16 == 15 || i + 1 == n) && stop() {
            return Err(STOPPED);
        }
        for (o, v) in out.iter_mut().zip(values) {
            o.push(v);
        }
    }
    for v in out {
        call.give_f64s(v)?;
    }
    Ok(())
}

/// The points of arrays 0 and 1: real parts, and imaginary parts or None.
fn points(call: &mut Call) -> Result<(Vec<f64>, Option<Vec<f64>>), i32> {
    let (re, im) = (call.f64s(0)?, call.f64s_or_none(1)?);
    if im.as_ref().is_some_and(|im| im.len() != re.len()) {
        return Err(HOST);
    }
    Ok((re, im))
}

/// The working numbers of the ball path (src/slow.rs), whatever the number of points, which are done one after the other.
/// A number has at most MAX_WORK = 40,000 bits, 5 kB, and a product twice that; the sums and connection formulas
/// hold fewer than 60 numbers at once, the engine's logarithm and pi fewer than 40: 1 MB.  (No point is known that takes a tenth of it.)
const SCRATCH: f64 = 1048576.0;

/// What K results of n numbers need.
fn need(k: f64, n: f64) -> Need {
    Need { work: 8.0 * k * n + SCRATCH, largest: (8.0 * n).max(SCRATCH / 16.0), results: 8.0 * k * n }
}

/// Ai, Ai', Bi, Bi' as SciPy's airy and airye.  Arrays: the points' real parts, and imaginary parts or None (real points).
/// Numbers: 1 for the scaled values.  Results: the four functions; at complex points the real and the imaginary part of each.
pub const AIRY: Kernel = Kernel {
    name: "airy",
    what: "Airy functions",
    need: |_, len| {
        let &[n, im] = len else { return Need::default() };
        need(if im > 0.0 { 8.0 } else { 4.0 }, n)
    },
    run: |call| {
        let [scaled] = call.numbers()?;
        let scaled = scaled != 0.0;
        match points(call)? {
            (x, None) => each(call, x.len(), |i| Ok(if scaled { scipy::airye(x[i]) } else { scipy::airy(x[i]) })),
            (x, Some(y)) => each(call, x.len(), |i| {
                let z = C64::new(x[i], y[i]);
                let [a, b, c, d] = if scaled { scipy::airye_c(z) } else { scipy::airy_c(z) };
                Ok([a.re, a.im, b.re, b.im, c.re, c.im, d.re, d.im])
            }),
        }
    },
};

/// One of the four functions as MATLAB's airy(k, Z, scale).  Arrays: as for AIRY.  Numbers: k, scale.  Results: the values' real
/// and imaginary parts (at real points too: the scaled Ai and Ai' aren't real for x < 0).
pub const ONE: Kernel = Kernel {
    name: "airy-one",
    what: "airy",
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        need(2.0, n)
    },
    run: |call| {
        let [k, scaled] = call.numbers()?;
        let (x, y) = points(call)?;
        each(call, x.len(), |i| {
            let z = C64::new(x[i], y.as_ref().map_or(0.0, |y| y[i]));
            let v = matlab::airy(k as u32, z, scaled != 0.0).ok_or(HOST)?;
            Ok([v.re, v.im])
        })
    },
};

/// The integrals from 0 to x of Ai(t), Bi(t), Ai(-t), Bi(-t).  Array: the points.  Results: the four.
pub const INTEGRALS: Kernel = Kernel {
    name: "airy-integrals",
    what: "Integrals of Airy functions",
    need: |_, len| {
        let &[n] = len else { return Need::default() };
        need(4.0, n)
    },
    run: |call| {
        let [] = call.numbers()?;
        let x = call.f64s(0)?;
        each(call, x.len(), |i| Ok(scipy::itairy(x[i])))
    },
};

/// The first real zeros.  Numbers: how many, 0 for Ai or 1 for Bi.  Results: the zeros of the function and of its derivative,
/// the function at the latter and the derivative at the former.
pub const ZEROS: Kernel = Kernel {
    name: "airy-zeros",
    what: "Zeros of Airy functions",
    need: |x, _| {
        let &[n, _] = x else { return Need::default() };
        need(4.0, n)
    },
    run: |call| {
        let [n, bi] = call.numbers()?;
        spf_airy::set_stop(Some(stop));
        let f = if bi != 0.0 { scipy::bi_zeros } else { scipy::ai_zeros };
        let all = f(n as usize, &stop).map_err(code)?;
        // (a stop during the last zero)
        if stop() {
            return Err(STOPPED);
        }
        for v in all {
            call.give_f64s(v)?;
        }
        Ok(())
    },
};
