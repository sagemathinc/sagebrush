use qap::*;

fn never() -> bool {
    false
}

fn faq_of(n: usize, a: &[f64], b: &[f64], o: FaqOptions) -> Result<Faq, Error> {
    faq(n, a, b, &o, &mut never)
}

const A: [f64; 9] = [0., 1., 2., 3., 0., 4., 5., 6., 0.];
const B: [f64; 9] = [0., 5., 2., 1., 0., 3., 4., 7., 0.];

#[test]
fn refusals() {
    let d = FaqOptions::default();
    for (a, b) in [(&A[..8], &B[..]), (&A[..], &B[..4])] {
        assert_eq!(faq_of(3, a, b, d), Err(Error::Shape));
        assert_eq!(two_opt(3, a, b, &Default::default(), &mut never), Err(Error::Shape));
        assert_eq!(exact(3, a, b, false, &[], &mut never), Err(Error::Shape));
    }
    assert_eq!(faq_of(usize::MAX, &A, &B, d), Err(Error::TooLarge));
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for k in [0, 8] {
            let (mut x, mut y) = (A, B);
            x[k] = bad;
            y[k] = bad;
            for (a, b) in [(&x, &B), (&A, &y)] {
                assert_eq!(faq_of(3, a, b, d), Err(Error::NotFinite));
                assert_eq!(two_opt(3, a, b, &Default::default(), &mut never), Err(Error::NotFinite));
                assert_eq!(exact(3, a, b, true, &[], &mut never), Err(Error::NotFinite));
            }
        }
    }
    for pairs in [&[(3, 0)][..], &[(0, 3)], &[(0, 1), (0, 2)], &[(0, 1), (1, 1)], &[(0, 0), (1, 1), (2, 2), (0, 0)]] {
        assert_eq!(faq_of(3, &A, &B, FaqOptions { partial_match: pairs, ..d }), Err(Error::PartialMatch));
        let o = TwoOptOptions { partial_match: pairs, ..Default::default() };
        assert_eq!(two_opt(3, &A, &B, &o, &mut never), Err(Error::PartialMatch));
        let o = TwoOptOptions { partial_guess: pairs, ..Default::default() };
        assert_eq!(two_opt(3, &A, &B, &o, &mut never), Err(Error::PartialGuess));
        assert_eq!(exact(3, &A, &B, false, pairs, &mut never), Err(Error::PartialMatch));
    }
    for order in [&[0, 1][..], &[0, 1, 1], &[0, 1, 3], &[0, 1, 2, 3]] {
        assert_eq!(faq_of(3, &A, &B, FaqOptions { shuffle: Some(order), ..d }), Err(Error::Order));
        let o = TwoOptOptions { fill: Some(order), ..Default::default() };
        assert_eq!(two_opt(3, &A, &B, &o, &mut never), Err(Error::Order));
    }
    for tol in [0.0, -1.0, f64::NAN] {
        assert_eq!(faq_of(3, &A, &B, FaqOptions { tol, ..d }), Err(Error::Option));
    }
    assert_eq!(faq_of(3, &A, &B, FaqOptions { max_iter: 0, ..d }), Err(Error::Option));
    let large = vec![0.0; (EXACT_MAX_N + 1) * (EXACT_MAX_N + 1)];
    assert_eq!(exact(EXACT_MAX_N + 1, &large, &large, false, &[], &mut never), Err(Error::TooLarge));
    assert_eq!(objective(3, &A, &B, &[0, 1, 1], &mut never), Err(Error::Order));
    assert_eq!(faq_of(1, &[1e200], &[1e200], d), Err(Error::Overflow));
}

#[test]
fn starts() {
    let d = FaqOptions::default();
    let start = |p: &[f64]| faq_of(2, &[0., 1., 2., 0.], &[0., 3., 1., 0.], FaqOptions { start: Start::Given(p), ..d });
    assert!(start(&[0.5; 4]).is_ok());
    // sums within 1e-5 + 1e-8 of 1, as numpy.allclose
    assert!(start(&[0.5 + 1.0e-5, 0.5, 0.5, 0.5 - 1.0e-5]).is_ok());
    assert_eq!(start(&[0.5 + 1.002e-5, 0.5, 0.5, 0.5]), Err(Error::Start));
    assert_eq!(start(&[0.5 - 1.002e-5, 0.5, 0.5, 0.5]), Err(Error::Start));
    // rows right and columns wrong, columns right and rows wrong, a negative entry, a NaN, a wrong size
    assert_eq!(start(&[0.9, 0.1, 0.9, 0.1]), Err(Error::Start));
    assert_eq!(start(&[0.9, 0.9, 0.1, 0.1]), Err(Error::Start));
    assert_eq!(start(&[1.1, -0.1, -0.1, 1.1]), Err(Error::Start));
    assert_eq!(start(&[f64::NAN, 0.5, 0.5, 0.5]), Err(Error::Start));
    assert_eq!(start(&[1.0]), Err(Error::Start));
    let uniforms = |u: &[f64]| faq_of(2, &[0., 1., 2., 0.], &[0., 3., 1., 0.], FaqOptions { start: Start::Uniforms(u), ..d });
    assert!(uniforms(&[0.2, 0.7, 0.9, 0.1]).is_ok());
    for bad in [&[0.2, 0.7, 1.1, 0.1][..], &[0.2, 0.7, -0.1, 0.1], &[f64::NAN; 4], &[0.5; 3]] {
        assert_eq!(uniforms(bad), Err(Error::Start));
    }
    // a row of zeros; a triangle (its corner goes to 0, slowly); two rows with one column to share
    assert_eq!(uniforms(&[0.0, 0.0, 0.3, 0.4]), Err(Error::NotBalanced));
    assert!(uniforms(&[1.0, 1.0, 0.0, 1.0]).is_ok());
    let two = [1., 0., 0., 1., 0., 0., 1., 1., 1.];
    assert_eq!(faq_of(3, &A, &B, FaqOptions { start: Start::Uniforms(&two), ..d }), Err(Error::NotBalanced));
}

#[test]
fn no_rows_left() {
    let none: &[f64] = &[];
    for maximize in [false, true] {
        let r = faq_of(0, none, none, FaqOptions { maximize, ..Default::default() }).unwrap();
        assert_eq!(r, Faq { col_ind: vec![], fun: 0.0, nit: 0, converged: true });
        let r = two_opt(0, none, none, &TwoOptOptions { maximize, ..Default::default() }, &mut never).unwrap();
        assert_eq!((r.col_ind.len(), r.fun, r.nit, r.local_optimum), (0, 0.0, 0, true));
        assert_eq!(exact(0, none, none, maximize, &[], &mut never), Ok((vec![], 0.0)));
    }
    // all rows matched, in any order of the pairs
    let pairs = [(2, 0), (0, 1), (1, 2)];
    let r = faq_of(3, &A, &B, FaqOptions { partial_match: &pairs, ..Default::default() }).unwrap();
    assert_eq!((&r.col_ind[..], r.nit), (&[1, 2, 0][..], 0));
    assert_eq!(r.fun, objective(3, &A, &B, &[1, 2, 0], &mut never).unwrap());
    let o = TwoOptOptions { partial_match: &pairs, ..Default::default() };
    assert_eq!(two_opt(3, &A, &B, &o, &mut never).unwrap().col_ind, [1, 2, 0]);
    let o = FaqOptions { partial_match: &pairs, start: Start::Given(&[1.0]), ..Default::default() };
    assert_eq!(faq_of(3, &A, &B, o), Err(Error::Start));
}

#[test]
fn matches_go_before_guesses() {
    // the guess (1, 1) takes the matched column and (0, 2) the matched row: both are left out
    let o = TwoOptOptions {
        partial_match: &[(0, 1)],
        partial_guess: &[(1, 1), (0, 2), (3, 0)],
        fill: Some(&[1, 0]),
        max_tests: Some(0),
        ..Default::default()
    };
    let z = [0.0; 16];
    let r = two_opt(4, &z, &z, &o, &mut never).unwrap();
    assert_eq!((&r.col_ind[..], r.local_optimum, r.tests), (&[1, 3, 2, 0][..], false, 0));
}

#[test]
fn limits_on_tests() {
    let n = 12;
    let x: Vec<f64> = (0..n * n).map(|k| ((k * k * 7 + 3 * k) % 101) as f64).collect();
    let y: Vec<f64> = (0..n * n).map(|k| ((k * k * 5 + 11 * k) % 97) as f64).collect();
    let run = |max_tests| two_opt(n, &x, &y, &TwoOptOptions { max_tests, ..Default::default() }, &mut never).unwrap();
    let all = run(None);
    assert!(all.local_optimum && all.moves > 3);
    let same = run(Some(all.tests));
    assert_eq!(same, all);
    let short = run(Some(all.tests - 1));
    assert!(!short.local_optimum && short.tests == all.tests - 1);
}

/// The step ends at tol exactly as documented: strictly below, and max_iter otherwise.
#[test]
fn ends() {
    let n = 9;
    let x: Vec<f64> = (0..n * n).map(|k| ((k * k * 7 + 3 * k) % 101) as f64 + 0.25).collect();
    let y: Vec<f64> = (0..n * n).map(|k| ((k * k * 5 + 11 * k) % 97) as f64 + 0.5).collect();
    let run = |max_iter, tol| faq_of(n, &x, &y, FaqOptions { max_iter, tol, ..Default::default() }).unwrap();
    let all = run(1000, 1e-9);
    assert!(all.converged && all.nit > 2, "{all:?}");
    let short = run(all.nit - 1, 1e-9);
    assert!(!short.converged && short.nit == all.nit - 1);
    assert_eq!(run(1000, f64::INFINITY).nit, 1);
    // a step from one corner to another has length 2 / sqrt(2) for two free rows: not below a tol of it
    let start = Start::Given(&[1., 0., 0., 1.]);
    let o = |tol| FaqOptions { start, tol, max_iter: 1, maximize: true, partial_match: &[(0, 0)], ..Default::default() };
    let (a, b) = ([0., 0., 0., 1., 0., 0., 2., 0., 0.], [0., 0., 0., 2., 0., 0., 1., 0., 0.]);
    let long = 2.0 / 2f64.sqrt();
    let r = faq_of(3, &a, &b, o(long)).unwrap();
    assert_eq!((r.converged, &r.col_ind[..], r.fun), (false, &[0, 2, 1][..], 5.0));
    assert!(faq_of(3, &a, &b, o(long * 1.0001)).unwrap().converged);
}

/// Between two corners of equal value the step goes to the new one, as SciPy's does.
#[test]
fn a_step_that_changes_nothing() {
    let z = [0.0; 4];
    for maximize in [false, true] {
        let o = FaqOptions { start: Start::Given(&[0., 1., 1., 0.]), maximize, ..Default::default() };
        assert_eq!(faq_of(2, &z, &z, o), Ok(Faq { col_ind: vec![0, 1], fun: 0.0, nit: 2, converged: true }));
    }
}

#[test]
fn cancelled_everywhere() {
    let n = 160;
    let x: Vec<f64> = (0..n * n).map(|k| ((k * k * 7 + 3 * k) % 1009) as f64).collect();
    let y: Vec<f64> = (0..n * n).map(|k| ((k * k * 5 + 11 * k) % 997) as f64).collect();
    let uniforms: Vec<f64> = (0..n * n).map(|k| ((k * 7919) % 1000) as f64 / 1000.0).collect();
    let run = |which: usize, stop: usize| {
        let mut polls = 0;
        let mut cancel = || {
            polls += 1;
            polls > stop
        };
        let r = match which {
            0 => faq(n, &x, &y, &FaqOptions::default(), &mut cancel).err(),
            1 => faq(n, &x, &y, &FaqOptions { start: Start::Uniforms(&uniforms), ..Default::default() }, &mut cancel).err(),
            2 => two_opt(n, &x, &y, &TwoOptOptions { max_tests: Some(100_000), ..Default::default() }, &mut cancel).err(),
            _ => exact(10, &x[..100], &y[..100], false, &[], &mut cancel).err(),
        };
        (r, polls)
    };
    for which in 0..4 {
        let (r, all) = run(which, usize::MAX);
        assert_eq!(r, None);
        assert!(all >= 3, "{which}: {all}");
        // refused at each poll, at once
        for stop in (0..all).step_by(1 + all / 20) {
            assert_eq!(run(which, stop), (Some(Error::Cancelled), stop + 1), "{which}");
        }
    }
}

/// Powers of two on A or B change nothing but the value.
#[test]
fn powers_of_two_change_nothing() {
    let n = 14;
    let x: Vec<f64> = (0..n * n).map(|k| ((k * k * 7 + 3 * k) % 1009) as f64 / 7.0).collect();
    let y: Vec<f64> = (0..n * n).map(|k| ((k * k * 5 + 11 * k) % 997) as f64 / 3.0).collect();
    let (f, t) = (faq_of(n, &x, &y, Default::default()).unwrap(), two_opt(n, &x, &y, &Default::default(), &mut never).unwrap());
    let times = |x: &[f64], e: i32| x.iter().map(|v| v * 2f64.powi(e)).collect::<Vec<_>>();
    for (e, g) in [(900, -900), (1000, -1000), (-960, 960), (-500, -500), (3, 0)] {
        let (x, y) = (times(&x, e), times(&y, g));
        let (h, u) = (faq_of(n, &x, &y, Default::default()).unwrap(), two_opt(n, &x, &y, &Default::default(), &mut never).unwrap());
        assert_eq!((&h.col_ind, h.nit), (&f.col_ind, f.nit));
        assert_eq!((&u.col_ind, u.nit), (&t.col_ind, t.nit));
        if e + g == 0 {
            assert_eq!((h.fun, u.fun), (f.fun, t.fun));
        }
    }
    // the smallest numbers there are: integers times 2^-1074
    let whole = |x: &[f64]| x.iter().map(|v| v.floor()).collect::<Vec<_>>();
    let tiny = |x: &[f64]| x.iter().map(|v| f64::from_bits(*v as u64)).collect::<Vec<_>>();
    let (x, y) = (whole(&x), whole(&y));
    let (f, g) = (faq_of(n, &x, &y, Default::default()).unwrap(), faq_of(n, &tiny(&x), &y, Default::default()).unwrap());
    assert_eq!((g.col_ind, g.nit, g.fun), (f.col_ind, f.nit, f64::from_bits(f.fun as u64)));
}
