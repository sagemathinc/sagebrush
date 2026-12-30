//! Zeta(s) - 1, the Hurwitz zeta function, the polylogarithm and Lerch's Phi, element by element
//! (engine/algo-zeta-zeta-polylog), for lib/_packs/zeta_zeta_polylog.py.

use algohost::*;
use zeta_polylog::C64;

/// How many values a call has: its arrays have one length, or length 1 for a number that all share.
fn count(lengths: impl Iterator<Item = usize> + Clone) -> Result<usize, i32> {
    let n = if lengths.clone().any(|l| l == 0) { 0 } else { lengths.clone().max().unwrap_or(0) };
    if lengths.clone().all(|l| l == n || l == 1) { Ok(n) } else { Err(HOST) }
}

/// The values of N columns at each row of the call's M arrays, as N results.  The host is asked before each row: one
/// takes from a few microseconds to some 10 milliseconds, and the pack's own polls have no one to ask in here.
fn rows<const M: usize, const N: usize>(call: &mut Call, f: impl Fn([f64; M]) -> [f64; N]) -> Result<(), i32> {
    let mut arrays: [Vec<f64>; M] = [const { Vec::new() }; M];
    for (i, a) in arrays.iter_mut().enumerate() {
        *a = call.f64s(i)?;
    }
    let n = count(arrays.iter().map(Vec::len))?;
    let mut out: [Vec<f64>; N] = [const { Vec::new() }; N];
    for v in &mut out {
        v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    }
    for i in 0..n {
        if stop() {
            return Err(STOPPED);
        }
        let row = f(std::array::from_fn(|j| if arrays[j].len() == 1 { arrays[j][0] } else { arrays[j][i] }));
        for (v, x) in out.iter_mut().zip(row) {
            v.push(x);
        }
    }
    drop(arrays);
    out.into_iter().try_for_each(|v| call.give_f64s(v))
}

/// The results and nothing else: a column of n numbers for each, made once at its size.  (No function of the pack
/// allocates; n is at most the longest array.)
fn need(columns: f64, lengths: &[f64]) -> Need {
    let n = lengths.iter().fold(0.0, |a: f64, &b| a.max(b));
    Need { work: 8.0 * columns * n, largest: 8.0 * n, results: 8.0 * columns * n }
}

/// The Riemann zeta function for real s.  Array: s.  Result: the values.
pub const ZETA: Kernel = Kernel {
    name: "zeta-polylog zeta",
    what: "The zeta function",
    need: |_, len| need(1.0, len),
    run: |call| rows(call, |[s]| [zeta_polylog::zeta(s)]),
};

/// zeta(x) - 1 for real x.  Array: x.  Result: the values.
pub const ZETAC: Kernel = Kernel {
    name: "zeta-polylog zetac",
    what: "zeta(x) - 1",
    need: |_, len| need(1.0, len),
    run: |call| rows(call, |[x]| [zeta_polylog::zetac(x)]),
};

/// The Hurwitz zeta function, continued in s.  Arrays: s, a.  Result: the values, NaN outside the domain.
pub const HURWITZ: Kernel = Kernel {
    name: "zeta-polylog hurwitz",
    what: "The Hurwitz zeta function",
    need: |_, len| need(1.0, len),
    run: |call| rows(call, |[s, a]| [zeta_polylog::hurwitz_zeta(s, a)]),
};

/// Li_s(z).  Arrays: s, and z's real and imaginary parts (on the cut the sign of a zero says which side).  Results: the
/// values' real and imaginary parts.
pub const POLYLOG: Kernel = Kernel {
    name: "zeta-polylog polylog",
    what: "The polylogarithm",
    need: |_, len| need(2.0, len),
    run: |call| {
        rows(call, |[s, re, im]| {
            let v = zeta_polylog::polylog(s, C64 { re, im });
            [v.re, v.im]
        })
    },
};

/// SciPy's spence(x) = Li_2(1 - x) for real x: NaN for x < 0 and at infinity.
fn spence(x: f64) -> f64 {
    if !(0.0..f64::INFINITY).contains(&x) {
        return f64::NAN;
    }
    // (next to 0, 1 - x has lost digits of x that count, as the slope is log x: DLMF 25.12.6)
    if x != 0.0 && x < 0.25 {
        PI2_6 - x.ln() * (-x).ln_1p() - zeta_polylog::polylog_real(2.0, x)
    } else {
        zeta_polylog::polylog_real(2.0, 1.0 - x)
    }
}

/// The same for complex z = x + iy, NaN where a part isn't finite.  A zero y says by its sign from which side the cut is
/// met, x < 0.
fn spence_complex(x: f64, y: f64) -> [f64; 2] {
    if !(x.is_finite() && y.is_finite()) {
        return [f64::NAN; 2];
    }
    if x == 1.0 && y == 0.0 {
        return [0.0; 2];
    }
    let r = x.hypot(y);
    if r != 0.0 && r < 0.25 {
        let ((a, b), v) = ((r.ln(), y.atan2(x)), zeta_polylog::polylog(2.0, C64 { re: x, im: y }));
        // (log(1 - z))
        let (c, d) = (0.5 * (x * (x - 2.0) + y * y).ln_1p(), (-y).atan2(1.0 - x));
        return [PI2_6 - (a * c - b * d) - v.re, -(a * d + b * c) - v.im];
    }
    let v = zeta_polylog::polylog(2.0, C64 { re: 1.0 - x, im: -y });
    [v.re, v.im]
}
const PI2_6: f64 = std::f64::consts::PI * std::f64::consts::PI / 6.0;

/// SciPy's spence.  Arrays: x, or z's real and imaginary parts.  Number: 1 or 2, how many parts.  Results: the values, or
/// their real and imaginary parts.
pub const SPENCE: Kernel = Kernel {
    name: "zeta-polylog spence",
    what: "Spence's function",
    need: |x, len| need(x.first().copied().unwrap_or(2.0), len),
    run: |call| match call.numbers()? {
        [1.0] => rows(call, |[x]| [spence(x)]),
        [2.0] => rows(call, |[x, y]| spence_complex(x, y)),
        _ => Err(HOST),
    },
};

/// Lerch's Phi(z, s, a).  Arrays: z's real and imaginary parts, s, a.  Results: the values' real and imaginary parts, and
/// 1 where the pack gives a value, 0 where it doesn't.
pub const LERCH: Kernel = Kernel {
    name: "zeta-polylog lerch",
    what: "Lerch's Phi",
    need: |_, len| need(3.0, len),
    run: |call| {
        rows(call, |[re, im, s, a]| match zeta_polylog::lerch_phi(C64 { re, im }, s, a) {
            Some(v) => [v.re, v.im, 1.0],
            None => [f64::NAN, f64::NAN, 0.0],
        })
    },
};
