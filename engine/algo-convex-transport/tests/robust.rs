//! Errors, limits, cancellation, degenerate and random input: no panic, no wrong answer in silence.
use sagebrush_opt_transport::*;
use std::cell::Cell;

const NO: fn() -> Cancel<'static> = Cancel::never;

/// splitmix64
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn vec(&mut self, n: usize) -> Vec<f64> {
        (0..n).map(|_| self.unit()).collect()
    }
}

#[test]
fn errors() {
    use Error::*;
    let o = SinkhornOptions::new(0.1);
    let one = [1.0];
    let t = |a: &[f64], b: &[f64], c: &[f64]| transport(a, b, c, NO()).unwrap_err();
    assert_eq!(t(&[], &one, &[]), Empty);
    assert_eq!(t(&one, &one, &[1.0, 2.0]), Shape);
    assert_eq!(t(&[f64::NAN], &one, &one), NotFinite);
    assert_eq!(t(&one, &one, &[f64::INFINITY]), NotFinite);
    assert_eq!(t(&[-1.0, 2.0], &one, &[1.0, 1.0]), Negative);
    assert_eq!(t(&[0.0], &[0.0], &one), ZeroMass);
    assert_eq!(t(&one, &[1.0 + 1e-8], &one), Unbalanced);
    assert_eq!(t(&one, &[1e300], &one), Unbalanced);
    let long = vec![0.0; MAX_ROWS + 1];
    assert_eq!(t(&long, &one, &one), TooLarge);
    assert_eq!(transport_int(&[1], &[2], &[1], NO()).unwrap_err(), Unbalanced);
    assert_eq!(transport_int(&[1 << 63], &[1 << 63], &[1], NO()).unwrap_err(), TooLarge);
    assert_eq!(transport_int(&[1], &[1], &[i64::MIN], NO()).unwrap_err(), TooLarge);
    assert_eq!(assignment(2, &[1.0], NO()).unwrap_err(), Shape);
    assert_eq!(cost_matrix(&one, &one, 1, 0.5, Cancel::never()).unwrap_err(), BadParameter("p"));
    assert_eq!(cost_matrix(&one, &one, 2, 1.0, Cancel::never()).unwrap_err(), Shape);
    assert_eq!(cost_matrix(&[1e200], &[-1e200], 1, 2.0, Cancel::never()).unwrap_err(), Overflow);
    assert_eq!(certify(&one, &one, &one, &[Entry { i: 1, j: 0, mass: 1.0 }], &one, &one).unwrap_err(), Shape);
    assert_eq!(wasserstein_1d(&[1e308], None, &[-1e308], None, 1.0, Cancel::never()).unwrap_err(), Overflow);
    assert_eq!(wasserstein_1d(&one, Some(&[1.0, 2.0]), &one, None, 1.0, Cancel::never()).unwrap_err(), Shape);
    assert_eq!(quantile_coupling(&[f64::NAN], None, &one, None, Cancel::never()).unwrap_err(), NotFinite);
    assert_eq!(circular_w1(&one, None, &one, None, 0.0, Cancel::never()).unwrap_err(), BadParameter("period"));
    assert_eq!(sliced(&one, None, &one, None, 1, &[0.0], 1.0, NO()).unwrap_err(), BadParameter("directions"));
    assert_eq!(barycenter_1d(&[], &[], NO()).unwrap_err(), Empty);
    assert_eq!(barycenter_1d(&[(&one, None)], &[-1.0], NO()).unwrap_err(), Negative);
    assert_eq!(barycenter_1d(&[(&one, None)], &[0.0], NO()).unwrap_err(), ZeroMass);
    let sk = |o: SinkhornOptions| sinkhorn(&one, &one, &one, &o, NO()).unwrap_err();
    assert_eq!(sk(SinkhornOptions { epsilon: 0.0, ..o }), BadParameter("epsilon"));
    assert_eq!(sk(SinkhornOptions { epsilon: 1e-300, ..o }), BadParameter("epsilon"));
    assert_eq!(sk(SinkhornOptions { tol: -1.0, ..o }), BadParameter("tol"));
    assert_eq!(sk(SinkhornOptions { max_iter: 0, ..o }), BadParameter("max_iter"));
    assert_eq!(sinkhorn(&one, &[2.0], &one, &o, NO()).unwrap_err(), Unbalanced);
    assert_eq!(sinkhorn_unbalanced(&one, &one, &one, 0.0, 1.0, &o, NO()).unwrap_err(), BadParameter("tau1"));
    assert_eq!(sinkhorn_unbalanced(&one, &one, &one, 1.0, f64::NAN, &o, NO()).unwrap_err(), BadParameter("tau2"));
    let skew = [0.0, 1.0, 2.0, 0.0];
    let u = [0.5, 0.5];
    assert_eq!(
        sinkhorn_divergence(&u, &u, &skew, &skew, &skew, &o, NO()).unwrap_err(),
        BadParameter("c_aa or c_bb")
    );
    let g = |s: &[f64]| gaussian_w2(&u, s, &u, s, NO()).unwrap_err();
    assert_eq!(g(&skew), NotPsd);
    assert_eq!(g(&[1.0, 2.0, 2.0, 1.0]), NotPsd);
    assert_eq!(gaussian_barycenter(1, &one, &[0.0], &one, 0.0, 1, NO()).unwrap_err(), NotPsd);
    assert_eq!(gaussian_w2(&u, &one, &u, &one, NO()).unwrap_err(), Shape);
    assert_eq!(partial_transport(&one, &one, &one, 1.1, NO()).unwrap_err(), BadParameter("s"));
    assert_eq!(partial_transport(&one, &one, &one, -1.0, NO()).unwrap_err(), BadParameter("s"));
    let bad = Some(&[0.5][..]);
    assert_eq!(gromov_wasserstein(&one, &one, &one, &one, bad, 0.0, 1, NO()).unwrap_err(), BadParameter("start"));
    assert_eq!(Overflow.to_string(), "result leaves the floating-point range");
}

#[test]
fn cancellation() {
    let n = 60;
    let mut r = Rng(1);
    let (a, c) = (vec![1.0; n], r.vec(n * n));
    let x = r.vec(2 * n);
    let o = SinkhornOptions::new(0.01);
    let i = vec![1u64; n];
    let ci: Vec<i64> = c.iter().map(|x| (x * 1e6) as i64).collect();
    let d: Vec<f64> = (0..n * n).map(|k| if k % (n + 1) == 0 { 2.0 } else { 0.0 }).collect();
    let zero = vec![0.0; n];
    type Call<'a> = Box<dyn Fn(Cancel) -> Option<Error> + 'a>;
    let calls: Vec<Call> = vec![
        Box::new(|s| transport(&a, &a, &c, s).err()),
        Box::new(|s| transport_int(&i, &i, &ci, s).err()),
        Box::new(|s| transport_points(&x, &x, 2, 2.0, &a, &a, s).err()),
        Box::new(|s| assignment(n, &c, s).err()),
        Box::new(|s| sinkhorn(&a, &a, &c, &o, s).err()),
        Box::new(|s| sinkhorn_points(&x, &x, 2, 2.0, &a, &a, &o, s).err()),
        Box::new(|s| sinkhorn_divergence(&a, &a, &c, &d, &d, &o, s).err()),
        Box::new(|s| sinkhorn_divergence_points(&x, &x, 2, 2.0, &a, &a, &o, s).err()),
        Box::new(|s| sinkhorn_unbalanced(&a, &a, &c, 1.0, 1.0, &o, s).err()),
        Box::new(|s| sliced(&x, None, &x, None, 2, &x, 1.0, s).err()),
        Box::new(|s| barycenter_1d(&[(&x, None), (&a, None)], &[1.0, 1.0], s).err()),
        Box::new(|s| gaussian_w2(&zero, &d, &zero, &d, s).err()),
        Box::new(|s| gaussian_barycenter(n, &zero, &d, &[1.0], 0.0, 5, s).err()),
        Box::new(|s| barycenter_fixed(n, &[&c], &[&a], &[1.0], &o, s).err()),
        Box::new(|s| barycenter_free(&x, &a, &[(&x, &a)], &[1.0], 2, 0.0, 5, s).err()),
        Box::new(|s| partial_transport(&a, &a, &c, 5.0, s).err()),
        Box::new(|s| gromov_wasserstein(&c, &c, &a, &a, None, 0.0, 5, s).err()),
    ];
    for (k, f) in calls.iter().enumerate() {
        // at once, and at the third question if there is one
        for at in [1, 3] {
            let asked = Cell::new(0);
            let hook = || {
                asked.set(asked.get() + 1);
                asked.get() >= at
            };
            let e = f(Cancel::new(&hook));
            assert!(asked.get() >= 1, "call {k} never asks");
            assert!(asked.get() < at || e == Some(Error::Cancelled), "call {k}: {e:?}");
        }
    }
}

/// Exact arithmetic on the certificate of the integer mode.
fn certified(a: &[u64], b: &[u64], c: &[i64]) -> IntPlan {
    let m = b.len();
    let p = transport_int(a, b, c, NO()).unwrap();
    let (mut row, mut col) = (vec![0; a.len()], vec![0; m]);
    for &(i, j, f) in &p.entries {
        assert!(f > 0 && p.u[i] + p.v[j] == c[i * m + j] as i128);
        row[i] += f;
        col[j] += f;
    }
    assert!(row == a && col == b && p.entries.len() < a.len() + m);
    for (k, &c) in c.iter().enumerate() {
        assert!(p.u[k / m] + p.v[k % m] <= c as i128);
    }
    let dual: i128 = a.iter().zip(&p.u).chain(b.iter().zip(&p.v)).map(|(&w, &x)| w as i128 * x).sum();
    assert_eq!(dual, p.value);
    p
}

#[test]
fn degenerate_problems() {
    let mut r = Rng(2);
    for t in 0..60 {
        let (n, m) = (1 + r.below(40), 1 + r.below(40));
        // equal weights and few different costs: nearly every pivot would be degenerate without the perturbation
        let c: Vec<i64> = (0..n * m)
            .map(|k| match t % 4 {
                0 => 0,
                1 => r.below(2) as i64,
                2 => (k / m) as i64 - (k % m) as i64,
                _ => ((k / m) as i64 - (k % m) as i64).pow(2) * if t % 8 == 3 { -1 } else { 1 },
            })
            .collect();
        certified(&vec![m as u64; n], &vec![n as u64; m], &c);
        // many zero weights
        let mut a: Vec<u64> = (0..n).map(|_| (r.below(3) == 0) as u64 * 7).collect();
        a[0] += 1;
        let mut b = vec![0; m];
        for _ in 0..a.iter().sum::<u64>() {
            b[r.below(m)] += 1;
        }
        certified(&a, &b, &c);
    }
    // costs that f64 can't tell apart: only the pass in integers finds the optimum
    let small: Vec<i64> = (0..400).map(|_| r.below(100) as i64).collect();
    let large: Vec<i64> = small.iter().map(|x| x + (1 << 60)).collect();
    let (p, q) = (certified(&[1; 20], &[1; 20], &small), certified(&[1; 20], &[1; 20], &large));
    assert_eq!(p.value + (20 << 60), q.value);
    // costs of very different size, up to the limit
    let c: Vec<i64> = (0..900).map(|_| ((r.next() >> 2) >> r.below(62)) as i64 * if r.below(2) == 0 { 1 } else { -1 }).collect();
    certified(&[30; 30], &[30; 30], &c);
}

#[test]
fn exact_against_the_line() {
    let mut r = Rng(3);
    for p in [1.0, 2.0, 3.0] {
        let (x, y) = (r.vec(80), r.vec(70));
        let (a, b) = (r.vec(80), r.vec(70));
        let (sa, sb): (f64, f64) = (a.iter().sum(), b.iter().sum());
        let b: Vec<f64> = b.iter().map(|w| w * sa / sb).collect();
        let e = transport_points(&x, &y, 1, p, &a, &b, NO()).unwrap();
        let l = wasserstein_1d(&x, Some(&a), &y, Some(&b), p, Cancel::never()).unwrap();
        assert!((e.plan.value - l.cost).abs() <= 1e-13 * sa && (e.distance - l.distance).abs() < 1e-13);
        let c = cost_matrix(&x, &y, 1, p, Cancel::never()).unwrap();
        let q = certify(&a, &b, &c, &e.plan.entries, &e.plan.u, &e.plan.v).unwrap();
        assert!(q.row_error < 1e-12 && q.col_error < 1e-12 && q.min_mass > 0.0 && q.dual_violation < 1e-14);
        assert!(q.slack_violation < 1e-14 && (q.value - q.dual_value).abs() < 1e-12);
    }
}

#[test]
fn scales() {
    // the same problem at the ends of the f64 range
    let mut r = Rng(4);
    let (a, c) = (vec![0.25; 4], r.vec(16));
    let base = transport(&a, &a, &c, NO()).unwrap();
    for e in [1000, -1000] {
        let s = 2f64.powi(e);
        let far: Vec<f64> = c.iter().map(|x| x * s).collect();
        let p = transport(&a, &a, &far, NO()).unwrap();
        assert_eq!((p.value, p.permutation), (base.value * s, base.permutation.clone()));
        let w = vec![0.25 * s; 4];
        assert_eq!(transport(&w, &w, &c, NO()).unwrap().value, base.value * s);
        let g = |s: f64| gaussian_barycenter(1, &[0.0, 0.0], &[s, 4.0 * s], &[1.0, 1.0], 1e-14, 50, NO()).unwrap();
        // ((1 + 2)/2)^2 = 2.25
        assert!((g(s).cov[0] / s - 2.25).abs() < 1e-13);
        assert!((gaussian_w2(&[0.0], &[s], &[0.0], &[4.0 * s], NO()).unwrap().squared / s - 1.0).abs() < 1e-14);
    }
}

/// Nothing may panic or hand out NaN, whatever the numbers are.
#[test]
fn wild_input() {
    let odd = [
        0.0, -0.0, 1.0, -1.0, 0.5, 3.0, 1e-300, 1e300, -1e300, 5e-324, 1.7e308, -1.7e308, 1e-17, 1e17, f64::NAN,
        f64::INFINITY, f64::NEG_INFINITY,
    ];
    let mut r = Rng(5);
    let (mut good, mut bad) = (0, 0);
    let mut seen = |v: Result<Vec<f64>, Error>| match v {
        Ok(v) => {
            assert!(v.iter().all(|x| !x.is_nan()));
            good += 1;
        }
        Err(_) => bad += 1,
    };
    for t in 0..4000 {
        let few = if t % 2 == 0 { odd.len() - 3 } else { 6 };
        let mut v = |k: usize, positive: bool| -> Vec<f64> {
            (0..k)
                .map(|_| {
                    let from = if r.below(200) == 0 { odd.len() } else { few };
                    let x = if t % 3 == 0 { r.unit() } else { odd[r.below(from)] };
                    if positive && r.below(50) > 0 { x.abs() } else { x }
                })
                .collect()
        };
        let (n, m) = (1 + t % 4, 1 + t / 4 % 4);
        let (mut a, mut b) = (v(n, true), v(m, true));
        if t % 5 > 0 {
            (a, b) = (vec![1.0 / n as f64; n], vec![1.0 / m as f64; m]);
        }
        let (c, c1, c2) = (v(n * m, false), v(n * n, false), v(m * m, false));
        let (x, y, p) = (v(n, false), v(m, false), [1.0, 2.0, 7.5][t % 3]);
        let e = v(1, true)[0];
        let o = SinkhornOptions { epsilon: e, tol: 1e-9, max_iter: 30, scaling: t % 7 > 0 };
        let s = v(1, true)[0];
        seen(transport(&a, &b, &c, NO()).map(|p| [p.u, p.v, vec![p.value, p.dual_value]].concat()));
        seen(transport_points(&x, &y, 1, p, &a, &b, NO()).map(|p| vec![p.distance]));
        seen(wasserstein_1d(&x, Some(&a), &y, Some(&b), p, Cancel::never()).map(|d| vec![d.cost, d.distance]));
        seen(wasserstein_1d(&x, None, &y, Some(&b), p, Cancel::never()).map(|d| vec![d.cost, d.distance]));
        seen(wasserstein1_cdf(&x, Some(&a), &y, Some(&b), Cancel::never()).map(|d| vec![d]));
        seen(energy_distance(&x, Some(&a), &y, Some(&b), Cancel::never()).map(|d| vec![d.squared, d.distance]));
        seen(circular_w1(&x, Some(&a), &y, Some(&b), s, Cancel::never()).map(|d| vec![d.cost, d.distance, d.shift]));
        seen(sliced(&x, Some(&a), &y, Some(&b), 1, &[s], p, NO()).map(|d| vec![d.cost, d.distance]));
        seen(barycenter_1d(&[(&x, Some(&a)), (&y, Some(&b))], &[1.0, s], NO()).map(|b| [b.points, b.weights, vec![b.objective]].concat()));
        seen(sinkhorn(&a, &b, &c, &o, NO()).map(|p| [p.f, p.g, p.plan.unwrap(), vec![p.cost, p.objective, p.lower_bound]].concat()));
        seen(sinkhorn_divergence_points(&x, &y, 1, p, &a, &b, &o, NO()).map(|d| vec![d.value]));
        seen(sinkhorn_unbalanced(&a, &b, &c, s, 1.0, &o, NO()).map(|p| [p.f, p.g, p.plan, vec![p.objective, p.dual_objective]].concat()));
        seen(barycenter_fixed(n, &[&c, &c1], &[&b, &a], &[1.0, s], &o, NO()).map(|p| p.weights));
        seen(barycenter_free(&x, &a, &[(&y, &b)], &[1.0], 1, 0.0, 5, NO()).map(|p| p.points));
        seen(partial_transport(&a, &b, &c, s, NO()).map(|p| [p.alpha, p.beta, vec![p.value, p.dual_value]].concat()));
        seen(gromov_wasserstein(&c1, &c2, &a, &b, None, 1e-9, 10, NO()).map(|p| [p.plan, vec![p.value, p.gap]].concat()));
        let sym = |c: &[f64], n: usize| (0..n * n).map(|k| c[k.min(k % n * n + k / n)]).collect::<Vec<f64>>();
        let (s1, s2) = (sym(&c1, n), sym(&v(n * n, true), n));
        seen(gaussian_w2(&x, &s1, &x, &s2, NO()).map(|d| vec![d.squared, d.distance]));
        seen(gaussian_barycenter(n, &[&x[..], &x].concat(), &[s1, s2].concat(), &[1.0, 1.0], 1e-9, 20, NO()).map(|b| b.cov));
    }
    assert!(good > 5000 && bad > 5000, "{good} {bad}");
}
