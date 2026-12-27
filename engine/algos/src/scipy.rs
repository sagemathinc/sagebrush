//! The exports of SciPy's kernels: hierarchical clustering (engine/algo-linkage) and differential evolution
//! (engine/algo-diffevol).

use algohost::*;

fn linkage_code(e: linkage::Error) -> i32 {
    use linkage::Error::*;
    match e {
        Cancelled => STOPPED,
        TooFew => OWN,
        TooMany => OWN - 1,
        BadShape => OWN - 2,
        BadEntry(_) => OWN - 3,
        TooLarge => OWN - 4,
        BadMerge(_) => OWN - 5,
        BadOption => OWN - 6,
    }
}

fn put_rows(i: usize, rows: Vec<[f64; 4]>) {
    put(i, Slot::F64(rows.into_flattened()));
}

/// Cluster n points: slot 0 has their condensed distances (dim = 0) or their coordinates.  Slot 8: the merges, in
/// rows of four.
#[no_mangle]
// SAFETY: an export of the kernel's wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_linkage(n: u32, dim: u32, method: u32) -> i32 {
    use linkage::Method::*;
    let Some(&method) = [Single, Complete, Average, Weighted, Centroid, Median, Ward].get(method as usize) else { return HOST };
    let Some(x) = f64s(0) else { return HOST };
    let made = if dim == 0 { linkage::linkage(n as usize, x, method, &mut stop) } else { linkage::linkage_points(dim as usize, &x, method, &mut stop) };
    match made {
        Ok(tree) => {
            put_rows(8, tree.rows());
            0
        }
        Err(e) => linkage_code(e),
    }
}

/// Work on the tree whose merges are in slot 0, in rows of four; the result goes to slot 8.
/// 0 cut at the height t, 1 cut into at most t clusters, 2 cut where slot 1's inconsistencies are at most t,
/// 3 undo the last t - 1 merges, 4 inconsistencies (depth t), 5 cophenetic distances, 6 leaves,
/// 7 the best order of the leaves for slot 1's distances (merges; slot 9: the sum).
#[no_mangle]
// SAFETY: an export of the kernel's wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_tree(op: u32, t: f64) -> i32 {
    let run = || -> Result<i32, i32> {
        let rows = f64s(0).ok_or(HOST)?;
        let tree = linkage::Tree::from_rows(rows.as_chunks::<4>().0).map_err(linkage_code)?;
        drop(rows);
        match op {
            0 => put_labels(8, tree.cut_distance(t).map_err(linkage_code)?),
            1 => put_labels(8, tree.cut_count(t as usize).map_err(linkage_code)?),
            2 => {
                let stats = f64s(1).ok_or(HOST)?;
                put_labels(8, tree.cut_inconsistent(stats.as_chunks::<4>().0, t).map_err(linkage_code)?)
            }
            3 => put_labels(8, tree.cut_last_merges(t as usize).map_err(linkage_code)?),
            4 => put_rows(8, tree.inconsistent(t as usize, linkage::Formula::SciPy, &mut stop).map_err(linkage_code)?),
            5 => put(8, Slot::F64(tree.cophenetic(&mut stop).map_err(linkage_code)?)),
            6 => put_labels(8, tree.leaves()),
            7 => {
                let d = f64s(1).ok_or(HOST)?;
                let (best, sum) = tree.optimal_order(&d, &mut stop).map_err(linkage_code)?;
                put_rows(8, best.rows());
                put(9, Slot::F64(vec![sum]));
            }
            _ => return Err(HOST),
        }
        Ok(0)
    };
    run().unwrap_or_else(|e| e)
}

/// The function that is minimized, and the random numbers, both the host's.
struct Host {
    constraints: usize,
}

impl diffevol::Problem for Host {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        let mut y = [0.0];
        self.values(x, &mut y)?;
        Some(y[0])
    }

    fn values(&mut self, xs: &[f64], out: &mut [f64]) -> Option<()> {
        let points = out.len();
        (host(VALUES, xs, out, points, 0.0) == 0.0).then_some(())
    }

    fn constraints(&self) -> usize {
        self.constraints
    }

    fn violations(&mut self, x: &[f64], out: &mut [f64]) -> Option<()> {
        (host(VIOLATIONS, x, out, 1, 0.0) == 0.0).then_some(())
    }

    fn generation(&mut self, now: &diffevol::Progress) -> bool {
        // (the energies and the population first, then the best point with what is known of it, on which the host answers)
        let members = now.energies.len();
        host(GENERATION, now.energies, &mut [], members, 1.0);
        host(GENERATION, now.population, &mut [], members, 2.0);
        let mut known = [now.fun, now.nit as f64, now.nfev as f64, now.convergence];
        host(GENERATION, now.x, &mut known, 1, 0.0) != 0.0
    }

    fn cancelled(&mut self) -> bool {
        stop()
    }
}

struct Draws;

impl diffevol::Source for Draws {
    fn uniform(&mut self) -> f64 {
        host(UNIFORM, &[], &mut [], 0, 0.0)
    }

    fn below(&mut self, n: usize) -> usize {
        host(BELOW, &[], &mut [], 0, n as f64) as usize
    }

    fn below_in_shuffle(&mut self, n: usize) -> usize {
        host(EXCHANGE, &[], &mut [], 0, n as f64) as usize
    }
}

fn diffevol_code(e: diffevol::Error) -> i32 {
    use diffevol::Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        Shape => OWN,
        Bounds => OWN - 1,
        NoInteger => OWN - 2,
        Option => OWN - 3,
        Start => OWN - 4,
        TooFew => OWN - 5,
        TooLarge => OWN - 6,
        Source => OWN - 7,
    }
}

/// Minimize over the box of slots 0 and 1.  Slot 2: the numbers mutation, exponential crossover, popsize, the
/// two factors (the second NaN: constant), recombination, tol, atol, maxiter, maxfun (negative: none), deferred,
/// the kind of start (0 Latin hypercube, 1 random, 2 the scaled members of slot 3) and the number of constraints.
/// Slot 4: a start point, if any; slot 5: which variables are integers, if any.  Results: slot 8 the best point; slot 9 fun, nit, nfev, status (0 converged,
/// 1 maxiter, 2 maxfun, 3 stopped), feasible; slot 10 the population; slot 11 its energies.
#[no_mangle]
// SAFETY: an export of the kernel's wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_diffevol() -> i32 {
    use diffevol::Mutation::*;
    let (Some(lo), Some(hi), Some(o)) = (f64s(0), f64s(1), f64s(2)) else { return HOST };
    let (members, x0, whole) = (f64s(3), f64s(4), u32s(5));
    let &[mutation, exponential, popsize, f0, f1, recombination, tol, atol, maxiter, maxfun, deferred, start, constraints] = o.as_slice() else { return HOST };
    let Some(&mutation) = [Best1, Best2, Rand1, Rand2, CurrentToBest1, RandToBest1].get(mutation as usize) else { return HOST };
    let init = match (start as u32, &members) {
        (0, _) => diffevol::Init::LatinHypercube,
        (1, _) => diffevol::Init::Random,
        (2, Some(m)) => diffevol::Init::Unit(m),
        _ => return HOST,
    };
    let whole: Vec<bool> = whole.unwrap_or_default().iter().map(|&w| w != 0).collect();
    let options = diffevol::Options {
        mutation,
        crossover: if exponential != 0.0 { diffevol::Crossover::Exponential } else { diffevol::Crossover::Binomial },
        popsize: popsize as usize,
        factor: if f1.is_nan() { diffevol::Factor::Constant(f0) } else { diffevol::Factor::Dither(f0, f1) },
        recombination,
        tol,
        atol,
        maxiter: maxiter as usize,
        maxfun: (maxfun >= 0.0).then_some(maxfun as u64),
        init,
        x0: x0.as_deref(),
        updating: if deferred != 0.0 { diffevol::Updating::Deferred } else { diffevol::Updating::Immediate },
        integrality: &whole,
    };
    let mut problem = Host { constraints: constraints as usize };
    match diffevol::minimize(&mut problem, &lo, &hi, &options, &mut Draws) {
        Ok(m) => {
            let status = match m.status {
                diffevol::Status::Converged => 0.0,
                diffevol::Status::MaxIterations => 1.0,
                diffevol::Status::MaxEvaluations => 2.0,
                diffevol::Status::Stopped => 3.0,
            };
            put(8, Slot::F64(m.x));
            put(9, Slot::F64(vec![m.fun, m.nit as f64, m.nfev as f64, status, m.feasible as u32 as f64]));
            put(10, Slot::F64(m.population));
            put(11, Slot::F64(m.energies));
            0
        }
        Err(e) => diffevol_code(e),
    }
}
