//! Eigenvalues of matrix polynomials (engine/algo-spectra-polyeig), for lib/_packs/spectra_polyeig.py.

use algohost::*;
use polyeig::{Error, Options, Polyeig, QzError, C64};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        // (its sizes are bounded by the call's memory long before its own bound: the allocator refused an array)
        Svd(polyeig::SvdError::TooLarge) => MEMORY,
        Degree | BadLength | BadTolerance => HOST,
        TooLarge | Qz(QzError::TooLarge) => own(0),
        NonFinite => own(1),
        Zero => own(2),
        Overflow => own(3),
        Qz(_) | Svd(_) => own(4),
    }
}

fn numbers(v: Vec<C64>) -> Vec<f64> {
    v.iter().flat_map(|z| [z.re, z.im]).collect()
}

/// The eigenvalues z of A_0 + z A_1 + ... + z^d A_d, by ascending |z|, and their vectors.  Array: the coefficients one
/// after the other, each by columns, as float64 numbers or as pairs of them.  Numbers: the order n, the degree d >= 1, 1 for
/// complex coefficients, 1 for condition numbers too.  Results: z (dn x 2: real and imaginary parts), the right vectors (dn x n x 2,
/// one a row), the condition numbers of (alpha : beta) (dn, or none), and [the largest backward error, 1 if P may be singular, 1 if the set
/// fits det P, 1 if it can't be tested everywhere] (engine/algo-spectra-polyeig/SPEC.md, "Result").
///
/// What it needs, in bytes, with N = dn, c = 1 or 2 numbers an entry, and v = 1 or 2 kinds of vectors:
/// - the coefficients, C = (d + 1) n^2 entries: a complex copy of the input (16 C, for c = 2), and for the scaling from the norms and the one
///   of the run each time a copy (8 c C) and a complex one (16 C);
/// - the factors of A_0 and A_d, U and V, twice: 64 c n^2; unit vectors and the like, 64 n^2;
/// - the pencil: 16 c N^2, and beside it the constraint taken out: V of order up to 2n, U, and with left vectors two arrays of N n;
/// - in QZ, matrices of 8 N^2: with real numbers A, B, S, T, Q and Z (6) and, when A X and B X are formed, X, A X (4) and the parts
///   of X and of the product and that itself (6): 16; with left vectors X, A X and B X are kept (6), and beside Y, A^H Y (4) there are
///   A^H and B^H (2) and the 6: 24.  With complex numbers 12, and X, A X (4), and the parts and the product (8): 24; with left ones 12 + 6 + 4 + 4 + 8 = 34;
/// - the sets of eigenvalues, all kept until one is chosen, each N pairs with vectors of n complex numbers and about 200 bytes besides.  With g groups of sizes
///   there are at most g + 1 + 6 runs and 2 + g + 1 + 6 + 2 judged sets.  g <= d, and g <= 28: the groups' slopes on the hull of
///   (i, log2 ||A_i||) are 24 apart, and the logarithms span less than 2,100, which 14 rising or 14 falling ones (24 (0 + ... + 13)) exceed;
/// - the workspaces of the matrix products of three crates, which stay (4 MB), the points of the determinant test, and a few hundred
///   bytes for each eigenvalue.
pub const POLYEIG: Kernel = Kernel {
    name: "polyeig",
    what: "polyeig",
    need: |x, _| {
        let &[n, d, complex, left] = x else { return Need::default() };
        let (c, v, order, all) = (1.0 + complex, 1.0 + left, n * d, (d + 1.0) * n * n);
        let qz = match (complex == 1.0, left == 1.0) {
            (false, false) => 16.0,
            (false, true) | (true, false) => 24.0,
            (true, true) => 34.0,
        };
        let groups = if d > 1.0 { d.min(28.0) } else { 0.0 };
        let sets = if d > 1.0 { 18.0 + 2.0 * groups } else { 18.0 };
        Need {
            work: 16.0 * complex * all + 2.0 * (8.0 * c + 16.0) * all
                + 64.0 * (c + 1.0) * n * n
                + 8.0 * c * (5.0 * n * n + 2.0 * left * order * n)
                + (16.0 * c + 8.0 * qz) * order * order
                + sets * order * (16.0 * v * n + 200.0)
                + 400.0 * order
                + 5e6,
            largest: (16.0 * order * order).max(32.0 * order * n).max(16.0 * complex * all),
            results: order * (16.0 * n + 32.0),
        }
    },
    run: |call| {
        let [n, degree, complex, left] = call.numbers()?;
        let (n, count, options) = (n as usize, degree as usize + 1, Options { left: left == 1.0, ..Options::default() });
        let given = call.f64s(0)?;
        let size = n * n;
        if given.len() != count * size * if complex == 1.0 { 2 } else { 1 } {
            return Err(HOST);
        }
        // (no chunks of length 0: n = 0 has the empty answer, which the Python side gives)
        if size == 0 {
            return Err(HOST);
        }
        let found = if complex == 1.0 {
            let a: Vec<C64> = given.chunks_exact(2).map(|z| C64::new(z[0], z[1])).collect();
            drop(given);
            polyeig::polyeig(&a.chunks_exact(size).collect::<Vec<_>>(), n, options, &stop)
        } else {
            polyeig::polyeig(&given.chunks_exact(size).collect::<Vec<_>>(), n, options, &stop)
        };
        let Polyeig { z, x, chordal, worst, regularity, complete, blind, .. } = found.map_err(code)?;
        let order = z.len();
        call.give(Array::F64(numbers(z)), &[order, 2])?;
        call.give(Array::F64(numbers(x)), &[order, n, 2])?;
        call.give_f64s(chordal)?;
        call.give_f64s(vec![worst, regularity.singular as u8 as f64, complete as u8 as f64, blind as u8 as f64])
    },
};
