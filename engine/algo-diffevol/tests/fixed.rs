//! Fixed numbers, from fixed.txt (recorded; its generator isn't kept here): SciPy 1.18.1's results to the last bit where a run is marked `scipy`,
//! and results computed from SPEC.md with 60 digits where it is marked `exact`; the end test and its measure from exact fractions.
use diffevol::*;

/// splitmix64
#[derive(Clone)]
struct Rng(u64, u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.1 += 1;
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
}
impl Source for Rng {
    fn uniform(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(53)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
}

fn lines(kind: &str) -> Vec<Vec<&'static str>> {
    let all = include_str!("fixed.txt").lines().map(|l| l.split('|').collect::<Vec<_>>());
    all.filter(|w| w[0] == kind).collect()
}

fn real(s: &str) -> f64 {
    s.parse().expect("number")
}

fn reals(s: &str) -> Vec<f64> {
    if s == "-" { vec![] } else { s.split(' ').map(real).collect() }
}

/// The objectives and constraints of the recorded runs: sums and products only.
struct Run<'a> {
    f: &'a str,
    g: &'a str,
    stop: usize,
    calls: u64,
    measure: Option<f64>,
}
impl Problem for Run<'_> {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        self.calls += 1;
        if self.f == "rosen" {
            return Some((1..x.len()).fold(0.0, |s, i| {
                let (a, b) = (x[i] - x[i - 1] * x[i - 1], 1.0 - x[i - 1]);
                s + (100.0 * (a * a) + b * b)
            }));
        }
        let bowl = x.iter().enumerate().fold(0.0, |s, (i, v)| s + (i + 1) as f64 * ((v - 0.375) * (v - 0.375)));
        Some(match self.f {
            "bowl" => bowl,
            "nan" => if x[0] < 0.0 { f64::NAN } else { bowl },
            "wall" => f64::INFINITY,
            "line" => x[0],
            "steps" => x.iter().map(|v| ((4.0 * v).floor() + 1.0).powi(2)).sum(),
            "huge" => 1e200 * (1.0 + bowl),
            "tiny" => 1e-200 * (1.0 + bowl),
            f => panic!("{f}"),
        })
    }
    fn constraints(&self) -> usize {
        match self.g {
            "-" => 0,
            "nan" => 1,
            _ => 2,
        }
    }
    fn violations(&mut self, x: &[f64], out: &mut [f64]) -> Option<()> {
        match self.g {
            "cut" => out.copy_from_slice(&[0.5 - (x[0] + x[1]), x[0] - 0.25]),
            "steps" => out.iter_mut().zip(x).for_each(|(o, x)| *o = 1.0 + (2.0 * x).floor().abs()),
            "far" => out.copy_from_slice(&[3.0 - x[0], 4.0 + x[1]]),
            _ => out[0] = if x[0] < 0.0 { f64::NAN } else { -1.0 },
        }
        Some(())
    }
    fn generation(&mut self, now: &Progress) -> bool {
        assert_eq!((now.x, now.fun), (&now.population[..now.x.len()], now.energies[0]));
        assert_eq!(now.nfev, self.calls);
        self.measure = Some(now.convergence);
        now.nit == self.stop
    }
}

/// Equal, to the last bit or but for the errors of f64.
fn equal(a: &[f64], b: &[f64], bits: bool, what: &str) {
    let same = |a: f64, b: f64| a == b || !bits && (a - b).abs() <= 1e-12 * b.abs().max(if b.abs() < 1.0 && b.abs() > 1e-100 { 1e-2 } else { 0.0 });
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(&a, &b)| same(a, b)), "{what}: {a:?}, not {b:?}");
}

#[test]
fn runs() {
    let (runs, gives) = (lines("run"), lines("gives"));
    assert_eq!((runs.len(), gives.len()), (36, 36));
    for (w, want) in runs.iter().zip(&gives) {
        let (name, bits) = (w[2], w[1] == "scipy");
        let (factor, x0, points) = (reals(w[11]), reals(w[18]), w[17].strip_prefix("points ").map(reals));
        let integrality: Vec<bool> = if w[8] == "-" { vec![] } else { w[8].bytes().map(|b| b == b'1').collect() };
        let (base, cross) = w[9].split_at(w[9].len() - 3);
        let o = Options {
            mutation: match base {
                "best1" => Mutation::Best1,
                "best2" => Mutation::Best2,
                "rand1" => Mutation::Rand1,
                "rand2" => Mutation::Rand2,
                "currenttobest1" => Mutation::CurrentToBest1,
                "randtobest1" => Mutation::RandToBest1,
                _ => panic!("{base}"),
            },
            crossover: if cross == "bin" { Crossover::Binomial } else { Crossover::Exponential },
            popsize: w[10].parse().expect("popsize"),
            factor: if let [f] = factor[..] { Factor::Constant(f) } else { Factor::Dither(factor[0], factor[1]) },
            recombination: real(w[12]),
            tol: real(w[13]),
            atol: real(w[14]),
            maxiter: w[15].parse().expect("maxiter"),
            maxfun: w[16].parse().ok(),
            init: match &points {
                Some(p) => Init::Points(p),
                None if w[17] == "random" => Init::Random,
                None => Init::LatinHypercube,
            },
            x0: if x0.is_empty() { None } else { Some(&x0) },
            updating: if w[19] == "deferred" { Updating::Deferred } else { Updating::Immediate },
            integrality: &integrality,
        };
        let mut p = Run { f: w[4], g: w[5], stop: w[20].parse().unwrap_or(usize::MAX), calls: 0, measure: None };
        let r = minimize(&mut p, &reals(w[6]), &reals(w[7]), &o, &mut Rng(w[3].parse().expect("seed"), 0)).expect(name);
        assert_eq!([r.nit.to_string(), r.nfev.to_string(), format!("{:?}", r.status), r.feasible.to_string()], want[1..5], "{name}");
        assert_eq!(p.calls, r.nfev);
        equal(&r.violations, &reals(want[6]), bits, name);
        equal(&r.energies, &reals(want[7]), bits, name);
        equal(&r.population, &reals(want[8]), bits, name);
        equal(&r.x, &r.population[..r.x.len()], true, name);
        equal(&[r.fun], &r.energies[..1], true, name);
        // the measure loses digits where the energies are close together
        let (got, want) = (p.measure.expect("a generation"), real(want[5]));
        assert!(got == want || !bits && (got - want).abs() <= 1e-9 * want, "{name}: {got}, not {want}");
    }
}

#[test]
fn defaults() {
    for w in lines("default") {
        let mut p = Run { f: w[1], g: "-", stop: usize::MAX, calls: 0, measure: None };
        let r = minimize(&mut p, &[-2.0, -1.0], &[2.0, 3.0], &Options::default(), &mut Rng(w[2].parse().expect("seed"), 0)).expect("run");
        assert_eq!([r.nit.to_string(), r.nfev.to_string(), format!("{:?}", r.status)], w[3..6]);
        assert_eq!(p.measure, Some(real(w[6])));
        equal(&r.energies, &reals(w[7]), true, w[1]);
        equal(&r.population, &reals(w[8]), true, w[1]);
    }
    let d = Options::default();
    // these two don't show in a run that converges
    assert_eq!((d.maxiter, d.maxfun, d.atol.to_bits()), (1000, None, 0));
}

/// Gives the energies of the first population, and none that is accepted after.
struct Given<'a> {
    energies: &'a [f64],
    first: bool,
    stop: bool,
    measure: f64,
}
impl Problem for Given<'_> {
    fn value(&mut self, _: &[f64]) -> Option<f64> {
        None
    }
    fn values(&mut self, _: &[f64], out: &mut [f64]) -> Option<()> {
        if std::mem::take(&mut self.first) {
            out.copy_from_slice(self.energies);
        } else {
            out.fill(f64::INFINITY);
        }
        Some(())
    }
    fn generation(&mut self, now: &Progress) -> bool {
        assert_eq!(now.energies, self.energies);
        self.measure = now.convergence;
        self.stop
    }
}

/// The measure and the end after one generation for these energies, the least of them first.
fn end(energies: &[f64], tol: f64, atol: f64, stop: bool) -> (f64, Status) {
    let mut p = Given { energies, first: true, stop, measure: f64::NAN };
    let unit = vec![0.5; energies.len()];
    let o = Options { init: Init::Unit(&unit), updating: Updating::Deferred, maxiter: 1, tol, atol, ..Options::default() };
    let r = minimize(&mut p, &[0.0], &[1.0], &o, &mut Rng(1, 0)).expect("run");
    (p.measure, r.status)
}

#[test]
fn the_end_test() {
    let all = lines("list");
    assert_eq!(all.len(), 19);
    for w in all {
        let (measure, status) = end(&reals(w[2]), real(w[3]), real(w[4]), false);
        assert_eq!(format!("{status:?}"), w[5], "{w:?}");
        assert!((measure - real(w[6])).abs() <= 1e-14 * real(w[6]), "{w:?}: {measure}");
    }
    // energies one unit apart are not equal
    let mut e = [1.0; 6];
    e[5] = 1f64.next_up();
    assert_eq!(end(&e, 0.0, 0.0, false).1, Status::MaxIterations);
    assert_eq!(end(&[1.0; 6], 0.0, 0.0, false).1, Status::Converged);
    // the caller is asked before the test
    assert_eq!(end(&[1.0; 6], 0.0, 0.0, true).1, Status::Stopped);
}

#[test]
fn sums_in_the_order_of_numpy() {
    // 300 numbers: a block of 64, halves that are no multiples of 8, and a plain sum each give another last digit
    for w in lines("order") {
        let mut r = Rng(w[1].parse().expect("seed"), 0);
        let mut e: Vec<f64> = (0..300).map(|_| r.uniform() - 0.5).collect();
        let k = (0..300).min_by(|&i, &j| e[i].total_cmp(&e[j])).expect("least");
        e.swap(0, k);
        assert_eq!(end(&e, 0.01, 0.0, false).0, real(w[2]));
    }
}

/// Cancels at a poll.
struct Poll(usize);
impl Problem for Poll {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        Some(x[0])
    }
    fn cancelled(&mut self) -> bool {
        self.0 -= 1;
        self.0 == 0
    }
}

#[test]
fn a_long_shuffle() {
    let size = (1 << 21) + 1;
    let run = |poll: usize| {
        let mut r = Rng(5, 0);
        let o = Options { popsize: size, maxiter: 0, ..Options::default() };
        (minimize(&mut Poll(poll), &[0.0], &[1.0], &o, &mut r), r.1)
    };
    let all = run(usize::MAX).0.expect("run").population;
    let some = lines("shuffle");
    assert_eq!(some.len(), 8);
    for w in some {
        let (i, x): (usize, f64) = (w[1].parse().expect("index"), real(w[2]));
        assert!((all[i] - x).abs() <= 4e-16, "{i}: {}, not {x}", all[i]);
    }
    // polls: one for each member drawn, 2 in the filling, one before the shuffle. Its first is before any exchange, its second after 2^20;
    // the next are in the moving of the column
    for (poll, exchanges) in [(size + 3, 0), (size + 4, 0), (size + 5, 1 << 20), (size + 6, 1 << 21), (size + 9, 1 << 21)] {
        let (r, drawn) = run(poll);
        assert_eq!((r.map(|r| r.nit), drawn), (Err(Error::Cancelled), (size + exchanges) as u64), "{poll}");
    }
}

#[test]
fn messages() {
    use Error::*;
    let all = [Shape, Bounds, NoInteger, Option, Start, TooFew, TooLarge, Source, Memory, Cancelled];
    let texts = all.map(|e| e.to_string());
    assert_eq!(texts[0], "the bounds, the start and the integrality must have the same number of variables, at least one");
    assert_eq!(texts[1], "the bounds must be finite, with lower <= upper");
    assert_eq!(texts[2], "an integer variable has no integer between its bounds");
    assert_eq!(texts[3], "the mutation must be in [0, 2), the recombination in [0, 1], and the tolerances finite");
    assert_eq!(texts[4], "the start must be finite and within the bounds");
    assert_eq!(texts[5], "the population needs at least 5 members, 6 for rand2");
    assert_eq!(texts[6..], ["the population is too large", "a random number is out of range", "out of memory", "cancelled"]);
}
