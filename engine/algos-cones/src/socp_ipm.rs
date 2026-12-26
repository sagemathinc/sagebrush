//! Second-order cone programs (engine/algo-cones-socp-ipm), for lib/_packs/cones_socp_ipm.py.
//!
//! Two kernels, because the memory a solution takes depends on the factor, whose size is only known once an order of
//! elimination is: `socp_plan` finds the order in memory proportional to the data, and `socp` is admitted with the exact size.

use algohost::*;
use nu_cone_socp_ipm::{Cone, Csc, Options, Plan, Problem, Size, Status, Stop};

fn code(e: nu_cone_socp_ipm::Error) -> i32 {
    use nu_cone_socp_ipm::Error::*;
    match e {
        Cancelled => STOPPED,
        TooLarge(_) => own(0),
        NotFinite => own(1),
        // (the Python file makes the arrays and the options)
        Dimension(_) | BadCone(_) | BadMatrix(_) | BadOption(_) => HOST,
        Internal(_) => own(2),
    }
}

/// A sparse matrix from its column starts, rows and values, arrays i to i + 2.
fn matrix(call: &mut Call, i: usize, nrows: usize, ncols: usize) -> Result<Csc, i32> {
    let whole = |v: Vec<u32>| v.into_iter().map(|x| x as usize).collect();
    Ok(Csc { nrows, ncols, colptr: whole(call.u32s(i)?), rowidx: whole(call.u32s(i + 1)?), values: call.f64s(i + 2)? })
}

/// Arrays 0 to 8: c; G by columns (starts, rows, values); h; A in the same way; b.  Array 9: the dimensions of the
/// second-order cones, whose rows of G are the last ones; the rows before are half-lines.  The first number: how many rows the cones have.
fn problem(call: &mut Call) -> Result<Problem, i32> {
    let (c, h, b, dims) = (call.f64s(0)?, call.f64s(4)?, call.f64s(8)?, call.u32s(9)?);
    let in_cones = dims.iter().try_fold(0usize, |t, &d| t.checked_add(d as usize)).ok_or(HOST)?;
    if call.numbers.first() != Some(&(in_cones as f64)) {
        return Err(HOST);
    }
    let mut cones = Vec::with_capacity(dims.len() + 1);
    cones.push(Cone::NonNeg(h.len().checked_sub(in_cones).ok_or(HOST)?));
    cones.extend(dims.iter().map(|&d| Cone::Soc(d as usize)));
    let g = matrix(call, 1, h.len(), c.len())?;
    let a = matrix(call, 5, b.len(), c.len())?;
    Ok(Problem { c, g, h, a, b, cones })
}

/// The bytes of a problem in the pack's form beside its arrays (the indices, which are copied, and the cones), and N and
/// E of engine/algo-cones-socp-ipm/src/size.rs: n + m + p + 2 for each cone, and the entries of G and A and 2 for each of the
/// cones' rows.
fn shape(x: &[f64], len: &[f64]) -> Option<(f64, usize, usize)> {
    let &in_cones = x.first()?;
    let &[n, g0, gi, _, m, a0, ai, _, p, cones, ..] = len else { return None };
    let copied = 4.0 * (g0 + gi + a0 + ai) + 8.0 * (cones + 1.0) + 128.0;
    Some((copied, (n + m + p + 2.0 * cones) as usize, (gi + ai + 2.0 * in_cones) as usize))
}

/// The order of elimination.  Arrays: the problem's.  Results: the order, and the factor's sizes for `socp`.
pub const PLAN: Kernel = Kernel {
    name: "socp_plan",
    what: "The ordering of a cone program",
    // (derived in size.rs, `Size::plan_bytes`; the largest array is the list of K's entries, or a list of 16 bytes a row that grows)
    need: |x, len| {
        let Some((copied, dim, entries)) = shape(x, len) else { return Need::default() };
        Need {
            work: copied + Size::plan_bytes(dim, entries) as f64,
            largest: 16.0 * entries.max(2 * dim) as f64,
            results: 4.0 * dim as f64 + 40.0,
        }
    },
    run: |call| {
        let plan = nu_cone_socp_ipm::plan(&problem(call)?, &Options::default(), &stop).map_err(code)?;
        let (n, s) = (plan.order.len(), plan.size);
        call.give(Array::U32(plan.order), &[n])?;
        call.give_f64s([s.numbers, s.rows, s.block, s.width, s.height].map(|x| x as f64).to_vec())
    },
};

fn size(numbers: &[f64]) -> Option<Size> {
    let &[numbers, rows, block, width, height] = numbers else { return None };
    Some(Size { numbers: numbers as usize, rows: rows as usize, block: block as usize, width: width as usize, height: height as usize })
}

/// Minimize c'x with G x + s = h, A x = b, s in the cone.  Arrays: the problem's, and the order.  Numbers: the cones' rows, the most
/// iterations, the tolerance, the one that is good enough, and the sizes `socp_plan` gave.  Results: x, s, y, z (empty where a certificate
/// has none), [status (0 optimal, 1 no feasible point, 2 no lower bound; 3 to 5 the same to the second tolerance; 6 none),
/// 1 if the iteration limit ended it, iterations, c'x, -h'z - b'y].
pub const SOLVE: Kernel = Kernel {
    name: "socp",
    what: "A cone program",
    // (derived in size.rs, `Size::solve_bytes`)
    need: |x, len| {
        let (Some((copied, dim, entries)), Some(size)) = (shape(x, len), x.get(4..).and_then(size)) else { return Need::default() };
        Need {
            work: copied + size.solve_bytes(dim, entries) as f64,
            largest: 8.0 * size.numbers.max(2 * size.block).max(2 * entries).max(2 * dim) as f64,
            results: 16.0 * dim as f64 + 40.0,
        }
    },
    run: |call| {
        let numbers = call.numbers::<9>()?;
        let plan = Plan { order: call.u32s(10)?, size: size(&numbers[4..]).ok_or(HOST)? };
        let options = Options { max_iter: numbers[1] as usize, tol: numbers[2], nearly_tol: numbers[3], ..Options::default() };
        let r = nu_cone_socp_ipm::solve_planned(&problem(call)?, &options, &plan, &stop).map_err(code)?;
        let status = match r.status {
            Status::Optimal => 0.0,
            Status::PrimalInfeasible => 1.0,
            Status::DualInfeasible => 2.0,
            Status::NearlyOptimal => 3.0,
            Status::NearlyPrimalInfeasible => 4.0,
            Status::NearlyDualInfeasible => 5.0,
            Status::Stalled => 6.0,
        };
        let limit = (r.stop == Stop::IterationLimit) as u32 as f64;
        for v in [r.x, r.s, r.y, r.z] {
            call.give_f64s(v)?;
        }
        call.give_f64s(vec![status, limit, r.iterations as f64, r.primal_objective, r.dual_objective])
    },
};
