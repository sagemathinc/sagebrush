//! Quadratic programs with bounds only (engine/algo-quadprog-bound-constrained), for lib/_packs/quadprog_bound_constrained.py.

use algohost::*;
use qp_box::{Convexity, Csc, Hessian, Options, Problem, Product, Status};
use std::cell::Cell;

fn code(e: qp_box::Error) -> i32 {
    use qp_box::Error::*;
    match e {
        Size(_) | Structure | Duplicate { .. } => HOST,
        NotFinite(_) => own(0),
        Range(_) => own(1),
        BadBounds(_) => own(2),
        NotSymmetric { .. } => own(3),
        ProductNotSymmetric => own(4),
        BadOption(_) => own(5),
        TooLarge => own(6),
    }
}

/// Entries of H between two questions to `stop` where the result's Hx is formed.
const PIECE: usize = 1 << 22;

/// r = Hx + g at the end, for the multipliers. `h` is what the solver had; a sparse one has both triangles here.
fn residual(h: &Hessian, x: &[f64], g: &[f64], failed: &Cell<bool>) -> Result<Vec<f64>, i32> {
    let n = x.len();
    let mut r = vec![0.0; n];
    let mut done = 0;
    let mut column = |len: usize| {
        done += len;
        if done >= PIECE {
            done = 0;
            return if stop() { Err(STOPPED) } else { Ok(()) };
        }
        Ok(())
    };
    match h {
        Hessian::Dense(a) => {
            for (j, &t) in x.iter().enumerate() {
                column(n)?;
                r.iter_mut().zip(&a[j * n..(j + 1) * n]).for_each(|(r, h)| *r += h * t);
            }
        }
        Hessian::Sparse(c) => {
            for (j, &t) in x.iter().enumerate() {
                let k = c.colptr[j]..c.colptr[j + 1];
                column(k.len())?;
                c.rowind[k.clone()].iter().zip(&c.values[k]).for_each(|(&i, h)| r[i] += h * t);
            }
        }
        Hessian::Product(p) => {
            (p.apply)(x, &mut r);
            if failed.get() {
                return Err(STOPPED);
            }
        }
    }
    r.iter_mut().zip(g).for_each(|(r, g)| *r += g);
    Ok(r)
}

/// Minimize x'Hx/2 + g'x for l <= x <= u.  Arrays: H as n * n numbers, or None; its column starts and row indices (uint32)
/// and values, both triangles, or None; g, l, u; the start or None (then 0; it is moved into the box); the diagonal
/// of an H given as a function, or None.  Numbers: tol, the same as an absolute limit of the projected gradient, the gap's relative tolerance, 1 if H is known to be
/// positive semidefinite, the most products with H.  Function, if H isn't an array: v, a row, to Hv.
/// Results: x; Hx + g; [status (as in `Status`: 0 optimal, 1 converged, 2 a KKT point with H indefinite, 3 unbounded, 4 the same
/// up to rounding, 5 the limit, 6 stalled, 7 not finite), convexity (0 proved, 1 promised, 2 unknown, 3 negative curvature found), q(x),
/// the gap, products, steps of conjugate gradients, rounds]; the ray, or no numbers.
pub const SOLVE: Kernel = Kernel {
    name: "bound_constrained",
    what: "Quadratic programming with bounds",
    // Beside H the solver has at most 21 vectors of n numbers (SPEC.md, Cost), the binding Hx + g, and the copies of x it gives back
    // are those vectors themselves: 24 cover the vectors of bools and column starts too.  A sparse H of k entries: its indices once more as usize (4 k),
    // and while both triangles are sorted 16 k, with the 12 k that stay.  A function's argument and result are copied
    // outside the module: 16 n.
    need: |_, len| {
        let (Some(&k), Some(&n)) = (len.get(2), len.get(4)) else { return Need::default() };
        Need { work: 8.0 * 24.0 * n + 32.0 * k + 4096.0, largest: (16.0 * k).max(8.0 * n), results: 8.0 * (4.0 * n + 16.0) }
    },
    run: |call| {
        let [tol, tol_abs, gap_rel, convex, products] = call.numbers()?;
        let (dense, starts, rows, values) = (call.f64s_or_none(0)?, call.u32s_or_none(1)?, call.u32s_or_none(2)?, call.f64s_or_none(3)?);
        let (g, l, u) = (call.f64s(4)?, call.f64s(5)?, call.f64s(6)?);
        let (x0, diagonal) = (call.f64s_or_none(7)?, call.f64s_or_none(8)?);
        let n = g.len();
        // (a function that raised: nothing after it is asked)
        let failed = Cell::new(false);
        let apply = |v: &[f64], out: &mut [f64]| {
            if !failed.get() && callback(0, v, 1, out).is_none() {
                failed.set(true);
            }
        };
        let cancel = || failed.get() || stop();
        let usizes = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<usize>>();
        let csc = match (starts, rows, values) {
            (Some(s), Some(r), Some(values)) => Some(Csc { nrows: n, ncols: n, colptr: usizes(s), rowind: usizes(r), values }),
            _ => None,
        };
        let h = match (&dense, &csc) {
            (Some(a), _) => Hessian::Dense(a),
            (_, Some(c)) => Hessian::Sparse(c),
            _ => Hessian::Product(Product { apply: &apply, diagonal: diagonal.as_deref(), error: None }),
        };
        let options = Options {
            tol,
            tol_abs,
            gap_rel,
            curvature: (convex != 0.0).then_some(0.0),
            max_products: products as usize,
            cancel: Some(&cancel),
            ..Options::default()
        };
        let s = qp_box::solve(&Problem { h, g: &g, l: &l, u: &u, x0: x0.as_deref() }, &options).map_err(code)?;
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Converged => 1.0,
            Status::KktPoint => 2.0,
            Status::Unbounded => 3.0,
            Status::NearlyUnbounded => 4.0,
            Status::IterationLimit => 5.0,
            Status::Stalled => 6.0,
            Status::NotFinite => 7.0,
            Status::Cancelled => return Err(STOPPED),
        };
        let convexity = match s.convexity {
            Convexity::Proved => 0.0,
            Convexity::Promised => 1.0,
            Convexity::Unknown => 2.0,
            Convexity::Negative { .. } => 3.0,
        };
        let r = residual(&h, &s.x, &g, &failed)?;
        call.give_f64s(s.x)?;
        call.give_f64s(r)?;
        call.give_f64s(vec![status, convexity, s.objective, s.gap, s.products as f64, s.cg_steps as f64, s.rounds as f64])?;
        call.give_f64s(s.ray.map_or(Vec::new(), |r| r.d))
    },
};
