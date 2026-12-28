//! The checker, given a real result with one thing broken.
mod common;
use aaa::{aaa, never, Options, Scalar, C64};
use aaa_check::{check_fit, check_poles, check_zeros, FitReport, RootReport, P};
use common::*;

#[test]
fn broken_results_are_refused() {
    let x = line(-1.0, 1.0, 80);
    let f: Vec<f64> = x.iter().map(|x| (1.4 * x).tan() + x.abs()).collect();
    let fit = aaa(&x, &f, Options { mmax: 9, ..Options::default() }, &never).unwrap();
    let (z, v, w) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
    let run = |w: &[(f64, f64)], relative: f64, bound: f64| {
        check_fit(
            &pairs(&x),
            &pairs(&f),
            &FitReport {
                support: &fit.support,
                dropped: &[],
                points: &z,
                values: &v,
                weights: w,
                tol: 1e-13,
                max_error: fit.max_error * (relative / fit.relative_error),
                relative_error: relative,
                error_bound: bound,
                converged: false,
            },
        )
    };
    run(&w, fit.relative_error, fit.error_bound).unwrap();
    assert!(run(&w, fit.relative_error * 0.999, fit.error_bound).is_err());
    assert!(run(&w, fit.relative_error, fit.error_bound * 0.99).is_err());
    let mut u = w.clone();
    u[3].0 *= 1.001;
    assert!(run(&u, fit.relative_error, fit.error_bound).is_err());

    let p = fit.r.poles(&never).unwrap();
    let list = pole_list(&p);
    check_poles(&z, &v, &w, &list, 0).unwrap();
    for i in 0..list.len() {
        let mut l = list.clone();
        l.remove(i);
        assert!(check_poles(&z, &v, &w, &l, 0).is_err() && check_poles(&z, &v, &w, &l, 1).is_err());
        let mut l = list.clone();
        l[i] = l[(i + 1) % l.len()];
        l.iter_mut().for_each(|l| l.isolated = false);
        assert!(check_poles(&z, &v, &w, &l, 0).is_err(), "twice {i}");
        let mut l = list.clone();
        l[i].residue = l[i].residue.map(|r| (r.0 * 1.0001, r.1 * 1.0001));
        assert!(check_poles(&z, &v, &w, &l, 0).is_err(), "residue {i}");
    }
}

/// Every number and every flag of a report, changed one at a time in many ways, must make the checker refuse it.
#[test]
fn every_number_counts() {
    let real = |f: &dyn Fn(f64) -> f64, n: usize, mmax: usize| {
        let x = line(-1.0, 1.0, n);
        let y: Vec<f64> = x.iter().map(|x| f(*x)).collect();
        each(&x, &y, Options { mmax, ..Options::default() });
    };
    real(&|x| (4.0 * x).tan(), 60, 100);
    real(&|x| 1.0 / (1.0 + 25.0 * x * x), 50, 100);
    real(&|x| x.abs(), 60, 9);
    real(&|x| x * x * x - 0.2 * x, 40, 100);
    real(&|x| 1e-290 * (x - 0.3).exp() / (x + 1.5), 40, 100);
}

/// The same for complex data.
#[test]
fn every_number_counts_complex() {
    let z = circle(64);
    let f: Vec<C64> = z.iter().map(|z| clog(C64::new(1.1, 0.0) - *z)).collect();
    each(&z, &f, Options::default());
    each(&z, &f, Options { mmax: 5, ..Options::default() });
}

fn each<T: Scalar>(x: &[T], y: &[T], o: Options) {
    let (fit, p, q) = everything(x, y, o, "honest");
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    // the numbers of the fit
    let (xs, ys) = (pairs(x), pairs(y));
    let (z, v, w) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
    let run = |w: &[P], n: [f64; 3], converged: bool| {
        let (support, dropped) = (&fit.support[..], &fit.dropped[..]);
        let [max_error, relative_error, error_bound] = n;
        check_fit(&xs, &ys, &FitReport { support, dropped, points: &z, values: &v, weights: w, tol: o.tol, max_error, relative_error, error_bound, converged })
    };
    let n = [fit.max_error, fit.relative_error, fit.error_bound];
    run(&w, n, fit.converged).unwrap();
    assert!(run(&w, n, !fit.converged).is_err());
    for i in 0..3 {
        for bad in [nan, inf, -inf, -n[i], 0.0, 1e300, 100.0 * n[i], 0.0009 * n[i]] {
            let mut n = n;
            if bad != n[i] {
                n[i] = bad;
                assert!(run(&w, n, fit.converged).is_err(), "number {i}: {bad}");
            }
        }
    }
    for i in 0..w.len() {
        for bad in [nan, inf, 0.0, -w[i].0, w[i].0 + 1e-6] {
            let mut w = w.clone();
            w[i].0 = bad;
            assert!(run(&w, n, fit.converged).is_err(), "weight {i}: {bad}");
        }
    }
    // poles and zeros
    let poles = |l: &[RootReport], k: usize| check_poles(&z, &v, &w, l, k);
    let zeros = |l: &[RootReport], k: usize| check_zeros(&z, &v, &w, l, k);
    lists(&poles, &pole_list(&p), p.at_infinity, true);
    lists(&zeros, &zero_list(&q), q.at_infinity, false);
}

fn lists(run: &dyn Fn(&[RootReport], usize) -> Result<(), String>, list: &[RootReport], k: usize, residues: bool) {
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    run(list, k).unwrap();
    let refuse = |what: &str, l: &[RootReport], k: usize| assert!(run(l, k).is_err(), "{what} was accepted: {l:?}");
    refuse("one more at infinity", list, k + 1);
    if k > 0 {
        refuse("one less at infinity", list, k - 1);
    }
    let all = |what: &str, change: &dyn Fn(&mut RootReport)| {
        let mut l = list.to_vec();
        l.iter_mut().for_each(change);
        refuse(what, &l, k);
        for i in 0..list.len() {
            // (a zero at a support point has radius 0, and factors change nothing)
            let mut l = list.to_vec();
            change(&mut l[i]);
            if l[i].radius != list[i].radius || !(l[i].radius == 0.0 && list[i].radius == 0.0) {
                refuse(what, &l, k);
            }
        }
    };
    if list.is_empty() {
        return;
    }
    let size = list.iter().fold(0.0f64, |m, r| m.max(r.value.0.hypot(r.value.1)));
    all("value infinite", &|r| r.value.0 = inf);
    all("value -infinite", &|r| r.value.1 = -inf);
    all("value NaN", &|r| r.value.1 = nan);
    all("value off", &|r| r.value.0 += 1e-14 * size);
    all("offset infinite", &|r| r.offset.0 = inf);
    all("offset NaN", &|r| r.offset.1 = nan);
    all("both off", &|r| {
        r.offset.0 += 1e-3 * size;
        r.value.0 += 1e-3 * size;
    });
    all("radius NaN", &|r| r.radius = nan);
    all("radius infinite", &|r| r.radius = inf);
    all("radius infinite, not isolated", &|r| (r.radius, r.isolated) = (inf, false));
    all("radius negative", &|r| r.radius = -1.0);
    all("radius 0", &|r| r.radius = if r.radius == 0.0 { 1.0 } else { 0.0 });
    all("radius / 1000", &|r| r.radius *= 1e-3);
    all("radius / 3", &|r| r.radius /= 3.0);
    all("radius * 3", &|r| r.radius *= 3.0);
    all("the other flag", &|r| r.isolated = !r.isolated);
    all("no such support point", &|r| r.support = 1000);
    all("another support point", &|r| r.support = if r.support == 0 { 1 } else { r.support - 1 });
    if residues {
        all("residue NaN", &|r| r.residue = Some((nan, 0.0)));
        all("residue half NaN", &|r| r.residue = r.residue.map(|x| (x.0, nan)));
        all("residue infinite", &|r| r.residue = Some((inf, 0.0)));
        all("residue 0", &|r| r.residue = Some((0.0, 0.0)));
        all("residue off", &|r| r.residue = r.residue.map(|x| (x.0 * 1.001, x.1 * 1.001)));
        all("no residue", &|r| r.residue = None);
    }
    for i in 0..list.len() {
        let mut l = list.to_vec();
        l.remove(i);
        refuse("one missing", &l, k);
        refuse("one missing, said to be at infinity", &l, k + 1);
        if list.len() > 1 {
            // the same root in all places, with whatever radius and flag
            for (radius, isolated) in [(list[i].radius, false), (inf, false), (inf, true), (0.0, false), (0.0, true)] {
                let same = vec![RootReport { radius, isolated, ..list[i] }; list.len()];
                refuse("the same root everywhere", &same, k);
                let mut l = list.to_vec();
                l[(i + 1) % list.len()] = same[0];
                refuse("one root twice", &l, k);
                l[i] = same[0];
                l.sort_by(|a, b| a.value.0.total_cmp(&b.value.0).then(a.value.1.total_cmp(&b.value.1)));
                refuse("one root twice, sorted", &l, k);
            }
            l = list.to_vec();
            l.reverse();
            refuse("not sorted", &l, k);
        }
    }
}

#[test]
fn a_zero_function_has_no_error() {
    let (z, o) = ([(0.0, 0.0), (1.0, 0.0), (2.0, 0.0)], [(0.0, 0.0); 3]);
    let run = |n: [f64; 3], converged| {
        let [max_error, relative_error, error_bound] = n;
        let r = FitReport { support: &[0], dropped: &[], points: &z[..1], values: &o[..1], weights: &[(1.0, 0.0)], tol: 1e-13, max_error, relative_error, error_bound, converged };
        check_fit(&z, &o, &r)
    };
    run([0.0; 3], true).unwrap();
    assert!(run([0.0; 3], false).is_err());
    assert!(run([0.0, 5.0, 0.0], false).is_err() && run([5.0, 0.0, 5.0], true).is_err());
    assert!(check_zeros(&z[..1], &o[..1], &[(1.0, 0.0)], &[], 0).is_ok());
    assert!(check_zeros(&z[..1], &o[..1], &[(1.0, 0.0)], &[], 1).is_err());
}

#[test]
fn an_infinite_error_only_out_of_range() {
    let (x, f) = ([0.0, 1.0, 2.0, 3.0], [1.7e308, -1.7e308, 1.7e308, -1.7e308]);
    let fit = checked(&x, &f, Options { mmax: 1, ..Options::default() }, "largest");
    let (z, v, w) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
    for bad in [0.0, 1.7e308, f64::NAN, -f64::INFINITY] {
        let r = FitReport { support: &fit.support, dropped: &[], points: &z, values: &v, weights: &w, tol: 1e-13, max_error: bad, relative_error: 2.0, error_bound: fit.error_bound, converged: false };
        assert!(check_fit(&pairs(&x), &pairs(&f), &r).is_err(), "{bad}");
    }
}

/// What check_fit lets through: an error that is wrong by less than about three times what rounding is likely to do. Errors
/// of 1e-14 of the largest value are mostly rounding too, but larger than that, and a part of them is refused. An error of
/// about 1e-15 is as small as the roundings that make it: any smaller number passes there, even 0.
#[test]
fn which_part_of_an_error_at_rounding_level_is_refused() {
    type F = fn(f64) -> f64;
    let tan: F = |x| (1.5 * x).tan() + 1.0 / (x - 1.7);
    let cases: [(F, usize, f64, bool); 9] = [
        // function, points, part of the true error reported, accepted?
        (tan, 60, 0.75, false),
        (tan, 200, 0.75, false),
        (tan, 1000, 0.75, false),
        (|x| (1.1 - x).ln(), 60, 0.75, false),
        (|x| (5.0 * x).tanh(), 60, 0.5, false),
        (|x| (5.0 * x).sin(), 60, 0.25, false),
        (|x| (5.0 * x).sin(), 200, 0.25, false),
        // relative errors of 5e-16 and 6e-16
        (|x| x.exp(), 200, 0.0, true),
        (|x| 1.0 / (1.0 + 25.0 * x * x), 200, 0.0, true),
    ];
    for (k, (g, m, part, accepted)) in cases.into_iter().enumerate() {
        let x = line(-1.0, 1.0, m);
        let f: Vec<f64> = x.iter().map(|x| g(*x)).collect();
        let fit = checked(&x, &f, Options::default(), "honest");
        assert!(fit.relative_error < if accepted { 1e-15 } else { 1e-13 }, "{k}: {:e}", fit.relative_error);
        let (z, v, w) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
        let run = |part: f64| {
            let report = FitReport {
                support: &fit.support,
                dropped: &fit.dropped,
                points: &z,
                values: &v,
                weights: &w,
                tol: 1e-13,
                max_error: fit.max_error * part,
                relative_error: fit.relative_error * part,
                error_bound: fit.error_bound,
                converged: fit.relative_error * part <= 1e-13,
            };
            check_fit(&pairs(&x), &pairs(&f), &report).is_ok()
        };
        assert_eq!(run(part), accepted, "{k}: {part}");
    }
}

/// SPEC.md's formula for the radii of a list of poles, none at infinity: what a report with a wrong list would say.
fn radii(z: &[f64], w: &[f64], list: &mut [RootReport]) {
    let u = f64::EPSILON / 2.0;
    let (m, n) = (z.len() as f64, list.len());
    let (sum, all): (f64, f64) = (w.iter().sum(), w.iter().map(|w| w.abs()).sum());
    let off: Vec<C64> = list.iter().map(|r| C64::new(r.offset.0, r.offset.1)).collect();
    let from = |i: usize, x: f64| C64::new(z[list[i].support] - x, 0.0) + off[i];
    let radius: Vec<f64> = (0..n)
        .map(|i| {
            let k = list[i].support;
            let (mut g, mut a, mut nodes) = (C64::new(w[k], 0.0), w[k].abs(), 1.0);
            for j in (0..z.len()).filter(|&j| j != k) {
                let t = off[i].div(from(i, z[j])).scale(w[j]);
                g = g + t;
                a += t.abs();
                nodes *= from(i, z[j]).abs();
            }
            let mut r = n as f64 * (g.abs() + (m + 24.0) * u * a) * nodes / (sum.abs() - (m + 8.0) * u * all);
            for j in (0..n).filter(|&j| j != i) {
                r /= (from(i, z[list[j].support]) - off[j]).abs();
            }
            r
        })
        .collect();
    let meets = |i: usize, j: usize| (from(i, z[list[j].support]) - off[j]).abs() <= radius[i] + radius[j];
    let alone: Vec<bool> = (0..n).map(|i| (0..n).all(|j| j == i || !meets(i, j))).collect();
    for (l, (r, a)) in list.iter_mut().zip(radius.into_iter().zip(alone)) {
        (l.radius, l.isolated) = (r, a);
    }
}

/// One pole listed twice in place of another, with the radii that such a list has by the formula. They are large, so
/// nothing false is said by them; the list is refused all the same where the pole is well determined.
#[test]
fn a_pole_listed_twice_is_refused() {
    let z = [0.1857777933565372, -0.48090956950104014, 0.6083826545487652, -0.444616615209559, 0.7563356518747928, 0.9091951785727379, 0.9364003489709942, 0.5631632677151988];
    let mut g = Rng(41);
    let (mut tried, mut sharp) = (0, 0);
    for it in 0..150 {
        let x: Vec<f64> = if it == 0 { z.to_vec() } else { (0..6 + g.below(8)).map(|_| g.sym()).collect() };
        let f: Vec<f64> = x.iter().map(|x| if it % 2 == 0 { x.abs() } else { (3.0 * x).tan() }).collect();
        let fit = aaa(&x, &f, Options { mmax: 6, ..Options::default() }, &never).unwrap();
        let p = fit.r.poles(&never).unwrap();
        if p.at_infinity > 0 {
            continue;
        }
        let (z, v, w) = (fit.r.points(), fit.r.values(), fit.r.weights());
        let ok = |l: &[RootReport]| check_poles(&pairs(z), &pairs(v), &pairs(w), l, 0).is_ok();
        let list = pole_list(&p);
        let mut own = list.clone();
        radii(z, w, &mut own);
        // (the formula here is the one meant)
        assert!(list.iter().zip(&own).all(|(a, b)| a.radius <= 2.2 * b.radius && b.radius <= 2.2 * a.radius), "{it}");
        for (lost, copied) in (0..list.len()).flat_map(|i| (0..list.len()).map(move |j| (i, j))).filter(|(i, j)| i != j) {
            let mut l = list.clone();
            // (beside the first one by less than the rounding of its offset)
            let o = list[copied].offset;
            let e = 1e-17 * o.0.hypot(o.1);
            l[lost] = RootReport { offset: (o.0, o.1 + e), value: (list[copied].value.0, list[copied].value.1 + e), ..list[copied] };
            l.sort_by(|a, b| a.value.0.total_cmp(&b.value.0).then(a.value.1.total_cmp(&b.value.1)));
            radii(z, w, &mut l);
            tried += 1;
            if list[copied].radius < 1e-11 * o.0.hypot(o.1) && list[copied].isolated {
                sharp += 1;
                assert!(!ok(&l), "{it}: {lost} {copied} {l:?}");
            }
        }
    }
    assert!(tried > 1000 && sharp > 400, "{tried} {sharp}");
}

/// The place of a root is judged against its modulus. The poles of 1 / ((x - a)^2 + 1), a = 1e-9, are a +- i: a change of
/// their real part by a millionth of itself is 1e-15 of the modulus and passes, one by 1e-12 does not.
#[test]
fn a_small_real_part_is_judged_with_the_modulus() {
    let x = line(-1.0, 1.0, 30);
    let f: Vec<f64> = x.iter().map(|x| 1.0 / ((x - 1e-9).powi(2) + 1.0)).collect();
    let (fit, p, _) = everything(&x, &f, Options::default(), "honest");
    let (z, v, w) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
    assert!(p.list.len() == 2 && p.list.iter().all(|p| (p.value.re - 1e-9).abs() < 1e-14 && (p.value.im.abs() - 1.0).abs() < 1e-14), "{p:?}");
    for (change, passes) in [(1e-15, true), (1e-12, false)] {
        let mut l = pole_list(&p);
        for l in &mut l {
            l.value.0 += change;
            l.offset.0 += change;
        }
        assert_eq!(check_poles(&z, &v, &w, &l, p.at_infinity).is_ok(), passes, "{change:e}");
    }
}
