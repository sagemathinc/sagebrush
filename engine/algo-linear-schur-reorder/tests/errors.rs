//! Everything that must be refused, and the ends of the range.
mod common;
use common::*;
use schur_reorder::*;
use std::cell::Cell;

#[test]
fn input_that_makes_no_sense() {
    let t = [1.0, 0.0, 1.0, 2.0];
    let s = [false, true];
    let go = |t: &[f64], q: Option<&[f64]>, n, s: &[bool]| ordschur(t, q, n, s, &never).map(|_| ());
    assert!(matches!(go(&t[..3], None, 2, &s), Err(Error::BadLength(_))));
    assert!(matches!(go(&t, None, 2, &s[..1]), Err(Error::BadLength(_))));
    assert!(matches!(go(&t, Some(&t[..3]), 2, &s), Err(Error::BadLength(_))));
    assert!(matches!(ordschur_clusters(&t, None, 2, &[1.0], &never), Err(Error::BadLength(_))));
    assert!(matches!(ordeig(&t, 3), Err(Error::BadLength(_))));
    assert!(matches!(schur_sorted(&t, 1, &|_| true, &never), Err(Error::BadLength(_))));
    // (no limit of ours on n: only n^2 beyond an index is too large)
    assert!(matches!(go(&[], None, 8193, &[false; 8193]), Err(Error::BadLength(_))));
    assert_eq!(ordeig::<f64>(&[], usize::MAX), Err(Error::TooLarge));
    assert_eq!(cluster_condition::<f64>(&[], usize::MAX, 1, &never), Err(Error::TooLarge));
    assert_eq!(schur_sorted::<f64>(&[], usize::MAX, &|_| true, &never).map(|_| ()), Err(Error::TooLarge));
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for i in 0..4 {
            let mut x = t;
            x[i] = bad;
            assert_eq!(go(&x, None, 2, &s), Err(Error::NonFinite));
            assert_eq!(go(&t, Some(&x), 2, &s), Err(Error::NonFinite));
            assert_eq!(ordeig(&x, 2), Err(Error::NonFinite));
            assert_eq!(cluster_condition(&x, 2, 1, &never), Err(Error::NonFinite));
            assert_eq!(schur_sorted(&x, 2, &|_| true, &never).map(|_| ()), Err(Error::NonFinite));
            let z: Vec<C64> = t.iter().enumerate().map(|(j, t)| C64::new(*t, if j == i { bad } else { 0.0 })).collect();
            assert_eq!(ordeig(&z, 2), Err(Error::NonFinite));
        }
    }
    assert_eq!(ordschur_clusters(&t, None, 2, &[1.0, f64::NAN], &never).map(|_| ()), Err(Error::NonFinite));
    // not a Schur form, however small the entry
    for (i, row, column) in [(2, 2, 0), (3, 3, 0), (7, 3, 1)] {
        let mut x = vec![0.0; 16];
        x[i] = 5e-324;
        assert_eq!(ordeig(&x, 4), Err(Error::NotSchur { row, column }));
        assert_eq!(cluster_condition(&x, 4, 1, &never), Err(Error::NotSchur { row, column }));
    }
    let mut x = vec![0.0; 16];
    (x[6], x[11]) = (1.0, 1.0);
    assert_eq!(ordeig(&x, 4), Err(Error::NotSchur { row: 3, column: 2 }));
    assert_eq!(ordeig(&[C64::ONE; 4], 2), Err(Error::NotSchur { row: 1, column: 0 }));
    // Q not orthogonal
    for q in [[1.0, 0.0, 1e-9, 1.0], [2.0, 0.0, 0.0, 0.5], [0.0; 4], [1.0, 0.0, 1.0, 0.0], [1e200, 0.0, 0.0, 1e200], [1.0 + 1e-9, 0.0, 0.0, 1.0]] {
        assert!(matches!(go(&t, Some(&q), 2, &s), Err(Error::NotUnitary(d)) if d > 1e-10), "{q:?}");
    }
    assert!(go(&t, Some(&[1.0, 0.0, 1e-15, 1.0]), 2, &s).is_ok());
}

/// The departure from orthogonality is measured with both triangles. A Q that isn't good enough for the result is refused
/// as such, at once: before the sort asks whether to go on.
#[test]
fn a_poor_q() {
    for n in [2, 300] {
        let d = 1e-10;
        let mut q = vec![0.0; n * n];
        (0..n).for_each(|i| q[i * (n + 1)] = 1.0);
        q[(n - 1) * n] = d;
        let polls = Cell::new(0);
        let count = || {
            polls.set(polls.get() + 1);
            false
        };
        match ordschur(&vec![0.0; n * n], Some(&q), n, &vec![true; n], &count) {
            Err(Error::NotUnitary(orthogonality)) => assert!((orthogonality / (d * 2f64.sqrt()) - 1.0).abs() < 1e-3, "{orthogonality}"),
            x => panic!("{:?}", x.map(|_| ())),
        }
        // (one for each band of columns, and in its product one for each block)
        assert_eq!(polls.get(), if n == 2 { 1 } else { 2 * (1 + 2) });
        // the limit is 100 n 2^-53 on both sides of the call
        let most = 100.0 * n as f64 * f64::EPSILON / 2.0;
        for (f, good) in [(0.9, true), (1.1, false)] {
            q[(n - 1) * n] = f * most / 2f64.sqrt();
            let x = ordschur(&vec![0.0; n * n], Some(&q), n, &vec![true; n], &never);
            assert!(if good { x.is_ok() } else { matches!(x, Err(Error::NotUnitary(_))) });
        }
    }
}

#[test]
fn sizes_zero_and_one() {
    let x = ordschur::<f64>(&[], Some(&[]), 0, &[], &never).unwrap();
    assert_eq!((x.m, x.t.len(), x.backward_error, x.orthogonality), (0, 0, 0.0, 0.0));
    assert_eq!(ordschur_clusters::<C64>(&[], None, 0, &[], &never).unwrap().m, 0);
    assert_eq!(schur_sorted::<f64>(&[], 0, &|_| true, &never).unwrap().m, 0);
    assert_eq!(ordeig::<f64>(&[], 0), Ok(vec![]));
    assert_eq!(cluster_condition::<f64>(&[], 0, 0, &never).unwrap().s, 1.0);
    for v in [0.0, -3.0, 5e-324, f64::MAX] {
        for s in [false, true] {
            let x = ordschur(&[v], Some(&[-1.0]), 1, &[s], &never).unwrap();
            assert_eq!((x.m, x.t[0], x.q[0], x.from[0]), (s as usize, v, -1.0, 0));
            let x = schur_sorted(&[v], 1, &|z| z.re > 1.0, &never).unwrap();
            assert_eq!((x.m, x.t[0]), ((v > 1.0) as usize, v));
        }
        let c = cluster_condition(&[v], 1, 1, &never).unwrap();
        assert_eq!((c.s, c.sep, c.norm, c.mean.re), (1.0, v.abs(), v.abs(), v));
    }
    let x = ordschur(&[0.0; 9], None, 3, &[false, false, true], &never).unwrap();
    assert_eq!((x.m, x.backward_error, x.moved), (1, 0.0, 0.0));
}

#[test]
fn cancelled() {
    let mut r = Rng(3);
    let t = form::<f64>(&mut r, 100, 0);
    let q = unitary::<f64>(&mut r, 100);
    let select: Vec<bool> = (0..100).map(|i| i % 3 == 0).collect();
    let calls = Cell::new(0);
    let stop = Cell::new(usize::MAX);
    let cancel = || {
        calls.set(calls.get() + 1);
        calls.get() > stop.get()
    };
    let full = ordschur(&t, Some(&q), 100, &select, &cancel).unwrap();
    let total = calls.get();
    assert!(total > 10);
    for k in 0..total {
        calls.set(0);
        stop.set(k);
        assert_eq!(ordschur(&t, Some(&q), 100, &select, &cancel).map(|_| ()), Err(Error::Cancelled));
        assert_eq!(calls.get(), k + 1);
    }
    let (mut k, mut done) = (0, false);
    while !done {
        calls.set(0);
        stop.set(k);
        done = match cluster_condition(&full.t, 100, full.m, &cancel) {
            Ok(_) => true,
            Err(e) => e == Error::Cancelled || panic!("{e}"),
        } && calls.get() <= k;
        k += 1;
    }
    assert!(k > 10);
    calls.set(0);
    stop.set(0);
    let a = vec![1.0; 10000];
    assert_eq!(schur_sorted(&a, 100, &|_| true, &cancel).map(|_| ()), Err(Error::Cancelled));
}

/// A form that no attempt orders, with blocks out of balance by 10^39 and 10^43: reported, with nothing returned.
#[test]
fn refused() {
    #[rustfmt::skip]
    let t = [1.579850771307889, -2.0507253020882444e39, 0.0, 0.0, 9.028392135812485e-51, 1.579850771307889, 0.0, 0.0,
        -1.3693465440419616e38, 3.08057160334748e-43, 1.5798507713078893, -1.5511437242927795e-37,
        3.1305142864504573e-48, -8.736366477266253e-31, 1.1936193854974149e26, 1.5798507713078893];
    match ordschur(&t, None, 4, &[false, false, true, true], &never) {
        Err(Error::Refused { row: 0, left }) => assert!(left > 2e-15 && left < 1.0),
        x => panic!("{x:?}"),
    }
    // the same block inside a larger form, behind a real eigenvalue, and across windows
    for (n, at) in [(6, 1), (90, 70)] {
        let mut b = vec![0.0; n * n];
        (0..n).for_each(|i| b[i * (n + 1)] = i as f64);
        for c in 0..4 {
            for r in 0..4 {
                b[at + r + (at + c) * n] = t[r + 4 * c];
            }
        }
        let select: Vec<bool> = (0..n).map(|i| i == at + 2).collect();
        assert!(matches!(ordschur(&b, None, n, &select, &never), Err(Error::Refused { row, .. }) if row == at), "{n}");
    }
}

/// A family where dlaexc refuses one swap of two pairs in twelve, and round 2 refused one in 200.
#[test]
fn second_attempt() {
    let mut r = Rng(2);
    let mut refused = [0; 3];
    for i in 0..30000 {
        let (t, (p, q)) = hard_swap(&mut r, i);
        let n = p + q;
        let keys: Vec<f64> = (0..n).map(|i| (i >= p) as u8 as f64).collect();
        match ordschur_clusters(&t, None, n, &keys, &never) {
            Ok(x) => {
                reorder_check::reordered(n, &t, None, &keys, &x.t, &x.q, 1e-14).unwrap();
            }
            Err(Error::Refused { .. }) => refused[i % 3] += 1,
            Err(e) => panic!("{e}"),
        }
    }
    assert_eq!(refused, [0; 3]);
    // here a smaller limit for the pivots isn't enough; twice the precision is
    for kind in [7, 8] {
        let mut r = Rng(3);
        for _ in 0..100000 {
            let n = 4 + r.below(3);
            let t = form::<f64>(&mut r, n, kind);
            let select: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
            ordschur(&t, None, n, &select, &never).unwrap();
        }
    }
}

/// Blocks out of balance: the eigenvalues may be far apart, and still X is huge and its smaller singular value isn't. Its
/// equation is balanced by powers of two first. (Round 2 refused the two forms, and 14 % of the random ones.)
#[test]
fn blocks_out_of_balance() {
    let form = |x: [f64; 2], y: [f64; 2], f: [f64; 2], c: [f64; 4]| {
        [x[0], -y[0] / f[0], 0.0, 0.0, y[0] * f[0], x[0], 0.0, 0.0, c[0], c[1], x[1], -y[1] / f[1], c[2], c[3], y[1] * f[1], x[1]]
    };
    let go = |t: [f64; 16]| {
        let keys = [0.0, 0.0, 1.0, 1.0];
        let x = ordschur_clusters(&t, None, 4, &keys, &never).unwrap_or_else(|e| panic!("{e} {t:?}"));
        reorder_check::reordered(4, &t, None, &keys, &x.t, &x.q, 1e-14).unwrap();
    };
    go(form([0.0, 1.0], [1.0; 2], [1e-12, 1e8], [1.0, 0.0, 0.0, 1.0]));
    go(form([0.0, 100.0], [1.0; 2], [1e10, 1e-14], [1.0, 0.0, 0.0, 1.0]));
    // only the third attempt, without the balance, makes the first one; in the second one squares would leave the range
    #[rustfmt::skip]
    go([1.8754785025402494, -5.368626534642304e42, 0.0, 0.0, 2.9633704922985146e-46, 1.8754785025402494, 0.0, 0.0,
        -2.1208661940489073e44, -4.540157191748786e11, 1.8754784938516573, -6.466346260251035e43,
        9.556905346913824e47, 1.9579886513288679e-56, 2.460312046984877e-47, 1.8754784938516573]);
    #[rustfmt::skip]
    go([-5.472205612609955e-1, -6.292180047179719e87, 0.0, 0.0, 3.978877675291713e-104, -5.472205612609955e-1, 0.0, 0.0,
        -5.69451080510195e97, -4.997252895875881e-13, -5.472205612609957e-1, -2.310712699827429e23,
        -3.674873166909323e-100, -5.2239468536501664e-18, 1.0834672229268961e-39, -5.472205612609957e-1]);
    let mut r = Rng(41);
    for i in 0..60000 {
        let span = [14.0, 30.0, 150.0][i % 3];
        let [a, b, c, d] = [(); 4].map(|_| r.normal());
        let (y, f) = ([0.1 + a.abs(), 0.1 + b.abs()], [r.power(-span, span).abs(), r.power(-span, span).abs()]);
        go(form([c, d], y, f, [(); 4].map(|_| r.normal())));
    }
}

/// Close to the border an eigenvalue can cross it on the way; then the caller hears of it.
#[test]
fn condition_lost() {
    let mut r = Rng(8);
    let (mut lost, mut kept) = (0, 0);
    for _ in 0..4000 {
        // pairs with real parts of the size of rounding errors, and a large coupling
        let n = 6;
        let mut t = form::<f64>(&mut r, n, 5);
        for j in 0..n {
            t[j * (n + 1)] = 0.0;
        }
        for j in (0..n - 1).filter(|j| t[j + 1 + j * n] != 0.0).collect::<Vec<_>>() {
            let x = 1e-14 * r.normal();
            (t[j * (n + 1)], t[(j + 1) * (n + 1)]) = (x, x);
        }
        match schur_sorted(&t, n, &|z| z.re < 0.0, &never) {
            Ok(x) => {
                kept += 1;
                reorder_check::sorted(n, &t, &x.t, &x.q, x.m, &|x, _| x < 0.0, 1e-13).unwrap();
            }
            Err(Error::ConditionLost(i)) => {
                assert!(i < n);
                lost += 1;
            }
            Err(e) => panic!("{e}"),
        }
    }
    assert!(lost > 20 && kept > 20, "{lost} {kept}");
}

#[test]
fn messages() {
    for e in [Error::TooLarge, Error::NonFinite, Error::NotUnitary(1.0), Error::ConditionLost(3), Error::Refused { row: 1, left: 0.1 }, Error::Overflow, Error::Schur(EigError::NonFinite)] {
        assert!(!e.to_string().is_empty());
    }
}
