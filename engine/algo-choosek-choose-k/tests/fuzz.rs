//! Hostile numbers, sizes and callbacks: every call must return, never panic. Run with overflow checks (`cargo test`).
mod common;
use choose_k::*;
use common::*;

fn odd(r: &mut Rng) -> f64 {
    match r.below(12) {
        0 => 0.0,
        1 => -0.0,
        2 => 2f64.powi(900),
        3 => -2f64.powi(900),
        4 => 5e-324,
        5 => 2f64.powi(-1022),
        6 => 1.0 + f64::EPSILON,
        7 => 1e16,
        8 => r.unit() * 1e-300,
        9 => r.unit() * 1e250,
        10 => 1.0,
        _ => r.unit(),
    }
}

#[test]
fn gap_on_odd_numbers() {
    let mut r = Rng(99);
    let mut done = 0;
    for t in 0..3000u64 {
        let (n, p) = (1 + r.below(12), 1 + r.below(5));
        let x = Matrix::new(n, p, (0..n * p).map(|_| odd(&mut r)).collect()).unwrap();
        let k = 1 + r.below(n);
        for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
            let g = gap_km(&x, k, 1 + r.below(3), scheme, t).unwrap();
            assert!(g.curve.gap.iter().chain(&g.curve.s).chain(&g.curve.mean_ref).all(|v| v.is_finite()), "{x:?}");
            for rule in [Rule::Tibshirani, Rule::GlobalMax, Rule::FirstMax, Rule::GlobalSe, Rule::FirstSe] {
                match choose(&g.curve.gap, &g.curve.s, rule) {
                    Ok(c) => assert!(c.k >= 1 && c.k <= g.curve.gap.len()),
                    Err(e) => assert_eq!(e, Error::EmptyCurve),
                }
            }
            done += 1;
        }
    }
    println!("COUNT gap runs on odd numbers: {done}");
}

#[test]
fn w_zero_iff_points_coincide_on_odd_numbers() {
    let mut r = Rng(5);
    for _ in 0..20000 {
        let n = 1 + r.below(6);
        let x = Matrix::new(n, 1, (0..n).map(|_| odd(&mut r)).collect()).unwrap();
        let (w, _) = within_dispersion(&x, &vec![0; n], &go).unwrap();
        assert_eq!(w.is_zero(), x.data().iter().all(|v| *v == x.data()[0]), "{x:?}");
    }
}

#[test]
fn consensus_on_random_runs() {
    let mut r = Rng(6);
    for _ in 0..3000 {
        let n = r.below(9);
        let runs: Vec<(Vec<u32>, Vec<u32>)> = (0..r.below(5))
            .map(|_| {
                let m = r.below(7);
                ((0..m).map(|_| r.below(n + 1) as u32).collect(), (0..m + r.below(12) / 11).map(|_| [0, 1, u32::MAX][r.below(3)]).collect())
            })
            .collect();
        let rs: Vec<Run> = runs.iter().map(|(i, l)| Run { items: i, labels: l }).collect();
        if let Ok(m) = ConsensusMatrix::build(n, &rs, &go) {
            for k in 0..=n + 1 {
                if let Ok(p) = average_linkage(&m, k, &go) {
                    assert_eq!(p.labels.iter().max().unwrap() + 1, k as u32);
                    m.cluster_item(&p.labels, &go).unwrap();
                }
            }
            if let Ok(d) = m.distribution(&go) {
                assert!(d.area_step() >= 0.0 && d.area_step() <= 1.0 && d.area_printed() >= 0.0 && d.area_printed() <= 1.0 + 1e-15);
                d.ambiguous(Frac::new(0, 1), Frac::new(1, 1)).unwrap();
                let _ = d.ambiguous(Frac::new(u32::MAX, u32::MAX), Frac::new(u32::MAX, 0));
            }
        }
    }
}

#[test]
fn cancel_at_every_point() {
    // The callback says stop at its t-th question: the answer is Cancelled or, when never reached, the full result.
    let mut r = Rng(7);
    let x = blobs(&mut r, 2, 10, 3, 5.0);
    let sets: Vec<Vec<u32>> = (0..5).map(|s| (0..20).filter(|i| i % 5 != s).collect()).collect();
    let mut stopped = 0;
    for t in 0..2000 {
        let left = std::cell::Cell::new(t);
        let c = || {
            left.set(left.get() - 1);
            left.get() < 0
        };
        let a = gap_statistic(&x, 3, 2, Scheme::PrincipalAxes, &mut |_, m, k| km(m, k), &mut |b, u| {
            u.iter_mut().enumerate().for_each(|(i, v)| *v = ((i * 7 + b) % 11) as f64 / 11.0);
            Ok(())
        }, &c);
        let left_after = left.get();
        assert_eq!(a.is_err(), left_after < 0);
        left.set(t);
        let b = consensus_for_k(&x, 2, &sets, &mut |_, m, k| km(m, k), &c).and_then(|m| average_linkage(&m, 2, &c));
        assert_eq!(b.is_err(), left.get() < 0);
        for e in [a.err(), b.err()].into_iter().flatten() {
            assert_eq!(e, Error::Cancelled);
            stopped += 1;
        }
    }
    assert!(stopped > 20);
}
