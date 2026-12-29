//! The checker accepts results made by hand and refuses broken ones. No code of the pack is used.
use reorder_check::{exact, reordered, sorted, Entry};

/// [1 1; 0 2] and [2 1; 0 1] with (1, 1) / sqrt 2 first, scaled by s; and a pair a +- i y behind it, coupled to nothing.
fn good(s: f64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let h = 0.5f64.sqrt();
    #[rustfmt::skip]
    let t0 = [1.0, 0.0, 0.0, 0.0, 1.0, 2.0, 0.0, 0.0, 0.0, 0.0, 3.0, -4.0, 0.0, 0.0, 1.0, 3.0];
    #[rustfmt::skip]
    let t1 = [2.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 3.0, -4.0, 0.0, 0.0, 1.0, 3.0];
    #[rustfmt::skip]
    let q1 = [h, h, 0.0, 0.0, -h, h, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0];
    (t0.map(|x| x * s).to_vec(), t1.map(|x| x * s).to_vec(), q1.to_vec())
}
const KEY: [f64; 4] = [1.0, 2.0, 0.0, 0.0];
const LIMIT: f64 = 1e-14;

#[test]
fn accepts() {
    for s in [1.0, 1e-300, 1e300, 1e-160, -1e160] {
        let (t0, t1, q1) = good(s);
        let r = reordered(4, &t0, None, &KEY, &t1, &q1, LIMIT).unwrap();
        assert!(r.backward < 1e-15 && r.moved == 0.0 && r.leading == 1 && r.split == 0);
        let id: Vec<f64> = (0..16).map(|i| (i % 5 == 0) as u8 as f64).collect();
        reordered(4, &t0, Some(&id), &KEY, &t1, &q1, LIMIT).unwrap();
        if s > 0.0 {
            sorted(4, &t0, &t1, &q1, 1, &|x, _| x == 2.0 * s, LIMIT).unwrap();
        }
    }
}

#[test]
fn refuses_broken_results() {
    for s in [1.0, 1e-300, 1e300, 1e-160, 1e160] {
        let (t0, t1, q1) = good(s);
        let no = |t0: &[f64], key: &[f64], t1: &[f64], q1: &[f64], why: &str| {
            let r = reordered(4, t0, None, key, t1, q1, LIMIT);
            assert!(r.as_ref().is_err_and(|e| e.contains(why)), "{s} {why}: {r:?}");
        };
        let with = |a: &[f64], i: usize, x: f64| {
            let mut a = a.to_vec();
            a[i] = x;
            a
        };
        // the wrong order, or none
        no(&t0, &[2.0, 1.0, 0.0, 0.0], &t1, &q1, "doesn't hold");
        no(&t0, &[1.0, 2.0, 0.0, 3.0], &t1, &q1, "doesn't hold");
        no(&t0, &KEY, &t0, &(0..16).map(|i| (i % 5 == 0) as u8 as f64).collect::<Vec<_>>(), "doesn't hold");
        // a changed eigenvalue, the last bit
        no(&t0, &KEY, &with(&t1, 0, 2.0 * s * (1.0 + f64::EPSILON)), &q1, "doesn't hold");
        // small and large errors in T and in Q
        no(&t0, &KEY, &with(&t1, 4, s * (1.0 + 1e-12)), &q1, "backward");
        no(&t0, &KEY, &with(&t1, 4, -s), &q1, "backward");
        no(&t0, &KEY, &with(&t1, 14, 0.0), &q1, "standard");
        no(&t0, &KEY, &with(&t1, 9, 1e-12 * s), &q1, "backward");
        no(&t0, &KEY, &t1, &with(&q1, 0, 0.7071067811), "unitary");
        no(&t0, &KEY, &t1, &with(&q1, 0, -q1[0]), "unitary");
        no(&t0, &KEY, &t1, &with(&q1, 10, -1.0), "backward");
        no(&t0, &KEY, &t1, &q1.iter().map(|x| x * (1.0 + 1e-13)).collect::<Vec<_>>(), "unitary");
        no(&t0, &KEY, &t1, &q1.iter().map(|x| x * 1e200).collect::<Vec<_>>(), "unitary");
        no(&t0, &KEY, &t1, &[0.0; 16], "unitary");
        // not a Schur form, or not in standard form
        no(&t0, &KEY, &with(&t1, 3, 5e-324), &q1, "not a Schur form");
        no(&t0, &KEY, &with(&t1, 15, 3.0 * s * (1.0 + 1e-15)), &q1, "standard");
        no(&t0, &KEY, &with(&t1, 14, -s), &q1, "standard");
        no(&t0, &KEY, &with(&with(&t1, 11, 0.0), 10, 3.0 * s), &q1, "backward");
        no(&with(&t0, 14, -s), &KEY, &t1, &q1, "real eigenvalues");
        // numbers that aren't
        for bad in [f64::NAN, f64::INFINITY] {
            for i in [0, 3, 12] {
                no(&t0, &KEY, &with(&t1, i, bad), &q1, "finite");
                no(&t0, &KEY, &t1, &with(&q1, i, bad), "finite");
                no(&with(&t0, i, bad), &KEY, &t1, &q1, "finite");
            }
        }
        no(&t0, &[1.0, f64::NAN, 0.0, 0.0], &t1, &q1, "key");
        no(&t0, &KEY, &t1[..12], &q1, "lengths");
        // the condition: wrong count, wrong side, wrong matrix
        let f = |x: f64, _: f64| x == 2.0 * s;
        assert!(sorted(4, &t0, &t1, &q1, 2, &f, LIMIT).is_err());
        assert!(sorted(4, &t0, &t1, &q1, 0, &f, LIMIT).is_err());
        assert!(sorted(4, &t0, &t1, &q1, 1, &|x, _| x == s, LIMIT).is_err());
        assert!(sorted(4, &t1, &t1, &q1, 1, &f, LIMIT).is_err());
        assert!(sorted(4, &t0, &t1, &with(&q1, 5, 0.7), 1, &f, LIMIT).is_err());
        // half a pair counts as the pair
        assert!(sorted(4, &t1, &t1, &(0..16).map(|i| (i % 5 == 0) as u8 as f64).collect::<Vec<_>>(), 0, &|_, y| y < 0.0, LIMIT).is_err());
    }
    let (t0, t1, q1) = good(1.0);
    for limit in [0.0, -1.0, f64::NAN, f64::INFINITY, 1.0] {
        assert!(reordered(4, &t0, None, &KEY, &t1, &q1, limit).is_err());
        assert!(sorted(4, &t0, &t1, &q1, 1, &|x, _| x == 2.0, limit).is_err());
    }
}

#[test]
fn complex_forms() {
    // [0 3+4i; 0 12]: the vector for 12 is (5, 12 (3 - 4i) / 5) / 13 up to a phase
    let z = (0.0, 0.0);
    let t0 = [z, z, (3.0, 4.0), (12.0, 0.0)];
    let t1 = [(12.0, 0.0), z, (3.0, 4.0), z];
    let (c, s) = (5.0 / 13.0, (12.0 * 3.0 / 65.0, -12.0 * 4.0 / 65.0));
    let q = [(c, 0.0), s, (-s.0, s.1), (c, 0.0)];
    let key = [0.0, 1.0];
    reordered(2, &t0, None, &key, &t1, &q, 1e-15).unwrap();
    let mut b = t1;
    b[2] = (3.0, -4.0);
    assert!(reordered(2, &t0, None, &key, &b, &q, 1e-15).is_err());
    let mut b = t1;
    b[1] = (0.0, 1e-300);
    assert!(reordered(2, &t0, None, &key, &b, &q, 1e-15).unwrap_err().contains("not a Schur form"));
    let mut b = q;
    b[1].1 = -b[1].1;
    assert!(reordered(2, &t0, None, &key, &t1, &b, 1e-15).is_err());
}

#[test]
fn condition_numbers() {
    // X = -3, K = -1/4: exact values
    let e = exact(2, &[1.0, 0.0, 0.75, 1.25], 1).unwrap();
    for (a, b) in [(e.s, 0.1f64.sqrt()), (e.projector, 0.1f64.sqrt()), (e.sep1, 0.25), (e.sepf, 0.25)] {
        assert!((a - b).abs() < 1e-15);
    }
    // T11 = 0, T22 = diag(1, 2), T12 = (3, 8): X = -(3, 4), ||X|| = 5, K^-1 = -diag(1, 1/2)
    let e = exact(3, &[0.0, 0.0, 0.0, 3.0, 1.0, 0.0, 8.0, 0.0, 2.0], 1).unwrap();
    for (a, b) in [(e.s, 26f64.sqrt().recip()), (e.projector, 26f64.sqrt().recip()), (e.sep1, 1.0), (e.sepf, 1.25f64.sqrt().recip())] {
        assert!((a - b).abs() < 1e-15, "{a} {b}");
    }
    assert!(exact(2, &[1.0, 0.0, 1.0, 1.0], 1).is_err());
    assert!(exact(2, &[1.0, 0.0, 1.0, 1.0], 2).is_err());
    assert!(exact(2, &[1.0, 0.0, f64::NAN, 1.0], 1).is_err());
    assert!(exact::<f64>(usize::MAX, &[], 1).is_err());
    assert!(reordered::<f64>(usize::MAX, &[], None, &[], &[], &[], LIMIT).is_err());
    assert!(sorted::<f64>(usize::MAX, &[], &[], &[], 0, &|_, _| true, LIMIT).is_err());
}

/// Pairs in the wrong order: the form itself with Q = I is a perfect Schur form, only the order isn't the one asked for.
#[test]
fn refuses_pairs_in_the_wrong_order() {
    let id = |n: usize| (0..n * n).map(|i| (i % (n + 1) == 0) as u8 as f64).collect::<Vec<f64>>();
    // pairs x + i y with b = y f, c = -y / f, and a coupling above them
    let form = |p: &[(f64, f64, f64)], coupling: f64, s: f64| {
        let n = 2 * p.len();
        let mut t = vec![0.0; n * n];
        for c in 0..n {
            (0..c).for_each(|r| t[r + c * n] = s * coupling);
        }
        for (k, (x, y, f)) in p.iter().enumerate() {
            let k = 2 * k;
            (t[k * (n + 1)], t[(k + 1) * (n + 1)], t[k + (k + 1) * n], t[k + 1 + k * n]) = (s * x, s * x, s * y * f, -s * y / f);
        }
        t
    };
    for s in [1.0, 1e-300, 1e300, 1e-160, 1e160] {
        for (p, q) in [((1.0, 1.0, 1.0), (50.0, 7.0, 1.0)), ((0.0, 1.0, 1.0), (0.0, 2.0, 1.0)), ((1.0, 1.0, 2.0), (1.001, 1.0, -1.0)), ((1.0, 1.0, 1.0), (1.0, 1.0 + 1e-9, 1.0))] {
            let t = form(&[p, q], 0.0, s);
            let e = reordered(4, &t, None, &[0.0, 0.0, 1.0, 1.0], &t, &id(4), LIMIT).unwrap_err();
            assert!(e.contains("wrong order"), "{e}");
            reordered(4, &t, None, &[1.0, 0.0, 0.0, 0.5], &t, &id(4), LIMIT).unwrap();
            let t = form(&[p, q], 0.5, s);
            assert_eq!(reordered(4, &t, None, &[0.0, 0.0, 1.0, 1.0], &t, &id(4), LIMIT).is_err(), q.1 != 1.0 + 1e-9, "{p:?} {q:?}");
        }
        // the second and third of three, and a pair with real eigenvalues beside it
        let t = form(&[(1.0, 1.0, 1.0), (2.0, 1.0, 1.0), (3.0, 1.0, 1.0)], 0.3, s);
        assert!(reordered(6, &t, None, &[2.0, 2.0, 0.0, 0.0, 1.0, 1.0], &t, &id(6), LIMIT).unwrap_err().contains("wrong order"));
        reordered(6, &t, None, &[2.0, 2.0, 1.0, 1.0, 0.0, 0.0], &t, &id(6), LIMIT).unwrap();
    }
    // pairs that rounding can confuse may stand in each other's place: equal ones, and close ones with a large coupling
    let t = form(&[(1.0, 1.0, 1.0), (1.0, 1.0, 2.0)], 0.0, 1.0);
    reordered(4, &t, None, &[0.0, 0.0, 1.0, 1.0], &t, &id(4), LIMIT).unwrap();
    let t = form(&[(1.0, 1.0, 1.0), (1.0, 1.0 + 1e-9, 1.0)], 1e6, 1.0);
    reordered(4, &t, None, &[0.0, 0.0, 1.0, 1.0], &t, &id(4), LIMIT).unwrap();
}

/// T = 0 is a Schur form: both parts have the eigenvalue 0, so there are no exact condition numbers; it is its own reordered
/// form, and the Schur form of A = 0.
fn zero<E: Entry>(o: E, one: E) {
    for (n, m) in [(2, 1), (3, 1), (5, 3), (11, 1)] {
        let t = vec![o; n * n];
        let q: Vec<E> = (0..n * n).map(|i| if i % (n + 1) == 0 { one } else { o }).collect();
        assert!(exact(n, &t, m).unwrap_err().contains("common eigenvalue"));
        let r = reordered(n, &t, None, &vec![1.0; n], &t, &q, LIMIT).unwrap();
        assert_eq!((r.backward, r.orthogonality, r.moved, r.leading, r.split), (0.0, 0.0, 0.0, n, 0));
        let r = sorted(n, &t, &t, &q, n, &|x, _| x == 0.0, LIMIT).unwrap();
        assert_eq!((r.backward, r.orthogonality, r.leading), (0.0, 0.0, n));
    }
}
#[test]
fn zero_forms() {
    zero(0.0, 1.0);
    zero(-0.0, 1.0);
    zero((0.0, 0.0), (1.0, 0.0));
}

/// Every public function on wild input: zeros, subnormal and huge numbers, NaN, infinities, wrong lengths, n = 0. Each call
/// must come back with a value or an error, and no value is NaN.
fn wild<E: Entry>(seed: u64, count: usize, make: fn(f64, f64) -> E) -> [usize; 3] {
    const V: [f64; 16] =
        [0.0, 0.0, 0.0, -0.0, 1.0, -1.0, 2.0, 0.5, 5e-324, -5e-324, 2.2250738585072014e-308, 1e-160, 1e160, f64::MAX, f64::NAN, f64::INFINITY];
    let mut s = seed;
    let mut below = |n: usize| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((s >> 33) % n as u64) as usize
    };
    let mut good = [0; 3];
    for _ in 0..count {
        let n = below(6);
        // the first 14 values are finite; 8 of them are of moderate size
        let kinds = [4, 8, 14, 14, 16][below(5)];
        let mut matrix = |form: usize| -> Vec<E> {
            // 0: any, 1: triangular, 2: subdiagonal entries at even places, 3: the unit matrix, 4: zero
            let mut a: Vec<E> = (0..n * n)
                .map(|k| {
                    let (i, j) = (k % n, k / n);
                    let (x, y) = (V[below(kinds)], V[below(kinds)]);
                    let keep = form == 0 || i <= j || (form == 2 && i == j + 1 && j % 2 == 0);
                    if form == 3 { make((i == j) as u8 as f64, 0.0) } else if keep && form != 4 { make(x, y) } else { make(0.0, 0.0) }
                })
                .collect();
            if below(40) == 0 {
                a.push(make(1.0, 0.0));
            } else if below(40) == 0 {
                a.pop();
            }
            a
        };
        let (t0, q0) = (matrix([0, 1, 1, 2, 2, 4][seed as usize % 6]), matrix(3));
        let (t1, q1) = (if n % 2 == 0 { t0.clone() } else { matrix(2) }, matrix([3, 3, 3, 0][n % 4]));
        let mut key: Vec<f64> = (0..n).map(|_| V[below(kinds)]).collect();
        if below(3) > 0 {
            key.fill(1.0);
        }
        let limit = [1e-14, 1e-3, 0.0, f64::NAN, -1.0][[0, 0, 0, 1, 2, 3, 4][below(7)]];
        let m = [below(n + 2), n, usize::MAX][[0, 0, 0, 1, 2][below(5)]];
        if let Ok(e) = exact(n, &t0, m) {
            assert!(![e.s, e.projector, e.sep1, e.sepf].iter().any(|x| x.is_nan()), "{e:?}");
            good[0] += 1;
        }
        let q = if below(2) == 0 { None } else { Some(&q0[..]) };
        let r = [reordered(n, &t0, q, &key, &t1, &q1, limit), sorted(n, &t0, &t1, &q1, m, &|x, _| x == 0.0 || x.is_nan() || below_one(x), limit)];
        for (k, r) in r.iter().enumerate() {
            if let Ok(r) = r {
                assert!(![r.backward, r.orthogonality, r.moved].iter().any(|x| x.is_nan()), "{r:?}");
                good[k + 1] += 1;
            }
        }
    }
    good
}
fn below_one(x: f64) -> bool {
    x.abs() < 1.0
}
#[test]
fn wild_input() {
    let count = std::env::var("WILD").ok().and_then(|x| x.parse().ok()).unwrap_or(3000);
    let mut good = [0; 3];
    for seed in 0..12 {
        for g in [wild(seed, count, |x, _| x), wild(seed, count, |x, y| (x, y))] {
            (0..3).for_each(|k| good[k] += g[k]);
        }
    }
    // the input isn't so wild that nothing gets past the first tests
    println!("{good:?} of {}", 24 * count);
    assert!(good.iter().all(|g| *g > count / 10), "{good:?}");
}
