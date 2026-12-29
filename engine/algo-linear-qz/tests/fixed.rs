//! Fixed numbers for every public function and every output field. `values/mod.rs` holds what tools/fixed.py computes
//! with 60 digits from the definitions in SPEC.md. The pencil R is the example of scipy.linalg.qz's documentation (1.18.1),
//! whose printed S, T, Q, Z are `R_REAL_FIRST_*` to the 8 digits given there. Other sources stand beside the test.
mod values;
use qz::*;
use values::*;

const U: f64 = f64::EPSILON;

fn re(x: f64) -> C64 {
    C64::new(x, 0.0)
}
fn z(x: &[[f64; 2]]) -> Vec<C64> {
    x.iter().map(|v| C64::new(v[0], v[1])).collect()
}
/// the pencils of tools/fixed.py, by columns
fn r_pencil() -> ([f64; 9], [f64; 9]) {
    ([1.0, 5.0, 2.0, 2.0, 5.0, 4.0, -1.0, 5.0, -8.0], [1.0, 3.0, 5.0, 1.0, 1.0, 6.0, -3.0, -1.0, -2.0])
}
fn c_pencil() -> (Vec<C64>, Vec<C64>) {
    (z(&[[1.0, 2.0], [-2.0, 0.0], [3.0, -1.0], [0.0, 4.0]]), z(&[[2.0, 0.0], [1.0, -1.0], [0.0, 1.0], [3.0, 0.0]]))
}
#[track_caller]
fn close(x: &[f64], want: &[f64], tol: f64) {
    assert_eq!(x.len(), want.len());
    for (i, (a, b)) in x.iter().zip(want).enumerate() {
        assert!((a - b).abs() <= tol * (1.0 + b.abs()), "entry {i}: {a:e}, expected {b:e}");
    }
}
#[track_caller]
fn close_c(x: &[C64], want: &[C64], tol: f64) {
    let f = |v: &[C64]| v.iter().flat_map(|z| [z.re, z.im]).collect::<Vec<_>>();
    close(&f(x), &f(want), tol);
}
fn sizes(x: &[C64]) -> Vec<f64> {
    x.iter().map(|v| v.abs()).collect()
}

/// S, T, Q, Z (sizes of the entries), alpha, beta for one order of the eigenvalues
type Form<'a> = ([&'a [f64]; 4], Vec<C64>, &'a [f64]);
fn real_first() -> Form<'static> {
    ([&R_REAL_FIRST_S, &R_REAL_FIRST_T, &R_REAL_FIRST_Q, &R_REAL_FIRST_Z], z(&R_REAL_FIRST_ALPHA), &R_REAL_FIRST_BETA)
}
fn pair_first() -> Form<'static> {
    ([&R_PAIR_FIRST_S, &R_PAIR_FIRST_T, &R_PAIR_FIRST_Q, &R_PAIR_FIRST_Z], z(&R_PAIR_FIRST_ALPHA), &R_PAIR_FIRST_BETA)
}
fn small_first() -> Form<'static> {
    ([&C_SMALL_FIRST_S, &C_SMALL_FIRST_T, &C_SMALL_FIRST_Q, &C_SMALL_FIRST_Z], z(&C_SMALL_FIRST_ALPHA), &C_SMALL_FIRST_BETA)
}
fn large_first() -> Form<'static> {
    ([&C_LARGE_FIRST_S, &C_LARGE_FIRST_T, &C_LARGE_FIRST_Q, &C_LARGE_FIRST_Z], z(&C_LARGE_FIRST_ALPHA), &C_LARGE_FIRST_BETA)
}

/// every field of a form of order n; A and B are rebuilt from it, which settles the signs
#[track_caller]
fn form<F: Copy>(s: &Schur<F>, c: fn(F) -> C64, a: &[C64], b: &[C64], want: &Form, distance: f64) {
    let n = s.n;
    assert_eq!(n * n, a.len());
    let m = |x: &[F]| x.iter().map(|&v| c(v)).collect::<Vec<_>>();
    let (q, zz) = (m(&s.q), m(&s.z));
    for (x, w) in [&s.s, &s.t, &s.q, &s.z].into_iter().zip(want.0) {
        close(&sizes(&m(x)), w, 1e-13);
    }
    for (x, orig) in [(m(&s.s), a), (m(&s.t), b)] {
        let mut p = vec![C64::ZERO; n * n];
        for (k, v) in p.iter_mut().enumerate() {
            let (i, j) = (k % n, k / n);
            for r in 0..n {
                for l in 0..n {
                    *v += q[i + r * n] * x[r + l * n] * zz[j + l * n].conj();
                }
            }
        }
        close_c(&p, orig, 1e-13);
    }
    close_c(&s.alpha, &want.1, 1e-13);
    close(&s.beta, want.2, 1e-13);
    regular(&s.regularity, n, distance);
    let b = s.backward;
    assert!([b.a, b.b, b.q, b.z].iter().all(|x| *x >= 0.0 && *x < 50.0 * U) && b.max() == b.a.max(b.b).max(b.q).max(b.z));
}
#[track_caller]
fn regular(g: &Regularity, n: usize, distance: f64) {
    assert!(!g.singular && g.tol == 10.0 * n as f64 * U, "{g:?}");
    close(&[g.distance], &[distance], 1e-13);
}

#[test]
fn real_schur_form() {
    let (a, b) = r_pencil();
    let (za, zb) = (a.map(re), b.map(re));
    let s = qz::qz(&a, &b, 3, &never).unwrap();
    // (the order is free without a selection)
    let want = if s.alpha[0].im == 0.0 { real_first() } else { pair_first() };
    form(&s, re, &za, &zb, &want, R_DISTANCE[0]);
    // re(w) < 0 holds for the real eigenvalue only
    for (g, want, count) in [(Region::Lhp, real_first(), 1), (Region::Rhp, pair_first(), 2)] {
        let o = ordqz(&a, &b, 3, &|x, y| g.holds(x, y), &never).unwrap();
        form(&o.schur, re, &za, &zb, &want, R_DISTANCE[0]);
        assert_eq!((o.selected, o.failed, o.complete), (count, None, true));
        // and from the finished form into the other order, and back
        let s = o.schur;
        let (key, other, top) = if count == 1 { ([3, 7, 5], pair_first(), 2) } else { ([1, 1, 2], real_first(), 1) };
        let o = reorder(&s.s, &s.t, &s.q, &s.z, 3, &key, &never).unwrap();
        form(&o.schur, re, &za, &zb, &other, R_DISTANCE[0]);
        assert_eq!((o.selected, o.failed, o.complete), (top, None, true));
        let (al, be, w) = ordeig(&s.s, &s.t, 3, &never).unwrap();
        close_c(&al, &want.1, 1e-13);
        close(&be, want.2, 1e-13);
        close_c(&w, &values(&want.1, want.2), 1e-13);
    }
}

#[test]
fn complex_schur_form() {
    let (a, b) = c_pencil();
    let s = zqz(&a, &b, 2, &never).unwrap();
    let want = if s.alpha[0].abs() < 1.0 { small_first() } else { large_first() };
    form(&s, |x| x, &a, &b, &want, C_DISTANCE[0]);
    for (g, want, other) in [(Region::Iuc, small_first(), large_first()), (Region::Ouc, large_first(), small_first())] {
        let o = zordqz(&a, &b, 2, &|x, y| g.holds(x, y), &never).unwrap();
        form(&o.schur, |x| x, &a, &b, &want, C_DISTANCE[0]);
        assert_eq!((o.selected, o.failed, o.complete), (1, None, true));
        let s = o.schur;
        let o = zreorder(&s.s, &s.t, &s.q, &s.z, 2, &[4, 9], &never).unwrap();
        form(&o.schur, |x| x, &a, &b, &other, C_DISTANCE[0]);
        assert_eq!((o.selected, o.failed, o.complete), (1, None, true));
        let (al, be, w) = zordeig(&s.s, &s.t, 2, &never).unwrap();
        close_c(&al, &want.1, 1e-13);
        close(&be, want.2, 1e-13);
        close_c(&w, &values(&want.1, want.2), 1e-13);
    }
}

/// T with an entry above the diagonal of the 2 x 2 block, and a negative one on its diagonal
#[test]
fn eigenvalues_of_a_given_pair() {
    let (s, t) = ([1.0, -3.0, 0.0, 2.0, 1.0, 0.0, 5.0, 7.0, 6.0], [2.0, 0.0, 0.0, 1.0, 1.0, 0.0, 4.0, 3.0, -4.0]);
    let (al, be, w) = ordeig(&s, &t, 3, &never).unwrap();
    close_c(&al, &z(&GIVEN_ALPHA), 1e-14);
    close(&be, &GIVEN_BETA, 1e-14);
    // det(A - w B) of the block: 2 w^2 - 6 w + 7 = 0
    let y = 5f64.sqrt() / 2.0;
    close_c(&w, &[C64::new(1.5, y), C64::new(1.5, -y), re(-1.5)], 1e-14);
}

/// Every field of `eig` and `zeig`, with each option.
#[test]
fn vectors_and_condition_numbers() {
    struct Want<'a> {
        w: &'a [[f64; 2]],
        two: [&'a [[f64; 2]]; 2],
        max: [&'a [[f64; 2]]; 2],
        condition: &'a [f64],
        distance: f64,
    }
    fn look(run: &dyn Fn(EigOpts) -> Eig, n: usize, want: &Want, forms: [Form; 2]) {
        for normalize in [Normalize::Two, Normalize::Max] {
            for (right, left) in [(true, true), (true, false), (false, true), (false, false)] {
                let e = run(EigOpts { left, right, normalize });
                assert_eq!(e.n, n);
                let w = z(want.w);
                // expected[j]: the number of the eigenvalue at place j
                let at: Vec<usize> = e.w.iter().map(|x| (0..n).min_by(|&i, &j| (*x - w[i]).abs().total_cmp(&(*x - w[j]).abs())).unwrap()).collect();
                close_c(&e.w, &at.iter().map(|&k| w[k]).collect::<Vec<_>>(), 1e-13);
                let f = if at[0] == 0 { &forms[0] } else { &forms[1] };
                close_c(&e.alpha, &f.1, 1e-13);
                close(&e.beta, f.2, 1e-13);
                let v = if normalize == Normalize::Two { want.two } else { want.max };
                for (on, x, r, v) in [(right, &e.vr, &e.residual_right, v[0]), (left, &e.vl, &e.residual_left, v[1])] {
                    let v = z(v);
                    let v: Vec<C64> = if on { at.iter().flat_map(|&k| v[k * n..(k + 1) * n].to_vec()).collect() } else { vec![] };
                    close_c(x, &v, 1e-13);
                    assert!(r.len() == if on { n } else { 0 } && r.iter().all(|x| *x >= 0.0 && *x < 10.0 * U));
                }
                let c: Vec<f64> = if left && right { at.iter().map(|&k| want.condition[k]).collect() } else { vec![] };
                close(&e.condition, &c, 1e-13);
                regular(&e.regularity, n, want.distance);
                assert!(e.backward.max() > 0.0 && e.backward.max() < 50.0 * U);
            }
        }
    }
    let (a, b) = r_pencil();
    let want =
        Want { w: &R_W, two: [&R_VR_TWO, &R_VL_TWO], max: [&R_VR_MAX, &R_VL_MAX], condition: &R_CONDITION, distance: R_DISTANCE[0] };
    look(&|o| eig(&a, &b, 3, o, &never).unwrap(), 3, &want, [real_first(), pair_first()]);
    let (a, b) = c_pencil();
    let want =
        Want { w: &C_W, two: [&C_VR_TWO, &C_VL_TWO], max: [&C_VR_MAX, &C_VL_MAX], condition: &C_CONDITION, distance: C_DISTANCE[0] };
    look(&|o| zeig(&a, &b, 2, o, &never).unwrap(), 2, &want, [small_first(), large_first()]);
    assert_eq!(EigOpts::default(), EigOpts { left: false, right: true, normalize: Normalize::Two });
}

#[test]
fn eigenvalues_only() {
    // the example of scipy.linalg.eigvals' documentation (1.18.1): 1 and -1
    let e = eigvals(&[0.0, 1.0, -1.0, 0.0], &[0.0, 1.0, 1.0, 1.0], 2, &never).unwrap();
    let mut w = e.w.clone();
    w.sort_by(|x, y| y.re.total_cmp(&x.re));
    close_c(&w, &[re(1.0), re(-1.0)], 1e-15);
    // and with homogeneous_eigvals = True: (3, 2), (8, 2), (7, 2)
    let d = |x: [f64; 3]| [x[0], 0.0, 0.0, 0.0, x[1], 0.0, 0.0, 0.0, x[2]];
    let e = eigvals(&d([3.0, 8.0, 7.0]), &d([2.0; 3]), 3, &never).unwrap();
    assert_eq!((e.alpha, e.beta, e.w), (vec![re(3.0), re(8.0), re(7.0)], vec![2.0; 3], vec![re(1.5), re(4.0), re(3.5)]));
    // R and C, all fields
    let (a, b) = r_pencil();
    let e = eigvals(&a, &b, 3, &never).unwrap();
    let f = if e.alpha[0].im == 0.0 { real_first() } else { pair_first() };
    close_c(&e.alpha, &f.1, 1e-13);
    close(&e.beta, f.2, 1e-13);
    close_c(&e.w, &values(&f.1, f.2), 1e-13);
    regular(&e.regularity, 3, R_DISTANCE[0]);
    let (a, b) = c_pencil();
    let e = zeigvals(&a, &b, 2, &never).unwrap();
    let f = if e.w[0].abs() < 1.0 { small_first() } else { large_first() };
    close_c(&e.alpha, &f.1, 1e-13);
    close(&e.beta, f.2, 1e-13);
    close_c(&e.w, &values(&f.1, f.2), 1e-13);
    regular(&e.regularity, 2, C_DISTANCE[0]);
}

/// Linear finite elements for -u'' = w u: A = tridiag(-1, 2, -1), B = tridiag(1, 4, 1) / 6 have the vectors
/// sin(i t), t = k pi / (n + 1), since sin((i - 1) t) + sin((i + 1) t) = 2 cos(t) sin(i t): w = 6 (1 - c) / (2 + c), c = cos(t).
/// n = 60 takes the blocked matrix product.
#[test]
fn finite_elements() {
    let n = 60;
    let tri = |x: f64, y: f64| -> Vec<f64> { (0..n * n).map(|k: usize| if k / n == k % n { x } else if (k / n).max(k % n) - (k / n).min(k % n) == 1 { y } else { 0.0 }).collect() };
    let (a, b) = (tri(2.0, -1.0), tri(4.0 / 6.0, 1.0 / 6.0));
    let turn = |x: &[f64], u: C64| x.iter().map(|v| u.scale(*v)).collect::<Vec<_>>();
    let (za, zb) = (turn(&a, C64::new(0.6, 0.8)), turn(&b, C64::new(0.0, 1.0)));
    let o = EigOpts { left: true, right: true, normalize: Normalize::Two };
    // the complex pencil has w (0.6 + 0.8 i) / i = w (0.8 - 0.6 i)
    for (e, u) in [(eig(&a, &b, n, o, &never).unwrap(), re(1.0)), (zeig(&za, &zb, n, o, &never).unwrap(), C64::new(0.8, -0.6))] {
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&i, &j| e.w[i].abs().total_cmp(&e.w[j].abs()));
        for (k, &j) in (1..=n).zip(&order) {
            let t = k as f64 * std::f64::consts::PI / (n + 1) as f64;
            let w = 6.0 * (1.0 - t.cos()) / (2.0 + t.cos());
            assert!((e.w[j] - u.scale(w)).abs() < 1e-13 * 12.0, "{k}: {:?}, expected {w}", e.w[j]);
            for v in [&e.vr, &e.vl] {
                for i in 0..n {
                    // the norm of the vector is sqrt((n + 1) / 2)
                    let s = ((i + 1) as f64 * t).sin() / ((n + 1) as f64 / 2.0).sqrt();
                    assert!((v[i + j * n].abs() - s.abs()).abs() < 1e-11, "vector {k}, entry {i}");
                }
            }
            // symmetric with x = y: 1 / hypot(x'Ax / ||A||, x'Bx / ||B||), squares of the norms: 4 n + 2 (n - 1), (16 n + 2 (n - 1)) / 36
            let (na, nb) = ((6 * n - 2) as f64, (18 * n - 2) as f64 / 36.0);
            let (p, q) = (2.0 - 2.0 * t.cos(), (4.0 + 2.0 * t.cos()) / 6.0);
            close(&[e.condition[j]], &[1.0 / (p / na.sqrt()).hypot(q / nb.sqrt())], 1e-11);
        }
    }
}

/// Where the first fixed point is an eigenvalue the second one decides; its value is `distance`.
#[test]
fn the_second_point_decides() {
    let [c, s, y, d] = SECOND_POINT;
    let g = eigvals(&[c, 0.0, 0.0, 1.0], &[s, 0.0, 0.0, y], 2, &never).unwrap().regularity;
    regular(&g, 2, d);
}

/// Entries just above what is dropped, each worth many digits of an eigenvalue. By hand.
#[test]
fn small_entries_that_count() {
    // [1 1; d 1], d = 4 ulp: 1 +- sqrt(d) = 1 +- 2^-25. (Dropped at 2 ulp and below.)
    let e = eigvals(&[1.0, 4.0 * U, 1.0, 1.0], &[1.0, 0.0, 0.0, 1.0], 2, &never).unwrap();
    let mut w: Vec<f64> = e.w.iter().map(|z| z.re).collect();
    w.sort_by(f64::total_cmp);
    let r = 2f64.powi(-25);
    assert!((w[0] - (1.0 - r)).abs() < 1e-3 * r && (w[1] - (1.0 + r)).abs() < 1e-3 * r, "{w:?}");
    // [1 1; 1 2] - w diag(1, d), d = 16 ulp: d w^2 - (2 + d) w + 1 = 0: w = 1/2 and 2^49 to 1e-14. (T(j, j) is cut at 1 ulp.)
    let e = eigvals(&[1.0, 1.0, 1.0, 2.0], &[1.0, 0.0, 0.0, 16.0 * U], 2, &never).unwrap();
    let mut w: Vec<f64> = e.w.iter().map(|z| z.re).collect();
    w.sort_by(f64::total_cmp);
    assert!((w[0] - 0.5).abs() < 1e-14 && (w[1] / 2f64.powi(49) - 1.0).abs() < 0.1, "{w:?}");
    // B = [1 d; 0 1], d = 1e-11, A = [0 1; -1 0]: the form keeps it (the bound for the residual is 2.2e-13)
    let s = qz::qz(&[0.0, -1.0, 1.0, 0.0], &[1.0, 0.0, 1e-11, 1.0], 2, &never).unwrap();
    assert!(s.backward.b < 10.0 * U && s.t[2] == 0.0);
    // T's diagonal: the singular values 1 +- d/2 of B
    close(&[s.t[0] - 1.0, s.t[3] - 1.0], &[5e-12, -5e-12], 1e-15);
}

/// A pair counts as (0, 0) up to 20 ulp of the largest entry, and then isn't moved.
#[test]
fn what_counts_as_a_zero_pair() {
    let i2 = [1.0, 0.0, 0.0, 1.0];
    let run = |s: f64, t: f64| reorder(&[1.0, 0.0, 0.0, s], &[1.0, 0.0, 0.0, t], &i2, &i2, 2, &[0, 1], &never).unwrap();
    let o = run(16.0 * U, 8.0 * U);
    assert_eq!((o.failed, o.complete, o.selected), (Some(0), false, 1));
    let o = run(64.0 * U, 32.0 * U);
    assert_eq!((o.failed, o.complete, o.selected), (None, true, 1));
    assert_eq!((o.schur.s, o.schur.t), (vec![64.0 * U, 0.0, 0.0, 1.0], vec![32.0 * U, 0.0, 0.0, 1.0]));
}

/// Q and Z may be 1e-3 from unitary, no more. Q = 1 + d: |Q^2 - 1| = 2 d + d^2.
#[test]
fn how_far_from_unitary() {
    for (d, good) in [(4e-4, true), (6e-4, false)] {
        let x = [1.0 + d];
        assert_eq!(reorder(&[3.0], &[2.0], &x, &[1.0], 1, &[1], &never).is_ok(), good, "{d}");
        let r = zreorder(&[re(3.0)], &[re(2.0)], &[re(1.0)], &[re(1.0 + d)], 1, &[1], &never);
        assert_eq!(r.err(), if good { None } else { Some(QzError::BadArgument) }, "{d}");
    }
}

/// Pairs that would be subnormal or overflow are multiplied by a power of 2: which one is a choice of ours, held here.
#[test]
fn pairs_scaled_into_the_range() {
    let p = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    let e = eigvals(&[p(-1060)], &[3.0 * p(-1060)], 1, &never).unwrap();
    assert_eq!((e.alpha[0], e.beta[0], e.w[0]), (re(p(-960)), 3.0 * p(-960), re(1.0 / 3.0)));
    // the eigenvalue 3 MAX of a full matrix: alpha's exponent becomes 1020
    let m = f64::MAX;
    let e = eigvals(&[m; 9], &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], 3, &never).unwrap();
    let j = (0..3).find(|&j| e.w[j].re == f64::INFINITY).unwrap();
    // 3 MAX = 1.5 * 2^1025 but for the last bit
    assert!((e.alpha[j].re / p(1020) - 1.5).abs() < 1e-14 && (e.beta[j] * 32.0 - 1.0).abs() < 1e-14, "{e:?}");
}

#[test]
fn small_public_things() {
    assert!(!never());
    // no limit of ours on n: only where n * n leaves usize
    let root = 1usize << (usize::BITS / 2);
    assert_eq!(eigvals(&[], &[], root, &never).err(), Some(QzError::TooLarge));
    for n in [4097, root - 1] {
        assert_eq!(eigvals(&[], &[], n, &never).err(), Some(QzError::BadLength));
    }
    assert_eq!(Backward { a: 1.0, b: 4.0, q: 3.0, z: 2.0 }.max(), 4.0);
    // quotients: infinity whatever the sign of alpha
    assert_eq!(values(&[re(-2.0), C64::new(3.0, -6.0)], &[0.0, 4.0]), [re(f64::INFINITY), C64::new(0.75, -1.5)]);
    // the columns of a real eigenvalue, then of a pair
    let i = |x: f64, y: f64| C64::new(x, y);
    let v = [re(1.0), re(2.0), re(3.0), i(4.0, 5.0), i(6.0, 7.0), i(8.0, 9.0), i(4.0, -5.0), i(6.0, -7.0), i(8.0, -9.0)];
    let al = [re(1.0), i(1.0, 1.0), i(1.0, -1.0)];
    assert_eq!(pack_pairs(&v, &al, 3).unwrap(), [1.0, 2.0, 3.0, 4.0, 6.0, 8.0, 5.0, 7.0, 9.0]);
    let text = |e: QzError| e.to_string();
    assert_eq!(text(QzError::TooLarge), "matrix order exceeds the address space");
    assert_eq!(text(QzError::BadLength), "buffer length does not match the matrix order");
    assert_eq!(text(QzError::NonFinite), "array must not contain infs or NaNs");
    assert_eq!(text(QzError::NoConvergence { index: 7 }), "the QZ iteration did not converge (position 7)");
    assert_eq!(text(QzError::Cancelled), "cancelled");
    assert_eq!(text(QzError::BadArgument), "the pair is not in generalized Schur form");
    assert_eq!(text(QzError::Overflow), "a result overflows the floating-point range");
    assert_eq!(text(QzError::Inaccurate), "the residual of the result is too large");
}

/// The complex scalar, by hand.
#[test]
fn complex_numbers() {
    let c = C64::new;
    let (x, y) = (c(1.0, 2.0), c(3.0, 4.0));
    assert_eq!((x + y, x - y, x * y, -x), (c(4.0, 6.0), c(-2.0, -2.0), c(-5.0, 10.0), c(-1.0, -2.0)));
    let mut s = x;
    s += y;
    assert_eq!(s, c(4.0, 6.0));
    s -= x;
    assert_eq!(s, y);
    assert_eq!((C64::ZERO, C64::ONE, C64::default()), (c(0.0, 0.0), c(1.0, 0.0), c(0.0, 0.0)));
    assert_eq!((y.conj(), y.abs(), y.abs1(), y.norm_sqr()), (c(3.0, -4.0), 5.0, 7.0, 25.0));
    assert_eq!((y.scale(2.0), y.unscale(2.0)), (c(6.0, 8.0), c(1.5, 2.0)));
    assert!(y.is_finite() && !c(0.0, f64::NAN).is_finite() && !c(f64::INFINITY, 0.0).is_finite());
    close_c(&[y.unit(), c(3e-320, -4e-320).unit()], &[c(0.6, 0.8), c(0.6, -0.8)], 1e-3);
    close_c(&[y.unit()], &[c(0.6, 0.8)], 1e-15);
    // both branches of Smith's division, and near the ends of the range
    close_c(&[x.div(y), x.div(c(4.0, 3.0)), x.div(c(4.0, -3.0))], &[c(0.44, 0.08), c(0.4, 0.2), c(-0.08, 0.44)], 1e-15);
    close_c(&[c(1e308, 1e308).div(c(1e308, -1e308)), c(3e-320, 0.0).div(c(0.0, 1e-320))], &[c(0.0, 1.0), c(0.0, -3.0)], 1e-3);
    assert_eq!(x.div(C64::ZERO), c(f64::INFINITY, f64::INFINITY));
    // the principal square root
    let r = [c(3.0, 4.0), c(-3.0, 4.0), c(-3.0, -4.0), c(3.0, -4.0), C64::ZERO].map(C64::sqrt);
    close_c(&r, &[c(2.0, 1.0), c(1.0, 2.0), c(1.0, -2.0), c(2.0, -1.0), C64::ZERO], 1e-15);
    let r = [c(3e300, 4e300), c(3e-308, 4e-308)].map(C64::sqrt);
    close_c(&[r[0].unscale(1e150), r[1].unscale(1e-154)], &[c(2.0, 1.0), c(2.0, 1.0)], 1e-14);
}
