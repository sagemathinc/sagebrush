//! The findings of review round 2. Every test here failed before its repair.
use remez::*;
use std::cell::RefCell;

/// Solve, and compare U with the true error on 20001 points and at every point where f was called.
fn true_bound(f: &dyn Fn(f64) -> f64, (a, b): (f64, f64), (m, k): (usize, usize), what: &str) -> Best {
    let seen = RefCell::new(Vec::new());
    let g = |x: f64| {
        seen.borrow_mut().push(x);
        Dd::from(f(x))
    };
    let r = best(&Problem { f: &g, w: None, a, b, m, k, breakpoints: &[] }, &Options::default()).unwrap();
    let grid = (0..=20_000).map(|i| (a + (b - a) * (i as f64 / 20_000.0)).clamp(a, b));
    let (mut top, mut size, mut at) = (0.0, 0.0f64, 0.0);
    for x in grid.chain(seen.into_inner()) {
        let e = (f(x) - r.r.eval(x)).abs();
        size = size.max(f(x).abs());
        if e > top {
            (top, at) = (e, x);
        }
    }
    assert!(top <= r.upper * (1.0 + 1e-12) + 3e-16 * size, "{what} ({m},{k}): error {top:e} at {at}, U = {:e} {:?}", r.upper, r.status);
    r
}

#[test]
fn oscillations_between_distant_reference_points() {
    let list: [(&dyn Fn(f64) -> f64, usize); 6] = [
        (&|x| x.exp() * (38.44366 * x + 3.18020).cos(), 2),
        (&|x| x.exp() * (38.4 * x + 3.2).cos(), 2),
        (&|x| x.exp() * (62.8 * x + 1.3).cos(), 1),
        (&|x| x.exp() + (57.44718642368378 * x + 4.501519749176954).cos(), 0),
        (&|x| (1.0 + x * x) * (54.75491660166941 * x + 0.4813336417038284).sin(), 2),
        (&|x| x * (63.978623287937964 * x + 1.6361844687973734).cos(), 1),
    ];
    for (i, (f, m)) in list.iter().enumerate() {
        let r = true_bound(f, (-1.0, 1.0), (*m, 0), &format!("case {i}"));
        assert_eq!(r.status, Status::Converged, "case {i}");
    }
    // the same at other frequencies, up to some 60 half waves in one gap
    for i in 0..60 {
        let (om, c) = (30.0 + 2.7 * i as f64, 0.7 * i as f64);
        true_bound(&|x| x.exp() * (om * x + c).cos(), (-1.0, 1.0), (i % 4, 0), &format!("frequency {om}"));
    }
}

#[test]
fn a_kink_seen_is_not_called_noise() {
    // |x^2 - p^2| + x/5 is a polynomial except on [-p,p]
    for p in [0.002f64, 0.0055, 0.01, 0.0108] {
        let f = |x: f64| (x * x - p * p).abs() + 0.2 * x;
        for mk in [(3, 3), (4, 0), (6, 0)] {
            let r = true_bound(&f, (-1.0, 1.0), mk, &format!("p = {p}"));
            assert!(r.upper > 0.4 * p * p, "p = {p} {mk:?} {:e}", r.upper);
        }
    }
}

#[test]
fn an_undeclared_singularity() {
    let f = |x: f64| if x == 0.0 { 0.0 } else { -1.0 / x.abs().ln() };
    for mk in [(12, 0), (0, 4), (1, 3), (2, 6)] {
        true_bound(&f, (-0.1, 0.1), mk, "-1/log|x|");
    }
}

#[test]
fn a_spike_seen_once_is_kept() {
    // f is changed at one single double, which the very first samples (65 equidistant points) contain
    let f = |x: f64| x.exp() + if x == 0.03125 { 1.0 } else { 0.0 };
    for mk in [(4, 0), (2, 2)] {
        let r = true_bound(&f, (-1.0, 1.0), mk, "spike");
        assert!(r.upper > 0.4, "{mk:?} {:e}", r.upper);
    }
}

#[test]
fn samples_are_as_close_as_stated() {
    // SPEC.md: neighbouring samples of the last search are less than (b-a)/1100 apart
    for (m, k) in [(0, 0), (2, 0), (1, 1)] {
        let seen = RefCell::new(vec![-1.0, 3.0]);
        let g = |x: f64| {
            seen.borrow_mut().push(x);
            Dd::from(x.exp())
        };
        best(&Problem { f: &g, w: None, a: -1.0, b: 3.0, m, k, breakpoints: &[] }, &Options::default()).unwrap();
        let mut x = seen.into_inner();
        x.sort_by(f64::total_cmp);
        let gap = x.windows(2).map(|p| p[1] - p[0]).fold(0.0, f64::max);
        assert!(gap < 4.0 / 1100.0, "({m},{k}) {gap}");
    }
}

#[test]
fn values_from_abandoned_starts_count() {
    // f is changed at one point of the first reference, which a rational type leaves again when the first start fails
    let mut solved = 0;
    for (m, k) in [(1, 1), (2, 2), (3, 1), (1, 3)] {
        for i in 1..=m + k {
            let x0 = 0.0 + (0.0 - (i as f64 * std::f64::consts::PI / (m + k + 1) as f64).cos());
            let x0 = if x0 >= 0.0 { 1.0 - (1.0 - x0) } else { -1.0 + (1.0 + x0) };
            let hit = std::cell::Cell::new(false);
            let f = |x: f64| {
                hit.set(hit.get() || x == x0);
                x.exp() + if x == x0 { 1.0 } else { 0.0 }
            };
            let r = true_bound(&f, (-1.0, 1.0), (m, k), &format!("spike at {x0}"));
            assert!(hit.get(), "({m},{k}) {i}");
            solved += (r.upper > 0.4) as usize;
        }
    }
    assert_eq!(solved, 14);
}

#[test]
fn damaged_coefficients_give_no_proved_bound() {
    let f = |x: f64| Dd::from(x.exp());
    let p = |m, k| Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k, breakpoints: &[] };
    let bound = |p: &Problem, r: &Best| prove_upper(p, r, 0.0, &|_, _| 100.0, 0.0, 10, &|| false).unwrap();
    for bad in [f64::NAN, f64::INFINITY] {
        for (m, k) in [(2, 0), (1, 1)] {
            let p = p(m, k);
            let good = best(&p, &Options::default()).unwrap();
            assert!(bound(&p, &good).is_finite());
            let damage: [fn(&mut Best, f64); 6] = [
                |r, v| r.r.alpha[0].hi = v,
                |r, v| r.r.beta[0].lo = v,
                |r, v| r.r.num_support[0] = v,
                |r, v| r.r.den_support[0] = v,
                |r, v| r.r.cheb.get_or_insert_with(|| vec![Dd::ONE])[0] = Dd::from(v),
                |r, _| r.r.alpha.truncate(1),
            ];
            for (i, d) in damage.iter().enumerate() {
                let mut r = good.clone();
                d(&mut r, bad);
                assert_eq!(bound(&p, &r), f64::INFINITY, "({m},{k}) damage {i}");
            }
        }
    }
}
