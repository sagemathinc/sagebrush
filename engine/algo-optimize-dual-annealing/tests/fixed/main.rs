//! Fixed numbers that don't come from the pack: values.rs is written by check/fixed.py from mpmath (60 digits) and from runs of
//! SciPy 1.18.1, unmodified, that draw from the same generator. The single steps at the end are worked out by hand.
use annealing::*;
mod values;
use values::*;

struct AnnealingRun {
    name: &'static str, n: usize, lo: f64, hi: f64, x0: Option<f64>, seed: u64, rounds: usize, first: f64, stop: usize,
    temp: f64, ratio: f64, visit: f64, accept: f64, maxiter: u64, maxfun: u64, no_local_search: bool,
    x: &'static [f64], fun: f64, nit: u64, nfev: u64, status: Status, success: bool, failures: u64, told: [usize; 3], trace: f64, next: f64,
}
struct HoppingRun {
    name: &'static str, x0: &'static [f64], seed: u64, rounds: usize, first: f64, limit: f64, stop: usize, testing: bool,
    temperature: f64, stepsize: f64, target: f64, factor: f64, niter: u64, interval: u64, niter_success: Option<u64>,
    x: &'static [f64], fun: f64, nit: u64, nfev: u64, status: Status, success: bool, failures: u64, told: [usize; 3], trace: f64, next: f64,
}

/// splitmix64, and Box-Muller's cosine
struct Rng(u64);
impl Source for Rng {
    fn uniform(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        ((z ^ (z >> 31)) >> 11) as f64 / 2f64.powi(53)
    }
    fn normal(&mut self) -> f64 {
        let r = (-2.0 * (1.0 - self.uniform()).ln()).sqrt();
        r * (std::f64::consts::TAU * self.uniform()).cos()
    }
}

struct Run {
    name: &'static str,
    rounds: usize,
    first: f64,
    limit: f64,
    stop: usize,
    testing: bool,
    calls: usize,
    trace: f64,
    told: [usize; 3],
}
impl Run {
    fn at(&mut self, x: &[f64]) -> f64 {
        self.calls += 1;
        self.trace += (self.calls % 7 + 1) as f64 * x.iter().enumerate().map(|(i, v)| (i + 1) as f64 * v).sum::<f64>();
        match self.name {
            "rastrigin" => x.iter().map(|v| v * v - 10.0 * (std::f64::consts::TAU * v).cos() + 10.0).sum(),
            "cells" => x.iter().map(|v| (((3.0 * v).floor() as i64 * 2654435761) & 0xffffffff) as f64).sum(),
            _ => x.iter().sum(),
        }
    }
    fn compass(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        out.copy_from_slice(x);
        let (mut best, mut h, mut n) = (self.at(x), self.first, 1);
        for _ in 0..self.rounds {
            let mut better = false;
            for i in 0..out.len() {
                for s in [h, -h] {
                    let old = out[i];
                    out[i] = old + s;
                    let y = self.at(out);
                    n += 1;
                    if y < best {
                        (best, better) = (y, true);
                    } else {
                        out[i] = old;
                    }
                }
            }
            if !better {
                h *= 0.5;
            }
        }
        Some(Local { fun: best, evaluations: n, success: best < self.limit })
    }
    fn tell(&mut self, by: usize) -> bool {
        self.told[by] += 1;
        self.told.iter().sum::<usize>() == self.stop
    }
}
impl Landscape for Run {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        Some(self.at(x))
    }
    fn search(&mut self, x: &[f64], _: f64, out: &mut [f64]) -> Option<Local> {
        self.compass(x, out)
    }
    fn best(&mut self, _: &[f64], _: f64, by: Found) -> bool {
        self.tell(match by {
            Found::Annealing => 0,
            Found::LocalSearch => 1,
            Found::ChainSearch => 2,
            // SciPy doesn't keep these (SPEC.md, difference 3)
            Found::Restart => panic!("not in these runs"),
        })
    }
}
impl Surface for Run {
    fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        self.compass(x, out)
    }
    fn test(&mut self, new: (&[f64], f64), _: (&[f64], f64)) -> Test {
        match self.testing {
            true if new.0[0] > 1.5 => Test::Reject,
            true if new.0[1] < -1.5 => Test::Force,
            _ => Test::Pass,
        }
    }
    fn hopped(&mut self, _: &[f64], _: f64, accepted: bool) -> bool {
        self.tell(usize::from(accepted))
    }
}

/// Relative above 1, absolute below.
fn near(a: f64, b: f64, by: f64, what: &str) {
    assert!((a - b).abs() <= by * b.abs().max(1.0), "{what}: {a:e}, not {b:e}");
}

#[test]
fn formulas() {
    for (q, t, g1, g2, y) in STEPS {
        // the logarithms grow like 1 / (3 - q)
        let by = if q > 2.7 { 1.5e-13 } else { 2e-14 };
        let z = visiting_step(q, t, g1, g2);
        assert!((z / y - 1.0).abs() < by, "step {q} {t}: {z:e}, not {y:e}, {:e}", z / y - 1.0);
    }
    for (q, delta, t, p) in ACCEPTANCES {
        near(acceptance(q, delta, t), p, 1e-15, "acceptance");
    }
    for (t0, q, k, t) in TEMPERATURES {
        assert!((temperature(t0, q, k) / t - 1.0).abs() < 1e-14, "temperature {t0} {q} {k}");
    }
}

#[test]
fn annealing_as_scipy() {
    for (k, r) in ANNEALINGS.iter().enumerate() {
        let mut run = Run { name: r.name, rounds: r.rounds, first: r.first, limit: f64::INFINITY, stop: r.stop, testing: false, calls: 0, trace: 0.0, told: [0; 3] };
        let x0 = r.x0.map(|x| vec![x; r.n]);
        let o = Annealing {
            maxiter: r.maxiter,
            initial_temp: r.temp,
            restart_temp_ratio: r.ratio,
            visit: r.visit,
            accept: r.accept,
            maxfun: r.maxfun,
            no_local_search: r.no_local_search,
            x0: x0.as_deref(),
        };
        let mut g = Rng(r.seed);
        let m = dual_annealing(&mut run, &vec![r.lo; r.n], &vec![r.hi; r.n], &o, &mut g).expect("run");
        assert_eq!((m.nit, m.nfev, m.status, m.success, m.failures), (r.nit, r.nfev, r.status, r.success, r.failures), "{k}");
        // `next`: as many random numbers were drawn
        assert_eq!((run.told, g.uniform(), m.x.len()), (r.told, r.next, r.n), "{k}");
        near(m.fun, r.fun, 1e-7, "fun");
        near(run.trace, r.trace, 1e-6, "all points");
        m.x.iter().zip(r.x).for_each(|(a, b)| near(*a, *b, 1e-7, "x"));
    }
}

#[test]
fn hopping_as_scipy() {
    for (k, r) in HOPPINGS.iter().enumerate() {
        let mut run = Run { name: r.name, rounds: r.rounds, first: r.first, limit: r.limit, stop: r.stop, testing: r.testing, calls: 0, trace: 0.0, told: [0; 3] };
        let o = Hopping {
            niter: r.niter,
            temperature: r.temperature,
            stepsize: r.stepsize,
            interval: r.interval,
            niter_success: r.niter_success,
            target_accept_rate: r.target,
            stepwise_factor: r.factor,
        };
        let mut g = Rng(r.seed);
        let m = basin_hopping(&mut run, r.x0, &o, &mut g).expect("run");
        assert_eq!((m.nit, m.nfev, m.status, m.success, m.failures), (r.nit, r.nfev, r.status, r.success, r.failures), "{k}");
        assert_eq!((run.told, g.uniform(), m.x.len()), (r.told, r.next, r.x.len()), "{k}");
        near(m.fun, r.fun, 1e-9, "fun");
        near(run.trace, r.trace, 1e-9, "all points");
        m.x.iter().zip(r.x).for_each(|(a, b)| near(*a, *b, 1e-9, "x"));
    }
}

#[test]
fn defaults() {
    // SciPy's documentation, and its signatures at the end of values.rs
    let a = Annealing::default();
    assert_eq!((a.maxiter, a.initial_temp, a.restart_temp_ratio, a.visit, a.accept), (1000, 5230.0, 2e-5, 2.62, -5.0));
    assert_eq!((a.maxfun, a.no_local_search, a.x0), (10_000_000, false, None));
    let h = Hopping::default();
    assert_eq!((h.niter, h.temperature, h.stepsize, h.interval), (100, 1.0, 0.5, 50));
    assert_eq!((h.niter_success, h.target_accept_rate, h.stepwise_factor), (None, 0.5, 0.9));
    // what the two traits do by themselves
    struct Plain;
    impl Landscape for Plain {
        fn value(&mut self, _: &[f64]) -> Option<f64> {
            Some(0.0)
        }
        fn search(&mut self, _: &[f64], _: f64, _: &mut [f64]) -> Option<Local> {
            None
        }
    }
    impl Surface for Plain {
        fn minimize(&mut self, _: &[f64], _: &mut [f64]) -> Option<Local> {
            None
        }
    }
    assert!(!Plain.best(&[0.0], 0.0, Found::Annealing) && !Plain.hopped(&[0.0], 0.0, true));
    assert_eq!(Plain.test((&[0.0], 0.0), (&[0.0], 0.0)), Test::Pass);
    let all = [Error::Shape, Error::Bounds, Error::Option, Error::Start, Error::NotFinite, Error::Source, Error::Memory, Error::Cancelled];
    let texts: std::collections::BTreeSet<String> = all.iter().map(|e| e.to_string()).collect();
    assert!(texts.len() == 8 && Error::Cancelled.to_string() == "cancelled");
}

/// Gives the numbers of a list, first uniform or normal alike.
struct List(Vec<f64>);
impl Source for List {
    fn uniform(&mut self) -> f64 {
        self.0.remove(0)
    }
    fn normal(&mut self) -> f64 {
        self.0.remove(0)
    }
}

/// The points evaluated in one iteration at visit = 2 and T = 1, where the step is g1 / |g2|, all of value 0 (so all are accepted).
fn points(hi: f64, x0: &[f64], numbers: &[f64]) -> Vec<Vec<f64>> {
    struct Seen(Vec<Vec<f64>>);
    impl Landscape for Seen {
        fn value(&mut self, x: &[f64]) -> Option<f64> {
            self.0.push(x.to_vec());
            Some(0.0)
        }
        fn search(&mut self, _: &[f64], _: f64, _: &mut [f64]) -> Option<Local> {
            None
        }
    }
    let o = Annealing { maxiter: 1, visit: 2.0, initial_temp: 1.0, no_local_search: true, x0: Some(x0), ..Default::default() };
    let (mut seen, mut list) = (Seen(vec![]), List(numbers.to_vec()));
    dual_annealing(&mut seen, &vec![0.0; x0.len()], &vec![hi; x0.len()], &o, &mut list).expect("run");
    assert!(list.0.is_empty());
    seen.0
}

#[test]
fn steps_by_hand() {
    // steps of 1e10 up and down are cut to 1e8 u and -1e8 v in a move of all coordinates; alone, each takes its own u
    let far = 1e-10;
    let seen = points(1e9, &[5e8, 5e8], &[
        1.0, far, -1.0, far, 0.25, 0.75, 0.5, // all: +0.25e8, -0.75e8; accepted
        2.0, 0.5, -3.0, 0.5, 0.25, 0.75, 0.5, // all: +4, -6, not cut
        -1.0, far, 0.5, 0.5, // the first alone: -0.5e8
        1.0, far, 0.25, 0.5, // the second alone: +0.25e8
    ]);
    let want = [[5e8, 5e8], [5.25e8, 4.25e8], [525000004.0, 424999994.0], [475000004.0, 424999994.0], [475000004.0, 449999994.0]];
    for (a, b) in seen.iter().flatten().zip(want.iter().flatten()) {
        assert!((a - b).abs() < 1e-5, "{seen:?}");
    }
    // no step from the lower end: 1e-10 is added, or a thousandth of a narrow box
    for (width, least) in [(1.0, 1e-10), (1e-8, 1e-11), (1e-7, 1e-10)] {
        let seen = points(width, &[0.0], &[0.0, 1.0, 0.5, 0.5, 0.5, 0.0, 1.0, 0.5]);
        // the trial after it starts at the limit itself, where rounding decides
        assert!(seen.len() == 3 && (seen[1][0] / least - 1.0).abs() < 1e-14, "{width} {seen:?}");
    }
}
