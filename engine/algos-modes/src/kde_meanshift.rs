//! Kernel density estimates and mean shift (engine/algo-modes-kde-meanshift), for lib/_packs/modes_kde_meanshift.py.
//!
//! What the calls need is derived here from the crate's arrays, for n points in d dimensions on a 32-bit machine:
//! - a tree (`Tree::new`): the points again 8 n d, their numbers 4 n, up to 4 (n/32 + 1) nodes of 16 bytes and as many boxes
//!   of 16 d bytes, of which half are used;
//! - a density's model: a tree and, for each point and each of its up to 2 (n/32 + 1) nodes, a weight.
//! The allocator rounds each large array up to 64 KiB, and a call has at most 16 at once (the host allows four such pages).
//! Lists that grow by doubling count three times (the old and the new one together), and small rows of d numbers are in ROWS.

use algohost::*;
use kde_meanshift::{Density, FlatOptions, GaussOptions, Kde, Seeds};

fn code(e: kde_meanshift::Error) -> i32 {
    use kde_meanshift::Error::*;
    match e {
        Cancelled => STOPPED,
        // (more than 2^32 - 2 points don't fit into the module)
        TooLarge => MEMORY,
        Empty => own(0),
        Shape => own(1),
        NotFinite => own(2),
        Range => own(3),
        BadBandwidth => own(4),
        BadWeight => own(5),
        ZeroWeight => own(6),
        BadTolerance => own(7),
        BadParameter => own(8),
        NoSeedReached => own(9),
        Unsupported => own(10),
    }
}

/// Up to 33 levels of d sums of 16 bytes, some rows of d numbers, stacks of nodes; and the rounding.
fn rows(d: f64) -> f64 {
    16.0 * 34.0 * d + 80.0 * d + 8192.0 + 16.0 * 65536.0
}

fn tree(n: f64, d: f64) -> f64 {
    let leaves = n / 32.0 + 1.0;
    8.0 * n * d + 4.0 * n + 64.0 * leaves * (1.0 + d)
}

/// The model of n points with w weights (n or none), and the copies `Kde` keeps of both.
fn model(n: f64, d: f64, w: f64) -> f64 {
    tree(n, d) + 8.0 * w + 16.0 * (n / 32.0 + 1.0)
}

fn kind(kernel: f64) -> Result<kde_meanshift::Kernel, i32> {
    kde_meanshift::Kernel::ALL.get(kernel as usize).copied().ok_or(HOST)
}

/// The estimate of arrays 0 (the points) and 1 (their weights or None).
fn estimate(call: &mut Call, d: f64, kernel: f64, h: f64) -> Result<Kde, i32> {
    let (x, w) = (call.f64s(0)?, call.f64s_or_none(1)?);
    Kde::new(&x, d as usize, w.as_deref(), kind(kernel)?, h, &stop).map_err(code)
}

/// Densities.  Arrays: the points row by row, their weights or None, the rows where the density is asked.  Numbers: d, the
/// kernel (its place in `Kernel::ALL`), h, atol, rtol.  Results: ln f; its bounds; the bounds of f (two columns each); 1 where
/// the tolerance is certainly met.
pub const DENSITY: Kernel = Kernel {
    name: "kde",
    what: "Kernel density",
    // `Density` has 48 bytes, the results 41
    need: |x, len| {
        let (&[d, ..], &[values, w, asked]) = (x, len) else { return Need::default() };
        let (n, m) = (values / d, asked / d);
        Need {
            work: model(n, d, w) + 8.0 * (values + w) + rows(d) + 89.0 * m,
            largest: (8.0 * values).max(8.0 * asked).max(48.0 * m).max(16.0 * (n / 32.0 + 1.0) * 4.0 * d),
            results: 41.0 * m,
        }
    },
    run: |call| {
        let [d, kernel, h, atol, rtol] = call.numbers()?;
        let kde = estimate(call, d, kernel, h)?;
        let f: Vec<Density> = kde.eval_many(&call.f64s(2)?, atol, rtol, &stop).map_err(code)?;
        drop(kde);
        let m = f.len();
        call.give_f64s(f.iter().map(|f| f.log_density).collect())?;
        call.give(Array::F64(f.iter().flat_map(|f| [f.log_lo, f.log_hi]).collect()), &[m, 2])?;
        call.give(Array::F64(f.iter().flat_map(|f| [f.lo, f.hi]).collect()), &[m, 2])?;
        call.give(Array::U8(f.iter().map(|f| f.tolerance_met as u8).collect()), &[m])
    },
};

/// Samples from an estimate with a Gaussian or tophat kernel.  Arrays: the points, their weights or None, a uniform number for
/// each sample and d normal ones.  Numbers: d, the kernel, h.  Result: the samples, a row each.
pub const SAMPLE: Kernel = Kernel {
    name: "kde_sample",
    what: "Sampling a kernel density",
    need: |x, len| {
        let (&[d, ..], &[values, w, _, normals]) = (x, len) else { return Need::default() };
        Need {
            work: model(values / d, d, w) + 8.0 * (values + 2.0 * w) + rows(d) + 8.0 * normals,
            largest: (8.0 * values).max(8.0 * normals).max(2.0 * values + 64.0 * d),
            results: 8.0 * normals,
        }
    },
    run: |call| {
        let [d, kernel, h] = call.numbers()?;
        let kde = estimate(call, d, kernel, h)?;
        let (uniforms, normals) = (call.f64s(2)?, call.f64s(3)?);
        let samples = kde.sample(&uniforms, &normals, &stop).map_err(code)?;
        call.give(Array::F64(samples), &[uniforms.len(), d as usize])
    },
};

/// Leave-one-out log-likelihoods.  Arrays: the points, their weights or None, the bandwidths.  Numbers: d, the kernel.
/// Results: the scores; their bounds, a row each; [the best one's place or -1, 1 if the bounds prove it].
pub const LOO: Kernel = Kernel {
    name: "kde_loo",
    what: "Leave-one-out likelihood",
    // (a `Unit` has 32 bytes)
    need: |x, len| {
        let (&[d, _], &[values, w, grid]) = (x, len) else { return Need::default() };
        let n = values / d;
        Need {
            work: model(n, d, w) + 8.0 * n + rows(d) + 72.0 * grid,
            largest: (8.0 * values).max(32.0 * grid).max(2.0 * values + 64.0 * d),
            results: 24.0 * grid + 16.0,
        }
    },
    run: |call| {
        let [d, kernel] = call.numbers()?;
        let (x, w, grid) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?);
        let l = kde_meanshift::loo_grid(&x, d as usize, w.as_deref(), kind(kernel)?, &grid, &stop).map_err(code)?;
        call.give_f64s(l.score)?;
        call.give(Array::F64(l.lo.iter().zip(&l.hi).flat_map(|(&a, &b)| [a, b]).collect()), &[grid.len(), 2])?;
        call.give_f64s(vec![l.best.map_or(-1.0, |i| i as f64), l.separated as u32 as f64])
    },
};

/// The mean distance to the k-th nearest point.  Array: the points.  Numbers: d, the quantile.  Result: one number.
pub const BANDWIDTH: Kernel = Kernel {
    name: "bandwidth",
    what: "estimate_bandwidth",
    need: |x, len| {
        let (&[d, _], &[values]) = (x, len) else { return Need::default() };
        let n = values / d;
        Need { work: tree(n, d) + 8.0 * n + rows(d), largest: (8.0 * values).max(2.0 * values + 64.0 * d), results: 8.0 }
    },
    run: |call| {
        let [d, quantile] = call.numbers()?;
        let h = kde_meanshift::estimate_bandwidth(&call.f64s(0)?, d as usize, quantile, &stop).map_err(code)?;
        call.give_f64s(vec![h])
    },
};

/// The seeds of the bins of width h.  Array: the points.  Numbers: d, h, the least count of a bin.  Result: the seeds, a row
/// each (as many as points: these are the points themselves).
pub const BINS: Kernel = Kernel {
    name: "bin_seeds",
    what: "get_bin_seeds",
    // the bins, the rows' order and a copy to merge into, the bins' first rows (a list that grows), the seeds
    need: |x, len| {
        let (&[d, ..], &[values]) = (x, len) else { return Need::default() };
        Need { work: 16.0 * values + 20.0 * values / d + rows(d), largest: 8.0 * values, results: 8.0 * values }
    },
    run: |call| {
        let [d, h, least] = call.numbers()?;
        let seeds = kde_meanshift::bin_seeds(&call.f64s(0)?, d as usize, h, least as usize, &stop).map_err(code)?;
        let rows = seeds.len() / d as usize;
        call.give(Array::F64(seeds), &[rows, d as usize])
    },
};

/// What both windows need: the seeds again if they are given, the points' tree, `node` bytes a dimension and node; the ends
/// of the paths and `each` bytes with them; then their order, its copy, those that are gone and those that are kept (a list that
/// grows), and their tree; then the modes with `each` bytes, their tree and the labels, twice.
fn shift(d: f64, values: f64, given: f64, node: f64, each: f64) -> Need {
    let (n, all) = (values / d, if given > 0.0 { given } else { values });
    let s = all / d;
    let paths = 8.0 * given + tree(n, d) + node * 2.0 * (n / 32.0 + 1.0) * d + 8.0 * all + each * s + rows(d);
    let thin = 25.0 * s + tree(s, d);
    let modes = 8.0 * all + 2.0 * each * s + tree(s, d) + 16.0 * n;
    Need {
        work: paths + thin + modes,
        largest: (8.0 * values).max(8.0 * all).max(16.0 * s).max(2.0 * values + 64.0 * d).max(2.0 * all + 64.0 * d),
        results: 8.0 * all + each * s + 8.0 * n + 16.0,
    }
}

fn seeds(given: &Option<Vec<f64>>) -> Seeds<'_> {
    given.as_deref().map_or(Seeds::All, Seeds::Given)
}

/// Mean shift with a flat window.  Arrays: the points, the seeds or None for every point.  Numbers: d, h, the most rounds, 1 to
/// label a point that is far from every mode too.  Results: the modes, a row each; their counts; the labels; [rounds, paths cut off].
pub const FLAT: Kernel = Kernel {
    name: "mean_shift",
    what: "Mean shift",
    // (a node's sums: 16 bytes a dimension; a path's count, and its float64 copy)
    need: |x, len| {
        let (&[d, ..], &[values, given]) = (x, len) else { return Need::default() };
        shift(d, values, given, 16.0, 16.0)
    },
    run: |call| {
        let [d, h, max_iter, cluster_all] = call.numbers()?;
        let (x, given, d) = (call.f64s(0)?, call.f64s_or_none(1)?, d as usize);
        let options = FlatOptions { seeds: seeds(&given), max_iter: max_iter as usize, cluster_all: cluster_all != 0.0 };
        let r = kde_meanshift::mean_shift(&x, d, h, &options, &stop).map_err(code)?;
        call.give(Array::F64(r.modes), &[r.counts.len(), d])?;
        call.give_f64s(r.counts.iter().map(|&c| c as f64).collect())?;
        call.give_f64s(r.labels.iter().map(|&l| l as f64).collect())?;
        call.give_f64s(vec![r.iterations as f64, r.unconverged as f64])
    },
};

/// Mean shift with a Gaussian window.  Arrays and numbers: as above, with tol before the most rounds.  Results: the modes; ln f and
/// the length of the next move in units of h at each; the labels; [rounds, paths cut off].
pub const GAUSS: Kernel = Kernel {
    name: "mean_shift_gauss",
    what: "Mean shift",
    need: |x, len| {
        let (&[d, ..], &[values, given]) = (x, len) else { return Need::default() };
        shift(d, values, given, 0.0, 16.0)
    },
    run: |call| {
        let [d, h, tol, max_iter, cluster_all] = call.numbers()?;
        let (x, given, d) = (call.f64s(0)?, call.f64s_or_none(1)?, d as usize);
        let options = GaussOptions { seeds: seeds(&given), tol, max_iter: max_iter as usize, cluster_all: cluster_all != 0.0 };
        let r = kde_meanshift::mean_shift_gauss(&x, d, h, &options, &stop).map_err(code)?;
        call.give(Array::F64(r.modes), &[r.shift.len(), d])?;
        call.give_f64s(r.log_density)?;
        call.give_f64s(r.shift)?;
        call.give_f64s(r.labels.iter().map(|&l| l as f64).collect())?;
        call.give_f64s(vec![r.iterations as f64, r.unconverged as f64])
    },
};
