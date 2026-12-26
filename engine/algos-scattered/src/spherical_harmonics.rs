//! Spherical harmonics (engine/algo-scattered-spherical-harmonics), for lib/_packs/scattered_spherical_harmonics.py.

use algohost::*;
use spherical_harmonics::*;

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Degree { .. } => own(0),
        Error::TooLarge => own(1),
        // (the Python side checks orders, lengths and colatitudes)
        _ => HOST,
    }
}

/// The orthonormal Legendre functions without the sign (-1)^m, one for each element, and their derivatives.  Arrays: degrees, orders
/// (uint32), colatitudes in [0, pi].  Numbers: the order of the highest derivative, the largest degree and order.  Result: a row for
/// each derivative.
pub const LEGENDRE_AT: Kernel = Kernel {
    name: "spherical-harmonics-at",
    what: "Spherical harmonics",
    // (the elements' order twice, 4 bytes each; 96 bytes for each eight elements and each of one, three or five neighbouring orders;
    // the sort's counts; the seeds for each order and the steps for each degree)
    need: |x, len| {
        let (&[diff, l, m], &[n, ..]) = (x, len) else { return Need::default() };
        let results = 8.0 * (diff + 1.0) * n;
        Need {
            work: results + 8.0 * n + (2.0 * diff + 1.0) * (12.0 * n + 96.0) + 4.0 * 65536.0 + 8.0 * (m + 4.0) + 24.0 * (l + 1.0),
            largest: results.max(12.0 * n + 96.0).max(24.0 * (l + 1.0)).max(8.0 * (m + 4.0)).max(4.0 * 65536.0),
            results,
        }
    },
    run: |call| {
        let [diff, ..] = call.numbers::<3>()?;
        let (l, m, theta) = (call.u32s(0)?, call.u32s(1)?, call.f64s(2)?);
        let v = legendre_at(&l, &m, &theta, diff as usize, &stop).map_err(code)?;
        call.give(Array::F64(v), &[diff as usize + 1, theta.len()])
    },
};

/// The same functions for all degrees to lmax and orders to mmax.  Array: colatitudes.  Numbers: the order of the highest derivative,
/// lmax, mmax.  Result: by derivative, degree, order, colatitude.
pub const LEGENDRE_TABLE: Kernel = Kernel {
    name: "spherical-harmonics-table",
    what: "Spherical harmonics",
    // (for each degree 5 orders of 16 blocks of 96 bytes; those blocks' angles; seeds and steps)
    need: |x, len| {
        let (&[diff, l, m], &[n]) = (x, len) else { return Need::default() };
        let results = 8.0 * (diff + 1.0) * (l + 1.0) * (m + 1.0) * n;
        Need {
            work: results + 7680.0 * (l + 1.0) + 4096.0 + 8.0 * (m.min(l) + 4.0) + 24.0 * (l + 1.0),
            largest: results.max(1536.0 * (l + 1.0)),
            results,
        }
    },
    run: |call| {
        let [diff, l, m] = call.numbers()?;
        let theta = call.f64s(0)?;
        let v = legendre_table(l as usize, m as usize, &theta, diff as usize, &stop).map_err(code)?;
        call.give(Array::F64(v), &[diff as usize + 1, l as usize + 1, m as usize + 1, theta.len()])
    },
};
