//! Dense quadratic programs (engine/algo-quadprog-active-set), for lib/_packs/quadprog_active_set.py.

use algohost::*;
use nu_qp_active_set::{convexity, solve, Convexity, Error, Options, Problem, RayKind, Side, Verdict};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Dimension(_) | Error::BadOption(_) => HOST,
        Error::NotFinite(_) => own(0),
        Error::NotSymmetric { .. } => own(1),
        Error::BoundsCrossed { .. } => own(2),
        Error::InfiniteBound { .. } => own(3),
        Error::Range => own(4),
    }
}

/// Minimize 1/2 x'Hx + g'x over cl <= Ax <= cu, l <= x <= u, H symmetric.  Arrays: H (n x n), g, A (m x n), cl, cu, l, u, a start or
/// None.  Numbers: n, m, the most iterations (negative: the solver's own number), 1 to solve only if H is not proved to have a negative eigenvalue.
/// Results: x; the multipliers of the rows and of the variables, Hx + g = A'y + z; [verdict (0 Global, 1 NearGlobal, 2 StrictLocal,
/// 3 KktPoint, 4 Unbounded, 5 Infeasible, 6 IterationLimit, 7 Unresolved, 8 not solved as H
/// has a negative eigenvalue: the other results are 0), f(x), iterations, what is known of H (0 definite, 1 semidefinite,
/// 2 semidefinite within rounding, 3 not convex), 1 for a strict minimizer, the largest violation of a row, of a bound, the largest entry of
/// Hx + g - A'y - z, the inertia of the reduced H (positive, negative, zero), 1 where a ray is exact or the point of an iteration limit is
/// feasible, 1 for a ray of negative curvature]; the ray, or the multipliers that prove that nothing is feasible (rows, then variables), or nothing;
/// the working set: constraints (a variable, or n + a row), and their sides (0 lower, 1 upper, 2 equal).
pub const SOLVE: Kernel = Kernel {
    name: "active_set",
    what: "The quadratic program",
    // In numbers of 8 bytes.  All through: the scaled H and A, Q and R of n^2 each, and the triangle of L in rows that were each
    // made one number longer, so with room for twice as many: 4 n^2 + m n.  Beside them the most of
    //   - the last tests: a copy of the factors (2.5 n^2) and in a reduced H's factorization its three matrices (3 n^2);
    //   - the proof that nothing is feasible, which looks at q <= n columns and k <= min(2n, m) rows: two q x k matrices and a transposed one, Q
    //     of k^2, L of 2 (q^2 / 2), and the q x q product.
    // Before these, scaling: exponents (4 bytes) of H and A beside the scaled matrices, 1.5 (n^2 + m n); the convexity test (3 n^2) is less.
    // The exact test of a small H (n <= 256) has integers of 16 bytes: 2 n^2 more than the convexity test's own, 5 n^2, still less.
    // The packed blocks of the matrix products, 1.3 MB, and a block column of Cholesky's twice.
    // Vectors: of n numbers up to 100 at a time (and rotations, rows' headers).  For a constraint: four bounds, value, tolerance, the exponent
    // twice, marks (59 bytes), and then at most the kinks of a line search (24 bytes each, two for a constraint, their list growing by
    // doubling, 144) and the step (8) and the multipliers' copies of a proof (92), whichever is more; and two answers (32).
    need: |x, _| {
        let &[n, m, ..] = x else { return Need::default() };
        let (nn, mn, k) = (n * n, m * n, m.min(2.0 * n));
        let proof = 3.0 * n * k + k * k + 2.0 * n.min(k) * n.min(k);
        let matrices = (4.0 * nn + mn + (5.5 * nn).max(proof)).max(1.5 * (nn + mn));
        Need {
            work: 8.0 * (matrices + 128.0 * n) + 1024.0 * n + 260.0 * m + 1.5e6,
            largest: 8.0 * nn.max(mn).max(n * k).max(k * k).max(6.0 * (n + m)).max(131072.0),
            results: 8.0 * (4.0 * n + 2.0 * m + 13.0) + 8.0 * n,
        }
    },
    run: |call| {
        let [n, m, max_iter, convex] = call.numbers()?;
        let (h, g, a) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let (cl, cu, l, u, x0) = (call.f64s(3)?, call.f64s(4)?, call.f64s(5)?, call.f64s(6)?, call.f64s_or_none(7)?);
        let p = Problem { n: n as usize, m: m as usize, h: &h, g: &g, a: &a, cl: &cl, cu: &cu, l: &l, u: &u, x0: x0.as_deref() };
        if convex != 0.0 && h.len() == p.n * p.n && convexity(&h, p.n, &stop).map_err(code)? == Convexity::NotConvex {
            let info = [8.0, 0.0, 0.0, 3.0].into_iter().chain([0.0; 9]).collect();
            for v in [vec![0.0; p.n], vec![0.0; p.m], vec![0.0; p.n], info, Vec::new()] {
                call.give_f64s(v)?;
            }
            call.give_u32s(Vec::new())?;
            return call.give_u32s(Vec::new());
        }
        let options = Options { max_iter: (max_iter >= 0.0).then_some(max_iter as usize), ..Options::default() };
        let s = solve(&p, &options, &stop).map_err(code)?;
        let (mut mark, mut curved, mut proof) = (false, false, Vec::new());
        let verdict = match s.verdict {
            Verdict::Global => 0.0,
            Verdict::NearGlobal => 1.0,
            Verdict::StrictLocal => 2.0,
            Verdict::KktPoint => 3.0,
            Verdict::Unbounded(ray) => {
                (mark, curved, proof) = (ray.exact, ray.kind == RayKind::NegativeCurvature, ray.d);
                4.0
            }
            Verdict::Infeasible(f) => {
                proof = f.y;
                proof.extend(f.z);
                5.0
            }
            Verdict::IterationLimit { feasible } => {
                mark = feasible;
                6.0
            }
            Verdict::Unresolved => 7.0,
        };
        let convexity = match s.convexity {
            Convexity::Definite => 0.0,
            Convexity::Semidefinite => 1.0,
            Convexity::WithinRounding(_) => 2.0,
            Convexity::NotConvex => 3.0,
        };
        let bit = |b: bool| f64::from(u8::from(b));
        let (r, i) = (s.residuals, s.inertia);
        call.give_f64s(s.x)?;
        call.give_f64s(s.y)?;
        call.give_f64s(s.z)?;
        call.give_f64s(vec![
            verdict,
            s.objective,
            s.iterations as f64,
            convexity,
            bit(s.strict),
            r.rows,
            r.bounds,
            r.stationarity,
            i.positive as f64,
            i.negative as f64,
            i.zero as f64,
            bit(mark),
            bit(curved),
        ])?;
        call.give_f64s(proof)?;
        call.give_u32s(s.working_set.iter().map(|w| w.0).collect())?;
        call.give_u32s(s.working_set.iter().map(|w| match w.1 {
            Side::Lower => 0,
            Side::Upper => 1,
            Side::Equal => 2,
        }).collect())
    },
};
