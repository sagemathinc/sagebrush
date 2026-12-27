//! The unit of length does not matter: a box, start and step size times 2^k, with f(x/2^k), give the
//! same run bit for bit, up to the widest boxes SPEC.md section 1 accepts.  (The unscaled runs of every
//! method are compared with a second program in tests/replay.rs.)
use nu_opt_evolutionary::*;

const LO: [f64; 3] = [-1.0, -0.75, -1.0];
const HI: [f64; 3] = [0.75, 1.0, 0.96875];
const X0: [f64; 3] = [0.5, -0.25, 0.125];

fn never() -> bool {
    false
}

fn by(v: &[f64], s: f64) -> Vec<f64> {
    v.iter().map(|x| x * s).collect()
}

/// The best points are near corners, so bounds, clipping and penalties are in use all the time.
fn far(x: &[f64]) -> f64 {
    (x[0] - 0.9).powi(2) + 3.0 * (x[1] - 0.3).powi(2) + (x[2] + 1.7).powi(2) + (7.0 * x[0]).sin() * (5.0 * x[1]).cos()
}

/// Runs a method in the unit 1 and in the unit 2^k; `lengths`: the table column `spread` is a length.
fn same(name: &str, k: i32, lengths: bool, run: &dyn Fn(f64, &mut Batch) -> Solution) {
    let one = |s: f64| run(s, &mut |p: &[f64], v: &mut [f64]| p.chunks(3).zip(v).for_each(|(x, o)| *o = far(&by(x, 1.0 / s))));
    let unit = 2f64.powi(k);
    let (a, mut b) = (one(1.0), one(unit));
    assert!(a.generations >= 20, "{name}");
    b.x = by(&b.x, 1.0 / unit);
    b.mean = by(&b.mean, 1.0 / unit);
    b.runs.iter_mut().for_each(|r| r.sigma0 /= unit);
    if lengths {
        b.table.iter_mut().for_each(|r| r.spread /= unit);
    }
    for (p, q) in a.table.iter().zip(&b.table) {
        assert_eq!(p, q, "{name}, unit 2^{k}");
    }
    assert_eq!(a, b, "{name}, unit 2^{k}");
}

fn limits() -> Limits {
    Limits { max_generations: Some(40), polish: Some(Polish { max_evals: 200, ..Polish::default() }), ..Limits::default() }
}

/// 2^1000: squares of lengths overflow; 2^-900: they underflow.
#[test]
fn cma_has_no_unit() {
    for k in [1000, -900] {
        for bounds in [BoundMode::Penalty, BoundMode::Reflect] {
            for diagonal in [false, true] {
                for restarts in [Restarts::None, Restarts::Bipop { max_restarts: 3 }] {
                    let o = CmaOptions { bounds, diagonal: Some(diagonal), restarts, tol_fun: 1e-3, limits: limits(), ..CmaOptions::default() };
                    same(&format!("CMA-ES {bounds:?} {diagonal} {restarts:?}"), k, true, &|s, f| {
                        minimize_cma(&by(&X0, s), 0.5 * s, &by(&LO, s), &by(&HI, s), &o, DrawSource::Seed(3), f, &mut never).unwrap()
                    });
                }
            }
        }
    }
}

/// The longest side is 1.97 2^1022; SPEC.md section 1 ends just below 2^1023.
#[test]
fn swarm_has_no_unit() {
    for (inertia, c1, c2) in [(0.7298, 1.49618, 1.49618), (-1000.0, 1000.0, -1000.0)] {
        for topology in [Topology::Adaptive, Topology::Ring, Topology::Global] {
            let o = PsoOptions { inertia, c1, c2, topology, stall: 100, limits: limits(), ..PsoOptions::default() };
            for (k, seed) in [(WIDE, 1), (WIDE, 2), (WIDE, 3), (-900, 4)] {
                same(&format!("swarm {topology:?} {inertia}"), k, false, &|s, f| {
                    minimize_pso(None, &by(&LO, s), &by(&HI, s), &o, DrawSource::Seed(seed), f, &mut never).unwrap()
                });
            }
        }
    }
}

const WIDE: i32 = 1022;

#[test]
fn genetic_has_no_unit() {
    for (crossover, mutation) in [
        (Crossover::Blend(10.0), Mutation::Power(3.0)),
        (Crossover::Blend(0.5), Mutation::Polynomial(5.0)),
        (Crossover::Sbx(2.0), Mutation::Polynomial(0.0)),
        (Crossover::Scattered, Mutation::Power(0.5)),
    ] {
        let o = GaOptions { crossover, mutation, population: Some(20), stall: 100, limits: limits(), ..GaOptions::default() };
        for k in [WIDE, -900] {
            same(&format!("genetic {crossover:?}"), k, false, &|s, f| {
                minimize_ga(None, &by(&LO, s), &by(&HI, s), &o, DrawSource::Seed(1), f, None, &mut never).unwrap()
            });
        }
    }
}

#[test]
fn annealing_has_no_unit() {
    for schedule in [Schedule::Fast, Schedule::Boltzmann] {
        for step_temperature in [1.0, 50.0] {
            let o = SaOptions { schedule, step_temperature, reanneal: 7, stall: Some(100), limits: limits(), ..SaOptions::default() };
            for k in [WIDE, -900] {
                same(&format!("annealing {schedule:?}"), k, false, &|s, f| {
                    minimize_sa(&by(&X0, s), &by(&LO, s), &by(&HI, s), &o, DrawSource::Seed(1), f, &mut never).unwrap()
                });
            }
        }
    }
}
