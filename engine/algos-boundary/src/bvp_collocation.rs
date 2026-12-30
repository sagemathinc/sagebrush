//! Boundary-value problems by collocation (engine/algo-boundary-bvp-collocation), for
//! lib/_packs/boundary_bvp_collocation.py.

use algohost::*;
use bvp_collocation::{advance, Bvp, Counters, Error, Guess, IntervalNorm, Options, Points, Stage, Status, Weight};

/// The caller's functions, by number: f; the boundary conditions; the derivatives of either, if there are any.
struct Problem {
    rhs_jac: bool,
    bc_jac: bool,
    /// What a function is given, and the derivatives it gives.
    given: Vec<f64>,
    got: Vec<f64>,
}

impl Problem {
    fn give(&mut self, parts: &[&[f64]]) {
        self.given.clear();
        self.given.reserve_exact(parts.iter().map(|p| p.len()).sum());
        for p in parts {
            self.given.extend_from_slice(p);
        }
    }

    fn points(&mut self, at: &Points<'_>) {
        self.give(&[&[at.region as f64], at.p, at.x, at.y]);
    }

    /// Calls function i for as many numbers as the parts have, and hands them out.
    fn derivatives(&mut self, i: u32, parts: &mut [&mut [f64]]) -> Result<bool, ()> {
        let all = parts.iter().map(|p| p.len()).sum();
        self.got.clear();
        self.got.reserve_exact(all);
        self.got.resize(all, 0.0);
        callback(i, &self.given, 1, &mut self.got).ok_or(())?;
        let mut rest = &self.got[..];
        for p in parts {
            let (now, then) = rest.split_at(p.len());
            p.copy_from_slice(now);
            rest = then;
        }
        Ok(true)
    }
}

impl Bvp for Problem {
    type Error = ();

    fn rhs(&mut self, at: &Points<'_>, f: &mut [f64]) -> Result<(), ()> {
        self.points(at);
        callback(0, &self.given, 1, f).ok_or(())
    }

    fn bc(&mut self, ya: &[f64], yb: &[f64], p: &[f64], g: &mut [f64]) -> Result<(), ()> {
        self.give(&[p, ya, yb]);
        callback(1, &self.given, 1, g).ok_or(())
    }

    fn rhs_jac(&mut self, at: &Points<'_>, dfdy: &mut [f64], dfdp: &mut [f64]) -> Result<bool, ()> {
        if !self.rhs_jac {
            return Ok(false);
        }
        self.points(at);
        self.derivatives(2, &mut [dfdy, dfdp])
    }

    fn bc_jac(&mut self, ya: &[f64], yb: &[f64], p: &[f64], da: &mut [f64], db: &mut [f64], dp: &mut [f64]) -> Result<bool, ()> {
        if !self.bc_jac {
            return Ok(false);
        }
        self.give(&[p, ya, yb]);
        self.derivatives(3, &mut [da, db, dp])
    }
}

/// One mesh: Newton's method on it, the residual of every interval, and the next mesh where one is needed (so that a call
/// needs what its own mesh does, however many nodes the last one may have).  With n equations, k parameters, m nodes, K
/// regions (a point that appears twice parts two), and matrices by columns:
/// Arrays: the m nodes; the n values at each, node after node; the k parameters or None; S (n x n) or None; which
/// intervals a removal of nodes must respect (uint8) or None; AbsTol, 1 or n values.  Numbers: n, K, 1 for the weight
/// 1 + |f| (else max(|f|, atol/rtol)), 1 for a mean over an interval (else an integral), rtol, the tolerance of the boundary
/// conditions, the most nodes, 1 to remove nodes, 1 if components 2j and 2j + 1 are one complex number, the meshes before
/// this one, how many of those failed by the boundary conditions alone, 1 if there is function 2, 1 if there is function 3.
/// Functions, each given one row: f at points, [region, p, their x, their y], for n values a point; the boundary
/// conditions, [p, y at each region's start, y at each region's end], for nK + k values; the derivatives of f by y (n x n a
/// point) and then by p (n x k a point); the derivatives of the boundary conditions by the starts, the ends and p.
/// Results: y, y', p, the residuals, [status (0 converged, 1 too many nodes, 2 singular, 3 boundary conditions, 4 too many
/// meshes, 5 not finite; -1: go on), the largest boundary residual, 1 if Newton's method converged, the count of meshes that
/// failed by the boundary conditions alone]; and to go on: the next nodes, the values there and which intervals to respect.
/// Errors: 0 an option that makes no sense, 1 too large to count, 2 f or a boundary condition isn't finite at the start.
pub const ADVANCE: Kernel = Kernel {
    name: "bvp-collocation",
    what: "Solving a boundary value problem",
    // In numbers of 8 bytes.  e = 2nK + k is the order of the dense system that is left at the end.
    // The matrix (`Model::factor`), all at once: for a node the reflectors 2 n^2, U and V 2 n^2, W n k and tau n, and the
    // derivatives at the nodes and in the middles 2 (n^2 + n k); of the caller's one region's more, n^2 + n k; the dense
    // system e^2, and the derivatives of the boundary conditions, twice with the caller's: 2 (n K + k) e <= 2 e^2.
    // Values (`State`): y, f, those in the middles and the defects, 5 n a node; three states at most (the start, the
    // iterate, a trial), two steps, a trial's step and its norm's copy, 4 n; one component changed and f for it, 2 n; the
    // residual, instead of a matrix and a trial, needs 6 n and 2 for its points; what f is given, 2 (n + 1).
    // The next mesh (at most 3 nodes for 1): its list of nodes, 2 numbers each, may be moved as it grows, which doubles
    // it: 3 (2 + 4) = 18 a node; its nodes, values and marks 3 (n + 2); and the results stand beside all this: 2 n + 1, and
    // again the next mesh's.  The mesh itself, with its lists of intervals and middles: 6.
    // S, its pseudoinverse and the products: 10 n^2, and the blocks of two intervals 6 n^2 + 3 n k.
    need: |x, len| {
        let (&[n, regions, ..], &[m, _, k, ..]) = (x, len) else { return Need::default() };
        let e = 2.0 * n * regions + k;
        let jacobian = m * n * (n + k);
        let next = 3.0 * m * (n + 2.0);
        Need {
            work: 8.0 * (7.0 * m * n * n + 4.0 * m * n * k + 4.0 * e * e + m * (38.0 * n + 60.0) + 16.0 * n * n + 3.0 * n * k + 24.0 * e) + 4096.0,
            largest: 8.0 * (2.0 * m * n * n).max(jacobian).max(e * e).max(next).max(12.0 * m).max(2.0 * m * (n + 1.0) + k + 1.0),
            // (or what a function is given and gives at once)
            results: 8.0 * (m * (2.0 * n + 1.0) + k + next + 8.0).max(2.0 * m * (2.0 * n + 1.0) + k + 1.0).max(m * (n + 1.0) + k + jacobian).max(2.0 * e * e),
        }
    },
    run: |call| {
        let [n, _, plus_one, mean, rtol, bc_tol, max_nodes, remove, complex, meshes, bad_bc, rhs_jac, bc_jac] = call.numbers()?;
        let (x, y, p) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?.unwrap_or_default());
        if y.len() != x.len() * n as usize {
            return Err(HOST);
        }
        let singular_term = call.f64s_or_none(3)?;
        let kept = call.u8s_or_none(4)?.unwrap_or_default().iter().map(|&t| t != 0).collect();
        let options = Options {
            weight: if plus_one != 0.0 { Weight::OnePlus } else { Weight::Max },
            norm: if mean != 0.0 { IntervalNorm::Rms } else { IntervalNorm::L2 },
            rtol,
            atol: call.f64s(5)?,
            bc_tol: Some(bc_tol),
            max_nodes: max_nodes as usize,
            // (each mesh has more nodes than the one before, or the run ends: `max_nodes`, memory and Stop bound it)
            max_meshes: usize::MAX,
            singular_term,
            remove_nodes: remove != 0.0,
            complex_pairs: complex != 0.0,
            ..Options::solve_bvp()
        };
        let guess = Guess::new(x, y, p).map_err(|_| HOST)?;
        let stage = Stage { guess, kept, bad_bc: bad_bc as usize, counters: Counters { meshes: meshes as usize, ..Default::default() } };
        let mut problem = Problem { rhs_jac: rhs_jac != 0.0, bc_jac: bc_jac != 0.0, given: Vec::new(), got: Vec::new() };
        let (s, next) = advance(&mut problem, stage, &options, &stop).map_err(|e| match e {
            // (a function raised, or was stopped)
            Error::Stopped | Error::User(()) => STOPPED,
            Error::Invalid(_) => own(0),
            Error::TooLarge => own(1),
            Error::NonFinite { .. } => own(2),
        })?;
        drop(problem);
        let status = match s.status {
            _ if next.is_some() => -1.0,
            Status::Converged => 0.0,
            Status::MeshLimit => 1.0,
            Status::SingularJacobian => 2.0,
            Status::BoundaryTolerance => 3.0,
            Status::IterationLimit => 4.0,
            Status::NonFinite => 5.0,
        };
        call.give_f64s(s.y().to_vec())?;
        call.give_f64s(s.yp().to_vec())?;
        call.give_f64s(s.p().to_vec())?;
        call.give_f64s(s.residuals().to_vec())?;
        let bad_bc = next.as_ref().map_or(0, |t| t.bad_bc);
        call.give_f64s(vec![status, s.max_bc, s.newton_converged as u32 as f64, bad_bc as f64])?;
        if let Some(t) = next {
            call.give_f64s(t.guess.x().to_vec())?;
            call.give_f64s(t.guess.y().to_vec())?;
            let kept: Vec<u8> = t.kept.iter().map(|&t| t as u8).collect();
            let len = kept.len();
            call.give(Array::U8(kept), &[len])?;
        }
        Ok(())
    },
};
