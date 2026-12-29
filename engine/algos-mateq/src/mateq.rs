//! Matrix equations (engine/algo-mateq-mateq), for lib/_packs/mateq_mateq.py.

use algohost::*;
use mateq::{Error, Linear, Riccati, RiccatiInput, Which, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::BadLength => HOST,
        Error::TooLarge => own(0),
        Error::NonFinite => own(1),
        Error::NotHermitian(Which::Q) => own(2),
        Error::NotHermitian(_) => own(3),
        Error::SingularCoefficient(Which::E) => own(4),
        Error::SingularCoefficient(_) => own(5),
        Error::Singular => own(6),
        Error::NoConvergence => own(7),
        Error::Overflow => own(8),
        Error::Underflow => own(9),
        Error::Inaccurate { .. } => own(10),
        Error::NoStabilizingSolution => own(11),
        Error::NotCertified { .. } => own(12),
    }
}

/// Complex numbers come and go as pairs of float64.
fn pairs(v: Vec<f64>) -> Vec<C64> {
    v.chunks_exact(2).map(|z| C64 { re: z[0], im: z[1] }).collect()
}

fn flat(v: Vec<C64>) -> Vec<f64> {
    let mut out = Vec::with_capacity(2 * v.len());
    v.iter().for_each(|z| out.extend([z.re, z.im]));
    out
}

fn give_complex(call: &mut Call, v: Vec<C64>, columns: usize, rows: usize) -> Result<(), i32> {
    call.give(Array::F64(flat(v)), &[columns, rows, 2])
}

/// Solve a linear equation.  Arrays: A (m x m), B (n x n; None in the Lyapunov equations), C (m x n), column by column, a
/// complex number as two.  Numbers: the equation (0: A X + X B = C, 1: A X B - X + C = 0, 2: A X + X A^H = C, 3:
/// A X A^H - X + C = 0), 1 for complex numbers, m, n.  Results: X, a row for each column, and [residual, rcond].
pub const LINEAR: Kernel = Kernel {
    name: "mateq-linear",
    what: "A linear matrix equation",
    // In matrices of the orders m x m, n x n and m x n, the most that is there at once.  For m x m (and n x n) it is the Schur
    // form of a balanced A: A balanced and scaled, 2, the form and what la.eig-dense works in, 8 (its SPEC.md: about 7), and 2
    // for the pieces the heap is in.  For m x n it is an accurate product in the refinement (linear.rs, `solve`; acc.rs,
    // `Acc::mul`), where the squares have no more than they had before:
    //   `drive`: C balanced, and the first of two solutions                                         2
    //   `solve`: c1, f, y twice, x1, c2                                                             6
    //   the refinement: pc, px, ax, the sum r and what is added to it, each a sum of two matrices  11
    //   the product, its slices and parts                                                           7
    //   the pieces the heap is in                                                                   2
    // and a complex equation's arrays once more, converted.
    need: |x, _| {
        let &[_, complex, m, n] = x else { return Need::default() };
        let (a, b, c) = (m * m, n * n, m * n);
        let bytes = 8.0 * (1.0 + complex);
        Need {
            work: bytes * ((12.0 + complex) * (a + b) + (28.0 + complex) * c) + SMALL * (m + n) + FIXED,
            largest: bytes * a.max(b),
            results: bytes * c,
        }
    },
    run: |call| {
        let [equation, complex, m, n] = call.numbers()?;
        let (m, n) = (m as usize, n as usize);
        let (a, b, c) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?);
        let two = equation == 0.0 || equation == 1.0;
        if two != b.is_some() || !two && m != n {
            return Err(HOST);
        }
        let b = b.unwrap_or_default();
        let known = if complex != 0.0 {
            let (a, b, c) = (pairs(a), pairs(b), pairs(c));
            let Linear { x, residual, rcond } = match equation as u32 {
                0 => mateq::zsylvester(&a, m, &b, n, &c, &stop),
                1 => mateq::zstein(&a, m, &b, n, &c, &stop),
                2 => mateq::zlyap(&a, n, &c, &stop),
                _ => mateq::zdlyap(&a, n, &c, &stop),
            }
            .map_err(code)?;
            drop((a, b, c));
            give_complex(call, x, n, m)?;
            vec![residual, rcond]
        } else {
            let Linear { x, residual, rcond } = match equation as u32 {
                0 => mateq::sylvester(&a, m, &b, n, &c, &stop),
                1 => mateq::stein(&a, m, &b, n, &c, &stop),
                2 => mateq::lyap(&a, n, &c, &stop),
                _ => mateq::dlyap(&a, n, &c, &stop),
            }
            .map_err(code)?;
            call.give(Array::F64(x), &[n, m])?;
            vec![residual, rcond]
        };
        call.give_f64s(known)
    },
};

/// The vectors of the orders (scalings, eigenvalues, pivots, the headers of the arrays), in bytes for each row or column.
const SMALL: f64 = 1024.0;
/// GEMM's own buffers, the crate's and la.eig-dense's.
const FIXED: f64 = 4e6;

/// Solve an algebraic Riccati equation.  Arrays: A (n x n), B (n x m), Q (n x n), R (m x m), E (n x n) or None, S (n x m)
/// or None, as above.  Numbers: 1 for the discrete equation, 1 for complex numbers, n, m, 1 to balance the states.
/// Results: X (Hermitian), the gain K (a row for each column), the eigenvalues of the closed loop as pairs, and
/// [residual, error_bound, gain_error, kappa, steps].
pub const RICCATI: Kernel = Kernel {
    name: "mateq-riccati",
    what: "An algebraic Riccati equation",
    // In matrices of the orders n x n (and more of them with E), n x m and m x m, a sum of two matrices with the bound of its
    // error (`Acc`) as three (riccati.rs, care.rs):
    //   `drive`: the equation as given, and the best answer until now        5 + 1  3  1
    //   the scaled equation, a `Problem`                                     5 + 5  4  3
    //   `attempt` (CARE): the reduced equation and the Hamiltonian          10      3  1
    //   `refine`: the best answer, the last X and closed loop; in it a
    //   second `Problem`                                                    11 + 5  5  3
    //   `newton`: X, and all that is known at the best one                  10      4
    //   `evaluate`: the certificate's matrices, or the residual's (`at`)    44 + 8 32 27
    // and a complex equation's arrays, converted                             2 + 1  2  1
    need: |x, len| {
        let (&[discrete, complex, n, m, _], &[_, _, _, _, e, _]) = (x, len) else { return Need::default() };
        let (nn, nm, mm) = (n * n, n * m, m * m);
        let e = if e > 0.0 { 1.0 } else { 0.0 };
        let bytes = 8.0 * (1.0 + complex);
        let hamiltonian = if discrete != 0.0 { 0.0 } else { 4.0 * bytes * nn };
        Need {
            work: bytes * ((85.0 + 19.0 * e + complex * (2.0 + e)) * nn + (51.0 + 2.0 * complex) * nm + (35.0 + complex) * mm) + SMALL * (n + m) + FIXED,
            largest: hamiltonian.max(8.0 * (2.0 * n + m) * (2.0 * n + m)).max(bytes * mm),
            results: bytes * (nn + nm) + 16.0 * n,
        }
    },
    run: |call| {
        let [discrete, complex, n, m, balance] = call.numbers()?;
        let (n, m, balance) = (n as usize, m as usize, balance != 0.0);
        let (a, b, q, r) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let (e, s) = (call.f64s_or_none(4)?, call.f64s_or_none(5)?);
        let (loops, known) = if complex != 0.0 {
            let (a, b, q, r, e, s) = (pairs(a), pairs(b), pairs(q), pairs(r), e.map(pairs), s.map(pairs));
            let p = RiccatiInput { n, m, a: &a, b: &b, q: &q, r: &r, e: e.as_deref(), s: s.as_deref(), balance };
            let Riccati { x, k, closed_loop, residual, error_bound, gain_error, kappa, steps } =
                if discrete != 0.0 { mateq::zdare(&p, &stop) } else { mateq::zcare(&p, &stop) }.map_err(code)?;
            drop((a, b, q, r, e, s));
            give_complex(call, x, n, n)?;
            give_complex(call, k, n, m)?;
            (closed_loop, vec![residual, error_bound, gain_error, kappa, steps as f64])
        } else {
            let p = RiccatiInput { n, m, a: &a, b: &b, q: &q, r: &r, e: e.as_deref(), s: s.as_deref(), balance };
            let Riccati { x, k, closed_loop, residual, error_bound, gain_error, kappa, steps } =
                if discrete != 0.0 { mateq::dare(&p, &stop) } else { mateq::care(&p, &stop) }.map_err(code)?;
            call.give(Array::F64(x), &[n, n])?;
            call.give(Array::F64(k), &[n, m])?;
            (closed_loop, vec![residual, error_bound, gain_error, kappa, steps as f64])
        };
        call.give(Array::F64(flat(loops)), &[n, 2])?;
        call.give_f64s(known)
    },
};
