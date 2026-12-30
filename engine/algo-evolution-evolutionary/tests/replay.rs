//! Whole runs and the parts against tests/fixed/mod.rs, the values of the independent
//! implementation check/evo.py (40-digit arithmetic, rounded to doubles).
use nu_opt_evolutionary::*;

#[allow(dead_code)]
mod fixed;
use fixed::*;

const INF: f64 = f64::INFINITY;

#[track_caller]
fn close(got: f64, want: f64, tol: f64) {
    let ok = got == want || (got - want).abs() <= tol * want.abs().max(1e-3);
    assert!(ok, "{got:e} is not {want:e}");
}

#[track_caller]
fn all_close(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        let ok = g == w || (g - w).abs() <= tol * w.abs().max(1e-3);
        assert!(ok, "entry {i}: {g:e} is not {w:e}");
    }
}

fn quad(x: &[f64]) -> f64 {
    x.iter().enumerate().map(|(i, v)| (i as f64 + 1.0) * (v - 0.3 * i as f64).powi(2)).sum::<f64>() + x[0] * x[1]
}
fn far(x: &[f64]) -> f64 {
    x.iter().enumerate().map(|(i, v)| (v - 7.0).powi(2) * (i as f64 + 1.0)).sum()
}
fn slope(x: &[f64]) -> f64 {
    x.iter().enumerate().map(|(i, v)| (i as f64 + 1.0) * v).sum()
}
fn holes(x: &[f64]) -> f64 {
    if x[0] > 0.5 {
        f64::NAN
    } else if x[1] > 2.0 {
        -INF
    } else {
        quad(x)
    }
}
fn bumps(x: &[f64]) -> f64 {
    x.iter().map(|v| v * v / 8.0 - 2.0 / (1.0 + (2.0 * v - 3.0).powi(2) * 2.0)).sum()
}

fn batch(n: usize, mut f: impl FnMut(&[f64]) -> f64) -> impl FnMut(&[f64], &mut [f64]) {
    move |p, v| p.chunks_exact(n).zip(v).for_each(|(x, o)| *o = f(x))
}

fn stop_names(s: &[Stop]) -> Vec<&'static str> {
    s.iter().map(|s| s.name()).collect()
}

fn flat(s: &Solution, table: bool, runs: bool) -> Vec<f64> {
    let mut v = vec![s.f, s.evals as f64, s.generations as f64];
    v.extend(&s.x);
    if table {
        for r in &s.table {
            if runs {
                v.push(r.run as f64);
            } else {
                assert_eq!(r.run, 0);
            }
            v.extend([r.generation as f64, r.evals as f64, r.best, r.gen_best, r.gen_median, r.spread, r.aux]);
        }
    }
    v
}

/// What only CMA-ES (`runs`, `mean`), the constraints or a polish fill.
#[track_caller]
fn plain(s: &Solution) {
    assert_eq!((s.runs.len(), s.mean.len(), s.table_truncated, &s.polish), (0, 0, false, &None));
}

fn gens(g: u64) -> Limits {
    Limits { max_generations: Some(g), ..Limits::default() }
}

#[test]
fn parameters() {
    for want in [PARAMS_0, PARAMS_1, PARAMS_2, PARAMS_3, PARAMS_4, PARAMS_5, PARAMS_6] {
        let p = CmaParams::new(want[0] as usize, want[1] as usize, want[2] == 1.0, want[3] == 1.0).unwrap();
        let mut got = want[..4].to_vec();
        got.extend([p.mu as f64, p.mu_eff, p.c_sigma, p.d_sigma, p.c_c, p.c_1, p.c_mu, p.chi_n, p.eig_gap as f64]);
        got.extend(&p.weights);
        assert_eq!(p.lambda, want[1] as usize);
        all_close(&got, want, 1e-13);
        close(p.weights[..p.mu].iter().sum(), 1.0, 1e-14);
    }
    assert_eq!([1, 2, 3, 10, 40, 200].map(default_lambda), [4, 6, 7, 10, 15, 19]);
}

#[test]
fn draws() {
    let mut d = Draws::new(DrawSource::Seed(12345)).unwrap();
    for w in UNIFORMS {
        assert_eq!(d.uniform(), Some(*w));
    }
    for w in NORMALS {
        close(d.normal().unwrap(), *w, 1e-14);
    }
    let lists = DrawSource::Supplied { uniforms: &[0.5, 0.999, 0.0], normals: &[-1.5] };
    let mut d = Draws::new(lists).unwrap();
    assert_eq!((d.index(7), d.index(7), d.index(0)), (Some(3), Some(6), Some(0)));
    assert_eq!((d.uniform(), d.normal(), d.normal()), (None, Some(-1.5), None));
}

#[test]
fn operators() {
    for w in SBX.chunks(6) {
        let (a, b) = sbx(w[0], w[1], -2.0, 3.0, w[2], w[3]);
        all_close(&[a, b], &w[4..], 1e-13);
    }
    for w in SBX_WIDE.chunks(7) {
        let (a, b) = sbx(w[0], w[1], -w[2], w[2], w[3], w[4]);
        assert!([a - w[5], b - w[6]].iter().all(|d| d.abs() <= 1e-14 * w[6].abs()), "{a:e} {b:e} are not {:e} {:e}", w[5], w[6]);
    }
    for w in SBX_BOUND.chunks(8) {
        let (a, b) = sbx(w[0], w[1], w[2], w[3], w[4], w[5]);
        all_close(&[a, b], &w[6..], 1e-14);
        assert!(a > w[0].min(w[1]) && b < w[0].max(w[1]), "the pair contracts");
    }
    for w in BLEND.chunks(6) {
        let v = blend(w[0], w[1], -w[2], w[2], w[3], w[4]);
        assert!((v - w[5]).abs() <= 1e-14 * w[2], "{v:e} is not {:e}", w[5]);
    }
    for w in POLYNOMIAL.chunks(4) {
        close(polynomial_mutation(w[0], -2.0, 3.0, w[1], w[2]), w[3], 1e-13);
    }
    for w in POWER.chunks(5) {
        close(power_mutation(w[0], -2.0, 3.0, w[1], w[2], w[3]), w[4], 1e-13);
    }
    // by hand: [1 - 1, 3 + 1] at 1/4, and clipped at the bound
    assert_eq!(blend(3.0, 1.0, -9.0, 9.0, 0.5, 0.25), 1.0);
    assert_eq!(blend(3.0, 1.0, 0.5, 9.0, 0.5, 0.0), 0.5);
    assert_eq!(blend(1.0, 3.0, -9.0, 9.0, 0.25, 0.75), 2.75);
    for w in REFLECT.chunks(4) {
        let open = |v: f64, to: f64| if v == 1e99 { to } else { v };
        let v = reflect(w[0], open(w[1], -INF), open(w[2], INF));
        assert!((v - w[3]).abs() <= 4e-15 * w[3].abs(), "{v:e} is not {:e}", w[3]);
    }
    for w in TEMPERATURE.chunks(4) {
        close(Schedule::Boltzmann.temperature(w[0], w[1]), w[2], 1e-14);
        close(Schedule::Fast.temperature(w[0], w[1]), w[3], 1e-14);
        close(Schedule::Boltzmann.index(w[0], w[2]), w[1], 1e-12);
        close(Schedule::Fast.index(w[0], w[3]), w[1], 1e-14);
    }
    for s in [Schedule::Boltzmann, Schedule::Fast] {
        // no temperature, no index: 1; a temperature of 0 is never reached
        assert_eq!([s.index(0.0, 0.0), s.index(f64::NAN, 1.0), s.index(1.0, 0.0), s.index(1.0, 9.0)], [1.0, 1.0, 1e300, 1.0]);
    }
    for w in CONSTRICTION.chunks(2) {
        close(constriction(w[0]).unwrap(), w[1], 1e-13);
    }
    assert_eq!([4.0, 0.0, f64::NAN, INF].map(constriction), [None; 4]);
    // the example of Cicirello, arXiv:2311.14595, section on OX
    let (a, b) = ([0, 1, 2, 3, 4, 5, 6, 7], [1, 2, 0, 5, 6, 7, 4, 3]);
    assert_eq!(order_crossover(&a, &b, 2, 4).unwrap(), [6, 7, 2, 3, 4, 1, 0, 5]);
    assert_eq!(order_crossover(&b, &a, 2, 4).unwrap(), [4, 7, 0, 5, 6, 1, 2, 3]);
    assert_eq!(order_crossover(&a, &b, 4, 2), None);
    assert_eq!(order_crossover(&a, &b, 4, 8), None);
    assert_eq!(order_crossover(&a, &[0; 8], 2, 4), None);
}

#[test]
fn eigen() {
    let a = [4.0, 9.0, 9.0, 9.0, 1.0, 2.0, 9.0, 9.0, -2.0, 0.0, 3.0, 9.0, 0.5, 1.0, -1.0, 1.0];
    let e = sym_eig(4, &a, &mut || false).unwrap();
    for (i, w) in EIG.chunks(5).enumerate() {
        assert!((e.values[i] - w[0]).abs() < 1e-14);
        let v = &e.vectors[4 * i..4 * i + 4];
        let s = v.iter().zip(&w[1..]).map(|(a, b)| a * b).sum::<f64>().signum();
        for (a, b) in v.iter().zip(&w[1..]) {
            assert!((s * a - b).abs() < 1e-14);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn cma(f: fn(&[f64]) -> f64, x0: &[f64], sigma: f64, lo: &[f64], hi: &[f64], seed: u64, o: &CmaOptions, want: &[f64], runs: &[f64], mean: &[f64], stops: &[&str]) {
    let n = x0.len();
    let s = minimize_cma(x0, sigma, lo, hi, o, DrawSource::Seed(seed), &mut batch(n, f), &mut || false).unwrap();
    all_close(&flat(&s, true, true), want, 1e-9);
    let got: Vec<f64> = s
        .runs
        .iter()
        .flat_map(|r| [r.lambda as f64, r.sigma0, r.small as u8 as f64, r.evals as f64, r.generations as f64, r.best])
        .collect();
    all_close(&got, runs, 1e-9);
    all_close(&s.mean, mean, 1e-9);
    assert_eq!(stop_names(&s.runs.last().unwrap().stops), stops);
    assert_eq!((s.violation, s.constraint_evals, s.table_truncated, s.polish), (0.0, 0, false, None));
}

#[test]
fn cma_runs() {
    let base = CmaOptions { limits: gens(12), ..CmaOptions::default() };
    let o = CmaOptions { scales: Some(vec![1.0, 0.5, 2.0]), ..base.clone() };
    cma(quad, &[1.0, 2.0, -1.0], 0.5, &[-INF; 3], &[INF; 3], 1, &o, CMA_A, CMA_A_RUNS, CMA_A_MEAN, CMA_A_STOPS);
    let o = CmaOptions { lambda: Some(9), active: false, bounds: BoundMode::Reflect, ..base.clone() };
    cma(far, &[1.0, 2.0, 4.0], 1.5, &[-5.0; 3], &[5.0; 3], 2, &o, CMA_B, CMA_B_RUNS, CMA_B_MEAN, CMA_B_STOPS);
    let o = CmaOptions { diagonal: Some(true), scales: Some(vec![1.0, 0.5, 2.0, 1.0]), ..base.clone() };
    cma(quad, &[1.0, 2.0, -1.0, 0.0], 0.5, &[-5.0; 4], &[5.0; 4], 3, &o, CMA_C, CMA_C_RUNS, CMA_C_MEAN, CMA_C_STOPS);
    let o = CmaOptions { limits: gens(16), ..base.clone() };
    cma(far, &[1.0, 2.0, 4.0], 1.5, &[-5.0; 3], &[5.0, 5.0, INF], 4, &o, CMA_D, CMA_D_RUNS, CMA_D_MEAN, CMA_D_STOPS);
    let o = CmaOptions { limits: gens(20), ..base.clone() };
    cma(far, &[-1.0, 0.0, 1.0], 0.5, &[-5.0; 3], &[5.0; 3], 8, &o, CMA_E, CMA_E_RUNS, CMA_E_MEAN, CMA_E_STOPS);
    let o = CmaOptions { limits: gens(14), ..base.clone() };
    cma(slope, &[0.0; 3], 1e-3, &[-INF; 3], &[INF; 3], 5, &o, CMA_F, CMA_F_RUNS, CMA_F_MEAN, CMA_F_STOPS);
    let o = CmaOptions { limits: gens(10), ..base.clone() };
    cma(holes, &[0.0, 0.5, 1.0], 1.0, &[-4.0; 3], &[4.0; 3], 6, &o, CMA_H, CMA_H_RUNS, CMA_H_MEAN, CMA_H_STOPS);
}

#[test]
fn cma_restarts() {
    let o = CmaOptions { tol_fun: 0.05, restarts: Restarts::Ipop { max_restarts: 2 }, ..CmaOptions::default() };
    cma(bumps, &[0.5, -0.5], 1.0, &[-5.0; 2], &[5.0; 2], 7, &o, CMA_IPOP, CMA_IPOP_RUNS, CMA_IPOP_MEAN, CMA_IPOP_STOPS);
    let o = CmaOptions { restarts: Restarts::Bipop { max_restarts: 5 }, ..o };
    cma(bumps, &[0.5, -0.5], 1.0, &[-5.0; 2], &[5.0; 2], 9, &o, CMA_BIPOP, CMA_BIPOP_RUNS, CMA_BIPOP_MEAN, CMA_BIPOP_STOPS);
    let limits = Limits { max_evals: Some(400), ..Limits::default() };
    let o = CmaOptions { restarts: Restarts::Ipop { max_restarts: 9 }, limits, ..o };
    cma(bumps, &[0.5, -0.5], 1.0, &[-5.0; 2], &[INF; 2], 9, &o, CMA_EVALS, CMA_EVALS_RUNS, CMA_EVALS_MEAN, CMA_EVALS_STOPS);
}

/// Without negative weights in the diagonal variant; a restart keeps `scales`.
#[test]
fn cma_plain_diagonal() {
    let restarts = Restarts::Ipop { max_restarts: 1 };
    let o = CmaOptions { diagonal: Some(true), active: false, scales: Some(vec![1.0, 0.5]), tol_fun: 0.05, restarts, ..CmaOptions::default() };
    cma(bumps, &[0.5, -0.5], 1.0, &[-5.0; 2], &[5.0; 2], 12, &o, CMA_PLAIN, CMA_PLAIN_RUNS, CMA_PLAIN_MEAN, CMA_PLAIN_STOPS);
}

/// A rule of the table and a limit in the same generation: both are named, and a limit ends the call before a restart.
#[test]
fn cma_rule_and_limit() {
    let base = CmaOptions { lambda: Some(4), bounds: BoundMode::Reflect, limits: gens(18), ..CmaOptions::default() };
    let one = |_: &[f64]| 1.0;
    cma(one, &[0.4], 0.5, &[-1.0], &[1.5], 1, &base, CMA_BOTH_GENS, CMA_BOTH_GENS_RUNS, CMA_BOTH_GENS_MEAN, CMA_BOTH_GENS_STOPS);
    let ipop = CmaOptions { restarts: Restarts::Ipop { max_restarts: 3 }, ..base.clone() };
    cma(one, &[0.4], 0.5, &[-1.0], &[1.5], 1, &ipop, CMA_BOTH_GENS, CMA_BOTH_GENS_RUNS, CMA_BOTH_GENS_MEAN, CMA_BOTH_GENS_STOPS);
    let o = CmaOptions { limits: Limits { max_evals: Some(73), ..Limits::default() }, ..base };
    cma(one, &[0.4], 0.5, &[-1.0], &[1.5], 1, &o, CMA_BOTH_EVALS, CMA_BOTH_EVALS_RUNS, CMA_BOTH_EVALS_MEAN, CMA_BOTH_EVALS_STOPS);
}

/// Mean, sigma, C and both paths by ask/tell, for the runs whose bounds never act.
#[test]
fn cma_states() {
    let cases: [(_, &[f64], f64, Option<&[f64]>, bool, u64, u32, &[f64]); 3] = [
        (quad as fn(&[f64]) -> f64, &[1.0, 2.0, -1.0], 0.5, Some(&[1.0, 0.5, 2.0]), false, 1, 12, CMA_A_STATE),
        (quad, &[1.0, 2.0, -1.0, 0.0], 0.5, Some(&[1.0, 0.5, 2.0, 1.0]), true, 3, 12, CMA_C_STATE),
        (slope, &[0.0; 3], 1e-3, None, false, 5, 14, CMA_F_STATE),
    ];
    let mut decided = 0;
    for (f, x0, sigma, scales, diagonal, seed, count, want) in cases {
        let n = x0.len();
        let p = CmaParams::new(n, default_lambda(n), true, diagonal).unwrap();
        let mut c = Cma::new(p, diagonal, x0, sigma, scales).unwrap();
        let mut draws = Draws::new(DrawSource::Seed(seed)).unwrap();
        for g in 1..=count {
            c.ask(&mut draws, &mut || false).unwrap();
            let v: Vec<f64> = c.samples().chunks(n).map(f).collect();
            c.tell(&v, &mut || false).unwrap();
            assert_eq!(c.generation(), g as u64);
            // TolX looks at sigma sqrt(C_ii) and at sigma |p_c,i|; where the path is the longer one, it decides
            let stride = if diagonal { 1 } else { n + 1 };
            let longest = c.sigma() * c.cov().iter().step_by(stride).fold(0.0, |a: f64, v| a.max(v.sqrt()));
            let path = c.sigma() * c.p_c().iter().fold(0.0, |a: f64, v| a.max(v.abs()));
            if path > 1.1 * longest {
                assert_eq!((c.stops(0.0, 1.05 * longest), c.stops(0.0, 1.05 * path)), (vec![], vec![Stop::TolX]));
                decided += 1;
            }
        }
        let mut got = vec![c.sigma()];
        for part in [c.mean(), c.p_sigma(), c.p_c(), c.cov()] {
            got.extend(part);
        }
        all_close(&got, want, 1e-10);
    }
    assert!(decided > 0);
}

/// The first generation by hand: x = m + sigma s_i z, and what can be read before and after it.
#[test]
fn cma_first_samples() {
    for diagonal in [false, true] {
        let p = CmaParams::new(2, 4, true, diagonal).unwrap();
        let mut c = Cma::new(p.clone(), diagonal, &[1.0, -2.0], 0.5, Some(&[2.0, 0.25])).unwrap();
        assert_eq!((c.params(), c.axis_ratio(), c.generation(), c.stops(1.0, 1.0)), (&p, 1.0, 0, vec![]));
        let normals = [1.0, 2.0, -0.5, 4.0, 0.0, -8.0, 3.0, 0.0];
        let mut draws = Draws::new(DrawSource::Supplied { uniforms: &[], normals: &normals }).unwrap();
        c.ask(&mut draws, &mut || false).unwrap();
        assert_eq!(c.samples(), [2.0, -1.75, 0.5, -1.5, 1.0, -3.0, 4.0, -2.0]);
        assert_eq!(c.axis_ratio(), 8.0);
    }
}

/// Two generations between decompositions (n = 60, lambda = 2).
#[test]
fn cma_lazy() {
    let p = CmaParams::new(60, 2, true, false).unwrap();
    let gap = p.eig_gap as f64;
    let mut c = Cma::new(p, false, &[1.0; 60], 0.5, None).unwrap();
    let mut draws = Draws::new(DrawSource::Seed(3)).unwrap();
    for _ in 0..5 {
        c.ask(&mut draws, &mut || false).unwrap();
        let f = |x: &[f64]| x.iter().enumerate().map(|(i, v)| v * v * (i as f64 + 1.0)).sum();
        let v: Vec<f64> = c.samples().chunks(60).map(f).collect();
        c.tell(&v, &mut || false).unwrap();
    }
    let (m, a) = (c.mean(), c.cov());
    all_close(&[gap, c.sigma(), m[0], m[1], m[2], m[3], a[1], a[59 * 61], a[7 * 60 + 3]], CMA_LAZY, 1e-10);
    assert!(gap >= 2.0);
}

/// Values without any trend: ends by Stagnation in the generation the second program says.
#[test]
fn cma_stagnation() {
    let mut k = 1u64;
    let mut noise = batch(2, move |_| {
        k = k * 48271 % 2147483647;
        k as f64
    });
    let o = CmaOptions::default();
    let s = minimize_cma(&[0.0; 2], 1.0, &[-INF; 2], &[INF; 2], &o, DrawSource::Seed(11), &mut noise, &mut || false).unwrap();
    all_close(&[s.f, s.evals as f64, s.generations as f64, s.table.last().unwrap().spread], CMA_NOISE, 1e-8);
    assert_eq!(stop_names(&s.stops), CMA_NOISE_STOPS);
}

const LO: [f64; 3] = [-4.0, -3.0, -1.0];
const HI: [f64; 3] = [5.0, 4.0, 2.0];
const X0: [f64; 3] = [1.0, 2.0, -1.0];

#[test]
fn swarm() {
    let run = |f: fn(&[f64]) -> f64, x0: Option<&[f64]>, seed, o: &PsoOptions, table, want: &[f64], stops: &[&str]| {
        let s = minimize_pso(x0, &LO, &HI, o, DrawSource::Seed(seed), &mut batch(3, f), &mut || false).unwrap();
        plain(&s);
        assert_eq!((s.violation, s.constraint_evals), (0.0, 0));
        all_close(&flat(&s, table, false), want, 1e-9);
        assert_eq!(stop_names(&s.stops), stops);
    };
    let base = PsoOptions { swarm: 6, limits: gens(8), ..PsoOptions::default() };
    let o = PsoOptions { swarm: 9, limits: gens(9), ..base.clone() };
    run(quad, Some(&X0), 1, &o, true, PSO_ADAPTIVE, PSO_ADAPTIVE_STOPS);
    let o = PsoOptions { topology: Topology::Ring, inertia: 0.9, c1: 1.2, c2: 1.7, ..base.clone() };
    run(far, None, 2, &o, true, PSO_RING, PSO_RING_STOPS);
    let o = PsoOptions { swarm: 7, topology: Topology::Ring, limits: gens(6), ..base.clone() };
    run(|x| if x[0] > 0.0 { 1.0 } else { 2.0 }, None, 5, &o, true, PSO_TIES, PSO_TIES_STOPS);
    run(holes, None, 3, &PsoOptions { topology: Topology::Global, ..base }, true, PSO_GLOBAL, PSO_GLOBAL_STOPS);
    let o = PsoOptions { swarm: 10, stall: 4, tol: 0.01, ..PsoOptions::default() };
    run(quad, None, 4, &o, false, PSO_STALL, PSO_STALL_STOPS);
}

fn ga(x0: Option<&[f64]>, seed: u64, o: &GaOptions, con: Option<&mut Batch>, table: bool, want: &[f64], stops: &[&str]) -> Solution {
    let s = minimize_ga(x0, &LO, &HI, o, DrawSource::Seed(seed), &mut batch(3, quad), con, &mut || false).unwrap();
    plain(&s);
    all_close(&flat(&s, table, false), want, 1e-9);
    assert_eq!(stop_names(&s.stops), stops);
    s
}

#[test]
fn genetic() {
    let base = GaOptions { population: Some(12), elite: Some(2), limits: gens(7), ..GaOptions::default() };
    ga(Some(&X0), 1, &base, None, true, GA_SBX, GA_SBX_STOPS);
    let o = GaOptions {
        population: Some(11),
        elite: None,
        selection: Selection::StochasticUniform,
        crossover: Crossover::Blend(0.5),
        mutation: Mutation::Power(6.0),
        mutation_probability: Some(0.4),
        crossover_fraction: 0.7,
        ..base.clone()
    };
    ga(None, 2, &o, None, true, GA_BLEND, GA_BLEND_STOPS);
    let o = GaOptions {
        elite: Some(1),
        selection: Selection::Tournament(3),
        crossover: Crossover::Scattered,
        mutation: Mutation::Polynomial(5.0),
        mutation_probability: Some(0.5),
        integer: vec![true, false, true],
        integer_power: 3.0,
        ..base
    };
    let mut heavy = batch(3, |x| 6.0 - x[0] - x[1] - 2.0 * x[2]);
    let s = ga(None, 3, &o, Some(&mut heavy), true, GA_INT, GA_INT_STOPS);
    all_close(&[s.violation, s.constraint_evals as f64], GA_INT_VIOLATION, 0.0);
    let o = GaOptions { population: Some(14), stall: 5, tol: 0.02, ..GaOptions::default() };
    ga(None, 4, &o, None, false, GA_STALL, GA_STALL_STOPS);
    let o = GaOptions { limits: gens(3), ..GaOptions::default() };
    ga(None, 4, &o, None, false, GA_DEFAULT, GA_DEFAULT_STOPS);
    // small integer ranges, where most members lie on a bound, and a real coordinate that starts on one
    let o = GaOptions { population: Some(8), elite: Some(2), mutation_probability: Some(0.6), integer: vec![true, true, false], limits: gens(8), ..GaOptions::default() };
    let s = minimize_ga(Some(&[1.0, 2.0, 0.0]), &[0.0; 3], &[1.0, 2.0, 1.0], &o, DrawSource::Seed(6), &mut batch(3, quad), None, &mut || false).unwrap();
    all_close(&flat(&s, true, false), GA_ENDS, 1e-9);
    assert_eq!(stop_names(&s.stops), GA_ENDS_STOPS);
    // 0/1 variables, no mutation: the default crossover makes members that were not there
    let o = GaOptions { population: Some(8), elite: Some(1), mutation_probability: Some(0.0), crossover_fraction: 1.0, integer: vec![true; 4], limits: gens(4), ..GaOptions::default() };
    let s = minimize_ga(None, &[0.0; 4], &[1.0; 4], &o, DrawSource::Seed(9), &mut batch(4, quad), None, &mut || false).unwrap();
    all_close(&flat(&s, true, false), GA_BITS, 1e-9);
    assert_eq!(stop_names(&s.stops), GA_BITS_STOPS);
    // nothing feasible: the smallest violation, f never called
    let o = GaOptions { population: Some(6), limits: gens(2), ..GaOptions::default() };
    let mut never = batch(3, |x| 100.0 - x[0]);
    let mut f = |_: &[f64], _: &mut [f64]| panic!("called at an infeasible point");
    let s = minimize_ga(None, &LO, &HI, &o, DrawSource::Seed(5), &mut f, Some(&mut never), &mut || false).unwrap();
    let got = [s.violation, s.evals as f64, s.constraint_evals as f64, s.x[0], s.x[1], s.x[2]];
    all_close(&got, GA_NONE, 1e-12);
    assert_eq!(s.f, INF);
}

#[test]
fn permutations() {
    let run = |start: Option<&[u32]>, seed, o: &PermOptions, want: &[f64], table: &[f64], stops: &[&str]| {
        let mut f = |p: &[u32], v: &mut [f64]| {
            for (p, o) in p.chunks(7).zip(v) {
                let term = |i: usize| (p[i] as f64 - p[(i + 1) % 7] as f64).powi(2) * (i as f64 + 1.0) + p[i] as f64 * i as f64;
                *o = (0..7).map(term).sum();
            }
        };
        let s = ga_permutation(7, start, o, DrawSource::Seed(seed), &mut f, &mut || false).unwrap();
        let last = s.table.last().unwrap();
        let mut got = vec![s.f, s.evals as f64, s.generations as f64, last.gen_median];
        got.extend(s.order.iter().map(|&v| v as f64));
        all_close(&got, want, 0.0);
        let rows: Vec<f64> = s.table.iter().flat_map(|r| [r.generation as f64, r.evals as f64, r.best, r.gen_best, r.gen_median]).collect();
        all_close(&rows, table, 0.0);
        assert_eq!(stop_names(&s.stops), stops);
        assert_eq!((last.evals, last.generation, last.best, last.gen_best), (s.evals, s.generations, s.f, s.f));
        assert_eq!((last.spread, last.aux, last.run), (0.0, o.population.unwrap() as f64, 0));
        assert!(!s.table_truncated);
    };
    let base = PermOptions { population: Some(10), limits: gens(6), ..PermOptions::default() };
    run(None, 1, &base, PERM_INVERSION, PERM_INVERSION_TABLE, PERM_INVERSION_STOPS);
    let o = PermOptions {
        population: Some(9),
        elite: Some(2),
        selection: Selection::StochasticUniform,
        mutation: PermMutation::Swap,
        mutation_probability: 0.6,
        crossover_fraction: 0.6,
        ..base
    };
    run(Some(&[3, 1, 4, 0, 5, 2, 6]), 2, &o, PERM_SWAP, PERM_SWAP_TABLE, PERM_SWAP_STOPS);
    let o = PermOptions { population: Some(12), stall: 3, ..PermOptions::default() };
    run(None, 3, &o, PERM_STALL, PERM_STALL_TABLE, PERM_STALL_STOPS);
}

#[test]
fn annealing() {
    let o = SaOptions { limits: gens(12), ..SaOptions::default() };
    let (x, lo, hi) = ([0.25, -3.0, 0.5], [-INF, -INF, 0.0], [INF, 4.0, INF]);
    let s = minimize_sa(&x, &lo, &hi, &o, DrawSource::Seed(5), &mut batch(3, quad), &mut || false).unwrap();
    all_close(&flat(&s, true, false), SA_OPEN, 1e-9);
    assert_eq!(stop_names(&s.stops), SA_OPEN_STOPS);
    let run = |f: fn(&[f64]) -> f64, hi: &[f64], seed, o: &SaOptions, table, want: &[f64], stops: &[&str]| {
        let s = minimize_sa(&X0, &LO, hi, o, DrawSource::Seed(seed), &mut batch(3, f), &mut || false).unwrap();
        plain(&s);
        assert_eq!((s.violation, s.constraint_evals), (0.0, 0));
        all_close(&flat(&s, table, false), want, 1e-8);
        assert_eq!(stop_names(&s.stops), stops);
    };
    let o = SaOptions { reanneal: 4, limits: gens(30), ..SaOptions::default() };
    run(quad, &HI, 1, &o, true, SA_FAST, SA_FAST_STOPS);
    let o = SaOptions {
        schedule: Schedule::Boltzmann,
        chains: 2,
        reanneal: 3,
        temperature: Some(5.0),
        step_temperature: 0.5,
        limits: gens(20),
        ..o
    };
    run(quad, &[5.0, INF, 2.0], 2, &o, true, SA_BOLTZMANN, SA_BOLTZMANN_STOPS);
    let limits = Limits { max_evals: Some(60), ..Limits::default() };
    let o = SaOptions { scale: Some(vec![0.5, 1.0, 0.25]), reanneal: 0, limits, ..SaOptions::default() };
    run(bumps, &HI, 3, &o, true, SA_SCALE, SA_SCALE_STOPS);
    let o = SaOptions { stall: Some(40), tol: 0.5, ..SaOptions::default() };
    run(quad, &HI, 4, &o, false, SA_STALL, SA_STALL_STOPS);
    // the start is the best point, on the upper bounds: re-annealing steps inwards from it
    let o = SaOptions { reanneal: 2, limits: gens(15), ..SaOptions::default() };
    let s = minimize_sa(&HI, &LO, &HI, &o, DrawSource::Seed(8), &mut batch(3, far), &mut || false).unwrap();
    all_close(&flat(&s, true, false), SA_EDGE, 1e-8);
    assert_eq!((stop_names(&s.stops), &s.x[..]), (SA_EDGE_STOPS.to_vec(), &HI[..]));
    // Boltzmann steps with the automatic temperature
    let o = SaOptions { schedule: Schedule::Boltzmann, step_temperature: 2.0, limits: gens(15), ..SaOptions::default() };
    run(quad, &HI, 7, &o, true, SA_AUTO, SA_AUTO_STOPS);
    // three reasons in the same generation
    let limits = Limits { max_evals: Some(11), ..gens(10) };
    let o = SaOptions { stall: Some(9), temperature: Some(2.0), limits, ..SaOptions::default() };
    run(|_| 1.0, &HI, 6, &o, false, SA_BOTH, SA_BOTH_STOPS);
}

/// One coordinate with l = u: every method against the second program, so the draws it uses there are fixed too.
#[test]
fn fixed_coordinate() {
    let (lo, hi, x0) = ([-4.0, 1.5, -1.0], [5.0, 1.5, 2.0], [1.0, 1.5, -1.0]);
    let check = |s: Solution, want: &[f64], stops: &[&str]| {
        all_close(&flat(&s, true, false), want, 1e-8);
        assert_eq!(stop_names(&s.stops), stops);
    };
    let base = GaOptions { population: Some(8), mutation_probability: Some(0.5), limits: gens(5), ..GaOptions::default() };
    let genetic = |x0: Option<&[f64]>, seed, o: &GaOptions| {
        minimize_ga(x0, &lo, &hi, o, DrawSource::Seed(seed), &mut batch(3, quad), None, &mut || false).unwrap()
    };
    check(genetic(Some(&x0), 11, &base), GA_FIXED_SBX, GA_FIXED_SBX_STOPS);
    let o = GaOptions { crossover: Crossover::Blend(0.5), mutation: Mutation::Power(6.0), ..base.clone() };
    check(genetic(None, 12, &o), GA_FIXED_BLEND, GA_FIXED_BLEND_STOPS);
    let o = GaOptions { crossover: Crossover::Scattered, integer: vec![false, false, true], ..base };
    check(genetic(None, 13, &o), GA_FIXED_SCATTERED, GA_FIXED_SCATTERED_STOPS);
    let o = PsoOptions { swarm: 6, limits: gens(6), ..PsoOptions::default() };
    let s = minimize_pso(None, &lo, &hi, &o, DrawSource::Seed(14), &mut batch(3, quad), &mut || false).unwrap();
    check(s, PSO_FIXED, PSO_FIXED_STOPS);
    let o = SaOptions { reanneal: 4, limits: gens(20), ..SaOptions::default() };
    let s = minimize_sa(&x0, &lo, &hi, &o, DrawSource::Seed(18), &mut batch(3, quad), &mut || false).unwrap();
    check(s, SA_FIXED, SA_FIXED_STOPS);
    let o = CmaOptions { limits: gens(10), ..CmaOptions::default() };
    cma(quad, &x0, 0.5, &lo, &hi, 16, &o, CMA_FIXED_PENALTY, CMA_FIXED_PENALTY_RUNS, CMA_FIXED_PENALTY_MEAN, CMA_FIXED_PENALTY_STOPS);
    let o = CmaOptions { bounds: BoundMode::Reflect, ..o };
    cma(quad, &x0, 0.5, &lo, &hi, 17, &o, CMA_FIXED_REFLECT, CMA_FIXED_REFLECT_RUNS, CMA_FIXED_REFLECT_MEAN, CMA_FIXED_REFLECT_STOPS);

    // supplied draws: the crossover uses them at the coordinate with l = u as at any other
    let limits = gens(2);
    for (crossover, want) in [Crossover::Sbx(2.0), Crossover::Blend(0.5)].into_iter().zip(FIXED_CHILDREN.chunks(2)) {
        let o = GaOptions { population: Some(2), elite: Some(1), crossover, crossover_fraction: 1.0, mutation_probability: Some(0.0), limits: limits.clone(), ..GaOptions::default() };
        let mut last = Vec::new();
        let mut f = |p: &[f64], v: &mut [f64]| {
            last = p[p.len() - 2..].to_vec();
            batch(2, |x| x[0] + 2.0 * x[1])(p, v)
        };
        let draws = DrawSource::Supplied { uniforms: FIXED_LIST, normals: &[] };
        minimize_ga(Some(&[0.0, 0.25]), &[0.0; 2], &[0.0, 1.0], &o, draws, &mut f, None, &mut || false).unwrap();
        all_close(&last, want, 1e-14);
    }
}
