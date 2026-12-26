//! Fresnel integrals of complex argument, the modified ones and the complex zeros (engine/algo-airy-fresnel), for
//! lib/_packs/airy_fresnel.py.

use algohost::*;
use spf_fresnel::{users::scipy, zero, Error, Kind, C64};

/// The most values of a call: the Python side gives longer rows in blocks.  The digits of pi and log 2 that the engine keeps
/// stay in the module after a call and split its free memory, so that the arrays of a large call, admitted for their sizes,
/// may not fit into the pieces.  Arrays this short always fit into what DIGITS adds.
const BLOCK: usize = 4096;

/// What the numbers of a few thousand bits take, for one value at a time (engine/algo-airy-fresnel/SPEC.md, "Cost": 2560
/// bits at most, on arguments that are exact to 4300 bits), the kept digits, and a piece too short for a column (32 kB)
/// beside each of the few that are kept.
const DIGITS: f64 = 1048576.0;

/// A column of n numbers, or the refusal.
fn column(n: usize) -> Result<Vec<f64>, i32> {
    if n > BLOCK {
        return Err(HOST);
    }
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

/// Two complex values for each of n arguments, as four columns; `stop` is asked before each argument (0.1 to 1 ms, and
/// less than half a second for the hardest one known).
fn pairs(call: &mut Call, n: usize, f: impl Fn(usize) -> (C64, C64)) -> Result<(), i32> {
    let mut out = [column(n)?, column(n)?, column(n)?, column(n)?];
    for i in 0..n {
        if stop() {
            return Err(STOPPED);
        }
        let (a, b) = f(i);
        for (v, x) in out.iter_mut().zip([a.re, a.im, b.re, b.im]) {
            v.push(x);
        }
    }
    out.into_iter().try_for_each(|v| call.give_f64s(v))
}

/// S and C at complex arguments.  Arrays: their real and imaginary parts.  Results: the parts of S, then of C.
pub const FRESNEL: Kernel = Kernel {
    name: "fresnel",
    what: "Fresnel integrals",
    // (the four columns of results, which are all it makes)
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        Need { work: 32.0 * n + DIGITS, largest: 8.0 * n, results: 32.0 * n }
    },
    run: |call| {
        let (x, y) = (call.f64s(0)?, call.f64s(1)?);
        if x.len() != y.len() {
            return Err(HOST);
        }
        pairs(call, x.len(), |i| scipy::fresnel_c(C64::new(x[i], y[i])))
    },
};

/// F+ and K+ at real arguments (F- and K- are their conjugates).  Arrays: the arguments.  Results: the parts of F+, then of K+.
pub const MODIFIED: Kernel = Kernel {
    name: "fresnel_modified",
    what: "Modified Fresnel integrals",
    need: |_, len| {
        let &[n] = len else { return Need::default() };
        Need { work: 32.0 * n + DIGITS, largest: 8.0 * n, results: 32.0 * n }
    },
    run: |call| {
        let x = call.f64s(0)?;
        pairs(call, x.len(), |i| scipy::modfresnelp(x[i]))
    },
};

/// Zeros of S or C with 0 < y < x, in order of the modulus.  Numbers: 0 for S or 1 for C, the number of the first one (from 1), and how many.  Results:
/// their real and imaginary parts.
pub const ZEROS: Kernel = Kernel {
    name: "fresnel_zeros",
    what: "Zeros of the Fresnel integrals",
    need: |x, _| {
        let &[_, _, n] = x else { return Need::default() };
        Need { work: 16.0 * n + DIGITS, largest: 8.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let [cosine, first, n] = call.numbers()?;
        let kind = if cosine != 0.0 { Kind::C } else { Kind::S };
        // (one by one, not `zeros`: its list would be a further array)
        let (mut re, mut im) = (column(n as usize)?, column(n as usize)?);
        for i in (first as u64..).take(n as usize) {
            if stop() {
                return Err(STOPPED);
            }
            let z = zero(kind, i).map_err(|e| match e {
                Error::Uncertain => own(0),
                Error::Stopped => STOPPED,
                Error::Index | Error::Count => HOST,
            })?;
            re.push(z.value.re);
            im.push(z.value.im);
        }
        call.give_f64s(re)?;
        call.give_f64s(im)
    },
};
