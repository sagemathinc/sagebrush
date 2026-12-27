//! Multistart with single-linkage clustering (Rinnooy Kan, Timmer 1987,
//! part I) on the points of a Halton sequence.

use crate::local::{polish, LocalOptions};
use crate::{check_box, fraction, lerp, Claim, Error};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MultistartOptions {
    /// Sample points per round.
    pub samples: usize,
    /// The share of the sample (its best points) that is clustered, in (0, 1].
    pub keep: f64,
    /// The constant sigma > 0 of the critical distance.
    pub sigma: f64,
    pub max_rounds: usize,
    /// Never more than this many evaluations, local searches included.
    pub max_evals: usize,
    /// Two local minima are the same if no coordinate differs by more than this fraction of its side.
    /// Compared when a search ends; entries that come closer later are not joined.
    pub merge_tol: f64,
    /// Index of the first Halton point.
    pub skip: u64,
    /// Stop by the Bayesian rule (otherwise only by the budgets).
    pub bayes: bool,
    pub local: LocalOptions,
}
impl Default for MultistartOptions {
    fn default() -> Self {
        MultistartOptions {
            samples: 100,
            keep: 0.2,
            sigma: 1.0,
            max_rounds: 20,
            max_evals: 200_000,
            merge_tol: 1e-4,
            skip: 1,
            bayes: true,
            local: LocalOptions::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Minimum {
    pub x: Vec<f64>,
    pub f: f64,
    /// Local searches that ended here (0: only a sampled point, see [`MultistartResult::minima`]).
    pub searches: usize,
    /// Points of the last reduced sample in this minimum's clusters.
    pub members: usize,
    /// The local search that found it met its tolerance.
    pub converged: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MultistartStop {
    /// w (t - 1)/(t - w - 2) < w + 1/2.
    Bayes,
    Rounds,
    Evaluations,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MultistartResult {
    /// The distinct results of the local searches, lowest first.  When a sampled
    /// point is lower than all of them, or no search has ended, the best
    /// sampled point stands first, with `searches` = 0 and `converged` = false.
    pub minima: Vec<Minimum>,
    pub evals: usize,
    /// Sample points, and those of them without a finite value.
    pub samples: usize,
    pub failed: usize,
    pub rounds: usize,
    /// Local searches made.
    pub searches: usize,
    /// Points in the last reduced sample (the t of the stopping rule).
    pub reduced: usize,
    /// The last critical distance, in the unit cube (NaN if no round was completed).
    pub distance: f64,
    /// Posterior expectations for w minima (those with `searches` > 0) and
    /// t = `reduced`.  Infinite if w = 0, if t <= w + 2 (`expected`), if t < 2 (`unseen`).
    pub expected: f64,
    pub unseen: f64,
    pub stop: MultistartStop,
    /// Always [`Claim::NoCertificate`].
    pub claim: Claim,
}

/// The first n primes.
fn primes(n: usize) -> Vec<u64> {
    let mut p: Vec<u64> = Vec::new();
    let mut c = 2;
    while p.len() < n {
        if p.iter().take_while(|&q| q * q <= c).all(|q| c % q != 0) {
            p.push(c);
        }
        c += 1;
    }
    p
}

/// The radical inverse of i in base b < 2^64, below 1 and within 2^-51 of the exact fraction.
fn radical_inverse(i: u64, b: u64) -> f64 {
    let (mut i, b) = (i as u128, b as u128);
    // all digits, exactly: den <= b i < 2^128
    let (mut num, mut den) = (0u128, 1u128);
    while i > 0 {
        num = num * b + i % b;
        den *= b;
        i /= b;
    }
    (num as f64 / den as f64).min(1.0f64.next_down()) // 1 - 2^-64 would round to 1
}

/// Point i of the Halton sequence in [0, 1)^n (bases: the first n primes), each coordinate within 2^-51 of the exact fraction.
pub fn halton(i: u64, n: usize) -> Vec<f64> {
    primes(n).iter().map(|&b| radical_inverse(i, b)).collect()
}

/// pi^(-1/2) (Gamma(1 + n/2) sigma log(m)/m)^(1/n): the critical distance for
/// m sample points in the unit cube of dimension n.  NaN if n = 0,
/// n >= 2^32 (more variables than a module can address; the recurrence takes n/2 steps), m = 0 or sigma is negative or NaN.
pub fn critical_distance(n: usize, m: usize, sigma: f64) -> f64 {
    if n == 0 || n as u64 >> 32 != 0 || m == 0 || !(sigma >= 0.0) {
        return f64::NAN;
    }
    let nf = n as f64;
    // log Gamma(1 + n/2) by the recurrence from Gamma(1) = 1 or Gamma(3/2) = sqrt(pi)/2
    let mut lg = if n % 2 == 0 { 0.0 } else { 0.5 * std::f64::consts::PI.ln() - std::f64::consts::LN_2 };
    let mut a = if n % 2 == 0 { 1.0 } else { 1.5 };
    while a < 1.0 + 0.5 * nf {
        lg += f64::ln(a);
        a += 1.0;
    }
    let m = m as f64;
    (lg / nf).exp() * (sigma * m.ln() / m).powf(1.0 / nf) / std::f64::consts::PI.sqrt()
}

/// w (t - 1)/(t - w - 2), the posterior expectation of the number of local
/// minima after t searches found w (infinite for t <= w + 2).
pub fn expected_minima(w: usize, t: usize) -> f64 {
    let (w, t) = (w as f64, t as f64);
    if t > w + 2.0 {
        w * (t - 1.0) / (t - w - 2.0)
    } else {
        f64::INFINITY
    }
}

/// w (w + 1)/(t (t - 1)), the posterior expectation of the share of the box
/// in regions of attraction not seen (infinite for t < 2).
pub fn unseen_share(w: usize, t: usize) -> f64 {
    let (w, t) = (w as f64, t as f64);
    if t >= 2.0 {
        w * (w + 1.0) / (t * (t - 1.0))
    } else {
        f64::INFINITY
    }
}

fn dist2(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(p, q)| (p - q) * (p - q)).sum()
}

/// The distinct local minima that local searches from cluster seeds find in [lo, hi].
pub fn multistart(
    f: &mut dyn FnMut(&[f64]) -> f64,
    lo: &[f64],
    hi: &[f64],
    opts: &MultistartOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<MultistartResult, Error> {
    check_box(lo, hi)?;
    if opts.samples == 0 {
        return Err(Error::BadOption("samples"));
    }
    if !(opts.keep > 0.0 && opts.keep <= 1.0) {
        return Err(Error::BadOption("keep"));
    }
    if !(opts.sigma > 0.0 && opts.sigma.is_finite()) {
        return Err(Error::BadOption("sigma"));
    }
    if opts.max_rounds == 0 {
        return Err(Error::BadOption("max_rounds"));
    }
    if !(opts.merge_tol >= 0.0 && opts.merge_tol <= 1.0) {
        return Err(Error::BadOption("merge_tol"));
    }
    if opts.max_evals == 0 {
        return Err(Error::BadOption("max_evals"));
    }
    opts.local.check()?;
    // the last index used
    if opts.skip.checked_add(opts.samples.saturating_mul(opts.max_rounds).min(opts.max_evals) as u64).is_none() {
        return Err(Error::TooLarge("skip"));
    }
    let free: Vec<usize> = (0..lo.len()).filter(|&i| lo[i] < hi[i]).collect();
    let n = free.len();
    let bases: Vec<u64> = primes(n);
    let mut x = lo.to_vec();
    let mut sample: Vec<(Vec<f64>, f64)> = Vec::new(); // the points with finite values
    let mut minima: Vec<(Vec<f64>, Minimum)> = Vec::new(); // with the position in the unit cube
    let (mut evals, mut drawn, mut failed, mut rounds, mut searches) = (0, 0, 0, 0, 0);
    let (mut reduced, mut distance) = (0, f64::NAN);
    let stop = 'run: loop {
        if rounds >= opts.max_rounds {
            break MultistartStop::Rounds;
        }
        rounds += 1;
        for _ in 0..opts.samples {
            if evals >= opts.max_evals {
                break 'run MultistartStop::Evaluations;
            }
            if cancel() {
                return Err(Error::Cancelled);
            }
            let z: Vec<f64> = bases.iter().map(|&b| radical_inverse(opts.skip + drawn as u64, b)).collect();
            for (j, &i) in free.iter().enumerate() {
                x[i] = lerp(lo[i], hi[i], z[j]);
            }
            let v = f(&x);
            evals += 1;
            drawn += 1;
            if v.is_finite() {
                sample.push((z, v));
            } else {
                failed += 1;
            }
        }
        // the best share of the sample, lowest value first
        let mut order: Vec<usize> = (0..sample.len()).collect();
        order.sort_by(|&a, &b| sample[a].1.total_cmp(&sample[b].1).then(a.cmp(&b)));
        order.truncate((opts.keep * drawn as f64).ceil() as usize);
        reduced = order.len();
        distance = if n == 0 { 0.0 } else { critical_distance(n, drawn, opts.sigma) };
        for m in &mut minima {
            m.1.members = 0;
        }
        let Some(&worst) = order.last() else { continue };
        let level = sample[worst].1;
        let mut open = order.clone(); // unclustered, lowest value first
        // clusters around the minima known already, lowest first, then around new seeds
        let mut known: Vec<usize> = (0..minima.len()).filter(|&k| minima[k].1.f <= level).collect();
        known.sort_by(|&a, &b| minima[a].1.f.total_cmp(&minima[b].1.f).then(a.cmp(&b)));
        let mut known = known.into_iter();
        while !open.is_empty() {
            let (owner, start) = if let Some(k) = known.next() {
                (k, minima[k].0.clone())
            } else {
                let s = open.remove(0);
                let z = sample[s].0.clone();
                for (j, &i) in free.iter().enumerate() {
                    x[i] = lerp(lo[i], hi[i], z[j]);
                }
                if evals >= opts.max_evals {
                    break 'run MultistartStop::Evaluations;
                }
                let local = LocalOptions { max_evals: opts.local.max_evals.min(opts.max_evals - evals), ..opts.local };
                let r = match polish(f, lo, hi, &x, &local, cancel) {
                    // a function that does not repeat its values
                    Err(Error::NoFeasiblePoint(k)) => {
                        evals += k;
                        continue;
                    }
                    r => r?,
                };
                evals += r.evals;
                searches += 1;
                let at: Vec<f64> = free
                    .iter()
                    .map(|&i| fraction(lo[i], r.x[i], lo[i], hi[i]).clamp(0.0, 1.0))
                    .collect();
                let same = minima.iter().position(|m| m.0.iter().zip(&at).all(|(p, q)| (p - q).abs() <= opts.merge_tol));
                let k = match same {
                    Some(k) => {
                        let m = &mut minima[k];
                        m.1.searches += 1;
                        m.1.members += 1;
                        if r.f < m.1.f {
                            m.0 = at;
                            m.1.x = r.x;
                            m.1.f = r.f;
                            m.1.converged = r.converged;
                        }
                        k
                    }
                    None => {
                        let m = Minimum { x: r.x, f: r.f, searches: 1, members: 1, converged: r.converged };
                        minima.push((at, m));
                        minima.len() - 1
                    }
                };
                (k, z)
            };
            // single linkage: everything within the distance of a point of the cluster
            let mut front = vec![start];
            while let Some(p) = front.pop() {
                if cancel() {
                    return Err(Error::Cancelled);
                }
                let before = open.len();
                open.retain(|&s| {
                    let near = dist2(&sample[s].0, &p) <= distance * distance;
                    if near {
                        front.push(sample[s].0.clone());
                    }
                    !near
                });
                minima[owner].1.members += before - open.len();
            }
        }
        let w = minima.len();
        if opts.bayes && w > 0 && expected_minima(w, reduced) < w as f64 + 0.5 {
            break MultistartStop::Bayes;
        }
    };
    let mut minima: Vec<Minimum> = minima.into_iter().map(|m| m.1).collect();
    minima.sort_by(|a, b| a.f.total_cmp(&b.f));
    let w = minima.len();
    // no value is lost: a budget may end between sampling and searching, and
    // single linkage may give a point to a cluster whose minimum is higher
    let Some((z, v)) = sample.iter().min_by(|a, b| a.1.total_cmp(&b.1)) else {
        return Err(Error::NoFeasiblePoint(evals));
    };
    if minima.first().is_none_or(|m| *v < m.f) {
        for (j, &i) in free.iter().enumerate() {
            x[i] = lerp(lo[i], hi[i], z[j]);
        }
        minima.insert(0, Minimum { x, f: *v, searches: 0, members: 0, converged: false });
    }
    Ok(MultistartResult {
        minima,
        evals,
        samples: drawn,
        failed,
        rounds,
        searches,
        reduced,
        distance,
        expected: if w > 0 { expected_minima(w, reduced) } else { f64::INFINITY },
        unseen: if w > 0 { unseen_share(w, reduced) } else { f64::INFINITY },
        stop,
        claim: Claim::NoCertificate,
    })
}
