//! Refusals, limits, extreme numbers and known minima.
use diffevol::*;
use std::cell::Cell;

struct Rng(u64);
impl Source for Rng {
    fn uniform(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(53)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
}
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
}

struct F<T: Fn(&[f64]) -> f64>(T);
impl<T: Fn(&[f64]) -> f64> Problem for F<T> {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        Some(self.0(x))
    }
}

fn sphere(x: &[f64]) -> f64 {
    x.iter().map(|v| v * v).sum()
}

fn go(lo: &[f64], hi: &[f64], o: &Options) -> Result<Minimum, Error> {
    minimize(&mut F(sphere), lo, hi, o, &mut Rng(1))
}

const D: Options = Options {
    mutation: Mutation::Best1,
    crossover: Crossover::Binomial,
    popsize: 15,
    factor: Factor::Dither(0.5, 1.0),
    recombination: 0.7,
    tol: 0.01,
    atol: 0.0,
    maxiter: 1000,
    maxfun: None,
    init: Init::LatinHypercube,
    x0: None,
    updating: Updating::Immediate,
    integrality: &[],
};

#[test]
fn what_is_refused() {
    let nan = f64::NAN;
    let e = |lo: &[f64], hi: &[f64], o: Options| go(lo, hi, &o).map(|r| r.nit).unwrap_err();
    assert_eq!(e(&[], &[], D), Error::Shape);
    assert_eq!(e(&[0.0], &[1.0, 2.0], D), Error::Shape);
    assert_eq!(e(&[0.0], &[1.0], Options { x0: Some(&[0.0, 1.0]), ..D }), Error::Shape);
    assert_eq!(e(&[0.0], &[1.0], Options { integrality: &[true, false], ..D }), Error::Shape);
    assert_eq!(e(&[0.0; 2], &[1.0; 2], Options { init: Init::Points(&[0.0; 11]), ..D }), Error::Shape);
    for (a, b) in [(1.0, 0.0), (nan, 1.0), (0.0, nan), (f64::NEG_INFINITY, 0.0), (0.0, f64::INFINITY), (-1e308, 1e308)] {
        assert_eq!(e(&[0.0, a], &[1.0, b], D), Error::Bounds, "{a} {b}");
    }
    assert_eq!(e(&[0.2], &[0.8], Options { integrality: &[true], ..D }), Error::NoInteger);
    for f in [Factor::Constant(2.0), Factor::Constant(-0.1), Factor::Constant(nan), Factor::Dither(0.5, 2.0), Factor::Dither(nan, 0.5)] {
        assert_eq!(e(&[0.0], &[1.0], Options { factor: f, ..D }), Error::Option);
    }
    for r in [-0.1, 1.1, nan] {
        assert_eq!(e(&[0.0], &[1.0], Options { recombination: r, ..D }), Error::Option);
    }
    for t in [nan, f64::INFINITY] {
        assert_eq!(e(&[0.0], &[1.0], Options { tol: t, ..D }), Error::Option);
        assert_eq!(e(&[0.0], &[1.0], Options { atol: t, ..D }), Error::Option);
    }
    for x in [-0.1, 1.1, nan] {
        assert_eq!(e(&[0.0], &[1.0], Options { x0: Some(&[x]), ..D }), Error::Start);
        assert_eq!(e(&[0.0], &[1.0], Options { init: Init::Unit(&[0.0, 0.1, 0.2, 0.3, x]), ..D }), Error::Start);
    }
    // points are clipped, but must be finite
    assert!(go(&[0.0], &[1.0], &Options { init: Init::Points(&[-7.0, 0.1, 0.2, 0.3, 1e308]), ..D }).is_ok());
    assert_eq!(e(&[0.0], &[1.0], Options { init: Init::Points(&[0.0, 0.1, 0.2, 0.3, f64::INFINITY]), ..D }), Error::Start);
    // a fixed variable takes only its value
    assert_eq!(e(&[3.0, 0.0], &[3.0, 1.0], Options { x0: Some(&[2.0, 0.5]), ..D }), Error::Start);
    assert_eq!(e(&[0.0], &[1.0], Options { init: Init::Points(&[0.5; 4]), ..D }), Error::TooFew);
    let five = Options { popsize: 1, mutation: Mutation::Rand2, ..D };
    assert_eq!(e(&[0.0], &[1.0], five), Error::TooFew);
    assert!(go(&[0.0], &[1.0], &Options { popsize: 6, ..five }).is_ok());
    assert!(go(&[0.0], &[1.0], &Options { popsize: 0, ..D }).is_ok_and(|r| r.energies.len() == 5));
    for popsize in [usize::MAX, usize::MAX / 2, MAX_CELLS] {
        assert_eq!(e(&[0.0; 2], &[1.0; 2], Options { popsize, ..D }), Error::TooLarge);
    }
}

/// Reports a number of constraints and must never be asked for them.
struct Many(usize);
impl Problem for Many {
    fn constraints(&self) -> usize {
        self.0
    }
    fn violations(&mut self, _: &[f64], _: &mut [f64]) -> Option<()> {
        panic!("too many constraints were accepted")
    }
    fn value(&mut self, _: &[f64]) -> Option<f64> {
        panic!("too many constraints were accepted")
    }
}

#[test]
fn too_many_constraints() {
    // 8 members: the products 8 m wrap to 0 and 8 for 2^61 and 2^61 + 1
    let o = Options { init: Init::Unit(&[0.5; 8]), ..D };
    for m in [MAX_CELLS / 8 + 1, 1 << 61, (1 << 61) + 1, 1 << 62, usize::MAX / 8 + 1, usize::MAX] {
        let r = minimize(&mut Many(m), &[0.0], &[1.0], &o, &mut Rng(1));
        assert_eq!(r.map(|r| r.nit), Err(Error::TooLarge), "{m}");
    }
}

#[test]
fn negative_tolerances() {
    // the rule is std <= atol + tol |mean|: with tol = -1 it holds only if all energies are 0
    let nit = |f: fn(f64) -> f64, tol: f64, atol: f64| {
        let r = minimize(&mut F(|x: &[f64]| f(x[0])), &[-1.0], &[1.0], &Options { tol, atol, maxiter: 20, ..D }, &mut Rng(4)).expect("run");
        (r.nit, r.status)
    };
    let (stops, goes_on) = ((1, Status::Converged), (20, Status::MaxIterations));
    assert_eq!(nit(|_| 0.0, -1.0, 0.0), stops);
    assert_eq!(nit(|_| 0.0, 0.0, -0.0), stops);
    assert_eq!(nit(|_| 0.0, -1.0, -1e-300), goes_on);
    assert_eq!(nit(|_| 1.0, -1.0, 0.0), goes_on);
    // a tolerance that vanishes in the scaling is still negative
    assert_eq!(nit(|_| 1e200, 0.0, -1e-200), goes_on);
    assert_eq!(nit(|_| 1e200, 0.0, 0.0), stops);
    assert_eq!(nit(|x| 1e-310 * (1.0 + x * x), 0.0, 1.0), stops);
}

/// Answers no value in `values`, and looks at what the callbacks are given.
struct Silent(Cell<usize>);
impl Problem for Silent {
    fn value(&mut self, _: &[f64]) -> Option<f64> {
        Some(-1.0)
    }
    fn values(&mut self, _: &[f64], _: &mut [f64]) -> Option<()> {
        Some(())
    }
    fn constraints(&self) -> usize {
        2
    }
    fn violations(&mut self, _: &[f64], out: &mut [f64]) -> Option<()> {
        assert_eq!(out, [0.0, 0.0], "not cleared");
        self.0.set(self.0.get() + 1);
        // met, but not as a 0, or violated; and nothing said about the second
        out[0] = if self.0.get() % 2 == 1 { -7.0 } else { 3.0 };
        Some(())
    }
}

#[test]
fn what_callbacks_leave_out() {
    for updating in [Updating::Immediate, Updating::Deferred] {
        let mut p = Silent(Cell::new(0));
        let r = minimize(&mut p, &[0.0], &[1.0], &Options { updating, maxiter: 2, ..D }, &mut Rng(1)).expect("run");
        assert!(r.feasible && p.0.get() == 45);
        assert_eq!(r.nfev, 23);
        if updating == Updating::Deferred {
            assert!(r.energies.iter().all(|&e| e == f64::INFINITY));
        }
    }
}

#[test]
fn polls_in_long_passes() {
    // 5 members of 2^18 numbers: after the generation one poll in the pass that makes the points
    let n = 1 << 18;
    let mut p = Stop { left: 0, way: 3, m: 0, polls: 0 };
    let o = Options { init: Init::Random, popsize: 1, maxiter: 1, integrality: &vec![false; n], ..D };
    let hi: Vec<f64> = (0..n).map(|i| if i < 4 { 1.0 } else { 0.0 }).collect();
    minimize(&mut p, &vec![0.0; n], &hi, &o, &mut Rng(5)).expect("run");
    assert_eq!(p.polls, 5 + 5 + 5 + 1);
    // a shuffle of 2^21 + 1 numbers: 2 polls inside, one before the column, one for each member drawn and evaluated, 2 in the pass that fills
    // the column, 2 each in reading it and in writing it back, and 2 in the one that makes the points
    let size = (1 << 21) + 1;
    let mut p = Stop { left: 0, way: 3, m: 0, polls: 0 };
    minimize(&mut p, &[0.0], &[1.0], &Options { popsize: size, maxiter: 0, ..D }, &mut Rng(5)).expect("run");
    assert_eq!(p.polls, 2 + 1 + 2 * size + 2 + 4 + 2);
}

struct Bad(usize, f64, Rng);
impl Source for Bad {
    fn uniform(&mut self) -> f64 {
        if self.0 == 0 { self.1 } else { self.2.uniform() }
    }
    fn below(&mut self, n: usize) -> usize {
        if self.0 == 1 { n } else { self.2.below(n) }
    }
    fn below_in_shuffle(&mut self, n: usize) -> usize {
        if self.0 == 2 { n } else { self.2.below(n) }
    }
}

#[test]
fn a_bad_source() {
    for (kind, u) in [(0, 1.0), (0, -0.1), (0, f64::NAN), (1, 0.0), (2, 0.0)] {
        for init in [Init::Random, Init::LatinHypercube] {
            let r = minimize(&mut F(sphere), &[0.0; 2], &[1.0; 2], &Options { init, ..D }, &mut Bad(kind, u, Rng(3)));
            assert_eq!(r.map(|r| r.nit), Err(Error::Source));
        }
    }
}

/// Stops the run in one of its callbacks after some calls.
struct Stop {
    left: usize,
    way: usize,
    m: usize,
    polls: usize,
}
impl Stop {
    fn call(&mut self, way: usize) -> bool {
        if self.way == way {
            self.left = self.left.saturating_sub(1);
        }
        self.way == way && self.left == 0
    }
}
impl Problem for Stop {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        if self.call(0) { None } else { Some(sphere(x)) }
    }
    fn constraints(&self) -> usize {
        self.m
    }
    fn violations(&mut self, _: &[f64], _: &mut [f64]) -> Option<()> {
        if self.call(1) { None } else { Some(()) }
    }
    fn cancelled(&mut self) -> bool {
        self.polls += 1;
        self.call(2)
    }
}

#[test]
fn cancelled_everywhere() {
    for updating in [Updating::Immediate, Updating::Deferred] {
        for way in 0..3 {
            let o = Options { updating, tol: -1.0, maxiter: 3, ..D };
            for left in 1..=60 {
                let mut p = Stop { left, way, m: 1, polls: 0 };
                assert_eq!(minimize(&mut p, &[-1.0; 2], &[1.0; 2], &o, &mut Rng(5)).map(|r| r.nit), Err(Error::Cancelled), "{way} {left}");
            }
        }
        // a poll for every member drawn, column, first evaluation, and member and trial of a generation
        let mut p = Stop { left: 0, way: 3, m: 0, polls: 0 };
        minimize(&mut p, &[-1.0; 2], &[1.0; 2], &Options { updating, tol: -1.0, maxiter: 3, ..D }, &mut Rng(5)).expect("run");
        assert_eq!(p.polls, 30 + 2 + 30 + 3 * 30 * if updating == Updating::Immediate { 1 } else { 3 });
    }
}

#[test]
fn limits_are_kept() {
    for updating in [Updating::Immediate, Updating::Deferred] {
        for limit in 0..100 {
            let count = std::cell::Cell::new(0);
            let mut p = F(|x: &[f64]| {
                count.set(count.get() + 1);
                sphere(x)
            });
            let o = Options { updating, maxfun: Some(limit), tol: -1.0, ..D };
            let r = minimize(&mut p, &[-1.0; 2], &[1.0; 2], &o, &mut Rng(limit)).expect("run");
            assert_eq!((r.nfev, count.get(), r.status), (limit, limit, Status::MaxEvaluations));
            assert_eq!(r.energies.iter().filter(|e| e.is_infinite()).count(), 30usize.saturating_sub(limit as usize));
        }
    }
}

#[test]
fn extreme_numbers() {
    // bounds near the largest and the smallest numbers, and one unit apart
    let tiny = f64::from_bits(5);
    for (a, b) in [(1.5e308, 1.7e308), (-1.7e308, -1.5e308), (0.0, tiny), (-tiny, tiny), (1.0, 1.0f64.next_up()), (4e-309, 5e-309)] {
        for i in 0..20 {
            let x0 = [a];
            let o = Options { x0: Some(&x0), popsize: 15, ..D };
            let r = minimize(&mut F(|x: &[f64]| x[0]), &[a], &[b], &o, &mut Rng(i)).expect("run");
            assert!(r.population.iter().all(|&x| a <= x && x <= b));
            assert!(r.fun >= a && r.fun <= a + (b - a) * 0.1, "{a:e} {b:e} {:e}", r.fun);
        }
    }
    // a start within the narrowest box is kept
    let half = [4.5e-309];
    let o = Options { x0: Some(&half), maxiter: 0, ..D };
    let r = minimize(&mut F(|x: &[f64]| if x[0] == 4.5e-309 { -1.0 } else { 0.0 }), &[4e-309], &[5e-309], &o, &mut Rng(1)).expect("run");
    assert_eq!((r.x[0], r.fun), (4.5e-309, -1.0));
    // energies whose squares overflow or vanish: the end test is the same as for ordinary ones
    let ends = |scale: f64| {
        let r = minimize(&mut F(|x: &[f64]| scale * (1.0 + sphere(x))), &[-1.0; 2], &[1.0; 2], &D, &mut Rng(8)).expect("run");
        (r.nit, r.status, r.x)
    };
    let one = ends(1.0);
    assert_eq!(one.1, Status::Converged);
    for k in -1022..=1021 {
        assert_eq!(ends(2f64.powi(k)), one, "2^{k}");
    }
    // equal energies end a run without tolerance: 45 times 0.1 has a rounded mean
    let r = minimize(&mut F(|_: &[f64]| 0.1), &[0.0; 3], &[1.0; 3], &Options { tol: 0.0, ..D }, &mut Rng(8)).expect("run");
    assert_eq!((r.nit, r.status), (1, Status::Converged));
}

#[test]
fn population_sizes() {
    let size = |lo: &[f64], hi: &[f64], integrality: &[bool]| {
        go(lo, hi, &Options { popsize: 7, maxiter: 0, integrality, ..D }).expect("run").energies.len()
    };
    assert_eq!(size(&[0.0; 3], &[1.0; 3], &[]), 21);
    assert_eq!(size(&[0.0; 3], &[1.0, 0.0, 1.0], &[]), 14);
    assert_eq!(size(&[0.0; 2], &[0.0; 2], &[]), 7);
    // a fixed integer variable counts, as in SciPy
    assert_eq!(size(&[0.0; 3], &[1.0, 0.0, 1.0], &[false, true, false]), 21);
}

#[test]
fn integers_stay_between_the_bounds() {
    for (a, b, first, last) in [(0.3, 2.6, 1.0, 2.0), (-0.5, 0.5, 0.0, 0.0), (1.0, 1.4, 1.0, 1.0), (-2.5, 3.0, -2.0, 3.0)] {
        for sign in [1.0, -1.0] {
            let o = Options { integrality: &[true, false], ..D };
            let r = minimize(&mut F(|x: &[f64]| sign * x[0] + x[1] * x[1]), &[a, -1.0], &[b, 1.0], &o, &mut Rng(2)).expect("run");
            assert_eq!(r.x[0], if sign > 0.0 { first } else { last });
            assert!(r.population.chunks(2).all(|x| first <= x[0] && x[0] <= last && x[0].fract() == 0.0));
        }
    }
}

/// One shuffle whose order is known, no crossover, F = 1/2: hand values of every mutant.
struct Fixed;
impl Source for Fixed {
    fn uniform(&mut self) -> f64 {
        0.0
    }
    fn below(&mut self, _: usize) -> usize {
        0
    }
    fn below_in_shuffle(&mut self, n: usize) -> usize {
        // leaves the order as it is
        n - 1
    }
}

#[test]
fn hand_values_of_the_mutants() {
    // f is least at member 0; the order is 0 1 2 3 4 5 6, so for the target 0 the others are 1 2 3 4 5
    let members = [0.5, 0.25, 0.375, 0.75, 0.625, 0.4375, 0.5625];
    for (mutation, want) in [
        (Mutation::Best1, 0.5 + 0.5 * (0.25 - 0.375)),
        (Mutation::Best2, 0.5 + 0.5 * (0.25 + 0.375 - 0.75 - 0.625)),
        (Mutation::Rand1, 0.25 + 0.5 * (0.375 - 0.75)),
        (Mutation::Rand2, 0.25 + 0.5 * (0.375 + 0.75 - 0.625 - 0.4375)),
        (Mutation::CurrentToBest1, 0.5 + 0.5 * (0.5 - 0.5 + 0.25 - 0.375)),
        (Mutation::RandToBest1, 0.375 + 0.5 * (0.375 - 0.75)),
    ] {
        for crossover in [Crossover::Binomial, Crossover::Exponential] {
            let seen = std::cell::RefCell::new(vec![]);
            let mut p = F(|x: &[f64]| {
                seen.borrow_mut().push(x[0]);
                (x[0] - 0.5).abs()
            });
            let o = Options { mutation, crossover, factor: Factor::Constant(0.5), recombination: 0.0, init: Init::Unit(&members), maxfun: Some(8), ..D };
            minimize(&mut p, &[0.0], &[1.0], &o, &mut Fixed).expect("run");
            assert_eq!(seen.borrow()[7], want, "{mutation:?}");
        }
    }
}

#[test]
fn a_number_equal_to_the_recombination() {
    // "below" the recombination is strict: with all uniforms 0 and recombination 0 only coordinate 0 is the mutant's, 1/2 + 1/2 (1/4 - 3/8)
    let members = [0.5, 0.5, 0.25, 0.25, 0.375, 0.375, 0.75, 0.75, 0.625, 0.625, 0.4375, 0.4375];
    for crossover in [Crossover::Binomial, Crossover::Exponential] {
        let last = std::cell::RefCell::new(vec![]);
        let mut p = F(|x: &[f64]| {
            last.replace(x.to_vec());
            (x[0] - 0.5).abs()
        });
        let o = Options { crossover, factor: Factor::Constant(0.5), recombination: 0.0, init: Init::Unit(&members), maxfun: Some(7), ..D };
        minimize(&mut p, &[0.0; 2], &[1.0; 2], &o, &mut Fixed).expect("run");
        assert_eq!(*last.borrow(), [0.4375, 0.5]);
    }
}

#[test]
fn given_points_are_clipped() {
    let o = Options { init: Init::Points(&[-2.0, -3.0, 0.5, 2.0, 7.0]), maxiter: 0, ..D };
    let r = minimize(&mut F(|x: &[f64]| x[0]), &[-2.0], &[2.0], &o, &mut Rng(1)).expect("run");
    assert_eq!(r.population, [-2.0, -2.0, 0.5, 2.0, 2.0]);
    let r = minimize(&mut F(|x: &[f64]| -x[0]), &[-2.0], &[2.0], &Options { x0: Some(&[2.0]), ..o }, &mut Rng(1)).expect("run");
    assert_eq!((r.x[0], r.fun, r.nit, r.nfev, r.status), (2.0, -2.0, 0, 5, Status::MaxIterations));
}

#[test]
fn known_minima() {
    let tau = std::f64::consts::TAU;
    let rosen = |x: &[f64]| (1..x.len()).map(|i| 100.0 * (x[i] - x[i - 1] * x[i - 1]).powi(2) + (1.0 - x[i - 1]).powi(2)).sum::<f64>();
    let rastrigin = |x: &[f64]| x.iter().map(|v| v * v - 10.0 * (tau * v).cos() + 10.0).sum::<f64>();
    for seed in 0..10 {
        for updating in [Updating::Immediate, Updating::Deferred] {
            let o = Options { updating, tol: 1e-8, ..D };
            let r = minimize(&mut F(rosen), &[-2.0; 3], &[2.0; 3], &o, &mut Rng(seed)).expect("run");
            assert!(r.fun < 1e-8, "{r:?}");
            let r = minimize(&mut F(rastrigin), &[-5.12; 2], &[5.12; 2], &o, &mut Rng(seed)).expect("run");
            assert!(r.fun < 1.0, "{r:?}");
        }
    }
}

#[test]
fn any_numbers() {
    let mut r = Rng(77);
    let odd = [0.0, -0.0, 1.0, -1.0, 0.5, 2.0, 1.9999, 1e-320, -1e-320, 1e308, -1e308, f64::MAX, f64::MIN, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 3.0, 7.5];
    let (mut done, mut refused) = (0, 0);
    for _ in 0..60_000 {
        let good = r.below(4) > 0;
        let number = |r: &mut Rng| if good || r.below(2) == 0 { r.uniform() } else { odd[r.below(odd.len())] };
        let many = |r: &mut Rng, n: usize| (0..n).map(|_| number(r)).collect::<Vec<f64>>();
        let n = r.below(4);
        let near = |r: &mut Rng, n: usize| if good || r.below(9) > 0 { n } else { r.below(6) };
        let k = near(&mut r, n);
        let lo = many(&mut r, n);
        let hi: Vec<f64> = many(&mut r, k).iter().enumerate().map(|(i, x)| if good { lo[i] + 3.0 * x } else { *x }).collect();
        let members = 4 + r.below(6);
        let points = many(&mut r, members * n);
        let k = near(&mut r, n);
        let x0 = many(&mut r, k);
        let integers: Vec<bool> = (0..near(&mut r, n)).map(|_| r.below(3) == 0).collect();
        let o = Options {
            mutation: [Mutation::Best1, Mutation::Rand2, Mutation::RandToBest1][r.below(3)],
            crossover: [Crossover::Binomial, Crossover::Exponential][r.below(2)],
            popsize: if r.below(50) == 0 { usize::MAX >> r.below(18) } else { r.below(5) },
            factor: if r.below(2) == 0 { Factor::Constant(number(&mut r)) } else { Factor::Dither(number(&mut r), number(&mut r)) },
            recombination: number(&mut r),
            tol: number(&mut r),
            atol: number(&mut r),
            maxiter: r.below(4),
            maxfun: if r.below(2) == 0 { Some(r.below(30) as u64) } else { None },
            init: match r.below(4) {
                0 => Init::Points(&points),
                1 => Init::Unit(&points),
                2 => Init::Random,
                _ => Init::LatinHypercube,
            },
            x0: if r.below(4) == 0 { Some(&x0) } else { None },
            updating: [Updating::Immediate, Updating::Deferred][r.below(2)],
            integrality: if r.below(3) == 0 { &integers } else { &[] },
        };
        let y = [odd[r.below(odd.len())], 1.0][r.below(2)];
        match minimize(&mut F(|x: &[f64]| x[0] * y), &lo, &hi, &o, &mut r) {
            Err(_) => refused += 1,
            Ok(m) => {
                done += 1;
                assert!(m.population.chunks(n).all(|x| (0..n).all(|i| lo[i] <= x[i] && x[i] <= hi[i])));
                assert!(!m.fun.is_nan() && m.nfev <= o.maxfun.unwrap_or(u64::MAX));
            }
        }
    }
    assert!(done > 10_000 && refused > 10_000, "{done} {refused}");
}

/// A source and a problem that share the number of draws in shuffles: the problem asks to stop at a chosen one.
struct Shuffles<'a>(Rng, &'a Cell<usize>);
impl Source for Shuffles<'_> {
    fn uniform(&mut self) -> f64 {
        self.0.uniform()
    }
    fn below(&mut self, n: usize) -> usize {
        self.0.below(n)
    }
    fn below_in_shuffle(&mut self, n: usize) -> usize {
        self.1.set(self.1.get() + 1);
        self.0.below(n)
    }
}
struct Until<'a>(&'a Cell<usize>, usize);
impl Problem for Until<'_> {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        Some(sphere(x))
    }
    fn cancelled(&mut self) -> bool {
        self.0.get() >= self.1
    }
}

#[test]
fn cancelled_inside_a_shuffle() {
    // one column of 2^21 + 1 numbers, asked to stop at the 10th: seen before the shuffle is at its middle
    let drawn = Cell::new(0);
    let o = Options { popsize: (1 << 21) + 1, maxiter: 0, ..D };
    let r = minimize(&mut Until(&drawn, 10), &[0.0], &[1.0], &o, &mut Shuffles(Rng(5), &drawn));
    assert_eq!(r.map(|r| r.nit), Err(Error::Cancelled));
    assert!((10..=(1 << 20) + 1).contains(&drawn.get()), "{}", drawn.get());
}

struct Flat(usize, bool);
impl Problem for Flat {
    fn value(&mut self, _: &[f64]) -> Option<f64> {
        Some(1.0)
    }
    fn generation(&mut self, _: &Progress) -> bool {
        self.0 += 1;
        self.1
    }
}

#[test]
fn the_callback_comes_before_the_end_test() {
    for (stop, status) in [(false, Status::Converged), (true, Status::Stopped)] {
        let mut p = Flat(0, stop);
        let r = minimize(&mut p, &[0.0], &[1.0], &D, &mut Rng(1)).expect("run");
        assert!(r.status == status && r.nit == 1 && p.0 == 1);
    }
}
