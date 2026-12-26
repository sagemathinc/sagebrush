//! Gaussian mixtures by EM (engine/algo-mixtures-gmm-em), for lib/_packs/mixtures_gmm_em.py.

use algohost::*;
use gmm_em::{Data, Init, Kind, Model, Options};

fn code(e: gmm_em::Error) -> i32 {
    use gmm_em::Error::*;
    match e {
        Cancelled => STOPPED,
        Shape(_) => own(0),
        NotFinite { .. } => own(1),
        OutOfRange { .. } => own(2),
        Negative { .. } => own(3),
        Sum { .. } => own(4),
        Asymmetric { .. } => own(5),
        Singular { .. } => own(6),
        Empty { .. } => own(7),
        FarPoint { .. } => own(8),
        Option(_) => own(9),
        TooLarge(_) => own(10),
    }
}

/// The kinds by their numbers, each with the shape of its covariances.
fn kind(x: f64, k: usize, d: usize) -> Result<(Kind, Vec<usize>), i32> {
    match x as u32 {
        0 => Ok((Kind::Full, vec![k, d, d])),
        1 => Ok((Kind::Tied, vec![d, d])),
        2 => Ok((Kind::Diag, vec![k, d])),
        3 => Ok((Kind::Spherical, vec![k])),
        _ => Err(HOST),
    }
}

/// How many numbers a component's scatter has (`mstep.rs`: `width`), and all covariances.
fn sizes(kind: f64, k: f64, d: f64) -> (f64, f64) {
    match kind as u32 {
        0 => (d * d, k * d * d),
        1 => (d * d, d * d),
        2 => (d, k * d),
        _ => (d, k),
    }
}

/// The heap grows by whole pages for each large array: room for what is left of some.
const PAGES: f64 = 4.0 * 65536.0;

/// EM from responsibilities and/or parameters.  Arrays: the points, and where to start, each may be None:
/// responsibilities, weights, means, precisions, factors of precisions.  Numbers: points, columns, components, the kind (0
/// full, 1 tied, 2 diag, 3 spherical), reg, tol, the most iterations, the bound before the first one (-inf: none).  Results:
/// weights, means, covariances, factors, the bound of each iteration, labels, [the model's own bound, 1 if converged].
pub const FIT: Kernel = Kernel {
    name: "gmm",
    what: "the Gaussian mixture",
    // Bytes, for n points, d columns, K components, w and c of `sizes`, blocks of b = min(n, 128) points:
    // - the whole call: responsibilities 8 n K, ln p 8 n, labels 4 n and again as uint32 4 n, the history, a list that doubles
    //   (old and new: 24 an iteration);
    // - the model before an M-step and the one it makes: weights 16 K, means 16 K d, covariances 8 c and factors 16 c (the new
    //   covariances are the scatters, or made from them), and a start's own weights and means, 8 K + 8 K d;
    // - an M-step: scatters 8 K w, first moments 32 K d (two lists of compensated sums), blocks 24 b d + 8 b K, the pooled
    //   scatter 8 w, lists of K numbers: 96 K, of d: 40 d;
    // - Cholesky's factor and its inverse 16 d^2, from precisions 24 d^2, for the matrix kinds;
    // - an E-step: blocks 16 b d + 8 b K + 16 b, 8 K.  It ends before the M-step starts, but small lists that stay may lie in the
    //   room it leaves, and then the M-step's blocks need new room: so both are counted.  For the same reason the first
    //   moments, which each iteration makes anew, count twice, and the scatters three times;
    // - PAGES.
    // (Measured in the module over many shapes: the heap grew by less than this in all of them.)
    need: |x, _| {
        let &[n, d, k, kind, _, _, iterations, _] = x else { return Need::default() };
        let ((w, c), b, matrix) = (sizes(kind, k, d), n.min(128.0), if kind < 2.0 { d * d } else { 0.0 });
        let history = 24.0 * iterations + 256.0;
        Need {
            work: 8.0 * n * k + 16.0 * n + history + 128.0 * k + 88.0 * k * d + 24.0 * c + 24.0 * k * w + 8.0 * w + b * (40.0 * d + 16.0 * k + 16.0) + 40.0 * d + 24.0 * matrix + PAGES,
            largest: (8.0 * n * k).max(8.0 * k * w).max(16.0 * k * d).max(8.0 * n).max(8.0 * b * d).max(history),
            results: 8.0 * k + 8.0 * k * d + 16.0 * c + 8.0 * iterations + 4.0 * n + 16.0,
        }
    },
    run: |call| {
        let [n, d, k, of, reg, tol, max_iter, last] = call.numbers()?;
        let (n, d, k) = (n as usize, d as usize, k as usize);
        let (kind, shape) = kind(of, k, d)?;
        let x = call.f64s(0)?;
        let (resp, weights, means) = (call.f64s_or_none(1)?, call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        let (precisions, factors) = (call.f64s_or_none(4)?, call.f64s_or_none(5)?);
        let init = Init { resp: resp.as_deref(), weights: weights.as_deref(), means: means.as_deref(), precisions: precisions.as_deref(), factors: factors.as_deref(), last: Some(last) };
        let options = Options { kind, reg, tol, max_iter: max_iter as u32, ..Options::default() };
        let fit = Data::new(&x, n, d).and_then(|x| gmm_em::fit(&x, k, &init, &options, &mut stop)).map_err(code)?;
        // (the results are copies: the inputs make room for them)
        drop((x, resp, weights, means, precisions, factors));
        call.give_f64s(fit.model.weights().to_vec())?;
        call.give(Array::F64(fit.model.means().to_vec()), &[k, d])?;
        call.give(Array::F64(fit.model.covariances().to_vec()), &shape)?;
        call.give(Array::F64(fit.model.precision_factors().to_vec()), &shape)?;
        call.give_f64s(fit.history)?;
        call.give_u32s(fit.labels)?;
        call.give_f64s(vec![fit.final_bound, fit.converged as u8 as f64])
    },
};

/// What a mixture says of points.  Arrays: the points, weights, means, factors of precisions.  Numbers: points, columns,
/// components, the kind, 1 for all results.  Results: ln p of each point, and if asked responsibilities and labels.
pub const SCORE: Kernel = Kernel {
    name: "gmm_score",
    what: "the Gaussian mixture's probabilities",
    // The model, a copy: 8 K + 8 K d + 8 c; ln p 8 n; if asked responsibilities 8 n K, labels 4 n twice; the E-step: blocks
    // 16 b d + 8 b K + 16 b, 8 K; PAGES.
    need: |x, _| {
        let &[n, d, k, kind, all] = x else { return Need::default() };
        let ((_, c), b) = (sizes(kind, k, d), n.min(128.0));
        let results = 8.0 * n + all * (8.0 * n * k + 4.0 * n);
        Need {
            work: results + all * 4.0 * n + 16.0 * k + 8.0 * k * d + 8.0 * c + b * (16.0 * d + 8.0 * k + 16.0) + PAGES,
            largest: (8.0 * n).max(all * 8.0 * n * k).max(8.0 * c).max(8.0 * k * d).max(8.0 * b * d.max(k)),
            results,
        }
    },
    run: |call| {
        let [n, d, k, of, all] = call.numbers()?;
        let (n, d, k) = (n as usize, d as usize, k as usize);
        let (kind, _) = kind(of, k, d)?;
        let (x, weights, means, factors) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let model = Model::from_factors(kind, k, d, &weights, &means, &factors, &mut stop).map_err(code)?;
        let data = Data::new(&x, n, d).map_err(code)?;
        if all == 0.0 {
            return call.give_f64s(model.score_samples(&data, &mut stop).map_err(code)?);
        }
        let p = model.posterior(&data, &mut stop).map_err(code)?;
        call.give_f64s(p.log_prob)?;
        call.give(Array::F64(p.resp), &[n, k])?;
        call.give_u32s(p.labels)
    },
};
