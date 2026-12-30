//! Both forms against the certificate: every value within its bound.
mod common;
use common::*;
use int_barycentric::*;
use int_barycentric_check as check;

/// Points of every sort for nodes x: random, next to a node, on a node, far away.
fn points(x: &[f64], r: &mut Rng) -> Vec<f64> {
    let wide = x.iter().fold(0f64, |a, x| a.max(x.abs()));
    let mut at: Vec<f64> = (0..8).map(|_| r.unit() * wide).collect();
    for _ in 0..3 {
        let a = x[r.below(x.len())];
        at.extend([a, a.next_up(), a.next_down(), a + wide * 1e-9, a - wide * 1e-14]);
    }
    at.extend([wide * 3.0, -wide * 1e5, 0.0]);
    at.retain(|a| a.is_finite());
    at
}

/// The largest share of a bound that is reached, over both forms.
fn run<T: Number>(x: &[T], f: &[T], columns: usize, at: &[T]) -> [f64; 2] {
    let p = lagrange(x, f, columns);
    FORMS.map(|form| {
        let e = p.evaluate(at, form, ALL, &mut go()).unwrap();
        assert_eq!((e.columns, e.lebesgue.len()), (columns, at.len()));
        assert!(e.lebesgue.iter().all(|l| *l >= 1.0));
        let r = certify(x, &vec![1; x.len()], f, columns, at, 0, &e.values, &e.bounds);
        if form == Form::First {
            assert_eq!((r.unknown, e.suspect), (0, 0));
        }
        r.share
    })
}

#[test]
fn within_the_bounds() {
    let mut r = Rng(2);
    let mut most = [0f64; 2];
    for round in 0..60 {
        let n = 1 + r.below(24);
        let x: Vec<f64> = match round % 3 {
            0 => (0..n).map(|_| r.unit()).collect(),
            1 => (0..n).map(|j| (j % 3) as f64 + (j / 3) as f64 * 1e-12).collect(),
            _ => (0..n).map(|j| j as f64 / n as f64).collect(),
        };
        let columns = 1 + r.below(3);
        let f: Vec<f64> = (0..n * columns).map(|_| if r.below(5) == 0 { 0.0 } else { r.unit() }).collect();
        let at = points(&x, &mut r);
        let s = run(&x, &f, columns, &at);
        most = [most[0].max(s[0]), most[1].max(s[1])];
    }
    // the bounds are bounds, and not idle ones
    assert!(most.iter().all(|m| (0.1..=1.0).contains(m)), "{most:?}");
}

#[test]
fn complex() {
    let mut r = Rng(3);
    for round in 0..30 {
        let n = 1 + r.below(16);
        let big = [1.0, 1e290, 1e-290][round % 3];
        let x: Vec<C64> = (0..n).map(|_| C64::random(&mut r).scaled(big)).collect();
        let f: Vec<C64> = (0..2 * n).map(|_| C64::random(&mut r)).collect();
        let mut at: Vec<C64> = (0..6).map(|_| C64::random(&mut r).scaled(big)).collect();
        at.extend([x[0], C64::new(x[n - 1].re.next_up(), x[n - 1].im), C64::new(x[0].re, -x[0].im), C64::default()]);
        run(&x, &f, 2, &at);
    }
}

#[test]
fn ends_of_the_range() {
    let mut r = Rng(4);
    let sets: [Vec<f64>; 5] = [
        vec![-1.7e308, 1.7e308, f64::MAX, -f64::MAX, 0.0, 5e-324, 1.0],
        (0..20).map(|j| j as f64 * 5e-324).collect(),
        (0..20).map(|j| j as f64 * 1e-300).collect(),
        (0..20).map(|j| (j as f64 - 9.5) * 1e300).collect(),
        (0..20).map(|j| 10f64.powi(30 * (j - 10))).collect(),
    ];
    for x in &sets {
        let wild: Vec<f64> = x.iter().map(|_| r.unit() * 10f64.powi(r.below(600) as i32 - 300)).collect();
        let tiny: Vec<f64> = x.iter().map(|_| r.unit() * 1e-318).collect();
        let huge: Vec<f64> = x.iter().map(|_| r.unit() * f64::MAX).collect();
        let at = points(x, &mut r);
        for f in [&wild, &tiny, &huge] {
            for form in FORMS {
                let e = lagrange(x, f, 1).evaluate(&at, form, ALL, &mut go()).unwrap();
                certify(x, &vec![1; x.len()], f, 1, &at, 0, &e.values, &e.bounds);
                // unknown only if the value is outside the range, or (second form) the denominator is lost
                for (v, b) in e.values.iter().zip(&e.bounds) {
                    assert!(form == Form::Second || (*b == f64::INFINITY) == v.is_infinite());
                }
            }
        }
    }
    // p = x through 0 and 1: above the range at 1e308 with f(1) = 10
    let e = lagrange(&[0.0, 1.0], &[0.0, 10.0], 1).evaluate(&[1e308, -1e308], Form::First, ALL, &mut go()).unwrap();
    assert_eq!((&e.values[..], &e.bounds[..]), (&[f64::INFINITY, f64::NEG_INFINITY][..], &[f64::INFINITY; 2][..]));
}

/// Weights over a range of 2^2990: nothing over- or underflows, and the values stay right.
#[test]
fn three_thousand_equispaced_nodes() {
    let n = 3000;
    let p = family(Family::Equispaced, n, -1.0, 1.0);
    let x = p.points().to_vec();
    // values of x^2 - x / 2, a polynomial through the rounded data only up to rounding; ones exactly
    let f: Vec<f64> = x.iter().flat_map(|_| [1.0, 0.0]).collect();
    let p = Lagrange::new(p, &f, 2, ALL, &mut go()).unwrap();
    let e = p.evaluate(&[0.0123, 1e-5, -0.99999, 1.0], Form::First, ALL, &mut go()).unwrap();
    for (v, b) in e.values.chunks(2).zip(e.bounds.chunks(2)) {
        assert!((v[0] - 1.0).abs() <= b[0] && v[1] == 0.0 && b[1] == 0.0);
    }
    assert!(e.bounds[0] < 1e-14 && e.bounds[2] < 1e-14 && e.bounds[4] == f64::INFINITY && e.bounds[6] == 0.0, "{:?}", e.bounds);
}

/// Plain arithmetic and arithmetic with exponents kept apart give the same bits.
#[test]
fn two_ways_one_result() {
    let mut r = Rng(6);
    let x: Vec<f64> = (0..40).map(|_| r.unit()).collect();
    let f: Vec<f64> = (0..40).map(|_| r.unit()).collect();
    let at: Vec<f64> = (0..50).map(|_| r.unit()).collect();
    let up = 2f64.powi(300);
    let fu: Vec<f64> = f.iter().map(|f| f * up).collect();
    for form in FORMS {
        let a = lagrange(&x, &f, 1).evaluate(&at, form, ALL, &mut go()).unwrap();
        let b = lagrange(&x, &fu, 1).evaluate(&at, form, ALL, &mut go()).unwrap();
        assert!(same(&a.values.iter().map(|v| v * up).collect::<Vec<_>>(), &b.values));
        assert!(a.bounds.iter().zip(&b.bounds).all(|(a, b)| a * up == *b || (a * up / b - 1.0).abs() < 1e-12));
        assert_eq!(a.suspect, b.suspect);
    }
}

#[test]
fn closed_forms() {
    let mut r = Rng(7);
    for kind in FAMILIES {
        for n in [1, 2, 11, 40] {
            for (a, b) in [(-1.0, 1.0), (2.0, 2.5), (-1e-3, 1e200)] {
                let x = family(kind, n, a, b).points().to_vec();
                let f: Vec<f64> = x.iter().map(|_| r.unit()).collect();
                let mut at: Vec<f64> = (0..10).map(|_| a + (b - a) * (r.unit() + 1.0) / 2.0).collect();
                for _ in 0..4 {
                    let c = x[r.below(n)];
                    at.extend([c, c.next_up(), c.next_down()]);
                }
                let p = Lagrange::new(family(kind, n, a, b), &f, 1, ALL, &mut go()).unwrap();
                if n == 1 {
                    assert!(p.evaluate(&at, Form::First, ALL, &mut go()).unwrap().values.iter().all(|v| (v - f[0]).abs() < 1e-15));
                    continue;
                }
                for form in FORMS {
                    let e = p.evaluate(&at, form, ALL, &mut go()).unwrap();
                    certify_family(kind, n, (a, b), &f, &at, 0, &e.values, &e.bounds);
                }
            }
        }
    }
}

/// Intervals so narrow that the nodes' own uncertainty is felt everywhere: values, derivatives (at the nodes too), Lebesgue function.
#[test]
fn closed_forms_on_narrow_intervals() {
    let mut r = Rng(8);
    let mut done = 0;
    for i in 0..120 {
        let (kind, n, (a, b)) = (FAMILIES[i % 3], 2 + r.below(10), narrow(&mut r));
        let Ok(nodes) = Nodes::family(kind, n, a, b, ALL, &mut go()) else { continue };
        let x = nodes.points().to_vec();
        let f: Vec<f64> = (0..n).map(|_| r.unit()).collect();
        let mut at: Vec<f64> = (0..6).map(|_| a + (b - a) * r.unit()).collect();
        for _ in 0..3 {
            let c = x[r.below(n)];
            at.extend([c, c.next_up(), c.next_down()]);
        }
        let p = Lagrange::new(nodes, &f, 1, ALL, &mut go()).unwrap();
        for form in FORMS {
            let e = p.evaluate(&at, form, ALL, &mut go()).unwrap();
            certify_family(kind, n, (a, b), &f, &at, 0, &e.values, &e.bounds);
            for (x, l) in at.iter().zip(&e.lebesgue) {
                // (1 is a lower bound everywhere; the function of two nodes is 1 between them, which ball arithmetic can't decide)
                assert!(*l == 1.0 || check::check_lebesgue(&check::family(kind as u8, n, a, b), [*x, 0.0], *l).is_ok());
            }
        }
        let d = p.derivatives(&at, 2, ALL, &mut go()).unwrap();
        let report = certify_family(kind, n, (a, b), &f, &at, 2, &d.values, &d.bounds);
        assert_eq!(report.unknown, 0);
        done += 1;
    }
    assert!(done > 60, "{done}");
}

/// Far from the nodes the second form loses its denominator: it says so, and counts it. The first form is right.
#[test]
fn lost_denominator() {
    let x: Vec<f64> = (0..12).map(f64::from).collect();
    let f: Vec<f64> = (0..24).map(|i| if i % 2 == 0 { (i % 5) as f64 + 1.0 } else { 0.0 }).collect();
    let p = lagrange(&x, &f, 2);
    let e = p.evaluate(&[1e3, 5.5], Form::Second, ALL, &mut go()).unwrap();
    // the second column is 0, and that is known
    assert_eq!((e.bounds[0], e.bounds[1], e.values[1], e.suspect), (f64::INFINITY, 0.0, 0.0, 1));
    assert!(e.bounds[2] < 1e-13);
    let e = p.evaluate(&[1e3], Form::First, ALL, &mut go()).unwrap();
    assert_eq!(certify(&x, &[1; 12], &f, 2, &[1e3], 0, &e.values, &e.bounds).unknown, 0);
}

/// SPEC.md, section 4: a bound can be infinite though p is not; and an infinite value doesn't say that p is large.
#[test]
fn infinite_bounds() {
    // p = x: at 1e81 the terms l(x) q_j f_j are about 1e324, and their sum is 1e81
    let x = [-1.0, -0.5, 0.0, 0.5, 1.0];
    let e = lagrange(&x, &x, 1).evaluate(&[1e81, 1e60], Form::First, ALL, &mut go()).unwrap();
    assert!(e.values[0].is_finite() && e.bounds[0] == f64::INFINITY && e.bounds[1] < f64::INFINITY);
    // p = 1
    let e = lagrange(&x, &[1.0; 5], 1).evaluate(&[1e200, -3e150], Form::First, ALL, &mut go()).unwrap();
    assert!(e.bounds.iter().all(|b| *b == f64::INFINITY) && e.values.iter().any(|v| v.is_infinite()), "{e:?}");
}

/// Without a warning the second form's bound is at most about 9 (1 + r) / (1 - r) times the first form's (SPEC.md, section 5).
#[test]
fn no_warning_no_loss() {
    let mut r = Rng(9);
    let mut most = 0f64;
    let mut count = 0;
    for round in 0..600 {
        let n = 2 + r.below(28);
        let x: Vec<f64> = if round % 2 == 0 { (0..n).map(|j| 2.0 * j as f64 / (n - 1) as f64 - 1.0).collect() } else { (0..n).map(|_| r.unit()).collect() };
        let f: Vec<f64> = (0..n).map(|_| if r.below(3) == 0 { r.unit() } else { 0.0 }).collect();
        let p = lagrange(&x, &f, 1);
        for _ in 0..30 {
            let at = [r.unit() * 10f64.powi(r.below(3) as i32 - 1)];
            let (one, two) = (p.evaluate(&at, Form::First, ALL, &mut go()).unwrap(), p.evaluate(&at, Form::Second, ALL, &mut go()).unwrap());
            if two.suspect == 0 && one.bounds[0] > 0.0 && two.bounds[0].is_finite() {
                // e_D / |D|: 4 to 5 units of the Lebesgue function; taken larger here
                let lost = (8.0 * one.lebesgue[0] * 2f64.powi(-53)).min(0.99);
                let ratio = two.bounds[0] / one.bounds[0];
                assert!(ratio <= 9.2 * (1.0 + lost) / (1.0 - lost), "{ratio} {lost}");
                most = most.max(ratio);
                count += 1;
            }
        }
    }
    assert!(count > 5000 && most > 5.0, "{count} {most}");
}

/// The second node of four on [-1, 3] is 0 but for rounding, and known to 2^-100: next to it nothing is known, and the bound says so,
/// also for the value 0.
#[test]
fn next_to_an_uncertain_node() {
    let nodes = family(Family::ChebyshevSecond, 4, -1.0, 3.0);
    let x = nodes.points()[1].next_up();
    assert!(x.abs() < 1e-30);
    // the first point of the first kind can be such a node too: it isn't the end of the interval
    let (a, b) = (-0.2928932188134524, 1.7071067811865475);
    let first = family(Family::ChebyshevFirst, 2, a, b);
    let at = [first.points()[0].next_up()];
    assert!(at[0].abs() < 1e-16);
    let p = Lagrange::new(first, &[1.0, 2.0], 1, ALL, &mut go()).unwrap();
    assert!(FORMS.iter().all(|form| p.evaluate(&at, *form, ALL, &mut go()).unwrap().bounds == [f64::INFINITY]));
    let d = p.derivatives(&at, 0, ALL, &mut go()).unwrap();
    assert!(d.bounds[0] < 1.2e-16);
    certify_family(Family::ChebyshevFirst, 2, (a, b), &[1.0, 2.0], &at, 0, &d.values, &d.bounds);
    let f = [1.0, 0.0, 1.0, 0.0];
    let p = Lagrange::new(nodes, &f, 1, ALL, &mut go()).unwrap();
    for form in FORMS {
        let e = p.evaluate(&[x, 0.5], form, ALL, &mut go()).unwrap();
        assert!(e.bounds[0] == f64::INFINITY && e.values[0].abs() < 1e-15 && e.bounds[1] < 1e-15, "{e:?}");
        assert!(e.lebesgue[0] == 1.0);
    }
    let d = p.derivatives(&[x], 1, ALL, &mut go()).unwrap();
    certify_family(Family::ChebyshevSecond, 4, (-1.0, 3.0), &f, &[x], 1, &d.values, &d.bounds);
    assert!(d.bounds.iter().all(|b| *b < 1e-15));
}

/// Higham 2004, section 5: 30 equispaced points, f = 0, ..., 0, 1. The condition number is 1 everywhere, and the second form loses
/// up to Lambda = 3e6 units; the object says so.
#[test]
fn higham() {
    let x: Vec<f64> = (0..30).map(|j| -1.0 + 2.0 * j as f64 / 29.0).collect();
    let mut f = vec![0.0; 30];
    f[29] = 1.0;
    let eps = 2f64.powi(-52);
    let (a, b) = (-1.0 + 1e3 * eps, 1.0 - 1e3 * eps);
    let at: Vec<f64> = (0..100).map(|i| a + (b - a) * i as f64 / 99.0).collect();
    let p = lagrange(&x, &f, 1);
    let first = p.evaluate(&at, Form::First, ALL, &mut go()).unwrap();
    let second = p.evaluate(&at, Form::Second, ALL, &mut go()).unwrap();
    for e in [&first, &second] {
        certify(&x, &[1; 30], &f, 1, &at, 0, &e.values, &e.bounds);
    }
    let worst = second.values.iter().zip(&first.values).map(|(s, f)| ((s - f) / f).abs()).fold(0.0, f64::max);
    assert!(first.bounds.iter().zip(&first.values).all(|(b, v)| b / v.abs() < 1e-15));
    assert!((1e-12..1e-8).contains(&worst), "{worst}");
    // it warns outside the middle, where the Lebesgue function is large, and every loss of more than 40 units has a warning
    assert_eq!((first.suspect, second.suspect), (0, 44));
    for (i, x) in at.iter().enumerate() {
        let one = p.evaluate(&[*x], Form::Second, ALL, &mut go()).unwrap();
        let loss = ((second.values[i] - first.values[i]) / first.values[i]).abs();
        assert!(one.suspect == 1 || loss < 40.0 * 2f64.powi(-53));
        assert_eq!(one.suspect == 1, first.lebesgue[i] > 13.4, "{} {}", i, first.lebesgue[i]);
    }
    assert!(second.lebesgue.iter().fold(0f64, |a, l| a.max(*l)) > 1e5);
    // the same data at Chebyshev points: nothing to warn of
    let p = Lagrange::new(family(Family::ChebyshevSecond, 1000, -1.0, 1.0), &(0..1000).map(|j| (j % 7) as f64).collect::<Vec<_>>(), 1, ALL, &mut go());
    assert_eq!(p.unwrap().evaluate(&at, Form::Second, ALL, &mut go()).unwrap().suspect, 0);
}

/// Adding nodes one by one and replacing the values: the bits of a fresh object.
#[test]
fn growing() {
    fn grow<T: Number>(seed: u64) {
        let mut r = Rng(seed);
        let x: Vec<T> = (0..30).map(|_| T::random(&mut r)).collect();
        let f: Vec<T> = (0..60).map(|_| T::random(&mut r).scaled(if seed == 13 { 1e100 } else { 1.0 })).collect();
        let at: Vec<T> = (0..9).map(|_| T::random(&mut r)).collect();
        let mut p = lagrange(&x[..1], &f[..2], 2);
        for j in 1..30 {
            p.add_node(x[j], &f[2 * j..2 * j + 2], ALL, &mut go()).unwrap();
        }
        let fresh = lagrange(&x, &f, 2);
        assert!(same(p.nodes().scaled_weights().0, fresh.nodes().scaled_weights().0) && p.nodes().scaled_weights().1 == fresh.nodes().scaled_weights().1);
        let look = |p: &Lagrange<T>| (p.evaluate(&at, Form::First, ALL, &mut go()).unwrap(), p.evaluate(&at, Form::Second, ALL, &mut go()).unwrap(), p.derivatives(&at, 2, ALL, &mut go()).unwrap());
        assert_eq!(look(&p), look(&fresh));
        let g: Vec<T> = (0..30).map(|_| T::random(&mut r)).collect();
        p.replace_values(&g, 1, ALL, &mut go()).unwrap();
        assert_eq!(look(&p), look(&lagrange(&x, &g, 1)));
        assert_eq!((p.values().len(), p.columns()), (30, 1));
    }
    grow::<f64>(11);
    grow::<C64>(12);
    grow::<f64>(13);
}

/// An equispaced node that is 0 is exact, also from the smallest number's distance.
#[test]
fn next_to_an_exact_node() {
    let f = [0.0, 1.0, 3.0];
    for (a, b, near) in [(0.0, 2.0, 0), (-1.0, 1.0, 1)] {
        let p = Lagrange::new(family(Family::Equispaced, 3, a, b), &f, 1, ALL, &mut go()).unwrap();
        for form in FORMS {
            let e = p.evaluate(&[5e-324, 1e-300], form, ALL, &mut go()).unwrap();
            assert!(e.bounds.iter().all(|b| *b <= 2e-15 * (f[near] + 1e-290)), "{e:?}");
            certify_family(Family::Equispaced, 3, (a, b), &f, &[5e-324, 1e-300], 0, &e.values, &e.bounds);
        }
    }
}

/// The ends of equispaced nodes are a and b themselves: right beside them everything is known, however small they are.
#[test]
fn next_to_a_tiny_end() {
    let f = [1.0, 2.0, 3.0];
    let tiny = 5e-324;
    for (a, b, at) in [(tiny, 1.0, [2.0 * tiny, 9.0 * tiny]), (-1.0, -tiny, [-3.0 * tiny, 0.0]), (1e-310, 1000.0, [1e-310 + tiny, 1e-310 - tiny]), (3e-300, 1.0, [3e-300f64.next_up(), 3e-300f64.next_down()])] {
        let p = Lagrange::new(family(Family::Equispaced, 3, a, b), &f, 1, ALL, &mut go()).unwrap();
        for form in FORMS {
            let e = p.evaluate(&at, form, ALL, &mut go()).unwrap();
            assert!(e.suspect == 0 && e.bounds.iter().all(|b| *b < 1e-14), "{e:?}");
            certify_family(Family::Equispaced, 3, (a, b), &f, &at, 0, &e.values, &e.bounds);
        }
    }
}

/// Values too large for plain arithmetic, put in place of small ones, and back.
#[test]
fn replaced_by_huge_values() {
    let x = [0.0, 1.0, 2.0];
    let (small, huge) = ([1.0, 2.0, 3.0], [1e300, -1e300, 1e300]);
    let mut p = lagrange(&x, &small, 1);
    let at = [1.0 + 1e-12, 0.5];
    for f in [huge, small] {
        p.replace_values(&f, 1, ALL, &mut go()).unwrap();
        for form in FORMS {
            assert_eq!(p.evaluate(&at, form, ALL, &mut go()).unwrap(), lagrange(&x, &f, 1).evaluate(&at, form, ALL, &mut go()).unwrap());
        }
    }
}
