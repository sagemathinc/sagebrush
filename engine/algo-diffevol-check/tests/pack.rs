//! Runs of the pack, checked by the replay; and wrong claims, which must be refused.
use diffevol::*;
use diffevol_check::{verify, Claim, Draw, First, Setup};

/// A small generator of our own: xorshift64*.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(53)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
    fn pick<T: Clone>(&mut self, v: &[T]) -> T {
        v[self.below(v.len())].clone()
    }
}

struct Recorder {
    rng: Rng,
    draws: Vec<Draw>,
}
impl Source for Recorder {
    fn uniform(&mut self) -> f64 {
        let u = self.rng.unit();
        self.draws.push(Draw::Uniform(u));
        u
    }
    fn below(&mut self, n: usize) -> usize {
        let i = self.rng.below(n);
        self.draws.push(Draw::Coordinate(n, i));
        i
    }
    fn below_in_shuffle(&mut self, n: usize) -> usize {
        let i = self.rng.below(n);
        self.draws.push(Draw::Exchange(n, i));
        i
    }
}

fn f(kind: usize, x: &[f64]) -> f64 {
    let squares: f64 = x.iter().map(|v| v * v).sum();
    match kind {
        0 => squares,
        1 => x.iter().map(|v| (3.0 * v).floor().abs()).sum(),
        2 => if x[0] < 0.0 { f64::NAN } else { squares },
        3 => 0.1,
        4 => 1e300 * (1.0 + squares),
        5 => 1e-300 * (1.0 + squares),
        6 => if x[0] > 0.0 { f64::NEG_INFINITY } else { squares },
        7 => -squares,
        // where squares, or numbers scaled the wrong way, would over- or underflow
        9 => 2f64.powi(-440) * (1.0 + squares),
        10 => -(-300.0 - squares).exp(),
        11 => 1e-160 * (1.0 + squares),
        12 => 1e155 * (1.0 + squares),
        LINE => x[0],
        _ => f64::INFINITY,
    }
}

fn g(m: usize, x: &[f64]) -> Vec<f64> {
    let sum: f64 = x.iter().sum();
    (0..m)
        .map(|i| match i % 4 {
            0 => 0.5 - sum,
            1 => x[0] - 0.25,
            2 => if x[0] == sum && x.len() > 1 { f64::NAN } else { -1.0 },
            _ => 0.1 * i as f64 - sum * x[0],
        })
        .collect()
}

/// The number of f(x) = x0.
const LINE: usize = 13;

struct Run {
    kind: usize,
    m: usize,
    stop: usize,
    evaluated: Vec<Vec<f64>>,
    history: Vec<(f64, f64)>,
    last: (usize, u64),
}
impl Problem for Run {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        self.evaluated.push(x.to_vec());
        Some(f(self.kind, x))
    }
    fn constraints(&self) -> usize {
        self.m
    }
    fn violations(&mut self, x: &[f64], out: &mut [f64]) -> Option<()> {
        out.copy_from_slice(&g(self.m, x));
        Some(())
    }
    fn generation(&mut self, now: &Progress) -> bool {
        assert_eq!(now.x, &now.population[..now.x.len()]);
        assert_eq!(now.fun.to_bits(), now.energies[0].to_bits());
        assert_eq!((now.nit, now.nfev), (self.last.0 + 1, self.evaluated.len() as u64));
        self.last = (now.nit, now.nfev);
        self.history.push((now.fun, now.convergence));
        now.nit == self.stop
    }
}

fn setup(r: &mut Rng) -> Setup {
    let n = r.pick(&[1, 1, 2, 2, 3, 4, 7]);
    let integer: Vec<bool> = if r.below(3) == 0 { (0..n).map(|_| r.below(2) == 0).collect() } else { vec![] };
    let size = r.pick(&[1.0, 5.0, 5.0, 1e6, 1e-6]);
    let (mut lo, mut hi) = (vec![], vec![]);
    for i in 0..n {
        let (a, b) = (size * (r.unit() * 2.0 - 1.0), size * (r.unit() * 2.0 - 1.0));
        let (mut a, mut b) = (a.min(b), a.max(b));
        if r.below(60) == 0 {
            // the sum of the bounds overflows, or the reciprocal of their distance
            (a, b) = r.pick(&[(1e308, 1.5e308), (-1.7e308, -1.6e308), (1e-309, 3e-309)]);
        }
        if r.below(6) == 0 {
            b = a;
        }
        if r.below(4) == 0 {
            (a, b) = (a.floor(), b.ceil());
        }
        if integer.get(i) == Some(&true) && a.ceil() > b.floor() {
            b = a + 1.0;
        }
        lo.push(a);
        hi.push(b);
    }
    let point = |r: &mut Rng, over: f64| -> Vec<f64> {
        (0..n).map(|i| lo[i] + (hi[i] - lo[i]) * (r.unit() * (1.0 + 2.0 * over) - over)).collect()
    };
    let members = 6 + r.below(12);
    let first = match r.below(5) {
        0 => First::Uniform,
        1 => First::Points((0..members).map(|_| point(r, 0.2)).collect()),
        2 => First::Unit((0..members).map(|_| (0..n).map(|_| r.pick(&[0.0, 1.0, 0.5, 0.3, 0.7])).collect()).collect()),
        _ => First::Hypercube,
    };
    let x0 = (r.below(3) == 0).then(|| point(r, 0.0).iter().zip(lo.iter().zip(&hi)).map(|(x, (a, b))| x.clamp(*a, *b)).collect());
    Setup {
        integer,
        mutant: r.pick(&["best1", "best2", "rand1", "rand2", "currenttobest1", "randtobest1"]),
        exponential: r.below(2) == 0,
        popsize: r.pick(&[6, 7, 15, 6, 7, 15, 70]),
        factor: r.pick(&[vec![0.5, 1.0], vec![1.5, 0.0], vec![0.3, 0.3], vec![0.8], vec![0.0], vec![1.99]]),
        recombination: r.pick(&[0.7, 0.0, 1.0, 0.4]),
        tol: r.pick(&[0.01, 0.0, 0.5, -1.0]),
        atol: r.pick(&[0.0, 0.0, 0.1, 1e299]),
        maxiter: r.pick(&[0, 1, 3, 12, 30]),
        stop: None,
        maxfun: r.pick(&[None, None, Some(0), Some(1), Some(17), Some(100)]),
        first,
        x0,
        deferred: r.below(2) == 0,
        constraints: r.pick(&[0, 0, 0, 1, 2, 4, 11]),
        lo,
        hi,
    }
}

fn run(s: &Setup, kind: usize, seed: u64) -> Result<(Claim, Vec<Draw>), Error> {
    let flat: Vec<f64> = match &s.first {
        First::Points(p) | First::Unit(p) => p.concat(),
        _ => vec![],
    };
    let options = Options {
        mutation: match s.mutant {
            "best1" => Mutation::Best1,
            "best2" => Mutation::Best2,
            "rand1" => Mutation::Rand1,
            "rand2" => Mutation::Rand2,
            "currenttobest1" => Mutation::CurrentToBest1,
            _ => Mutation::RandToBest1,
        },
        crossover: if s.exponential { Crossover::Exponential } else { Crossover::Binomial },
        popsize: s.popsize,
        factor: if s.factor.len() == 1 { Factor::Constant(s.factor[0]) } else { Factor::Dither(s.factor[0], s.factor[1]) },
        recombination: s.recombination,
        tol: s.tol,
        atol: s.atol,
        maxiter: s.maxiter,
        maxfun: s.maxfun,
        init: match s.first {
            First::Hypercube => Init::LatinHypercube,
            First::Uniform => Init::Random,
            First::Points(_) => Init::Points(&flat),
            First::Unit(_) => Init::Unit(&flat),
        },
        x0: s.x0.as_deref(),
        updating: if s.deferred { Updating::Deferred } else { Updating::Immediate },
        integrality: &s.integer,
    };
    let mut p = Run { kind, m: s.constraints, stop: s.stop.unwrap_or(usize::MAX), evaluated: vec![], history: vec![], last: (0, 0) };
    let mut source = Recorder { rng: Rng(seed | 1), draws: vec![] };
    let r = minimize(&mut p, &s.lo, &s.hi, &options, &mut source)?;
    let claim = Claim {
        x: r.x,
        fun: r.fun,
        nit: r.nit,
        nfev: r.nfev,
        status: match r.status {
            Status::Converged => "converged",
            Status::MaxIterations => "iterations",
            Status::MaxEvaluations => "evaluations",
            Status::Stopped => "stopped",
        },
        feasible: r.feasible,
        violations: r.violations,
        population: r.population.chunks(s.lo.len()).map(|c| c.to_vec()).collect(),
        energies: r.energies,
        evaluated: p.evaluated,
        history: p.history,
    };
    Ok((claim, source.draws))
}

fn judge(s: &Setup, kind: usize, draws: &[Draw], c: &Claim) -> Result<(), String> {
    verify(s, &|x| f(kind, x), &|x| g(s.constraints, x), draws, c)
}

#[test]
fn every_run_is_the_replay() {
    let mut r = Rng(20261224);
    let mut seen = std::collections::BTreeMap::new();
    for case in 0..30_000 {
        let (mut s, kind) = (setup(&mut r), r.below(13));
        s.stop = r.pick(&[None, None, None, Some(2)]);
        let (claim, draws) = run(&s, kind, r.next()).unwrap_or_else(|e| panic!("{case}: {e} {s:?}"));
        if let Err(e) = judge(&s, kind, &draws, &claim) {
            panic!("case {case}, f {kind}: {e}\n{s:?}\n{claim:?}");
        }
        *seen.entry((claim.status, claim.feasible)).or_insert(0) += 1;
    }
    println!("{seen:?}");
    // an energy is infinite where x is infeasible, so such a run never converges
    assert_eq!(seen.len(), 7, "{seen:?}");
    assert!(seen.values().all(|&c| c > 100), "{seen:?}");
}

#[test]
fn wrong_claims_are_refused() {
    let mut r = Rng(99);
    let mut refused = [0; 17];
    for _ in 0..2_500 {
        let (s, kind) = (setup(&mut r), r.pick(&[0, 1, 7]));
        let (c, draws) = run(&s, kind, r.next()).expect("run");
        if c.nit < 2 || !c.feasible || !c.fun.is_finite() || c.evaluated.len() < 2 {
            continue;
        }
        assert_eq!(judge(&s, kind, &draws, &c), Ok(()));
        for (k, count) in refused.iter_mut().enumerate() {
            let (mut c, mut draws, mut s, mut kind) = (c.clone(), draws.clone(), s.clone(), kind);
            match k {
                0 => c.x[0] = s.hi[0] + 1.0,
                1 => c.fun = c.fun.next_up(),
                2 => c.nfev += 1,
                3 => c.nit += 1,
                4 => c.status = "evaluations",
                5 => c.feasible = false,
                6 => c.violations.push(1.0),
                7 => {
                    let i = c.energies.len() - 1;
                    c.energies[i] = c.energies[i].next_down();
                }
                8 => {
                    c.population.pop();
                }
                9 => {
                    c.evaluated.pop();
                }
                10 => c.history[0].0 = -12345.0,
                11 => c.history[0].1 = c.history[0].1 * 2.0 + 1.0,
                12 => {
                    draws.pop();
                }
                13 => draws.push(Draw::Uniform(0.5)),
                14 => s.exponential = !s.exponential,
                15 => kind = 5,
                _ => {
                    let i = 1 + r.below(c.population.len() - 1);
                    let same = c.population[i] == c.population[0] && c.energies[i] == c.energies[0];
                    c.population.swap(0, i);
                    c.energies.swap(0, i);
                    if same {
                        c.energies.pop();
                    }
                }
            }
            if judge(&s, kind, &draws, &c).is_err() {
                *count += 1;
            } else {
                // one status, crossover or measure may be right for another reason
                assert!(k == 4 || k == 11 || k == 14, "{k}: {c:?}");
            }
        }
    }
    println!("{refused:?}");
    assert!(refused.iter().all(|&c| c > 100), "{refused:?}");
}

/// One generation in one variable, f(x) = x on [-1, 1], whose only evaluated trial is the best member again: the energies stay.
fn still(points: Vec<Vec<f64>>, tol: f64, stop: Option<usize>, seed: u64) -> (Setup, Claim, Vec<Draw>) {
    let s = Setup {
        lo: vec![-1.0],
        hi: vec![1.0],
        integer: vec![],
        mutant: "best1",
        exponential: false,
        popsize: 0,
        factor: vec![0.0],
        recombination: 0.0,
        tol,
        atol: 0.0,
        maxiter: 1,
        stop,
        maxfun: Some(points.len() as u64 + 1),
        first: First::Unit(points),
        x0: None,
        deferred: true,
        constraints: 0,
    };
    let (c, draws) = run(&s, LINE, seed).expect("run");
    (s, c, draws)
}

#[test]
fn a_mean_that_cancels() {
    let mut r = Rng(5);
    for case in 0..3_000 {
        let mut points: Vec<Vec<f64>> = (0..4 + r.below(20)).map(|_| r.unit()).flat_map(|u| [vec![u], vec![1.0 - u]]).collect();
        for i in (1..points.len()).rev() {
            points.swap(i, r.below(i + 1));
        }
        let (s, c, draws) = still(points, 0.01, None, r.next());
        assert_eq!(judge(&s, LINE, &draws, &c), Ok(()), "{case}");
    }
}

#[test]
fn ends_that_are_exact() {
    // one energy differs from the others by a unit: without tolerance that is no convergence
    let near = |k: usize| (0..8).map(|i| vec![if i == k { 1f64.next_down() } else { 1.0 }]).collect();
    for k in 0..8 {
        let (s, mut c, draws) = still(near(k), 0.0, None, 7);
        assert_eq!((c.status, judge(&s, LINE, &draws, &c)), ("iterations", Ok(())));
        c.status = "converged";
        assert!(judge(&s, LINE, &draws, &c).is_err());
    }
    // the caller is asked to stop before the end test
    let (s, mut c, draws) = still(vec![vec![0.75]; 8], 0.0, Some(1), 7);
    assert_eq!((c.status, judge(&s, LINE, &draws, &c)), ("stopped", Ok(())));
    c.status = "converged";
    assert!(judge(&s, LINE, &draws, &c).is_err());
}
