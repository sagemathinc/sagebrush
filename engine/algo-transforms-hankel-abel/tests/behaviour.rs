//! Identities, options, limits, errors and hostile input.
use quad_hankel_abel::*;
use std::cell::Cell;
use std::f64::consts::PI;

const C: Cancel<'static> = &never;

fn hankel(order: f64) -> Quadrature {
    Quadrature::new(Transform::Hankel { order }, Options::default()).unwrap()
}

#[test]
fn known_pairs() {
    // DLMF/entry values: e^-r at k = 1 is 2^(-3/2); 1/r -> 1/k; the disc -> a J_1(ka)/k
    let mut q = hankel(0.0);
    let e = q.eval(&mut |r| (-r).exp(), 1.0, C).unwrap();
    assert!((e.value - 0.353_553_390_593_273_8).abs() < 1e-15 && e.converged && e.error < 1e-13 && e.error > 0.0);
    for k in [0.01, 0.5, 1.0, 40.0] {
        let e = q.eval(&mut |r| 1.0 / r, k, C).unwrap();
        assert!((e.value * k - 1.0).abs() < 1e-13 && e.converged);
        let a = 1.5;
        // a jump of f, for small k in the middle of a piece, for large k after many half waves
        let e = q.eval(&mut |r| if r < a { 1.0 } else { 0.0 }, k, C).unwrap();
        assert!((e.value - a * bessel_j(1.0, k * a).unwrap() / k).abs() < 1e-13 && e.converged, "{k} {e:?}");
    }
    // the edge of the disc shortens one half wave: that must not be taken for decay of the tail
    for k in [63.095734448019364, 79.43282347242821, 89.12509381337459, 100.0] {
        let e = q.eval(&mut |r| if r < 1.0 { 1.0 } else { 0.0 }, k, C).unwrap();
        assert!((e.value - bessel_j(1.0, k).unwrap() / k).abs() < 1e-14 && e.converged, "{k} {e:?}");
    }
    for (nu, k) in [(0.0, 2.0), (1.0, 0.3), (2.5, 3.0), (7.0, 4.0)] {
        let g = |r: f64| r.powf(nu) * (-r * r / 2.0).exp();
        let mut q = hankel(nu);
        assert!((q.eval(&mut |r| g(r), k, C).unwrap().value - g(k)).abs() < 1e-14 * g(k).max(1.0) * 3.0);
        assert!((q.eval_ogata(&mut |r| g(r), k, C).unwrap().value - g(k)).abs() < 1e-13 * g(k).max(1.0));
    }
}

#[test]
fn jumps_never_hide_between_the_nodes() {
    let mut q = hankel(0.0);
    // 1.4146 = j_(0,1)/1.7: next to a zero of the kernel as well
    for i in 0..600 {
        let a = if i < 300 { 0.3 + 0.00731 * f64::from(i) } else { 1.4 + 1e-4 * f64::from(i - 300) };
        let e = q.eval_finite(&mut |r| if r < a { 1.0 } else { 0.0 }, 1.7, 4.0, C).unwrap();
        assert!((e.value - a * bessel_j(1.0, 1.7 * a).unwrap() / 1.7).abs() < 2e-14, "{a}");
    }
}

#[test]
fn estimate_fields_and_options() {
    let run = |o: Options, k: f64| {
        let mut n = 0;
        let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap();
        let e = q.eval(&mut |r| { n += 1; (-r).exp() }, k, C).unwrap();
        assert_eq!(e.evals, n);
        e
    };
    let d = Options::default();
    let full = run(d, 5.0);
    assert!(full.converged && full.panels > 8 && full.panels < 60);
    let loose = run(Options { rtol: 1e-4, ..d }, 5.0);
    assert!(loose.converged && loose.panels < full.panels && loose.evals < full.evals);
    let few = run(Options { max_panels: 8, ..d }, 5.0);
    assert!(!few.converged && few.panels == 8 && few.error > (few.value - 26f64.powf(-1.5)).abs());
    let far = run(Options { tail_from: 30.0, ..d }, 5.0);
    assert!(far.panels > 47 && (far.value - full.value).abs() < 1e-15);
    // 1/r: two half waves after the accelerated values first agree, not sooner (the count is that of this program)
    let e = hankel(0.0).eval(&mut |r| 1.0 / r, 1.0, C).unwrap();
    assert!(e.converged && e.panels == 24);
    // a jump inside with a small budget
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_evals: 500, ..d }).unwrap();
    let e = q.eval(&mut |r| if r < 1.0 { 1.0 } else { 0.0 }, 1.0, C).unwrap();
    assert!(!e.converged && e.evals < 600 && e.error == f64::INFINITY);
    // a bump far out, with tail_from
    let mut bump = |r: f64| (-r).exp() + if (50.0..51.0).contains(&r) { 1.0 } else { 0.0 };
    let exact = 0.353_553_390_593_273_8 + 51.0 * bessel_j(1.0, 51.0).unwrap() - 50.0 * bessel_j(1.0, 50.0).unwrap();
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { tail_from: 52.0, ..d }).unwrap();
    assert!((q.eval(&mut bump, 1.0, C).unwrap().value - exact).abs() < 1e-12);
    // a thin shell: missed, and not called converged; found with max_piece
    let mut shell = |r: f64| if r > 1.0 && r < 1.01 { 1.0 } else { 0.0 };
    let e = hankel(0.0).eval_finite(&mut shell, 7.0, 2.0, C).unwrap();
    assert!(e.value == 0.0 && !e.converged);
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_piece: 0.1, ..d }).unwrap();
    let e = q.eval_finite(&mut shell, 7.0, 2.0, C).unwrap();
    let exact = (1.01 * bessel_j(1.0, 7.07).unwrap() - bessel_j(1.0, 7.0).unwrap()) / 7.0;
    assert!(e.converged && (e.value - exact).abs() < 1e-14);
    // plain integral: no half waves
    let e = plain_integral(&mut |r| (-r).exp(), f64::INFINITY, &d, C).unwrap();
    assert!(e.panels == 0 && e.converged && (e.value - 1.0).abs() < 1e-14);
    // on [0, 2] with k = 3 the zeros 2.405 and 5.520 of J_0 make three pieces; the estimate has the size of the rounding
    let e = hankel(0.0).eval_finite(&mut |r| (-r).exp(), 3.0, 2.0, C).unwrap();
    assert!(e.panels == 3 && e.evals % 33 == 0 && e.error > 1e-15 && e.error < 2e-14 && e.converged);
    // scaled with the result: density 1000 against 1
    let s = |density| structure_factor(&mut |r| 1.0 - (-r).exp(), density, 3, 1.5, &d, C).unwrap().error;
    assert!((s(1000.0) / s(1.0) / 1000.0 - 1.0).abs() < 1e-12);
    let g = |density| pair_correlation(&mut |k| 1.0 - (-k).exp(), density, 3, 1.5, &d, C).unwrap().error;
    assert!((g(1.0) / g(1000.0) / 1000.0 - 1.0).abs() < 1e-12);
    let e = hankel(0.0).eval_ogata(&mut |r| (-r * r).exp(), 1.0, C).unwrap();
    assert!(e.converged && e.panels > 4 && e.evals > e.panels && e.error < 1e-12);
}

#[test]
fn divergence_and_failure_are_reported() {
    let mut q = hankel(0.0);
    for f in [(|_| 1.0) as fn(f64) -> f64, |r| r, |r| r * r, |r| r.powf(-0.4)] {
        assert!(!q.eval(&mut { f }, 1.0, C).unwrap().converged);
    }
    // the values overflow near 0
    assert_eq!(q.eval(&mut |r| 1.0 / (r * r), 1.0, C), Err(Error::NonFinite));
    assert!(!q.eval(&mut |r| 1.0 / r, 0.0, C).unwrap().converged);
    assert!(!plain_integral(&mut |r| 1.0 / r, f64::INFINITY, &Options::default(), C).unwrap().converged);
    // Ogata's formula with half-integer powers: slow, and it says so
    let mut s = Quadrature::new(Transform::HankelSqrt { order: -0.5 }, Options::default()).unwrap();
    let e = s.eval_ogata(&mut |r| (-r).exp(), 0.7, C).unwrap();
    let exact = (2.0 / PI).sqrt() / 1.49;
    assert!(!e.converged && e.error >= (e.value - exact).abs() && e.error < 1e-2);
    // r^-1.5: differences shrink by 1/sqrt 2 only, the estimate allows for it
    let e = q.eval_ogata(&mut |r| r.powf(-1.5), 1.0, C).unwrap();
    assert!(!e.converged && e.error > 0.99 * (e.value - 2.092_099_240_106_199_5).abs() && e.error < 0.1);
    // narrow against the first nodes: 0 at coarse levels must not be accepted
    let e = q.eval_ogata(&mut |r| (-r * r / 2.0).exp(), 0.01, C).unwrap();
    assert!(e.converged == ((e.value - (-0.5e-4f64).exp()).abs() < 1e-10) && e.value > 0.5);
    // the zero function
    for e in [q.eval(&mut |_| 0.0, 1.0, C), q.eval_ogata(&mut |_| 0.0, 1.0, C)] {
        let e = e.unwrap();
        assert!(e.value == 0.0 && !e.converged);
    }
}

#[test]
fn a_divergent_integral_is_not_cut_by_overflow() {
    // r^2 or r^3 overflows in the callback, f is then exactly 0; all these integrals are infinite
    let (o, inf) = (Options::default(), f64::INFINITY);
    let mut three = Quadrature::new(Transform::Radial { dim: 3, norm: Norm::Angular, inverse: false }, o).unwrap();
    let all = [
        plain_integral(&mut |x| x / (1.0 + x * x), inf, &o, C),
        hankel(0.0).eval(&mut |r| 1.0 / (1.0 + r * r), 0.0, C),
        abel_transform_fn(&mut |r| 1.0 / (1.0 + r * r).sqrt(), 1.0, inf, &o, C),
        three.eval(&mut |r| 1.0 / (1.0 + r * r * r), 0.0, C),
        three.eval(&mut |r| 1.0 / (1.0 + r * r), 0.0, C),
    ];
    for e in all {
        let e = e.unwrap();
        assert!(!e.converged && e.error == inf, "{e:?}");
    }
    // these end: a slow power (sqrt(pi) Gamma(0.05) / (2 Gamma(0.55)), mpmath), a far edge, and pi^2
    let e = plain_integral(&mut |x| (1.0 + x * x).powf(-0.55), inf, &o, C).unwrap();
    assert!(e.converged && (e.value - 10.676_724_666_240_011).abs() < 1e-12, "{e:?}");
    let e = plain_integral(&mut |x| if x < 1e12 { 1.0 } else { 0.0 }, inf, &o, C).unwrap();
    assert!(e.converged && (e.value - 1e12).abs() < 1.0);
    let e = three.eval(&mut |r| (1.0 + r * r).powi(-2), 0.0, C).unwrap();
    assert!(e.converged && (e.value - PI * PI).abs() < 1e-13);
}

#[test]
fn an_unfinished_integral_has_no_error_estimate() {
    let o = Options { max_evals: 300, ..Options::default() };
    let mut step = |r: f64| if r < 1.0 { 1.0 } else { 0.0 };
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap();
    let all = [
        q.eval(&mut step, 1.0, C),
        q.eval(&mut step, 0.0, C),
        q.eval_finite(&mut step, 20.0, 3.0, C),
        // the limit is met after the first half wave
        Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_evals: 1500, ..o }).unwrap().eval_finite(&mut step, 20.0, 3.0, C),
        plain_integral(&mut step, f64::INFINITY, &o, C),
        structure_factor(&mut step, 0.1, 3, 1.0, &o, C),
        pair_correlation(&mut step, 0.1, 3, 1.0, &o, C),
        // nothing integrated beyond tail_from
        Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_panels: 8, tail_from: 1e3, ..Options::default() }).unwrap().eval(&mut |r| 1.0 / r, 1.0, C),
    ];
    for (i, e) in all.into_iter().enumerate() {
        let e = e.unwrap();
        assert!(!e.converged && e.error == f64::INFINITY && e.evals <= [400, 400, 400, 1600, 400, 400, 400, 5000][i], "{i} {e:?}");
    }
}

#[test]
fn rounding_noise_is_not_refined() {
    // S(k) = 1 - 0.1 pi^(3/2) e^(-k^2/4); g - 1 is noise from r = 6 on
    for i in 0..100 {
        let k = 0.1 * f64::from(i);
        let e = structure_factor(&mut |r| 1.0 - (-r * r).exp(), 0.1, 3, k, &Options::default(), C).unwrap();
        let exact = 1.0 - 0.1 * PI.powf(1.5) * (-k * k / 4.0).exp();
        assert!(e.converged && (e.value - exact).abs() < 1e-13 && e.evals < 6000, "{k} {e:?}");
    }
}

#[test]
fn rings_and_edges_at_many_k() {
    // against the finite range, which does not extrapolate
    let ring = |r: f64| (-(r - 20.0).powi(2) / 2.0).exp();
    let ball = |r: f64| if r < 1.0 { 1.0 - r * r } else { 0.0 };
    let step = |r: f64| (-r).exp() + if r < 3.0 { 0.01 } else { 0.0 };
    for (f, top, from, to) in [(&ring as &dyn Fn(f64) -> f64, 32.0, 0.5, 8.0), (&ball, 1.0, 20.0, 1000.0), (&step, 45.0, 5.0, 200.0)] {
        let mut q = hankel(0.0);
        for i in 0..30 {
            let k = from * (to / from as f64).powf(f64::from(i) / 29.0);
            let e = q.eval(&mut |r| f(r), k, C).unwrap();
            let w = q.eval_finite(&mut |r| f(r), k, top, C).unwrap();
            assert!(e.converged && w.converged && (e.value - w.value).abs() < 1e-12, "{k} {e:?} {w:?}");
        }
    }
}

#[test]
fn structure_found_ahead_is_waited_for() {
    // the value is right without the wait, too, but the look ahead is then repeated at every half wave
    let mut q = hankel(0.0);
    let mut two = |r: f64| (-(r - 2.0).powi(2) / 0.02).exp() + 0.5 * (-(r - 9.0).powi(2) / 0.02).exp();
    let e = q.eval(&mut two, 40.0, C).unwrap();
    let w = q.eval_finite(&mut two, 40.0, 11.0, C).unwrap();
    assert!(e.converged && (e.value - w.value).abs() < 1e-14 && e.evals < 9000, "{e:?}");
    // int_0^1 (1-r^2) J_0(kr) r dr = 2 J_2(k)/k^2; the edge is 127 half waves away, the end of the piece with it 136
    let e = q.eval(&mut |r| if r < 1.0 { 1.0 - r * r } else { 0.0 }, 400.0, C).unwrap();
    assert!(e.converged && (e.value - 2.0 * bessel_j(2.0, 400.0).unwrap() / 1.6e5).abs() < 1e-15 && e.panels == 139, "{e:?}");
}

#[test]
fn ogata_does_not_accept_an_edge_it_cannot_see() {
    let mut q = hankel(0.0);
    for k in [30.0, 100.0, 612.06, 2000.0, 4350.0, 40000.0] {
        let e = q.eval_ogata(&mut |r| if r < 1.0 { 1.0 } else { 0.0 }, k, C).unwrap();
        let exact = bessel_j(1.0, k).unwrap() / k;
        assert!(!e.converged && 10.0 * e.error > (e.value - exact).abs(), "{k} {exact:e} {e:?}");
        // no level sees the edge: the error is the bound int_0^1 r sqrt(2/(pi k r)) dr of what is missing
        assert!(k < 4e4 || (e.error / (2.0 / 3.0 * (2.0 / (PI * k)).sqrt()) - 1.0).abs() < 0.05, "{e:?}");
    }
    // the difference of the last two levels alone is up to 370 times too small here
    let mut f = |r: f64| if r < 1.0 { (-r * r).exp() } else { 0.0 };
    for k in [273.0496415455324, 476.269037802799, 498.86906858441205] {
        let e = q.eval_ogata(&mut f, k, C).unwrap();
        let exact = q.eval_finite(&mut f, k, 1.0, C).unwrap().value;
        assert!(!e.converged && 2.0 * e.error > (e.value - exact).abs(), "{k} {exact:e} {e:?}");
    }
}

#[test]
fn ogata_waits_for_nodes_below_the_first_zero() {
    // orders from 68 on gave 0 and `converged`: all nodes of the first two levels sat on zeros of J
    for (order, k, rtol) in [(68.0, 3.0, 1e-7), (68.0, 20.0, 1e-9), (200.0, 20.0, 1e-13), (45.0, 3.0, 0.1), (1000.0, 0.5, 1e-3)] {
        for f in [(|r| 1.0 / (1.0 + r)) as fn(f64) -> f64, |r| 1.0 / (1.0 + r * r).sqrt()] {
            let mut f = f;
            let e = Quadrature::new(Transform::Hankel { order }, Options { rtol, ..Options::default() }).unwrap().eval_ogata(&mut f, k, C).unwrap();
            let w = hankel(order).eval(&mut f, k, C).unwrap();
            assert!(w.converged && (!e.converged || (e.value - w.value).abs() < 10.0 * rtol.max(1e-13) * w.value), "{order} {k} {e:?} {w:?}");
        }
    }
    // coarse levels that see only the end of the first hump agreed at a loose tolerance: 0 and 0.65 instead of 1
    for order in [78.0, 500.0] {
        let e = Quadrature::new(Transform::Hankel { order }, Options { rtol: 0.1, ..Options::default() }).unwrap().eval_ogata(&mut |r| 1.0 / r, 1.0, C).unwrap();
        assert!(e.converged && (e.value - 1.0).abs() < 0.1, "{order} {e:?}");
    }
}

#[test]
fn nan_far_out_is_an_error() {
    // a table that ends at 50, with a ring at 35 that a look only at the rest would miss
    let mut f = |r: f64| if r <= 50.0 { (-r).exp() + (-((r - 35.0) / 0.3).powi(2) / 2.0).exp() } else { f64::NAN };
    for k in [4.3, 6.0] {
        assert_eq!(hankel(0.0).eval(&mut f, k, C), Err(Error::NonFinite));
        assert_eq!(hankel(0.0).eval_ogata(&mut f, k, C), Err(Error::NonFinite));
        assert!(hankel(0.0).eval_finite(&mut f, k, 50.0, C).unwrap().value.is_finite());
    }
    assert_eq!(hankel(0.0).eval(&mut |r| if r < 200.0 { 1.0 / r } else { f64::INFINITY }, 1.0, C), Err(Error::NonFinite));
    // NaN at one node only: the end of the range is a node of the Lobatto rule, the look ahead has such nodes, too
    assert_eq!(hankel(0.0).eval_finite(&mut |r| if r == 2.0 { f64::NAN } else { 1.0 }, 1.0, 2.0, C), Err(Error::NonFinite));
    let mut few = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_evals: 33, ..Options::default() }).unwrap();
    assert_eq!(few.eval_finite(&mut |r| if r == 2.0 { f64::NAN } else { 1.0 }, 1.0, 2.0, C), Err(Error::NonFinite));
    let seen = Cell::new(0.0_f64);
    hankel(0.0).eval(&mut |r| { seen.set(seen.get().max(r)); 1.0 / r }, 1.0, C).unwrap();
    let last = seen.get();
    assert_eq!(hankel(0.0).eval(&mut |r| if r == last { f64::NAN } else { 1.0 / r }, 1.0, C), Err(Error::NonFinite));
    // f is not called beyond the upper limit, where this one is NaN: int_0^1 sqrt(1-r^2) J_0(kr) r dr = (sin k - k cos k)/k^3
    for i in 1..200 {
        let k = 0.37 * f64::from(i);
        for top in [1.0, 0.3, 0.7] {
            let e = hankel(0.0).eval_finite(&mut |r| (1.0 - (r / top) * (r / top)).sqrt(), k, top, C).unwrap();
            let x = k * top;
            assert!((e.value - top * top * (x.sin() - x * x.cos()) / x.powi(3)).abs() < 1e-10, "{k} {top}");
        }
    }
}

#[test]
fn an_oscillating_function_is_not_accepted_by_luck() {
    // int sin(ar) J_0(kr) dr = 1/sqrt(a^2-k^2), int cos(ar) J_0(kr) dr = 0 for a > k. Both were wrong by 1e-3 and 1e-4 and called
    // converged: with pieces of equal length the two rules differed by the same small amount on all of them
    for (sine, a, k, exact, rtol) in [(true, 0.9, 0.3, 0.72_f64.sqrt().recip(), 1e-6), (true, 0.9, 0.3, 0.72_f64.sqrt().recip(), 1e-5), (false, 5.0, 1.0, 0.0, 1e-6)] {
        let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol, ..Options::default() }).unwrap();
        let e = q.eval(&mut |r| if sine { (a * r).sin() / r } else { (a * r).cos() / r }, k, C).unwrap();
        assert!(!e.converged || (e.value - exact).abs() < 10.0 * e.error, "{e:?}");
    }
}

#[test]
fn the_limit_of_calls_holds() {
    for max_evals in [0, 500, 3000] {
        let o = Options { max_evals, ..Options::default() };
        let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap();
        // half waves that pass at once must count, too
        let all = [
            q.eval(&mut |r| r.powf(-0.4), 1.0, C),
            q.eval_finite(&mut |r| (-1e-5 * r).exp(), 1.0, 3.1e5, C),
            q.eval_ogata(&mut |r| r.powf(-1.5), 1.0, C),
            q.eval(&mut |r| (3.0 * r).cos() / r, 1.0, C),
            plain_integral(&mut |r| 1.0 / (1.0 + r), f64::INFINITY, &o, C),
        ];
        for e in all {
            let e = e.unwrap();
            assert!(e.evals <= max_evals + 100 && !e.converged, "{max_evals} {e:?}");
        }
        assert_eq!(q.eval(&mut |r| r.powf(-0.4), 1.0, C).unwrap().error, f64::INFINITY);
    }
}

#[test]
fn fftlog_round_trip_error_follows_its_law() {
    // SPEC.md section 5: the error is eps max(f r^(p-q)) / r^(p-q), not eps f. In 3 dimensions p = 3/2
    let (n, r0) = (1024, 1e-5_f64);
    let d = (1e10_f64).ln() / 1023.0;
    let t = Transform::Radial { dim: 3, norm: Norm::Angular, inverse: false };
    let r: Vec<f64> = (0..n).map(|j| r0 * (f64::from(j) * d).exp()).collect();
    let f: Vec<f64> = r.iter().map(|r| (-r).exp()).collect();
    let o = LogOptions::default();
    let a = log_transform(t, r0, d, &f, &o, C).unwrap();
    let b = log_inverse(t, a.grid[0], d, &a.values, &o, C).unwrap();
    let top = f.iter().zip(&r).fold(0.0_f64, |m, (f, r)| m.max(f * r.powf(1.5)));
    let mut plain = 0.0_f64;
    for ((x, y), r) in b.values.iter().zip(&f).zip(&r) {
        assert!((x - y).abs() * r.powf(1.5) < 50.0 * f64::EPSILON * top);
        plain = plain.max((x - y).abs());
    }
    // the plain error is far above rounding, and the flag does not say so
    assert!(plain > 1e-11 && plain < 1e-6 && !a.aliasing && !b.aliasing);
}

#[test]
fn centres_of_fringes() {
    // a wide envelope: the neighbouring hill is lower by 1e-5 only; at the border the best mirror point may lie outside
    for (c, k) in [(400.2, 2.4), (399.7, 1.7), (400.45, 2.9)] {
        let s: Vec<f64> = (0..800).map(|i| f64::from(i) - c).map(|x| (-x * x / 7200.0).exp() * (1.0 + (k * x).cos())).collect();
        let e = find_center_1d(&s, C).unwrap();
        assert!((e.position - c).abs() < 1e-9 && e.asymmetry < 1e-13, "{c} {e:?}");
    }
    // more hills near the top than are compared by the full sum: the best of them must come first
    let s: Vec<f64> = (0..3200).map(|i| f64::from(i) - 1600.2).map(|x| (-x * x / 1e5).exp() * (1.0 + (2.4 * x).cos())).collect();
    assert!((find_center_1d(&s, C).unwrap().position - 1600.2).abs() < 1e-9);
    for (s, side) in [([5.0, -1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, -1.0, 5.0], 3.0)] {
        let e = find_center_1d(&s, C).unwrap();
        assert!((e.position - side).abs() < 0.3, "{e:?}");
    }
}

#[test]
fn errors_have_a_text() {
    assert_eq!(Error::Domain("x").to_string(), "out of range: x");
    let all = [Error::NonFinite, Error::Length, Error::TooLarge, Error::NotLogarithmic, Error::Singular, Error::Cancelled].map(|e| e.to_string());
    assert!(all.iter().enumerate().all(|(i, a)| !a.is_empty() && !all[..i].contains(a)));
}

#[test]
fn fourier_of_abel_is_hankel() {
    let o = Options::default();
    let mut two = Quadrature::new(Transform::Radial { dim: 2, norm: Norm::Angular, inverse: false }, o).unwrap();
    let mut one = Quadrature::new(Transform::Radial { dim: 1, norm: Norm::Angular, inverse: false }, Options { rtol: 1e-11, ..o }).unwrap();
    for k in [0.0, 0.8, 2.5] {
        let a = two.eval(&mut |r| (-r * r).exp(), k, C).unwrap().value;
        let b = one.eval(&mut |y| abel_transform_fn(&mut |r| (-r * r).exp(), y, f64::INFINITY, &o, C).unwrap().value, k, C).unwrap().value;
        assert!((a - PI * (-k * k / 4.0).exp()).abs() < 1e-14 * 4.0);
        assert!((a - b).abs() < 1e-11);
    }
}

#[test]
fn qdht_energy_and_round_trip() {
    let q = Qdht::new(1.0, 128, 8.0, C).unwrap();
    let f: Vec<f64> = q.r().iter().map(|r| r * (-r * r / 2.0).exp()).collect();
    let t = q.forward(&f, C).unwrap();
    for (a, k) in t.iter().zip(q.k()) {
        assert!((a - k * (-k * k / 2.0).exp()).abs() < 1e-13);
    }
    for (a, b) in q.inverse(&t, C).unwrap().iter().zip(&f) {
        assert!((a - b).abs() < 1e-13);
    }
    let d = q.defect(C).unwrap();
    assert!(d.max < 1e-9 && d.max <= d.frobenius && d.frobenius < 1e-8);
    // Parseval by the weights of the rule: int f^2 r dr = 1/2
    let w = |x: &[f64], z: &[f64], c: f64| -> f64 { x.iter().zip(z).map(|(v, r)| 2.0 * v * v / (c * c * bessel_j(2.0, r * 1.0).unwrap().powi(2))).sum() };
    let zeros: Vec<f64> = q.k().iter().map(|k| k * 8.0).collect();
    assert!((w(&f, &zeros, q.k_max()) - 0.5).abs() < 1e-12 && (w(&t, &zeros, 8.0) - 0.5).abs() < 1e-12);
}

#[test]
fn fftlog_round_trip_and_flags() {
    for n in [2usize, 3, 64, 97, 1000] {
        let p = Fftlog::new(n, 0.05, 0.5, 0.1, 0.3, C).unwrap();
        assert!(p.len() == n && !p.is_empty());
        let a: Vec<f64> = (0..n).map(|j| ((j * j) as f64).sin()).collect();
        let b = p.inverse(&p.forward(&a, C).unwrap(), C).unwrap();
        let e = a.iter().zip(&b).map(|(x, y)| (x - y).abs()).fold(0.0, f64::max);
        assert!(e < 1e-12 * (0.3 * 0.05 * n as f64).exp(), "{n} {e}");
    }
    // the example of section 5: a self-reciprocal function, accurate and without a warning
    let (n, d) = (1024, 0.02);
    let r0 = (-0.5 * 1023.0 * d as f64).exp();
    let t = Transform::Hankel { order: 2.5 };
    let g = |r: f64| r.powf(2.5) * (-r * r / 2.0).exp();
    let f: Vec<f64> = (0..n).map(|j| g(r0 * (f64::from(j) * d).exp())).collect();
    let x = log_transform(t, r0, d, &f, &LogOptions::default(), C).unwrap();
    assert!(!x.aliasing && x.in_ends < 1e-6 && x.out_ends < 1e-6);
    for (k, v) in x.grid.iter().zip(&x.values).filter(|(k, _)| **k > 0.05) {
        assert!((v - g(*k)).abs() < 1e-12);
    }
    // cut off at r = 1: the warning
    let x = log_transform(t, r0, d, &f[..512], &LogOptions::default(), C).unwrap();
    assert!(x.aliasing && x.in_ends > 0.5);
}

/// multipliers whose squares are over or under the range of a double (the values: SciPy 1.18.1's `ifht`)
#[test]
fn fftlog_inverse_of_huge_and_tiny_multipliers() {
    let a = [1.0, 2.0, 3.0, 4.0];
    for (mu, bias, want) in [
        (2000.0, 48.0, [1.4244927044767608e-158, 2.165279659332309e-158, -1.237492041746349e-157, -8.91048680131236e-155]),
        (300.5, 80.0, [1.2461393991315567e-198, 1.669010126433322e-194, -1.1740887718885834e-191, 1.851491884618172e-188]),
        (2000.0, -60.0, [1.317144931482388e203, 1.797328949583235e200, -2.5708392459558606e197, 1.1458043018236795e198]),
    ] {
        let p = Fftlog::new(4, 0.1, mu, 0.0, bias, C).unwrap();
        for (x, y) in p.inverse(&a, C).unwrap().iter().zip(want) {
            assert!((x - y).abs() < 1e-11 * y.abs(), "{mu} {bias}: {x:e} {y:e}");
        }
        for (x, y) in p.inverse(&p.forward(&a, C).unwrap(), C).unwrap().iter().zip(a) {
            assert!((x - y).abs() < 1e-5, "{mu} {bias}: {x} {y}");
        }
    }
}

#[test]
fn centres_and_noise() {
    for i in 0..40 {
        let c = 22.0 + 0.41 * f64::from(i);
        let s: Vec<f64> = (0..61).map(|j| (-(f64::from(j) - c).powi(2) / 8.0).exp() * 1e200).collect();
        let e = find_center_1d(&s, C).unwrap();
        assert!((e.position - c).abs() < 1e-9 && e.asymmetry < 1e-12);
    }
    // sample covariance, fixed generator: 4000 draws of +-1 noise
    let d = AbelInverse::new(AbelMethod::ThreePoint, 12, 0.5, C).unwrap();
    let (mut state, mut sq) = (12345u64, [0.0; 12]);
    for _ in 0..4000 {
        let p: Vec<f64> = (0..12).map(|_| { state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); if state >> 63 == 0 { 1.0 } else { -1.0 } }).collect();
        for (s, v) in sq.iter_mut().zip(d.apply(&p, C).unwrap()) { *s += v * v; }
    }
    for (s, n) in sq.iter().zip(d.noise()) {
        assert!(((s / 4000.0).sqrt() / n - 1.0).abs() < 0.05);
    }
}

#[test]
fn abel_orders() {
    let run = |m: AbelMethod, n: usize| {
        let dr = 5.0 / (n - 1) as f64;
        let f: Vec<f64> = (0..n).map(|i| (-(i as f64 * dr).powi(2)).exp()).collect();
        let p: Vec<f64> = f.iter().map(|v| v * PI.sqrt()).collect();
        AbelInverse::new(m, n, dr, C).unwrap().apply(&p, C).unwrap().iter().zip(&f).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max)
    };
    assert!(run(AbelMethod::ThreePoint, 201) < 3.3e-4 && run(AbelMethod::OnionPeeling, 201) < 9e-4);
    let b = |correct| AbelMethod::Basex { sigma: 0.025, count: 201, q2: 0.0, correct };
    assert!(run(b(false), 201) > 0.1 && run(b(true), 201) < 1e-3);
    // disc of radius 1 on a fine grid: 2 sqrt(1-y^2); a function linear in r is exact
    let r: Vec<f64> = (0..=10).map(|i| f64::from(i) / 10.0).collect();
    let y = [0.0, 0.3, 0.999];
    for (v, y) in abel_forward(&r, &[1.0; 11], &y, Inner::Zero, C).unwrap().iter().zip(y) {
        assert!((v - 2.0 * (1.0 - y * y).sqrt()).abs() < 1e-14);
    }
}

#[test]
fn errors() {
    use Error::*;
    let is_domain = |e: Error| matches!(e, Domain(_));
    let nan = f64::NAN;
    assert_eq!(bessel_j(nan, 1.0), Err(NonFinite));
    assert_eq!(bessel_j(0.0, f64::INFINITY), Err(NonFinite));
    for (v, x) in [(-0.6, 1.0), (1000.5, 1.0), (0.0, -1.0), (-0.2, 0.0)] {
        assert!(is_domain(bessel_j(v, x).unwrap_err()));
    }
    assert!(bessel_zeros(0.0, 0, C) == Ok(vec![]));
    let mut q = hankel(0.0);
    assert_eq!(q.eval(&mut |_| nan, 1.0, C), Err(NonFinite));
    assert_eq!(q.eval_ogata(&mut |_| nan, 1.0, C), Err(NonFinite));
    assert_eq!(q.eval(&mut |r| r, nan, C), Err(NonFinite));
    assert!(is_domain(q.eval(&mut |r| r, -1.0, C).unwrap_err()));
    assert!(is_domain(q.eval_ogata(&mut |r| r, 0.0, C).unwrap_err()));
    assert_eq!(q.eval_finite(&mut |r| r, 1e15, 1.0, C), Err(TooLarge));
    assert!(is_domain(q.eval_finite(&mut |r| r, 1.0, 0.0, C).unwrap_err()));
    assert!(is_domain(hankel(-0.25).eval(&mut |r| (-r).exp(), 0.0, C).unwrap_err()));
    assert_eq!(hankel(2.0).eval(&mut |r| (-r).exp(), 0.0, C).unwrap().value, 0.0);
    for o in [Options { rtol: 0.0, ..Options::default() }, Options { max_panels: 7, ..Options::default() }, Options { tail_from: nan, ..Options::default() }] {
        assert!(is_domain(Quadrature::new(Transform::Spherical { l: 0 }, o).unwrap_err()));
    }
    assert!(is_domain(Quadrature::new(Transform::Radial { dim: 4, norm: Norm::Angular, inverse: false }, Options::default()).unwrap_err()));
    assert!(is_domain(Quadrature::new(Transform::Spherical { l: u32::MAX }, Options::default()).unwrap_err()));
    assert!(is_domain(structure_factor(&mut |_| 1.0, 0.0, 3, 1.0, &Options::default(), C).unwrap_err()));

    assert_eq!(Qdht::new(0.0, 0, 1.0, C).unwrap_err(), Length);
    assert_eq!(Qdht::new(0.0, usize::MAX, 1.0, C).unwrap_err(), TooLarge);
    let h = Qdht::new(0.0, 5, 1.0, C).unwrap();
    assert_eq!(h.forward(&[1.0; 4], C), Err(Length));
    assert_eq!(h.inverse(&[nan; 5], C), Err(NonFinite));
    assert!(is_domain(h.eval_at(&[1.0; 5], 1.1, C).unwrap_err()));
    assert!(is_domain(h.sample(&[0.0, 1.0, 1.0, 2.0], &[0.0; 4]).unwrap_err()));

    assert_eq!(Fftlog::new(0, 0.1, 0.0, 0.0, 0.0, C).unwrap_err(), Length);
    for (dln, mu, bias) in [(0.0, 0.0, 0.0), (-0.1, 0.0, 0.0), (0.1, 1.1e6, 0.0), (0.1, 0.0, 1001.0)] {
        assert!(is_domain(Fftlog::new(8, dln, mu, 0.0, bias, C).unwrap_err()));
    }
    // Gamma((mu+1+q)/2) at 0: pole; Gamma((mu+1-q)/2) at 0: zero multiplier, no inverse
    assert_eq!(Fftlog::new(8, 0.1, 0.0, 0.0, -1.0, C).unwrap_err(), Singular);
    let p = Fftlog::new(8, 0.1, 0.0, 0.0, 1.0, C).unwrap();
    assert!(p.forward(&[1.0; 8], C).is_ok() && p.inverse(&[1.0; 8], C) == Err(Singular));
    assert_eq!(log_grid(&[1.0, 2.0, 3.0]), Err(NotLogarithmic));
    assert_eq!(log_grid(&[1.0, -2.0, 4.0]), Err(NotLogarithmic));
    assert_eq!(log_grid(&[1.0]), Err(Length));
    assert_eq!(log_transform(Transform::Hankel { order: 0.0 }, 1.0, 0.1, &[1.0; 4], &LogOptions { pad: usize::MAX, ..LogOptions::default() }, C).unwrap_err(), TooLarge);

    let f = [1.0; 3];
    assert_eq!(abel_forward(&[0.0, 1.0], &f, &[0.0], Inner::Zero, C), Err(Length));
    assert!(is_domain(abel_forward(&[0.0, 1.0, 1.0], &f, &[0.0], Inner::Zero, C).unwrap_err()));
    assert!(is_domain(abel_forward(&[0.0, 1.0, 2.0], &f, &[-1.0], Inner::Zero, C).unwrap_err()));
    let b = |sigma, count, q2| AbelInverse::new(AbelMethod::Basex { sigma, count, q2, correct: false }, 8, 1.0, C).map(|_| ());
    // more functions than samples and no regularisation
    assert_eq!(b(0.5, 30, 0.0), Err(Singular));
    assert_eq!(b(0.5, 30, 0.1), Ok(()));
    assert_eq!(b(1.0, 0, 0.0), Err(Length));
    assert!(is_domain(b(1.0, 8, -1.0).unwrap_err()) && is_domain(b(0.0, 8, 0.0).unwrap_err()));
    assert_eq!(AbelInverse::new(AbelMethod::OnionPeeling, usize::MAX, 1.0, C).unwrap_err(), TooLarge);
    assert_eq!(find_center_1d(&[1.0, 2.0], C), Err(Length));
    assert!(is_domain(find_center_1d(&[0.0; 5], C).unwrap_err()));
    assert_eq!(find_center_2d(&[0.0; 5], usize::MAX, 2, C), Err(Length));
}

#[test]
fn cancel_reaches_every_long_loop() {
    // stops at the first, second, ... check: each call must end with Cancelled
    let stop: Cancel = &|| true;
    let e = Err(Error::Cancelled);
    let t = Transform::Hankel { order: 0.0 };
    let f = [1.0; 9];
    let r: Vec<f64> = (0..9).map(f64::from).collect();
    assert_eq!(bessel_zeros(0.0, 5, stop).map(|_| ()), e);
    assert_eq!(hankel(0.0).eval(&mut |r| (-r).exp(), 1.0, stop).map(|_| ()), e);
    assert_eq!(hankel(0.0).eval_ogata(&mut |r| (-r).exp(), 1.0, stop).map(|_| ()), e);
    assert_eq!(Qdht::new(0.0, 5, 1.0, stop).map(|_| ()), e);
    assert_eq!(Qdht::new(0.0, 5, 1.0, C).unwrap().defect(stop).map(|_| ()), e);
    assert_eq!(log_transform(t, 1.0, 0.1, &f, &LogOptions::default(), stop).map(|_| ()), e);
    assert_eq!(abel_forward(&r, &f, &r, Inner::Zero, stop).map(|_| ()), e);
    assert_eq!(find_center_1d(&f, stop).map(|_| ()), e);
    for m in [AbelMethod::OnionPeeling, AbelMethod::ThreePoint, AbelMethod::Basex { sigma: 1.0, count: 9, q2: 0.0, correct: true }] {
        let n = Cell::new(0);
        assert_eq!(AbelInverse::new(m, 9, 1.0, &|| { n.set(n.get() + 1); n.get() > 5 }).map(|_| ()), e);
    }
}

#[test]
fn hostile_numbers_do_not_panic() {
    let bad = [0.0, -0.0, 1.0, -1.0, 0.5, 3.0, 1e-320, f64::MIN_POSITIVE, 1e-150, 1e150, 1e300, f64::MAX, -f64::MAX, f64::INFINITY, f64::NAN, 1000.0, -999.5];
    let mut calls = 0;
    let small = Options { max_evals: 3000, max_panels: 12, ..Options::default() };
    for &a in &bad {
        for &b in &bad {
            let _ = bessel_j(a, b);
            let _ = bessel_zeros(a, 2, C);
            for t in [Transform::Hankel { order: a }, Transform::HankelSqrt { order: a }, Transform::Radial { dim: 3, norm: Norm::Ordinary, inverse: true }] {
                if let Ok(mut q) = Quadrature::new(t, small) {
                    let _ = q.eval(&mut |r| b * (-r).exp(), b, C);
                    let _ = q.eval_finite(&mut |r| r.powf(a), b, 3.0, C);
                    let _ = q.eval_ogata(&mut |r| 1.0 / (r - 1.0), b, C);
                }
                let _ = log_transform(t, b, 0.5, &[a, b, 1.0, 2.0], &LogOptions { bias: a, pad: 2, ..LogOptions::default() }, C);
                let _ = log_inverse(t, 1.0, b, &[a, b, 1.0, 2.0], &LogOptions { offset: a, low_ringing: false, ..LogOptions::default() }, C);
            }
            let _ = plain_integral(&mut |r| r.powf(a), b, &small, C);
            let _ = abel_transform_fn(&mut |r| (-r).exp(), a, b, &small, C);
            if let Ok(q) = Qdht::new(a, 3, b, C) {
                let _ = q.forward(&[a, b, 1.0], C);
                let _ = q.sample(&[0.0, 1e-300, 1.0, b], &[a, b, a, b]);
                let _ = q.eval_at(&[a, b, 1.0], a, C);
            }
            let _ = low_ringing_offset(b, a, 0.0, 0.5);
            let _ = log_grid(&[a, b, 1.0]);
            let _ = abel_forward(&[0.0, a, b], &[b, a, 1.0], &[a, b], Inner::Constant, C);
            for q2 in [0.0, a] {
                if let Ok(d) = AbelInverse::new(AbelMethod::Basex { sigma: a, count: 4, q2, correct: true }, 5, b, C) {
                    let _ = d.apply(&[a, b, 1.0, 1.0, 1.0], C);
                }
            }
            let _ = AbelInverse::new(AbelMethod::ThreePoint, 3, b, C);
            let _ = find_center_1d(&[a, b, 1.0, b, a], C);
            let _ = find_center_2d(&[a, b, 1.0, b, a, 0.0, 0.0, 1.0, a], 3, 3, C);
            calls += 1;
        }
    }
    assert_eq!(calls, bad.len() * bad.len());
}

#[test]
fn a_singularity_away_from_zero_is_not_lost() {
    // (1-r^2)^mu on [0, 1], k = 1: 2^mu Gamma(mu+1) J_(mu+1)(1); without a kernel sqrt(pi) Gamma(mu+1)/(2 Gamma(mu+3/2)) (mpmath)
    for (mu, exact, bare) in [(-0.5, 0.841470984807896507, 1.57079632679489662), (-0.75, 1.62166072179798016, 2.62205755429211981), (-0.9, 3.92948620615016340, 5.66154348760787686), (-0.95, 7.76032158705046550, 10.6767246662400211)] {
        for rtol in [1e-3, 1e-6, 1e-9, 1e-13] {
            let o = Options { rtol, ..Options::default() };
            let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap();
            // cut off, or infinite at the end of the range
            let mut cut = |r: f64| if r < 1.0 { ((1.0 - r) * (1.0 + r)).powf(mu) } else { 0.0 };
            let mut open = |r: f64| ((1.0 - r) * (1.0 + r)).powf(mu);
            let all = [
                (q.eval(&mut cut, 1.0, C), exact),
                (q.eval_finite(&mut cut, 1.0, 1.0, C), exact),
                (q.eval_finite(&mut open, 1.0, 1.0, C), exact),
                (plain_integral(&mut open, 1.0, &o, C), bare),
            ];
            for (e, want) in all {
                let e = e.unwrap();
                let d = (e.value - want).abs();
                assert!(3.0 * e.error > d && (!e.converged || d < 10.0 * rtol * want), "{mu} {rtol} {want} {e:?}");
                // what the doubles next to 1 allow is reached, and the estimate stays of use
                assert!(d < 3.0 * want * f64::EPSILON.powf(1.0 + mu).max(0.1 * rtol) && (mu < -0.8 || e.error < want * f64::EPSILON.powf(0.6 * (1.0 + mu)).max(20.0 * rtol)), "{mu} {rtol} {want} {e:?}");
                assert_eq!(e.converged, (mu == -0.5 && rtol > 1e-7) || (mu == -0.75 && rtol > 1e-4), "{mu} {rtol} {e:?}");
            }
        }
    }
    // not integrable: the estimate is larger than the value
    let e = plain_integral(&mut |r| 1.0 / (1.0 - r), 1.0, &Options::default(), C).unwrap();
    assert!(!e.converged && e.error > e.value, "{e:?}");
    // abs(r-c)^mu to the left of c, to the right, or on both sides (0 at c itself), c not a dyadic number
    let mut c = 0.1;
    for i in 0..120 {
        c = (c + 1.0471975511965976) % 1.8 + 0.01;
        for (mu, rtol) in [(-0.3, 1e-6), (-0.5, 1e-9), (-0.7, 1e-6), (-0.9, 1e-6)] {
            let e1 = 1.0 + mu;
            let want = (if i % 3 != 2 { f64::powf(c, e1) } else { 0.0 } + if i % 3 != 1 { f64::powf(2.0 - c, e1) } else { 0.0 }) / e1;
            let mut f = |r: f64| if r == c || (i % 3 == 1 && r > c) || (i % 3 == 2 && r < c) { 0.0 } else { (r - c).abs().powf(mu) };
            let e = plain_integral(&mut f, 2.0, &Options { rtol, ..Options::default() }, C).unwrap();
            let d = (e.value - want).abs();
            assert!((!e.converged || d < 30.0 * rtol * want) && 20.0 * e.error > d && (mu < -0.4 || e.converged), "{c} {mu} {i} {want} {e:?}");
        }
    }
}

#[test]
fn abel_of_a_function_ends_at_its_radius() {
    // sqrt(R^2-r^2) is NaN beyond R: pi/2 (R^2-y^2)
    for top in [1.0_f64, 2.5, 0.3] {
        for i in 0..250 {
            let y = top * f64::from(i) / 250.0;
            let e = abel_transform_fn(&mut |r| (top * top - r * r).sqrt(), y, top, &Options::default(), C).unwrap();
            let want = PI / 2.0 * (top - y) * (top + y);
            assert!(e.converged && (e.value / want - 1.0).abs() < 1e-12, "{top} {y} {e:?}");
        }
    }
    // 1/sqrt(1-r^2), infinite at R: pi for every y. The radii near R are coarser than the variable of integration
    for y in [0.0, 0.3, 0.9, 0.999] {
        for rtol in [1e-4, 1e-13] {
            let e = abel_transform_fn(&mut |r| ((1.0 - r) * (1.0 + r)).powf(-0.5), y, 1.0, &Options { rtol, ..Options::default() }, C).unwrap();
            let d = (e.value - PI).abs();
            assert!(e.converged == (rtol > 1e-5) && d < 1e-5 && e.error > d && e.error < 1e-3 && e.evals < 1_500_000, "{y} {rtol} {e:?}");
        }
    }
    // infinite at r = y: with r = 1 + u^4 the integral is 8 int_0^1 (1+u^4) (2+u^4)^(-1/2) du (mpmath)
    for rtol in [1e-5, 1e-7, 1e-9] {
        let e = abel_transform_fn(&mut |r| (r - 1.0).powf(-0.25), 1.0, 2.0, &Options { rtol, ..Options::default() }, C).unwrap();
        let d = (e.value - ABEL_AT_Y).abs();
        assert!(d < 1e-3 && 3.0 * e.error > d && e.error < 1e-2 && e.converged == (rtol > 1e-6), "{e:?}");
    }
    // two radii that are neighbours
    assert!(abel_transform_fn(&mut |r| r, 1.0, 1.0 + f64::EPSILON, &Options::default(), C).unwrap().value > 0.0);
}

/// `2 int_1^2 (r-1)^(-1/4) r / sqrt(r^2-1) dr`, mpmath, 30 digits.
const ABEL_AT_Y: f64 = 6.42551065835245470;

#[test]
fn ogata_sees_a_core_below_its_first_nodes() {
    // small k: the nodes of both levels miss the core of f, or see it equally badly, and agreed on a wrong value
    let mut gauss = |r: f64| (-r * r / 2.0).exp();
    let mut root = |r: f64| 1.0 / (1.0 + r * r).sqrt();
    let mut both = |r: f64| 1.0 / r + (-r * r / 2.0).exp();
    let run = |rtol, f: &mut dyn FnMut(f64) -> f64, k| Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol, ..Options::default() }).unwrap().eval_ogata(f, k, C).unwrap();
    let accepted = Cell::new(0);
    let check = |e: Estimate, want: f64, tol: f64| {
        assert!(!e.converged || (e.value - want).abs() < tol, "{want} {e:?}");
        accepted.set(accepted.get() + usize::from(e.converged));
    };
    // the reviewer's cases
    check(run(1e-3, &mut gauss, 0.02350526567437858), 0.9997237893959631, 0.03);
    check(run(1e-5, &mut gauss, 0.3863669770540692), (-0.5_f64 * 0.3863669770540692 * 0.3863669770540692).exp(), 3e-4);
    check(run(1e-6, &mut root, 0.001), 999.000499833375, 0.03);
    check(run(1e-6, &mut root, 0.0009122570843425916), 1095.1826804563875, 0.03);
    for i in 0..60 {
        let k = 1e-3 * 1000f64.powf(f64::from(i) / 60.0);
        for rtol in [1e-3, 1e-5, 1e-8, 1e-13] {
            check(run(rtol, &mut root, k), (-k).exp() / k, 30.0 * rtol / k);
            check(run(rtol, &mut both, k), 1.0 / k + (-k * k / 2.0).exp(), 30.0 * rtol / k);
        }
    }
    // the tolerance is relative to the first 20 half waves, not to all nodes, whose sum grows with the level: e^(-k)/k
    for (k, rtol) in [(0.5, 1e-6), (1.0, 1e-8), (1.0, 1e-11)] {
        let (e, want) = (run(rtol, &mut root, k), (-k as f64).exp() / k);
        assert!(e.converged && e.error < 8.0 * rtol * want && (e.value - want).abs() < 8.0 * rtol * want, "{k} {rtol} {e:?}");
    }
    // it still accepts where it can (the count is that of this program)
    assert!(accepted.get() > 200, "{}", accepted.get());
    // two coarse levels agreed by accident: off by 7 %
    check(run(1e-3, &mut root, 5.2570244876215355), (-5.2570244876215355_f64).exp() / 5.2570244876215355, 0.03 / 5.2);
    // the first two levels are not enough, k large: still quick
    let e = run(1e-13, &mut gauss, 3.0);
    assert!(e.converged && (e.value - 0.011108996538242306).abs() < 1e-15 && e.evals < 2000, "{e:?}");
}

#[test]
fn ogata_gives_abel_sums() {
    // int J_1(2r) r dr = 1/4, int J_3(r) r dr = 3, int J_0(r) r^2 dr = -1 as Abel sums: with e^(-er) under the integral and e -> 0 (mpmath). Stated in SPEC.md
    for (order, k, p, sum) in [(1.0, 2.0, 0, 0.25), (3.0, 1.0, 0, 3.0), (0.0, 1.0, 1, -1.0)] {
        let mut q = Quadrature::new(Transform::Hankel { order }, Options { rtol: 1e-7, ..Options::default() }).unwrap();
        let e = q.eval_ogata(&mut |r| r.powi(p), k, C).unwrap();
        assert!(e.converged && (e.value - sum).abs() < 1e-6, "{e:?}");
        assert!(!hankel(order).eval(&mut |r| r.powi(p), k, C).unwrap().converged);
    }
}

#[test]
fn how_far_f_is_called() {
    // SPEC.md section 3: eval up to max(2 pi max(m, 14), j_(v,m)) / k, eval_ogata up to max(20000, 2 pi m) / k
    for (order, m) in [(0.0, 8), (0.0, 20), (0.0, 100), (300.0, 8), (300.0, 20), (1000.0, 100), (1000.0, 1000)] {
        let last = bessel_zeros(order, m, C).unwrap()[m - 1];
        let near = 2.0 * PI * m.max(14) as f64;
        let mut q = Quadrature::new(Transform::Hankel { order }, Options { max_panels: m, ..Options::default() }).unwrap();
        for f in [(|r| 1.0 / r) as fn(f64) -> f64, |r| (-r).exp(), |r| if r < 1.0 { 1.0 } else { 0.0 }] {
            for k in [1.0, 30.0] {
                let mut far = 0.0_f64;
                q.eval(&mut |r| { far = far.max(r); f(r) }, k, C).unwrap();
                assert!(k * far <= near.max(last) * (1.0 + 1e-14), "{order} {m} {far}");
                far = 0.0;
                q.eval_ogata(&mut |r| { far = far.max(r); f(r) }, k, C).unwrap();
                assert!(k * far <= near.max(2e4), "{order} {m} {far}");
            }
        }
    }
}

#[test]
fn a_limit_met_while_refining_gives_a_finite_error() {
    // every piece was seen once: the error is what the rules differ by, and `converged` is false
    let o = Options { max_evals: 2500, ..Options::default() };
    let mut f = |r: f64| (50.0 * r).sin().signum() * (-r).exp();
    let a = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap().eval_finite(&mut f, 1.0, 2.0, C).unwrap();
    let b = plain_integral(&mut f, 2.0, &o, C).unwrap();
    for e in [a, b] {
        assert!(!e.converged && e.error > 0.01 && e.error < 1.0, "{e:?}");
    }
}

#[test]
fn divergence_is_seen_at_high_orders() {
    // the half waves of J_v shrink just above r = v/k whatever f does: orders from 11 on were called convergent for r^(-1/2), from 96 on for 1
    let o = Options { max_panels: 1000, ..Options::default() };
    let all = [(|r: f64| r.powf(-0.5)) as fn(f64) -> f64, |r| r.powf(-0.45), |_| 1.0, |r| r, |r| r * r, |r| r / (1.0 + r)];
    for order in [11.0, 13.0, 100.0, 200.0, 320.0, 500.0, 1000.0] {
        for f in all {
            let e = Quadrature::new(Transform::Hankel { order }, o).unwrap().eval(&mut { f }, 1.0, C).unwrap();
            assert!(!e.converged && e.panels == 1000, "{order} {e:?}");
        }
    }
    assert!(!Quadrature::new(Transform::Spherical { l: 300 }, o).unwrap().eval(&mut |_| 1.0, 1.0, C).unwrap().converged);
    // the part that does not fall takes over beyond the half waves integrated: only the look ahead shows it
    for order in [0.0, 300.0] {
        for f in [(|r| 1.0 / r + 1e-3) as fn(f64) -> f64, |r| (-r).exp() + 1e-12 * r] {
            assert!(!Quadrature::new(Transform::Hankel { order }, Options { max_panels: 2000, ..o }).unwrap().eval(&mut { f }, 1.0, C).unwrap().converged);
        }
    }
    // too small to matter at this tolerance
    let e = hankel(0.0).eval(&mut |r| (-r).exp() + 1e-20, 1.0, C).unwrap();
    assert!(e.converged && (e.value - 0.353_553_390_593_273_8).abs() < 1e-15);
    // convergent ones are still accepted, and early (values: "high order" in values.txt)
    for order in [20.0, 300.0, 1000.0] {
        let e = hankel(order).eval(&mut |r| r.powf(-0.6), 1.0, C).unwrap();
        assert!(e.converged && e.panels < 40, "{order} {e:?}");
    }
}

#[test]
fn sums_that_overflow_accept_nothing() {
    // the integral of the absolute value, the scale of every tolerance, overflowed: any difference was then small enough. The
    // reviewer's three cases gave -1.75e304, 2.62e304 and 5.32e305 instead of 2.99e304, 8.00e302 and 5.67e305
    let mut q = hankel(0.0);
    assert_eq!(q.eval_ogata(&mut |r| 1e308 * (-r).exp(), 14.91726716216628, C), Err(Error::NonFinite));
    assert_eq!(q.eval_ogata(&mut |r| 1e308 * (-r).exp(), 50.0, C), Err(Error::NonFinite));
    assert_eq!(q.eval_ogata(&mut |r| 2.5118864315097773e306 / (1.0 + r * r).sqrt(), 1.2589254117941675, C), Err(Error::NonFinite));
    // without the kernel, on one piece (this used all 4 million calls) and in the sum over the pieces
    let calls = Cell::new(0);
    let mut root = |r: f64| { calls.set(calls.get() + 1); 1.6e308 / (1.0 + r * r).sqrt() };
    assert_eq!(q.eval(&mut root, 1.0, C), Err(Error::NonFinite));
    assert!(calls.get() < 10_000);
    assert_eq!(q.eval_finite(&mut |r| root(r) / 16.0, 1.0, 100.0, C), Err(Error::NonFinite));
    // the size of the whole over the length of a short piece overflows, neither of the two does: the edge was not seen
    let mut edge = |r: f64| if r < 8.594798261676127 { 7.532808653398372e307 / (1.0 + r * r).sqrt() } else { 0.0 };
    let e = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol: 1e-5, ..Options::default() }).unwrap().eval(&mut edge, 198.5761644990286, C);
    assert_eq!(e, Err(Error::NonFinite));
    // the same with room: (1+k^2)^(-3/2), and `eval` where the sum fits
    for (a, e) in [(1e298, q.eval_ogata(&mut |r| 1e298 * (-r).exp(), 14.91726716216628, C)), (1e308, q.eval(&mut |r| 1e308 * (-r).exp(), 14.91726716216628, C))] {
        let e = e.unwrap();
        assert!(e.converged && e.error.is_finite() && (e.value / a - (1.0 + 14.91726716216628_f64.powi(2)).powf(-1.5)).abs() < 1e-15, "{e:?}");
    }
    // amplitudes from 1e302 to 1e308: a wrong value is never accepted. An edge at c that only the look ahead can show; two humps for Ogata's rule
    let mut accepted = [0; 2];
    for i in 0..60 {
        let a = 1e308 * 10f64.powf(-0.1 * f64::from(i));
        for (c, k) in [(100.3, 3.0), (333.0, 1.0), (1000.0, 0.5), (100.3, 0.5), (3.0, 100.0)] {
            let f = |r: f64| if r < c { 1.0 / (1.0 + r * r).sqrt() } else { 0.0 };
            let o = Options { rtol: 1e-9, max_evals: 60_000, ..Options::default() };
            let e = Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap().eval(&mut |r| a * f(r), k, C);
            if let Some(e) = e.ok().filter(|e| e.converged) {
                let want = hankel(0.0).eval_finite(&mut |r| f(r), k, c, C).unwrap().value;
                assert!((e.value / a - want).abs() < 1e-7, "{a:e} {c} {k} {e:?} {want}");
                accepted[0] += 1;
            }
        }
        for k in [1e-3, 0.008, 0.01, 0.05, 0.12589254117941676, 1.0] {
            for rtol in [1e-3, 1e-6] {
                let e = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol, max_evals: 20_000, ..Options::default() }).unwrap().eval_ogata(&mut |r| a * (1.0 / r + (-r * r / 2.0).exp()), k, C);
                if let Some(e) = e.ok().filter(|e| e.converged) {
                    assert!((e.value / a - 1.0 / k - (-k * k / 2.0).exp()).abs() < 50.0 * rtol / k, "{a:e} {k} {e:?}");
                    accepted[1] += 1;
                }
            }
        }
    }
    assert!(accepted[0] > 50 && accepted[1] > 50, "{accepted:?}");
}

#[test]
fn products_that_underflow_and_steps_that_go_back() {
    // k r = 0 in f64: J_v is infinite there for v < 0; the value was 0
    let q = Qdht::new(-0.3, 3, 1e150, C).unwrap();
    assert!(matches!(q.eval_at(&[1.0; 3], 1e-180, C), Err(Error::Domain(_))) && q.eval_at(&[1.0; 3], 1e-170, C).unwrap() > 0.0);
    assert_eq!(Qdht::new(0.3, 3, 1e150, C).unwrap().eval_at(&[1.0; 3], 1e-180, C), Ok(0.0));
    // steps at rounding level: the third point is below the second
    let u = f64::EPSILON;
    assert_eq!(log_grid(&[1.0, 1.0 + 2.0 * u, 1.0 + u, 1.0 + 3.0 * u]), Err(Error::NotLogarithmic));
}

#[test]
fn options_change_every_method() {
    let d = Options::default();
    let hankel0 = |o| Quadrature::new(Transform::Hankel { order: 0.0 }, o).unwrap();
    // shells of width 0.01: found only with max_piece, which acts up to tail_from, or everywhere in a finite range
    let mut shell = |r: f64| if r > 1.0 && r < 1.01 { 1.0 } else { 0.0 };
    let e = hankel0(Options { max_piece: 0.1, tail_from: 2.0, ..d }).eval(&mut shell, 7.0, C).unwrap();
    let exact = (1.01 * bessel_j(1.0, 7.07).unwrap() - bessel_j(1.0, 7.0).unwrap()) / 7.0;
    assert!(e.converged && (e.value - exact).abs() < 1e-14, "{e:?}");
    let mut other = |r: f64| if r > 1.24 && r < 1.25 { 1.0 } else { 0.0 };
    assert_eq!(plain_integral(&mut other, 2.0, &d, C).unwrap().value, 0.0);
    let e = plain_integral(&mut other, 2.0, &Options { max_piece: 0.1, ..d }, C).unwrap();
    assert!(e.converged && (e.value - 0.01).abs() < 1e-14, "{e:?}");
    let e = plain_integral(&mut |r| shell(r - 20.0), f64::INFINITY, &Options { max_piece: 0.1, tail_from: 25.0, ..d }, C).unwrap();
    assert!((e.value - 0.01).abs() < 1e-13, "{e:?}");
    // a plain integral goes to r = 2^40 at least, with tail_from further
    let mut far = |r: f64| (-r).exp() + if r > 1e13 && r < 2e13 { 1.0 } else { 0.0 };
    let e = plain_integral(&mut far, f64::INFINITY, &Options { tail_from: 1e14, ..d }, C).unwrap();
    assert!((e.value / 1e13 - 1.0).abs() < 1e-11, "{e:?}");
    // each level of Ogata's rule goes on up to tail_from, although f is 0 from r = 39 on (its look ahead goes further in both cases)
    let calls = |tail_from| hankel0(Options { tail_from, ..d }).eval_ogata(&mut |r| (-r * r / 2.0).exp(), 3.0, C).unwrap().evals;
    assert!(calls(60.0) > calls(0.0) + 50);
}

#[test]
fn error_has_all_its_parts() {
    // the spread of the extrapolated values: 1/r at a loose tolerance, where rules and rounding give much less
    let e = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol: 1e-4, ..Options::default() }).unwrap().eval(&mut |r| 1.0 / r, 1.0, C).unwrap();
    assert!(e.converged && e.error > (e.value - 1.0).abs() && e.error > 1e-7 && e.error < 1e-3, "{e:?}");
    // at max_panels: the last half wave, int abs(J_0) r dr between the zeros 19 and 20 = j abs(J_1(j)) at both (mpmath)
    let e = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { max_panels: 20, ..Options::default() }).unwrap().eval(&mut |_| 1.0, 1.0, C).unwrap();
    let wave = 12.409_051_435_750_839;
    assert!(!e.converged && (e.error / wave - 1.0).abs() < 1e-3, "{e:?}");
}

#[test]
fn aliasing_looks_at_both_sides() {
    // in_ends and out_ends far apart, the tolerance between them
    let r0 = (-6.35f64).exp();
    for (order, bias, input_larger) in [(0.0, -0.3, false), (1.0, 0.2, true)] {
        let f: Vec<f64> = (0..128).map(|j| r0 * (0.1 * f64::from(j)).exp()).map(|r| r.powf(order) * (-r * r / 2.0).exp()).collect();
        let run = |alias_tol| log_transform(Transform::Hankel { order }, r0, 0.1, &f, &LogOptions { bias, alias_tol, ..LogOptions::default() }, C).unwrap();
        let x = run(1.0);
        assert!(!x.aliasing && x.in_ends.max(x.out_ends) > 10.0 * x.in_ends.min(x.out_ends) && (x.in_ends > x.out_ends) == input_larger, "{x:?}");
        assert!(run((x.in_ends * x.out_ends).sqrt()).aliasing);
        assert!(!run(2.0 * x.in_ends.max(x.out_ends)).aliasing);
    }
}

#[test]
fn an_edge_on_a_seam_of_the_look_ahead_is_seen() {
    let radial = |dim, rtol| Quadrature::new(Transform::Radial { dim, norm: Norm::Angular, inverse: false }, Options { rtol, ..Options::default() }).unwrap();
    let mut cone = |r: f64| (1.0 - r).max(0.0);
    let mut bowl = |r: f64| (1.0 - r * r).max(0.0);
    // k = n pi, a half wave of the kernel ends where f ends: cosine and sine integrals in closed form. All pieces of one look saw a smooth f
    for n in 10..=80 {
        let k = f64::from(n) * PI;
        let (s, c) = k.sin_cos();
        let all = [
            (1, true, 2.0 * (1.0 - c) / k.powi(2)),
            (1, false, 4.0 * (s - k * c) / k.powi(3)),
            (3, true, 4.0 * PI * (2.0 * (1.0 - c) - k * s) / k.powi(4)),
            (3, false, 8.0 * PI * ((3.0 - k * k) * s - 3.0 * k * c) / k.powi(5)),
        ];
        for (dim, first, want) in all {
            for rtol in [1e-13, 1e-9] {
                let e = radial(dim, rtol).eval(if first { &mut cone } else { &mut bowl }, k, C).unwrap();
                assert!(e.converged && (e.value - want).abs() < 1e-14 + 0.1 * rtol, "{dim} {first} {n} {rtol} {e:?} {want}");
            }
        }
    }
    // the review's cases again as fixed numbers (mpmath, 30 digits)
    for (dim, first, n, want) in [(1, true, 29.0, 4.81908126717421029e-4), (1, false, 29.0, 4.81908126717421029e-4), (1, true, 58.0, 0.0), (1, false, 58.0, -1.20477031679355257e-4), (3, false, 36.0, -4.60841541397950033e-7), (3, false, 38.0, -3.71216470482705168e-7)] {
        let e = radial(dim, 1e-13).eval(if first { &mut cone } else { &mut bowl }, n * PI, C).unwrap();
        assert!(e.converged && (e.value - want).abs() < 1e-14, "{dim} {n} {e:?}");
    }
    let e = structure_factor(&mut |r| 1.0 + bowl(r), 1e4, 3, 36.0 * PI, &Options::default(), C).unwrap();
    assert!(e.converged && (e.value - 1.0 + 4.60841541397950033e-3).abs() < 1e-11, "{e:?}");
    // near a seam, and at a place inside a piece where the two rules agree by accident (mpmath): 100 % wrong before
    let e = radial(3, 1e-7).eval(&mut |r| bowl(r).powi(2), 47.11944059220106, C).unwrap();
    assert!((e.value + 2.02674151378170228e-5).abs() < 1e-9, "{e:?}");
    for (n, want) in [(16.082011589736094, -4.87604186922150573e-4), (18.84135970315143, 1.16574280220096038e-4)] {
        let e = radial(2, 1e-5).eval(&mut bowl, n * PI, C).unwrap();
        assert!((e.value - want).abs() < 1e-6, "{n} {e:?}");
    }
    // Ogata's rule: its look at f begins at the seventh node, near which f ends here (mpmath). Accepted with 0.40426 and -0.26022 before
    let ogata = |order, f: &mut dyn FnMut(f64) -> f64| Quadrature::new(Transform::Hankel { order }, Options { rtol: 1e-3, ..Options::default() }).unwrap().eval_ogata(f, 1.0, C).unwrap();
    let e = ogata(1.0, &mut |r| bowl(r / 1.9990857834208111));
    assert!(!e.converged || (e.value - 0.428585744404423096).abs() < 0.01, "{e:?}");
    let e = ogata(0.0, &mut |r| cone(r / 6.775875916402714));
    assert!(!e.converged || (e.value + 0.160370745728716224).abs() < 0.03, "{e:?}");
}

#[test]
fn a_corner_that_deceives_both_rules_is_not_accepted() {
    // the inputs of the review of round 6 and three of ours for k = 0: the two rules agree by accident on the piece with the corner, and
    // the value was off by 2e-10 to 1.5e-3 with `converged = true`. The exact values are closed forms
    let semi = |a: f64, r: f64| if r < a { ((a - r) * (a + r)).sqrt() } else { 0.0 };
    let radial = |dim, o| Quadrature::new(Transform::Radial { dim, norm: Norm::Angular, inverse: false }, o).unwrap();
    for (case, a, rtol) in [
        (0, 1.2444081546966768, 1e-5), (0, 1.7555582411506436, 1e-6), (0, 0.5611090450848351, 1e-8), (0, 1.7565563742540642, 1e-13),
        (1, 1.34461828100402, 1e-6), (1, 0.8831932117042405, 1e-13), (2, 0.8483208792258523, 1e-6),
        (3, 0.31111, 1e-6), (4, 1.60783, 1e-6), (4, 0.09765, 1e-13), (5, 1.60783, 1e-6), (5, 0.16405, 1e-13),
    ] {
        let o = Options { rtol, ..Options::default() };
        let (e, want) = match case {
            0 => (plain_integral(&mut |r| (r - a).abs(), 2.0, &o, C), (a * a + (2.0 - a) * (2.0 - a)) / 2.0),
            1 => (abel_transform_fn(&mut |r| semi(1.0, r), a / 2.0, 2.0, &o, C), PI / 2.0 * (1.0 - a * a / 4.0)),
            2 => (plain_integral(&mut |r| semi(a, r), 2.0, &o, C), PI / 4.0 * a * a),
            3 => (radial(1, o).eval(&mut |r| (a - r).max(0.0), 0.0, C), a * a),
            4 => (radial(2, o).eval(&mut |r| semi(a, r), 0.0, C), 2.0 * PI / 3.0 * a * a * a),
            _ => (radial(2, o).eval_finite(&mut |r| semi(a, r), 0.0, 2.0, C), 2.0 * PI / 3.0 * a * a * a),
        };
        let e = e.unwrap();
        let d = (e.value - want).abs();
        assert!(d <= 30.0 * rtol * want || !e.converged && e.error > 0.9 * d && e.error < 0.01 * want, "{case} {a} {rtol} {e:?} {want}");
    }
    // the advice of SPEC.md: split at the corner
    let (a, o) = (1.7555582411506436, Options { rtol: 1e-6, ..Options::default() });
    let left = plain_integral(&mut |r| a - r, a, &o, C).unwrap();
    let right = plain_integral(&mut |t| t, 2.0 - a, &o, C).unwrap();
    assert!(left.converged && right.converged && (left.value + right.value - 1.570868255770654).abs() < 1e-14);
}

#[test]
fn the_second_look_keeps_the_limits() {
    let o = Options::default();
    let mut f = |r: f64| (-r).exp();
    let want = 1.0 - (-2.0_f64).exp();
    let all = plain_integral(&mut f, 2.0, &o, C).unwrap();
    assert!(all.converged && (all.value - want).abs() < 1e-15);
    // a limit met in the second look: the first has seen the whole range, so `error` is finite, but nothing is confirmed
    for max_evals in [all.evals / 2 + 150, all.evals - 150] {
        let e = plain_integral(&mut f, 2.0, &Options { max_evals, ..o }, C).unwrap();
        assert!(!e.converged && e.error < 1e-13 && (e.value - want).abs() < 1e-15 && e.evals <= max_evals + 100, "{e:?}");
    }
    // the review's case: the first look ends beyond the limit, and the second one began all the same: 131 more calls. Its places of the corner, all limits
    for max_evals in (0..2400).step_by(7).chain([2113]) {
        for a in [0.3159, 1.2] {
            let mut calls = 0;
            let e = plain_integral(&mut |r| { calls += 1; (r - a).abs() }, 2.0, &Options { max_evals, rtol: 1e-6, ..o }, C).unwrap();
            assert!(calls == e.evals && calls <= max_evals + 100 && (max_evals > 2113 || !e.converged), "{max_evals} {a} {e:?}");
            let e = abel_transform_fn(&mut |r| (r - a).abs(), 0.1, f64::INFINITY, &Options { max_evals, rtol: 1e-6, ..o }, C).unwrap_or(all);
            assert!(e == all || e.evals <= max_evals + 100, "{max_evals} {a} {e:?}");
        }
    }
    // each look has its own sum of absolute values: the two together would overflow
    let e = plain_integral(&mut |r| 0.8e308 * (-r / 1.5).exp(), f64::INFINITY, &o, C).unwrap();
    assert!(e.converged && (e.value / 1.2e308 - 1.0).abs() < 1e-14);
}

#[test]
fn a_kernel_that_underflows_is_not_trusted() {
    // the inputs of the review of round 7, then two of ours: only the product f J underflows, and only the integral before its factor
    // k^(-1/2). J_v(kr) or the product is subnormal or 0 where it matters, the same for both rules: all seven were wrong by 23 % and more, or
    // to 4 digits, with `converged = true`. Exact values: a 2F1 by mpmath, 50 digits
    let sqrt = Transform::HankelSqrt { order: 3.5 };
    for (transform, a, l, k, rtol, want) in [
        (Transform::Hankel { order: 3.5 }, 1e200, 1.0, 5.275698277092563e-94, 1e-13, 1.34148973335809231e-127),
        (Transform::Spherical { l: 2 }, 1e200, 1.0, 2.8605396061291164e-131, 1e-13, 1.30922989411733124e-61),
        (Transform::Spherical { l: 2 }, 1.0, 1.0, 1.7782794100389227e-129, 1e-13, 5.05964425626940661e-258),
        (Transform::Hankel { order: 300.0 }, 1e200, 1.0, 0.06184194656131465, 1e-3, 2.68201597219747066e-251),
        (sqrt, 1e-213, 1e100, 1e-145, 1e-3, 1.82373613897797745e-294),
        (Transform::Spherical { l: 0 }, 1e-60, 1e-60, 1e-150, 1e-13, 2e-240),
    ] {
        let mut q = Quadrature::new(transform, Options { rtol, ..Options::default() }).unwrap();
        let mut f = |r: f64| a * (-r / l).exp();
        // the part of the integral beyond 60 l is below 1e-6 of it, and for order 300 all of it
        for (e, near) in [(q.eval(&mut f, k, C).unwrap(), 0.0), (q.eval_finite(&mut f, k, 60.0 * l, C).unwrap(), if a == 1e200 && k > 1e-3 { 1.0 } else { 1e-6 })] {
            assert!(!e.converged && e.error >= (e.value - want).abs() - near * want, "{transform:?} {k} {e:?} {want}");
        }
        assert!(!q.eval_ogata(&mut f, k, C).unwrap().converged);
    }
    // the lost part in `error`: 2^-1022 int e^-r r^(3/2) dr sqrt(pi/(2k)), here for the whole range (mpmath). A piece that is cut
    // counts again with its parts, so `error` is 2 to 2.5 times as large
    let k = 1.7782794100389227e-129;
    let mut q = Quadrature::new(Transform::Spherical { l: 2 }, Options::default()).unwrap();
    for e in [q.eval(&mut |r| (-r).exp(), k, C).unwrap(), q.eval_finite(&mut |r| (-r).exp(), k, 60.0, C).unwrap()] {
        assert!(e.error > 8.79104634647932e-244 && e.error < 4.0 * 8.79104634647932e-244, "{e:?}");
    }
    // the same underflow close to 0, where it does not matter: high orders converge as before (mpmath)
    for (order, k, want) in [(300.0, 1.0, 2.2100805122398714e-113), (30.0, 0.01, 2.88464243223409458e-68), (1000.0, 2.0, 2.05865667450548725e-207)] {
        let e = hankel(order).eval(&mut |r| (-r).exp(), k, C).unwrap();
        assert!(e.converged && (e.value / want - 1.0).abs() < 1e-11, "{order} {k} {e:?}");
    }
}

#[test]
fn basex_near_the_edge() {
    // f = 1 - r^2, F = 4/3 (1-y^2)^(3/2), n samples, dr = 1/n. The numbers are those of a second program from the formulas of SPEC.md
    // (check/basex_edge.py, NumPy): the corrected operator is 2 to 6 times too large near the edge, the published one is not
    for (n, sigma, count, q2, i, corrected, plain, noise) in [
        (100, 1.0, 101, 5.0, 97, 0.1409065758, 0.0553405938, 0.14546349),
        (100, 1.0, 101, 1.0, 97, 0.1702380345, 0.0549139016, 0.18307704),
        (100, 2.0, 52, 5.0, 96, 0.1811044003, 0.0733493429, 0.07741829),
        (100, 2.0, 54, 5.0, 94, 0.4112089119, 0.1014062612, 0.13148088),
        (200, 2.0, 104, 1.0, 192, 0.4381081072, 0.0704649411, 0.18788432),
    ] {
        let dr = 1.0 / n as f64;
        let y = |j: usize| j as f64 * dr;
        let p: Vec<f64> = (0..n).map(|j| 4.0 / 3.0 * (1.0 - y(j) * y(j)).powf(1.5)).collect();
        let run = |correct| {
            let d = AbelInverse::new(AbelMethod::Basex { sigma: sigma * dr, count, q2: q2 * dr * dr, correct }, n, dr, C).unwrap();
            (d.apply(&p, C).unwrap(), d.noise().iter().map(|v| v * dr).collect::<Vec<_>>())
        };
        let ((a, z), (b, _)) = (run(true), run(false));
        let f = 1.0 - y(i) * y(i);
        assert!((a[i] - corrected).abs() < 1e-8 && (b[i] - plain).abs() < 1e-8 && (z[i] - noise).abs() < 1e-7, "{n} {count} {} {} {}", a[i], b[i], z[i]);
        // the noise there is smaller than at r = 0: no warning
        assert!(a[i] > 2.0 * f && (b[i] / f - 1.0).abs() < 0.13 && z[i] < z[0]);
    }
    // a row that would get a factor above 10 (16.6 and 11.4 in the last row here) stays as it is. dr = 1, numbers of the same program
    let p: Vec<f64> = (0..5).map(|j| f64::from(j) / 5.0).map(|y| 20.0 / 3.0 * (1.0 - y * y).powf(1.5)).collect();
    for (sigma, count, q2, value, noise) in [(1.5, 6, 0.5, 0.126670312194, 0.129466313966), (1.0, 8, 5.0, 0.121895194816, 0.076977659219)] {
        let d = AbelInverse::new(AbelMethod::Basex { sigma, count, q2, correct: true }, 5, 1.0, C).unwrap();
        assert!((d.apply(&p, C).unwrap()[4] - value).abs() < 1e-11 && (d.noise()[4] - noise).abs() < 1e-11, "{sigma} {d:?}");
    }
}

#[test]
fn basex_without_regularisation_takes_n_functions_at_most() {
    // X X^T has rank n at most. For sigma = dr all n work with count = n (SPEC.md section 6)
    for n in [3, 8, 20, 50] {
        let run = |sigma, count| AbelInverse::new(AbelMethod::Basex { sigma, count, q2: 0.0, correct: false }, n, 1.0, C).map(|_| ());
        assert_eq!(run(1.0, n), Ok(()));
        for sigma in [1.0, 2.0] {
            for more in 1..4 {
                assert_eq!(run(sigma, n + more), Err(Error::Singular), "{n} {sigma} {more}");
            }
        }
    }
}

#[test]
fn ogata_at_a_loose_tolerance_gives_too_small_an_error() {
    // stated in SPEC.md section 3: the value is good to about rtol, `error` is 134 times too small. Closed form: g(w) = w^4 k e^(-(wk)^2/2)
    let (w, h, k) = (1.2866694154562455_f64, 0.9378140763992275, 1.8898620420630463_f64);
    let mut f = |r: f64| r * ((-r * r / (2.0 * w * w)).exp() + h * (-r * r / (0.32 * w * w)).exp());
    let g = |w: f64| w.powi(4) * k * (-0.5 * (w * k).powi(2)).exp();
    let want = g(w) + h * g(0.4 * w);
    let q = |rtol| Quadrature::new(Transform::Hankel { order: 1.0 }, Options { rtol, ..Options::default() }).unwrap();
    let e = q(1e-3).eval_ogata(&mut f, k, C).unwrap();
    let d = (e.value - want).abs();
    assert!(e.converged && d < 1e-3 * want && d > 50.0 * e.error, "{e:?} {want}");
    let e = q(1e-13).eval_ogata(&mut f, k, C).unwrap();
    assert!(e.converged && (e.value - want).abs() <= e.error && (e.value - want).abs() < 1e-14, "{e:?} {want}");
}

#[test]
fn defaults_and_limits() {
    // as SPEC.md states them
    assert_eq!(Options::default(), Options { rtol: 1e-13, tail_from: 0.0, max_piece: f64::INFINITY, max_evals: 4_000_000, max_panels: 10_000 });
    assert_eq!(LogOptions::default(), LogOptions { bias: 0.0, offset: 0.0, low_ringing: true, pad: 0, alias_tol: 1e-6 });
    assert_eq!(NU_MAX, 1000.0);
    assert!(!never());
}

#[test]
fn structure_and_pair_in_every_dimension() {
    // closed forms: the transform of e^-r is 2/(1+k^2), 2 pi (1+k^2)^(-3/2), 8 pi (1+k^2)^(-2) in 1, 2, 3 dimensions; back with (2 pi)^(-d)
    let (o, rho, k) = (Options::default(), 0.05, 1.5_f64);
    let q = 1.0 + k * k;
    for (dim, t) in [(1, 2.0 / q), (2, 2.0 * PI * q.powf(-1.5)), (3, 8.0 * PI / (q * q))] {
        let s = structure_factor(&mut |r| 1.0 - (-r).exp(), rho, dim, k, &o, C).unwrap();
        let g = pair_correlation(&mut |k| 1.0 - (-k).exp(), rho, dim, k, &o, C).unwrap();
        assert!(s.converged && (s.value - (1.0 - rho * t)).abs() < 1e-14, "{dim} {s:?}");
        let back = 1.0 - t / rho / (2.0 * PI).powi(dim as i32);
        assert!(g.converged && (g.value - back).abs() < 1e-13, "{dim} {g:?} {back}");
    }
}

#[test]
fn cancel_reaches_the_other_functions() {
    let stop: Cancel = &|| true;
    let e = Err(Error::Cancelled);
    let (o, t) = (Options::default(), Transform::Hankel { order: 0.0 });
    let mut f = |r: f64| (-r).exp();
    assert_eq!(hankel(0.0).eval_finite(&mut f, 1.0, 2.0, stop).map(|_| ()), e);
    assert_eq!(hankel(0.0).eval(&mut f, 0.0, stop).map(|_| ()), e);
    assert_eq!(plain_integral(&mut f, 2.0, &o, stop).map(|_| ()), e);
    assert_eq!(abel_transform_fn(&mut f, 0.5, 2.0, &o, stop).map(|_| ()), e);
    assert_eq!(structure_factor(&mut f, 0.1, 3, 1.0, &o, stop).map(|_| ()), e);
    assert_eq!(pair_correlation(&mut f, 0.1, 3, 1.0, &o, stop).map(|_| ()), e);
    assert_eq!(Fftlog::new(8, 0.1, 0.0, 0.0, 0.0, stop).map(|_| ()), e);
    assert_eq!(log_inverse(t, 1.0, 0.1, &[1.0; 9], &LogOptions::default(), stop).map(|_| ()), e);
    assert_eq!(find_center_2d(&[1.0; 9], 3, 3, stop).map(|_| ()), e);
}

#[test]
fn sizes_have_no_limit_of_their_own() {
    // just above what used to be refused, against what is known there
    // McMahon: j_(0,n) = b + 1/(8b) - 31/(384 b^3), b = (n - 1/4) pi
    let z = bessel_zeros(0.0, 200_001, C).unwrap();
    let b = (200_001.0 - 0.25) * PI;
    assert!((z[200_000] - (b + 0.125 / b)).abs() < 1e-9);
    // int_0^1 J_0(kr) r dr = J_1(k)/k over 200000 half waves; the default limit of calls ends it before
    let (k, mut f) = (2e5 * PI, |_: f64| 1.0);
    assert!(!hankel(0.0).eval_finite(&mut f, k, 1.0, C).unwrap().converged);
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol: 1e-9, max_evals: usize::MAX, ..Options::default() }).unwrap();
    let e = q.eval_finite(&mut f, k, 1.0, C).unwrap();
    assert!(e.converged && (e.value - bessel_j(1.0, k).unwrap() / k).abs() < 1e-12, "{e:?}");
    // e^(-r^2/2) is its own transform; 2^20 + 1 points
    let n = (1 << 20) + 1;
    let dln = 50.0 / n as f64;
    let f: Vec<f64> = (0..n).map(|j| { let r = (-25.0 + j as f64 * dln).exp(); (-0.5 * r * r).exp() }).collect();
    let t = log_transform(Transform::Hankel { order: 0.0 }, (-25.0_f64).exp(), dln, &f, &LogOptions { bias: -0.5, ..LogOptions::default() }, C).unwrap();
    for j in (n / 2 - 1000..n / 2 + 50_000).step_by(997) {
        assert!((t.values[j] - (-0.5 * t.grid[j] * t.grid[j]).exp()).abs() < 1e-9, "{j} {} {}", t.grid[j], t.values[j]);
    }
}

#[test]
fn larger_operators_agree_with_the_forward_transform() {
    // f = (1-r^2)^2 and its Abel transform; above 2048 samples
    let n = 2200;
    let q = |i: usize| { let r = i as f64 / n as f64; 1.0 - r * r };
    let p: Vec<f64> = (0..n).map(|i| 16.0 / 15.0 * q(i).powf(2.5)).collect();
    let d = AbelInverse::new(AbelMethod::OnionPeeling, n, 1.0 / n as f64, C).unwrap().apply(&p, C).unwrap();
    assert!(d.iter().enumerate().all(|(i, v)| (v - q(i) * q(i)).abs() < 1e-3));
}

#[test]
fn the_mean_can_be_left_out() {
    let a = [1.0, 2.0, 4.0, 5.0, 3.0, 0.5];
    // bias -1 at order 0: a pole at frequency 0; bias 1: a zero there
    for (bias, singular) in [(-1.0, (true, false)), (1.0, (false, true)), (0.2, (false, false))] {
        let p = Fftlog::without_the_mean(6, 0.1, 0.0, 0.2, bias, C).unwrap();
        assert_eq!(p.singular(), singular);
        // the product of both directions is the projection that takes the weighted mean out
        let b = p.inverse(&p.forward(&a, C).unwrap(), C).unwrap();
        let w: Vec<f64> = (0..6).map(|j| (-bias * 0.1 * (j as f64 - 2.5)).exp()).collect();
        let mean = if bias == 0.2 { 0.0 } else { a.iter().zip(&w).map(|(a, w)| a * w).sum::<f64>() / 6.0 };
        for ((b, a), w) in b.iter().zip(&a).zip(&w) {
            assert!((b - (a - mean / w)).abs() < 1e-12);
        }
    }
    let p = Fftlog::new(3, 0.1, 0.0, 0.0, 0.3, C).unwrap();
    assert!(p.unchecked(&[1.0, f64::INFINITY, 1.0], false, C).unwrap().iter().all(|v| v.is_nan()));
    // one sample: the multiplier at frequency 0, 2^q Gamma((mu+1+q)/2)/Gamma((mu+1-q)/2), = 1 without a bias
    assert!((Fftlog::new(1, 0.1, 0.5, 0.3, 0.0, C).unwrap().forward(&[2.0], C).unwrap()[0] - 2.0).abs() < 1e-14);
}

#[test]
fn a_plan_from_its_parts() {
    let q = Qdht::new(0.5, 6, 2.0, C).unwrap();
    let v = |x: &[f64]| x.to_vec();
    let p = Qdht::from_parts(0.5, 2.0, q.k_max(), v(q.r()), v(q.k()), v(q.weights()), v(q.matrix())).unwrap();
    let f = [1.0, 0.5, 0.2, 0.1, 0.0, 0.3];
    assert_eq!(p.forward(&f, C), q.forward(&f, C));
    assert_eq!(p.eval_at(&f, 0.7, C), q.eval_at(&f, 0.7, C));
    assert_eq!(Qdht::from_parts(0.5, 2.0, 1.0, vec![1.0], vec![1.0], vec![1.0], vec![]).unwrap_err(), Error::Length);
}

#[test]
fn cancel_reaches_the_applications_too() {
    let stop: Cancel = &|| true;
    let e = Err(Error::Cancelled);
    let q = Qdht::new(0.0, 3, 1.0, C).unwrap();
    assert_eq!(q.forward(&[1.0; 3], stop), e);
    assert_eq!(q.inverse(&[1.0; 3], stop), e);
    assert_eq!(q.eval_at(&[1.0; 3], 0.5, stop).map(|v| vec![v]), e);
    assert_eq!(Fftlog::new(8, 0.1, 0.0, 0.0, 0.0, C).unwrap().forward(&[1.0; 8], stop), e);
    assert_eq!(AbelInverse::new(AbelMethod::ThreePoint, 4, 1.0, C).unwrap().apply(&[1.0; 4], stop), e);
}

/// One point off by 1e-4 of a step: a transform on that grid would be off as well.
#[test]
fn a_grid_a_little_off_is_refused() {
    let mut r: Vec<f64> = (0..20).map(|j| (0.1 * f64::from(j)).exp()).collect();
    assert!(log_grid(&r).is_ok());
    r[7] *= 1.0 + 1e-5;
    assert_eq!(log_grid(&r), Err(Error::NotLogarithmic));
}

/// J_n where J_0 is nearly 0 and nothing can be normalised by it. The values are sums of the power series in fractions, at these doubles.
#[test]
fn bessel_at_zeros_of_the_first_order() {
    for (n, x, want) in [
        (40.0, 30.634606468431972, 0.0006317830527419816),
        (60.0, 30.634606468431972, 2.909293667452591e-13),
        (60.0, 49.482609897397815, 0.0007319796967130794),
    ] {
        let v = bessel_j(n, x).unwrap();
        assert!((v / want - 1.0).abs() < 1e-12, "{n} {x}: {v:e} instead of {want:e}");
    }
}

/// The padding goes on with the ratio of the last two samples, also where their product is below all doubles.
#[test]
fn tiny_samples_are_padded_like_others() {
    let sample = |j: i32| (1.0 + (0.4 * f64::from(j - 20)).exp()).powi(-2);
    let o = LogOptions { pad: 32, ..LogOptions::default() };
    let run = |c: f64| {
        let f: Vec<f64> = (0..64).map(|j| c * sample(j)).collect();
        log_transform(Transform::Hankel { order: 0.0 }, (-4.0f64).exp(), 0.2, &f, &o, C).unwrap().values
    };
    let (one, tiny) = (run(1.0), run(0.5f64.powi(600)));
    for (a, b) in one.iter().zip(&tiny) {
        assert!((a - b * 2f64.powi(600)).abs() <= 1e-12 * one[0].abs(), "{a:e} {b:e}");
    }
}
