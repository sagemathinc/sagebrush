//! Sparse systems by the LU factors of a simplex basis (engine/algo-linprog-basis-lu), for lib/_packs/linprog_basis_lu.py.

use algohost::*;
use lp_basis_lu::{BasisLu, ColMatrix, Error, Options};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Singular { .. } => own(0),
        Error::TooLarge { .. } => own(1),
        // a matrix that isn't one, numbers that aren't finite, a result out of range, a residual that stays too large
        _ => own(2),
    }
}

/// The matrix by columns, as it came.
struct Columns {
    starts: Vec<usize>,
    rows: Vec<usize>,
    values: Vec<f64>,
}

impl Columns {
    /// f(row, column, value) of each entry, with the two exchanged for the transpose.
    fn each(&self, trans: bool, mut f: impl FnMut(usize, usize, f64)) {
        for (j, w) in self.starts.windows(2).enumerate() {
            for q in w[0]..w[1] {
                let (i, v) = (self.rows[q], self.values[q]);
                if trans { f(j, i, v) } else { f(i, j, v) }
            }
        }
    }

    /// Leaves r = a - Mx in `r`, and gives the largest |r_i| beside the terms of its row, t_i = |a_i| + sum |m_ij x_j|: x solves a
    /// system whose numbers differ by about that much, each beside its own size.  Where all terms are as small as the rounding
    /// of larger ones elsewhere, t_i says nothing, and the row's `sums` times the largest |x_j| is added (Arioli, Demmel and
    /// Duff, Solving sparse linear systems with sparse backward error, 1989).
    fn error(&self, trans: bool, sums: &[f64], x: &[f64], a: &[f64], r: &mut [f64], t: &mut [f64]) -> f64 {
        r.copy_from_slice(a);
        t.iter_mut().zip(a).for_each(|(t, a)| *t = a.abs());
        self.each(trans, |i, j, v| {
            let s = v * x[j];
            r[i] -= s;
            t[i] += s.abs();
        });
        let top = x.iter().fold(0.0, |a: f64, x| a.max(x.abs()));
        let small = 1000.0 * x.len() as f64 * f64::EPSILON;
        let mut worst = 0.0f64;
        for ((r, t), (sum, a)) in r.iter().zip(t.iter()).zip(sums.iter().zip(a)) {
            if *r != 0.0 {
                let all = sum * top;
                let q = r.abs() / if *t > small * (all + a.abs()) { *t } else { t + all };
                worst = if q.is_nan() { f64::INFINITY } else { worst.max(q) };
            }
        }
        worst
    }
}

/// Steps of refinement at most, the error that needs none, and the one that is no solution.
const STEPS: usize = 4;
const FINE: f64 = 4.0 * f64::EPSILON;
const BAD: f64 = 1e-12;

/// Solves B x = a, or B'x = a, for several a.  Arrays: B by columns (starts, row indices, values) and the right-hand sides, one
/// after the other.  Numbers: B's order, how many right-hand sides, 1 for B', the most entries of the factors with what is
/// still to be eliminated, 1 to refuse no pivot but an exact 0.  Result: the solutions, a row for each.
///
/// Without that last number a pivot that can be all rounding ends the call as a singular matrix does.  For then nothing here tells
/// whether the matrix is singular, and refinement would make a solution for one that is: the caller finds out.  The pack's test of a solution is in one norm, made for bases whose rows are of one size, and it leaves a relative
/// error of 1e-11 alone; so each solution is refined here until every row holds beside its own terms, or refused.
pub const SOLVE: Kernel = Kernel {
    name: "basis-lu",
    what: "a sparse system",
    // For order m, z entries of B, k right-hand sides and at most e entries (4-byte indices, 8-byte values, a Vec's room at most
    // twice its numbers and, while it grows, three times):
    // - B: the starts and rows widened, 4 (m + z), the checked copy, 4 m + 12 z, and the one by columns and the one by rows, 24 (m + z);
    // - the factors of an earlier attempt, kept while the next is made (the threshold rises twice at most): 24 e for L and U
    //   both ways, 24 (m + z) for B's copies, 50 m for lists and starts, 120 m for the vectors of its solves;
    // - the attempt that is made: peeling 130 m + 12 z; its nucleus, an entry in 24 bytes by column and 4 by row, in rooms
    //   that are given back once they are 4 times too large, so 112 for each entry of e and 450 for each line; or, once the
    //   nucleus is gone, L and U twice more, which is less.
    // (the vectors of `error` come when the nucleus is gone)
    need: |x, len| {
        let (&[m, k, _, e, _], &[_, z, ..]) = (x, len) else { return Need::default() };
        let results = 8.0 * m * k;
        Need {
            work: results + 136.0 * e + 80.0 * z + 850.0 * m + 65536.0,
            largest: results.max(16.0 * e).max(16.0 * m),
            results,
        }
    },
    run: |call| {
        let [m, k, trans, max_entries, any] = call.numbers()?;
        let (order, m, k, trans) = (m, m as usize, k as usize, trans == 1.0);
        let wide = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<usize>>();
        let b = Columns { starts: wide(call.u32s(0)?), rows: wide(call.u32s(1)?), values: call.f64s(2)? };
        let rhs = call.f64s(3)?;
        if m == 0 || rhs.len() != m * k {
            return Err(HOST);
        }
        // (rounding grows with the order: 1e-13 is that of about 450 steps)
        let rank_tol = if any == 1.0 { 0.0 } else { (order * f64::EPSILON).clamp(Options::default().rank_tol, 1e-10) };
        let options = Options { rank_tol, max_entries: max_entries as usize, ..Options::default() };
        let checked = ColMatrix::new(m, m, &b.starts, &b.rows, &b.values).map_err(code)?;
        let mut lu = BasisLu::factor(&checked, &(0..m).collect::<Vec<_>>(), options, &stop).map_err(code)?;
        drop(checked);
        let mut solve = |a: &[f64]| if trans { lu.btran(a, &stop) } else { lu.ftran(a, &stop) }.map(|s| s.x);
        let (mut sums, mut r, mut t) = (vec![0.0f64; m], vec![0.0; m], vec![0.0; m]);
        b.each(trans, |i, _, v| sums[i] += v.abs());
        let mut out = Vec::with_capacity(m * k);
        for a in rhs.chunks_exact(m) {
            let mut x = solve(a).map_err(code)?;
            let mut error = b.error(trans, &sums, &x, a, &mut r, &mut t);
            for _ in 0..STEPS {
                if error <= FINE {
                    break;
                }
                let better: Vec<f64> = match solve(&r) {
                    Ok(d) => x.iter().zip(d).map(|(x, d)| x + d).collect(),
                    Err(Error::Cancelled) => return Err(STOPPED),
                    Err(_) => break,
                };
                let now = b.error(trans, &sums, &better, a, &mut r, &mut t);
                if now >= error {
                    break;
                }
                let slow = now > 0.5 * error;
                (x, error) = (better, now);
                if slow {
                    break;
                }
            }
            if error > BAD {
                return Err(own(2));
            }
            out.extend_from_slice(&x);
        }
        call.give(Array::F64(out), &[k, m])
    },
};
