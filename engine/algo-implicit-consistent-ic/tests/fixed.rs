//! Fixed numbers for every output field and option. Those with 17 digits are from tools/fixed.py
//! (mpmath, 50 digits, from the definitions in SPEC.md); the others are exact by hand, as said beside them.
use implicit_consistent_ic::*;
use std::cell::RefCell;
use std::convert::Infallible;

type R = Result<(), Infallible>;
type J<'a> = dyn FnMut(f64, &[f64], &[f64], &mut [f64], &mut [f64]) -> Result<Filled, Infallible> + 'a;
/// 2^-17, the relative step of the differences
const H: f64 = 1.0 / 131072.0;

fn all(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() <= tol * b.abs().max(1e-2)), "{got:?} {want:?}");
}

#[test]
fn defaults_and_limits() {
    let o = Options::default();
    assert_eq!(o, Options { rtol: 1e-3, atol: Atol::Scalar(1e-6), max_iter: 50, polish: 3, size_y: None, size_yp: None, index_test: true });
    // no size is refused but 0 (F is called, and ends it)
    for (n, want) in [(2001, Error::User(7)), (0, Error::Input(BadInput::Size))] {
        let v = vec![0.0; n];
        assert_eq!(consistent(|_, _: &[f64], _: &[f64], _: &mut [f64]| Err(7), None, 0.0, &v, &[], &v, &[], &o), Err(want.clone()));
        assert_eq!(semi_explicit(|_, _: &[f64], _: &mut [f64]| Err(7), None, 0.0, &v, &vec![true; n], &o), Err(want));
    }
}

fn two(_: f64, y: &[f64], p: &[f64], r: &mut [f64]) -> R {
    r[0] = p[0] + y[0] * y[1] - 2.0 + 0.5 * p[1];
    r[1] = y[1] * y[1] + y[0] - 3.0 + 0.25 * p[0];
    Ok(())
}

/// Every field at the guess and after one step, with two sets of options; with the Jacobian and by
/// differences (exact to rounding here: F is of degree 2).
#[test]
fn every_field_of_consistent() {
    struct Want { z: [f64; 4], r: [f64; 2], s: [f64; 2], ratio: f64, norm: f64, change: f64 }
    let sized = Options { rtol: 0.01, atol: Atol::Vector(vec![0.001, 0.002]), size_y: Some(vec![4.0, 0.5]), size_yp: Some(vec![2.0, 8.0]), ..Options::default() };
    let guess = [1.25, 1.0, 0.5, 0.0];
    let (r, norm) = ([-0.25, -0.625], 0.67314560089181300391);
    let cases = [
        (Options::default(), 0, Want { z: guess, r, s: [0.00300375, 0.00337825], ratio: 185.00703026715015171, norm, change: 0.0 }),
        (Options::default(), 1, Want {
            z: [1.3454353476283300845, 1.2829759584145549058, 0.35445094217024041585, -0.10721247563352826511],
            r: [0.027005908961752925138, 0.080075393040635907387], s: [0.0038645080005096007171, 0.0047299186548272107362],
            ratio: 16.92954972046155661, norm: 0.084506731622177936793, change: 0.34435954433771431714 }),
        (sized.clone(), 0, Want { z: guess, r, s: [0.0355, 0.039], ratio: 16.025641025641025641, norm, change: 0.0 }),
        (sized, 1, Want {
            z: [1.7327274594372561101, 1.0743889915793797494, 0.47397822961593756418, -0.59938385705483672212],
            r: [0.035909608915213424332, 0.0055337220681970312683], s: [0.051509011648421335646, 0.047146010239269054612],
            ratio: 0.69715196945181520087, norm: 0.036333484451283037863, change: 0.16087439497673078937 }),
    ];
    for (o, max_iter, want) in cases {
        for user in [true, false] {
            let j: &mut J = &mut |_, y, _, a, b| {
                a.copy_from_slice(&[y[1], y[0], 1.0, 2.0 * y[1]]);
                b.copy_from_slice(&[1.0, 0.5, 0.25, 0.0]);
                Ok(Filled::Both)
            };
            let mut calls = 0;
            let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| { calls += 1; two(t, y, p, r) };
            let got = consistent(f, if user { Some(j) } else { None }, 0.0, &guess[..2], &[], &guess[2..], &[], &Options { max_iter, polish: 0, ..o.clone() });
            let c = match got {
                Ok(c) if want.ratio <= 1.0 => c,
                Err(Error::NotConverged(Reason::Iterations, c)) if want.ratio > 1.0 => *c,
                e => panic!("{e:?}"),
            };
            // (a derivative by differences has an error of about 1e-11, and the residual feels it)
            let tol = if user { 1e-13 } else { 1e-9 };
            all(&[&c.y[..], &c.yp].concat(), &want.z, tol);
            all(&c.residual, &want.r, tol);
            all(&c.scale, &want.s, tol);
            all(&[c.ratio, c.resnorm, c.change], &[want.ratio, want.norm, want.change], tol);
            assert_eq!((c.iterations, c.f_evals, c.jac_evals), (max_iter, calls, if user { max_iter + 1 } else { 0 }));
            // F_y' = [1, 1/2; 1/4, 0] is regular: index 0
            assert_eq!((c.rank, c.equations, c.index), (2, 2, LocalIndex::Zero));
            assert_eq!((c.undetermined_y, c.undetermined_yp), (vec![false; 2], vec![false; 2]));
        }
    }
    let c = consistent(two, None, 0.0, &guess[..2], &[], &guess[2..], &[], &Options { index_test: false, ..Options::default() });
    assert_eq!(c.unwrap().index, LocalIndex::NotTested);
}

#[test]
fn every_field_of_semi_explicit() {
    let o = Options { rtol: 0.01, atol: Atol::Vector(vec![0.001, 0.002, 0.003]), size_y: Some(vec![1.0, 4.0, 2.0]), polish: 0, ..Options::default() };
    for user in [true, false] {
        for steps in [1, 50] {
            let j: &mut RhsJacFn<Infallible> = &mut |_, y, a| { a.copy_from_slice(&[y[1], y[0], 1.0, 1.0, 2.0 * y[1], 0.25, -0.5 * y[1], -0.5 * y[0], 1.0]); Ok(()) };
            let mut calls = 0;
            let f = |_: f64, y: &[f64], r: &mut [f64]| -> R {
                calls += 1;
                r[0] = y[0] * y[1] + y[2];
                r[1] = y[1] * y[1] + y[0] - 3.0 + 0.25 * y[2];
                r[2] = y[2] - 0.5 * y[0] * y[1];
                Ok(())
            };
            // (solved: with the steps for polishing, to rounding)
            let o = Options { max_iter: steps, polish: if steps == 1 { 0 } else { 3 }, ..o.clone() };
            let got = semi_explicit(f, if user { Some(j) } else { None }, 0.0, &[1.25, 1.0, 0.0], &[false, true, true], &o);
            let tol = if user { 1e-13 } else { 1e-9 };
            let c = match got {
                Err(Error::NotConverged(Reason::Iterations, c)) if steps == 1 => {
                    all(&c.y, &[1.25, 1.2753623188405797101, 0.79710144927536231884], tol);
                    all(&c.residual, &[0.075824406637261079605, 0.0], tol);
                    all(&c.scale, &[0.053875183784919134636, 0.02880072463768115942], tol);
                    all(&[c.ratio, c.resnorm, c.change, c.yp[0]], &[1.4074087791508568722, 0.075824406637261079605, 0.40445235260046339532, 2.3913043478260869565], tol);
                    *c
                }
                Ok(c) if steps == 50 => {
                    all(&c.y, &[1.25, 1.2470555596314035877, 0.77940972476962724231], 1e-14);
                    all(&c.scale, &[0.052289697926601546245, 0.028255819522904519063], tol);
                    all(&[c.change, c.yp[0]], &[0.39456895197533681297, 2.3382291743088817269], 1e-14);
                    assert!(c.ratio < 1e-13 && c.resnorm < 1e-14);
                    c
                }
                e => panic!("{e:?}"),
            };
            assert_eq!(c.y[0], 1.25);
            assert_eq!(c.yp[1..], [0.0; 2]);
            // sizes are given, so no second look: 4 or 6 calls for a Jacobian by differences, 1 for each point, 1 for y'
            assert_eq!(c.f_evals, calls);
            assert_eq!((c.f_evals, c.jac_evals), if user { (c.iterations + 2, c.iterations + 1) } else { (c.iterations + 2 + 6 * (c.iterations + 1), 0) });
            assert_eq!((c.rank, c.equations, c.index), (2, 2, LocalIndex::One));
            assert_eq!((c.undetermined_y, c.undetermined_yp), (vec![false; 3], vec![false, true, true]));
        }
    }
}

/// The y' at which F is called, |y'| in order, from y = 4 and y' = p; F = g(y') - 4 + y (the calls for y left out).
fn probes(g: impl Fn(f64) -> f64, p: f64, o: &Options) -> (Vec<f64>, Consistent) {
    let seen = RefCell::new(vec![]);
    let c = consistent(|_, y: &[f64], q: &[f64], r: &mut [f64]| -> R {
        if y[0] == 4.0 { seen.borrow_mut().push(q[0] - p); }
        r[0] = g(q[0]) + (y[0] - 4.0);
        Ok(())
    }, None, 0.0, &[4.0], &[true], &[p], &[], &Options { index_test: false, max_iter: 0, ..o.clone() });
    let c = match c { Ok(c) => c, Err(Error::NotConverged(_, c)) => *c, e => panic!("{e:?}") };
    (seen.into_inner(), c)
}

/// The steps of the differences, exact (SPEC.md, "Method" and "Small unknowns").
#[test]
fn steps_of_the_differences() {
    let o = Options::default();
    let pm = |h: &[f64]| -> Vec<f64> { [0.0].into_iter().chain(h.iter().flat_map(|h| [*h, -h])).collect() };
    let id = |p: f64| p;
    // 2^-17 of the value or of the size, the larger; a size given: no second look
    assert_eq!(probes(id, 2.0, &o).0, pm(&[2.0 * H]));
    assert_eq!(probes(id, 0.0, &Options { size_yp: Some(vec![0.125]), ..o.clone() }).0, pm(&[0.125 * H]));
    // the second look at max(|z|, rtol |z| + atol), if that is below half the first step
    assert_eq!(probes(id, 0.375, &o).0, pm(&[H, 0.375 * H]));
    assert_eq!(probes(id, 0.625, &o).0, pm(&[H]));
    let q = 1.0 / 1024.0;
    assert_eq!(probes(id, q, &Options { rtol: 0.5, atol: Atol::Scalar(q), ..o.clone() }).0, pm(&[H, 1.5 * q * H]));
    // outside the domain of F: 2^-10 as large
    let inside = |p: f64| if p.abs() < 1e-7 { p } else { f64::NAN };
    assert_eq!(probes(inside, 0.0, &Options { size_yp: Some(vec![1.0]), ..o.clone() }).0, pm(&[H, H * q]));
    // p / (k + |p|), derivative 1/k at 0 and 1/(k + h) by the step h; k = 2^-24: h, 8h, 64h agree, the middle one is taken
    let g = |k: f64| move |p: f64| p / (k + p.abs());
    let (k, a) = (H / 128.0, H * H / 64.0);
    let small = |a: f64| Options { atol: Atol::Scalar(a), rtol: 0.0, ..o.clone() };
    let (seen, c) = probes(g(k), 0.0, &small(a));
    assert_eq!(seen, pm(&[H, a * H, 8.0 * a * H, 64.0 * a * H]));
    all(&[c.scale[0] / a], &[1.0 + 1.0 / (k + 8.0 * a * H)], 1e-9);
    // 64 h = k/4: a fifth apart is no plateau, and the first difference, 1/(k + H), stays
    let a = 1.0 / 32768.0;
    let (seen, c) = probes(g(k), 0.0, &small(a));
    assert_eq!(seen, pm(&[H, a * H, 8.0 * a * H, 64.0 * a * H, 512.0 * a * H, 4096.0 * a * H]));
    all(&[c.scale[0] / a], &[1.0 + 1.0 / (k + H)], 1e-9);
    // the first difference one percent off (k = 100 H): looked at, and kept
    let a = 1.0 / 1048576.0;
    let (seen, c) = probes(g(100.0 * H), 0.0, &small(a));
    assert_eq!(seen, pm(&[H, a * H, 8.0 * a * H, 64.0 * a * H]));
    all(&[c.scale[0] / a], &[1.0 + 1.0 / (101.0 * H)], 1e-9);
}

/// Three steps in a row are a plateau if each two of them agree to a tenth: here one pair is 0.14 apart, each in turn.
#[test]
fn a_plateau_needs_all_three() {
    let a = 2f64.powi(-30);
    let o = Options { atol: Atol::Scalar(a), rtol: 0.0, ..Options::default() };
    for (d, plateau) in [([1.08, 1.16, 1.12], true), ([1.0, 1.16, 1.08], false), ([1.08, 1.0, 1.16], false), ([1.0, 1.08, 1.16], false)] {
        // the slope d_k at the step 8^k a H, then 2, 4, 8, ..., and 1024 at the first step, H
        let slope = |p: f64| { let k = ((p.abs() / (a * H)).log2() / 3.0).round() as i32; if k < 3 { d[k as usize] } else { 2f64.powi(k - 2) * if k == 10 { 4.0 } else { 1.0 } } };
        let c = probes(|p| if p == 0.0 { 0.0 } else { p * slope(p) }, 0.0, &o).1;
        all(&[c.scale[0] / a], &[1.0 + if plateau { d[1] } else { 1024.0 }], 1e-12);
    }
}

/// A difference of 16 units of rounding is a dependence, one of 2 is none.
#[test]
fn rounding_or_dependence() {
    for (c, none) in [(2f64.powi(-32), false), (2f64.powi(-35), true)] {
        let s = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = 1.0 + c * p[0]; r[1] = y[0] + y[1]; Ok(()) }, None, 0.0, &[0.0; 2], &[], &[0.0; 2], &[], &Options { size_yp: Some(vec![1.0; 2]), index_test: false, max_iter: 0, ..Options::default() });
        let Err(Error::NotConverged(_, s)) = s else { panic!("{s:?}") };
        assert_eq!((s.undetermined_yp, s.scale[0]), (vec![none, true], if none { 0.0 } else { 1e-6 * c }));
    }
}

fn line(f: impl Fn(f64) -> f64, slope: f64, y: f64, o: &Options) -> Result<Consistent, Error<Infallible>> {
    let j: &mut J = &mut |_, _, _, a, _| { a[0] = slope; Ok(Filled::Both) };
    consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = f(y[0]); Ok(()) }, Some(j), 0.0, &[y], &[], &[0.0], &[], o)
}

/// Steps after the test is passed, step halving and the decrease asked for: exact numbers.
#[test]
fn steps_by_hand() {
    let o = Options::default();
    // slope 2 for 1: each step halves the error, and the guess passes
    let e = 2f64.powi(-14);
    for polish in [0, 1, 3, 5] {
        let c = line(|y| y - 1.0, 2.0, 1.0 + e, &Options { polish, ..o.clone() }).unwrap();
        assert_eq!((c.y[0], c.iterations, c.jac_evals), (1.0 + e / 2f64.powi(polish as i32), polish, polish + 1));
    }
    // |F| above 1e-14 |y| is improved, below it is not
    for (k, steps) in [(-43, 1), (-47, 0)] {
        assert_eq!(line(|y| y - 1.0, 1.0, 1.0 + 2f64.powi(k), &o).unwrap().iterations, steps);
    }
    // F(0) = 1, slope 1: the points tried are -1, -1/2, -1/4; accepted if |F| <= sqrt(1 - 2e-4 s)
    let one = Options { max_iter: 1, ..o.clone() };
    for (a, want) in [([0.99985, 9.0, 9.0], -1.0), ([0.99995, 0.99994, 9.0], -0.5), ([0.99995, 0.99996, 0.99997], -0.25)] {
        let f = |y: f64| if y == 0.0 { 1.0 } else if y == -1.0 { a[0] } else if y == -0.5 { a[1] } else if y == -0.25 { a[2] } else { 9.0 };
        let Err(Error::NotConverged(Reason::Iterations, c)) = line(f, 1.0, 0.0, &one) else { panic!() };
        assert_eq!((c.y[0], c.f_evals), (want, 2 + (want != -1.0) as usize + (want == -0.25) as usize));
    }
    // slope 4 for 1: each step leaves 3/4 of y, and the default max_iter ends it after 50
    let j: &mut J = &mut |_, _, _, a, _| { a[0] = 4.0; Ok(Filled::Both) };
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0]; Ok(()) }, Some(j), 0.0, &[1.0], &[], &[0.0], &[], &Options { rtol: 0.0, atol: Atol::Scalar(1e-9), ..o.clone() });
    let Err(Error::NotConverged(Reason::Iterations, c)) = c else { panic!("{c:?}") };
    all(&[c.y[0] * 1e6], &[0.75f64.powi(50) * 1e6], 1e-12);
    assert_eq!(c.iterations, 50);
}

/// Equal rows with F = (1, -0.98): only (F1 + F2)/2 = 0.01 can be removed. The step does that, though |F| falls by
/// 5e-5 of itself only.
#[test]
fn a_small_part_of_the_residual() {
    let j: &mut J = &mut |_, _, _, a, _| { a.copy_from_slice(&[1.0, 0.0, 1.0, 0.0]); Ok(Filled::Both) };
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0] + 1.0; r[1] = y[0] - 0.98; Ok(()) }, Some(j), 0.0, &[0.0; 2], &[], &[0.0; 2], &[], &Options::default());
    let Err(Error::NotConverged(Reason::Singular, c)) = c else { panic!("{c:?}") };
    assert_eq!(c.rank, 1);
    all(&[c.y[0], c.residual[0], c.residual[1]], &[-0.01, 0.99, -0.99], 1e-13);
}

/// Rows (1, 1) and (1, 1 + e): the second pivot is e/2 of the first. The rank tolerance is 1e-8 by
/// differences, 32 u (n + m) = 2.1e-14 with a Jacobian.
#[test]
fn rank_tolerances() {
    for (user, e, rank) in [(false, 1e-7, 2), (false, 1e-8, 1), (true, 1e-13, 2), (true, 2e-14, 1)] {
        let j: &mut J = &mut |_, _, _, a, _| { a.copy_from_slice(&[1.0, 1.0, 1.0, 1.0 + e]); Ok(Filled::Both) };
        let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0] + y[1]; r[1] = y[0] + (1.0 + e) * y[1]; Ok(()) }, if user { Some(j) } else { None }, 0.0, &[0.0; 2], &[], &[0.0; 2], &[], &Options::default());
        assert_eq!(c.unwrap().rank, rank, "{user} {e}");
    }
}

/// F_y' = [1, 0; 1, 0], F_y = [0, 1; 0, 1 + e]: S is e/2 of the size of its terms, so the index is called
/// `Higher` below e = 2e-10 with a Jacobian and 2e-7 by differences.
#[test]
fn index_tolerances() {
    use LocalIndex::*;
    for (user, e, want) in [(true, 2.2e-10, One), (true, 1.8e-10, Higher), (false, 2.4e-7, One), (false, 1.6e-7, Higher)] {
        let j: &mut J = &mut |_, _, _, a, b| { a.copy_from_slice(&[0.0, 1.0, 0.0, 1.0 + e]); b.copy_from_slice(&[1.0, 0.0, 1.0, 0.0]); Ok(Filled::Both) };
        let mut calls = 0;
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { calls += 1; r[0] = p[0] + y[1]; r[1] = p[0] + (1.0 + e) * y[1]; Ok(()) };
        let c = consistent(f, if user { Some(j) } else { None }, 0.0, &[0.0; 2], &[], &[0.0; 2], &[], &Options::default()).unwrap();
        assert_eq!((c.index, c.f_evals), (want, calls), "{user} {e}");
    }
}

/// The longer steps for y' (SPEC.md, "The step for y'"), F = g(y') + y - a from y = y0 and y' = 0:
/// all calls of F, the counter, and the largest |y'| at which F was called.
fn longest(g: impl Fn(f64) -> f64, y0: f64, a: f64, size: f64) -> (usize, f64) {
    let seen = RefCell::new((0, 0.0f64));
    let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        let mut q = seen.borrow_mut();
        *q = (q.0 + 1, q.1.max(p[0].abs()));
        r[0] = g(p[0]) + (y[0] - a);
        Ok(())
    }, None, 0.0, &[y0], &[true], &[0.0], &[], &Options { size_y: Some(vec![1.0]), size_yp: Some(vec![size]), polish: 0, ..Options::default() }).unwrap();
    assert_eq!((c.f_evals, c.iterations, c.index), (seen.borrow().0, 0, LocalIndex::Zero));
    seen.into_inner()
}

/// Exact by hand: 5 calls (the guess, two columns), 2 more if a longer step is made, 4 if it is refused.
#[test]
fn the_longer_steps() {
    // 2^-k y' beside a term of size 1: the step 2^-17 2^k, if that is above 8 times the first
    for (k, calls) in [(30, 7), (6, 7), (4, 7), (2, 5)] {
        assert_eq!(longest(|p| 2f64.powi(-k) * p, 1.0, 1.0, 1.0), (calls, H * if calls == 7 { 2f64.powi(k) } else { 1.0 }), "{k}");
    }
    // the residual 2^-20 (it passes) is the only term
    assert_eq!(longest(|p| p / 1024.0, 0.0, 1.0 / 1048576.0, 1.0 / 1048576.0), (7, H / 1024.0));
    // a cubic term changes the quotient at the longer step, 2^-7, by 1e-4 of itself: refused in both rounds; by 2e-7: taken
    let g = |e: f64| move |p: f64| p / 1024.0 * (1.0 + e * 16384.0 * p * p);
    assert_eq!((longest(g(1e-4), 1.0, 1.0, 1.0).0, longest(g(2e-7), 1.0, 1.0, 1.0).0), (9, 7));
}

/// Entries of the kernel of F_y' below 8 n eta / rho count as rounding (SPEC.md, "Rounding in T and U"). The third
/// equation is y2 = 0 and the kernel is (d - 1, -d, 1) or (-1, -d, 1), so the exact index is 1 for all d, and the
/// answer turns to `Higher`, on the side of caution, where d sinks below that level.
#[test]
fn small_entries_of_a_kernel() {
    use LocalIndex::*;
    let e = 2f64.powi(-16);
    // rho about 1: 8 n eta = 5.3e-15 with a Jacobian, 1.4e-9 by differences; rho about 2^-17: 1e-9 with a Jacobian
    let simple = |d: f64| [1.0, 0.0, 1.0, 0.0, 1.0, d, 0.0, 0.0, 0.0];
    let close = |d: f64| [1.0, 1.0, 1.0, 1.0, 1.0 + e, 1.0 + e * d, 0.0, 0.0, 0.0];
    for (user, b, want) in [
        (true, simple(2e-14), One), (true, simple(2e-15), Higher), (false, simple(1e-8), One), (false, simple(4e-10), Higher),
        (true, close(2f64.powi(-20)), One), (true, close(2f64.powi(-32)), Higher),
    ] {
        let j: &mut J = &mut |_, _, _, fy, fp| { fy[7] = 1.0; fp.copy_from_slice(&b); Ok(Filled::Both) };
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { (0..3).for_each(|i| r[i] = (0..3).map(|k| b[i * 3 + k] * p[k]).sum()); r[2] = y[1]; Ok(()) };
        let c = consistent(f, if user { Some(j) } else { None }, 0.0, &[0.0; 3], &[], &[0.0; 3], &[], &Options::default()).unwrap();
        assert_eq!(c.index, want, "{user} {b:?}");
    }
}

/// The index of (F_y', F_y) = (b, c) by the pack, with this Jacobian, at y = y' = 0.
fn index(b: &[f64], c: &[f64], n: usize) -> LocalIndex {
    let j: &mut J = &mut |_, _, _, fy, fp| { fy.copy_from_slice(c); fp.copy_from_slice(b); Ok(Filled::Both) };
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { (0..n).for_each(|i| r[i] = (0..n).map(|k| b[i * n + k] * p[k] + c[i * n + k] * y[k]).sum()); Ok(()) };
    let z = vec![0.0; n];
    consistent(f, Some(j), 0.0, &z, &[], &z, &[], &Options::default()).unwrap().index
}

/// A chain y'_i + 2^-6 y'_(i+1) = 0, i < 12, and y_12 = 2^72 y_0: the kernel of F_y' is (1, -2^6, 2^12, ...), so S = 0
/// and the index is not 1. That is seen only when the fitted scaling has gone all along the chain.
#[test]
fn a_chain_takes_many_turns() {
    let n = 13;
    let (mut b, mut c) = (vec![0.0; n * n], vec![0.0; n * n]);
    for i in 0..n - 1 {
        b[i * n + i] = 1.0;
        b[i * n + i + 1] = 1.0 / 64.0;
    }
    c[n * n - n] = -2f64.powi(72);
    c[n * n - 1] = 1.0;
    assert_eq!(index(&b, &c, n), LocalIndex::Higher);
    // (and with the other sign S is not 0)
    c[n * n - n] = 2f64.powi(72);
    assert_eq!(index(&b, &c, n), LocalIndex::One);
}

/// Entries of S up to 1e-10 of their terms are rounding. y'_j in the rows 2j and 2j + 1, y_(3 + k) with the
/// coefficients 1 and s_jk - 1: S = s / sqrt 2, each a sum of two terms of about 1 / sqrt 2. s = diag(2, [q, q; -q, q]) is
/// regular, but its last block counts as 0 for q/2 < 1e-10, though the two columns are longer than that together.
#[test]
fn rounding_in_s() {
    for (q, want) in [(1.8e-10, LocalIndex::Higher), (2.2e-10, LocalIndex::One)] {
        let s = [2.0, 0.0, 0.0, 0.0, q, q, 0.0, -q, q];
        let (mut b, mut c) = (vec![0.0; 36], vec![0.0; 36]);
        for j in 0..3 {
            b[2 * j * 6 + j] = 1.0;
            b[(2 * j + 1) * 6 + j] = 1.0;
            for k in 0..3 {
                c[2 * j * 6 + 3 + k] = 1.0;
                c[(2 * j + 1) * 6 + 3 + k] = 1.0 - s[j * 3 + k];
            }
        }
        assert_eq!(index(&b, &c, 6), want, "{q}");
    }
}

/// A stop asked for while F runs ends both functions at their next poll, by the engine's unwinding.
#[test]
fn stops_when_asked() {
    use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
    for semi in [false, true] {
        let (flag, mut calls) = (Arc::new(AtomicBool::new(false)), 0);
        let f2 = flag.clone();
        let mut f = |y: &[f64], r: &mut [f64]| -> R { calls += 1; if calls == 4 { f2.store(true, Ordering::Relaxed); } r.copy_from_slice(y); Ok(()) };
        let (z, o) = ([1.0; 3], Options::default());
        let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| sagebrush_interrupt::with_session_stop(flag, || {
            if semi { semi_explicit(|_, y: &[f64], r: &mut [f64]| f(y, r), None, 0.0, &z, &[true; 3], &o) } else { consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| f(y, r), None, 0.0, &z, &[], &z, &[], &o) }
        })));
        assert!(out.unwrap_err().is::<sagebrush_interrupt::Interrupted>());
        // the pair of calls for one column is finished, no other is begun
        assert_eq!(calls, 5);
    }
}

/// `cancel` ends a call wherever it is asked: each of its polls in turn, the last ones in the index test.
#[test]
fn cancelled_at_every_poll() {
    let (z, o) = ([1.0; 4], Options::default());
    let run = |stop_at: usize| {
        let mut polls = 0;
        let mut f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r.copy_from_slice(&[p[0] + p[1] - y[0], p[0] + p[1] + y[2], y[1] - y[3], y[0] * y[3] - 2.0]); Ok(()) };
        let out = consistent_until(&mut f, None, 0.0, &z, &[], &z, &[], &o, &mut || { polls += 1; polls == stop_at });
        (out, polls)
    };
    let (whole, polls) = run(0);
    assert!(whole.is_ok() && polls > 100, "{polls}");
    for k in 1..=polls {
        assert_eq!(run(k), (Err(Error::Cancelled), k));
    }
}
