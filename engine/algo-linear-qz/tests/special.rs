//! Scales, small sizes, wrong input, infinite eigenvalues, known answers, conventions.
mod common;
use common::*;
use qz::*;

fn eye(n: usize) -> Vec<f64> {
    (0..n * n).map(|i| f64::from(u8::from(i % (n + 1) == 0))).collect()
}
/// the distance of (alpha, beta) and (p, q) on the sphere
fn chordal(a: C64, b: f64, p: C64, q: f64) -> f64 {
    let d = C64::new(a.re * q - p.re * b, a.im * q - p.im * b).abs();
    d / (a.abs().hypot(b) * p.abs().hypot(q))
}
/// every expected eigenvalue (p, q) has its own computed one within `tol`
fn expect(e: &Eigvals, want: &[(C64, f64)], tol: f64) {
    let mut used = vec![false; want.len()];
    assert_eq!(e.alpha.len(), want.len());
    for &(p, q) in want {
        let (j, d) = (0..want.len())
            .filter(|&j| !used[j])
            .map(|j| (j, chordal(e.alpha[j], e.beta[j], p, q)))
            .min_by(|x, y| x.1.total_cmp(&y.1))
            .unwrap();
        used[j] = true;
        assert!(d <= tol, "{p:?}/{q}: nearest {:?}/{} at {d:e}", e.alpha[j], e.beta[j]);
    }
}
fn re(x: f64) -> C64 {
    C64::new(x, 0.0)
}

#[test]
fn powers_of_two_change_nothing() {
    for k in 0..FAMILIES {
        for n in [1, 2, 3, 5, 8] {
            let mut r = Rng((k * 100 + n) as u64);
            let (a, b) = family(k, n, &mut r);
            let s = qz::qz(&a, &b, n, &never).unwrap();
            for (e, f) in [(400, 0), (0, 400), (-400, 300), (300, -400), (500, 500), (-450, -450)] {
                let (x, y) = (2f64.powi(e), 2f64.powi(f));
                let m = |v: &[f64], x: f64| v.iter().map(|z| z * x).collect::<Vec<_>>();
                let u = qz::qz(&m(&a, x), &m(&b, y), n, &never).unwrap();
                assert_eq!((&u.q, &u.z), (&s.q, &s.z), "family {k}, n {n}, {e} {f}");
                assert_eq!((u.s, u.t), (m(&s.s, x), m(&s.t, y)), "family {k}, n {n}, {e} {f}");
                assert_eq!(u.regularity, s.regularity);
            }
        }
    }
}

#[test]
fn extreme_scales() {
    for k in 0..FAMILIES {
        for n in [1, 2, 3, 4, 6, 11] {
            for (x, y) in [(1e-300, 1e-300), (1e300, 1e300), (1e300, 1e-300), (1e-300, 1e300), (1e-160, 1e160), (1e-290, 1.0)] {
                let mut r = Rng((k * 100 + n) as u64);
                let (mut a, mut b) = family(k, n, &mut r);
                let big = |v: &[f64]| v.iter().fold(0.0f64, |m, z| m.max(z.abs())).max(1e-300);
                let (p, q) = (big(&a), big(&b));
                a.iter_mut().for_each(|v| *v = *v / p * x);
                b.iter_mut().for_each(|v| *v = *v / q * y);
                let ctx = format!("family {k}, n {n}, {x:e} {y:e}");
                let s = qz::qz(&a, &b, n, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
                check_real(&a, &b, &s).unwrap_or_else(|e| panic!("{ctx}: {e}"));
                let o = EigOpts { left: true, right: true, ..Default::default() };
                let e = eig(&a, &b, n, o, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
                check_eig(&qz_check::Mat::real(n, &a), &qz_check::Mat::real(n, &b), &e, o).unwrap_or_else(|e| panic!("{ctx}: {e}"));
                let (a, b) = (complexify(n, &a, &mut r), complexify(n, &b, &mut r));
                let s = zqz(&a, &b, n, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
                check_complex(&a, &b, &s).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
            }
        }
    }
}

#[test]
fn at_the_ends_of_the_range() {
    let m = f64::MAX;
    // the largest singular value is 3 MAX: no S can hold it, the eigenvalues are fine
    let a = [m; 9];
    let b = [m, 0.0, 0.0, 0.0, m, 0.0, 0.0, 0.0, m];
    assert_eq!(qz::qz(&a, &b, 3, &never).err(), Some(QzError::Overflow));
    let e = eig(&a, &b, 3, EigOpts::default(), &never).unwrap();
    assert!(e.alpha.iter().all(|z| z.is_finite()) && e.beta.iter().all(|x| x.is_finite()));
    let mut w: Vec<f64> = e.w.iter().map(|z| z.re).collect();
    w.sort_by(f64::total_cmp);
    assert!((w[2] - 3.0).abs() < 1e-14 && w[1].abs() < 1e-14 && w[0].abs() < 1e-14, "{w:?}");
    // only an entry above the diagonal is too large, in some of these: an error too, and no other one
    let mut r = Rng(12);
    let mut over = 0;
    for _ in 0..4000 {
        let a: Vec<f64> = (0..4).map(|_| m * (1.0 - 0.6 * r.unit()) * if r.unit() < 0.5 { -1.0 } else { 1.0 }).collect();
        let b: Vec<f64> = (0..4).map(|_| r.normal()).collect();
        match qz::qz(&a, &b, 2, &never) {
            Ok(s) => check_real(&a, &b, &s).unwrap(),
            Err(e) => { over += 1; assert_eq!(e, QzError::Overflow, "{a:?} {b:?}") }
        }
    }
    assert!(over > 100 && over < 3900, "{over}");
    // subnormal entries
    let d = f64::from_bits(1);
    let e = eigvals(&[4.0 * d, 0.0, 0.0, 6.0 * d], &[2.0 * d, 0.0, 0.0, 2.0 * d], 2, &never).unwrap();
    assert_eq!(e.w, [re(2.0), re(3.0)]);
    // a quotient beyond the range is infinite although beta isn't 0; far below it, 0
    let e = eigvals(&[1e300], &[1e-300], 1, &never).unwrap();
    assert!(e.w[0].re == f64::INFINITY && e.beta[0] == 1e-300 && e.alpha[0].re == 1e300);
    let e = eigvals(&[1e-300], &[1e300], 1, &never).unwrap();
    assert!(e.w[0] == re(0.0) && e.alpha[0].re == 1e-300);
    // a pair (alpha, beta) of subnormal size is returned larger, with all its digits
    let e = eigvals(&[1.0, 0.0, 0.0, 1e-20], &[1.0, 0.0, 0.0, 3e-20], 2, &never).unwrap();
    let f = eigvals(&[1e-300, 0.0, 0.0, 1e-320], &[1e-300, 0.0, 0.0, 3e-320], 2, &never).unwrap();
    assert!((e.w[1].re * 3.0 - 1.0).abs() < 1e-15 && (f.w[1].re * 3.0 - 1.0).abs() < 1e-3);
    assert!((f.alpha[1].re / f.beta[1] - f.w[1].re).abs() < 1e-15 && f.beta[1].is_normal(), "{f:?}");
    // a pair of subnormal size stays a pair
    let e = eigvals(&[0.0, d, -d, 0.0], &eye(2), 2, &never).unwrap();
    assert!(e.alpha[0].im > 0.0 && e.alpha[1].im < 0.0);
}

#[test]
fn wrong_input() {
    let (a, b) = (eye(3), eye(3));
    for i in 0..9 {
        for v in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut x = a.clone();
            x[i] = v;
            let z: Vec<C64> = b.iter().enumerate().map(|(j, &t)| C64::new(t, if i == j { v } else { 0.0 })).collect();
            let one: Vec<C64> = b.iter().map(|&t| re(t)).collect();
            let e = Some(QzError::NonFinite);
            let sel = |_: C64, _: f64| true;
            assert_eq!(qz::qz(&x, &b, 3, &never).err(), e);
            assert_eq!(qz::qz(&b, &x, 3, &never).err(), e);
            assert_eq!(eigvals(&b, &x, 3, &never).err(), e);
            assert_eq!(eig(&x, &b, 3, EigOpts::default(), &never).err(), e);
            assert_eq!(ordqz(&x, &b, 3, &sel, &never).err(), e);
            assert_eq!(zqz(&z, &one, 3, &never).err(), e);
            assert_eq!(zqz(&one, &z, 3, &never).err(), e);
            assert_eq!(zeigvals(&z, &one, 3, &never).err(), e);
            assert_eq!(zeig(&z, &one, 3, EigOpts::default(), &never).err(), e);
            assert_eq!(zordqz(&one, &z, 3, &sel, &never).err(), e);
            assert_eq!(ordeig(&b, &x, 3, &never).err(), e);
            for k in 0..4 {
                let mut m = [b.clone(), b.clone(), b.clone(), b.clone()];
                m[k][i] = v;
                assert_eq!(reorder(&m[0], &m[1], &m[2], &m[3], 3, &[1, 2, 3], &never).err(), e);
            }
        }
    }
    for n in [2, 4, usize::MAX] {
        let e = if n == usize::MAX { QzError::TooLarge } else { QzError::BadLength };
        assert_eq!(qz::qz(&a, &b, n, &never).err(), Some(e));
        assert_eq!(eigvals(&a, &b, n, &never).err(), Some(e));
        assert_eq!(ordeig(&a, &b, n, &never).err(), Some(e));
        assert_eq!(pack_pairs(&[], &[], n).err(), Some(e));
    }
    assert_eq!(qz::qz(&a, &b[..4], 3, &never).err(), Some(QzError::BadLength));
    assert_eq!(pack_pairs(&[re(1.0)], &[], 1).err(), Some(QzError::BadLength));
}

#[test]
fn empty() {
    let s = qz::qz(&[], &[], 0, &never).unwrap();
    assert!(s.s.is_empty() && s.alpha.is_empty() && !s.regularity.singular && s.backward.max() == 0.0);
    let e = eig(&[], &[], 0, EigOpts { left: true, ..Default::default() }, &never).unwrap();
    assert!(e.w.is_empty() && e.vr.is_empty());
    let o = zordqz(&[], &[], 0, &|_, _| true, &never).unwrap();
    assert!(o.complete && o.selected == 0);
    assert!(reorder(&[], &[], &[], &[], 0, &[], &never).unwrap().complete);
}

#[test]
fn one_by_one() {
    for (a, b, s, t, w) in [(6.0, 2.0, 6.0, 2.0, 3.0), (6.0, -2.0, -6.0, 2.0, -3.0), (0.0, -5.0, 0.0, 5.0, 0.0), (-3.0, 0.0, 3.0, 0.0, f64::INFINITY)] {
        let x = qz::qz(&[a], &[b], 1, &never).unwrap();
        assert_eq!((x.s[0], x.t[0]), (s, t));
        let e = eig(&[a], &[b], 1, EigOpts::default(), &never).unwrap();
        assert_eq!((e.w[0], e.vr[0]), (re(w), re(1.0)));
        assert!(!e.regularity.singular);
    }
    let e = eig(&[0.0], &[0.0], 1, EigOpts::default(), &never).unwrap();
    assert!(e.regularity.singular && e.w[0].re.is_nan() && e.w[0].im == 0.0);
    let i = C64::new(0.0, 1.0);
    let x = zqz(&[i], &[C64::new(0.0, -2.0)], 1, &never).unwrap();
    assert_eq!((x.s[0], x.t[0]), (re(-1.0), re(2.0)));
}

#[test]
fn known_eigenvalues() {
    // A = P D Q, B = P E Q with unimodular integer P, Q: exact input
    for seed in 0..2000u64 {
        let mut r = Rng(seed + 77);
        let n = 1 + r.below(6);
        let (mut a, mut b) = (vec![0.0; n * n], vec![0.0; n * n]);
        let mut want = Vec::new();
        for i in 0..n {
            // distinct quotients, one of them infinite, one 0
            let (p, q) = [(0.0, 1.0), (1.0, 0.0), (1.0, 1.0), (-2.0, 1.0), (3.0, 1.0), (-1.0, 2.0)][i];
            a[i * (n + 1)] = p;
            b[i * (n + 1)] = q;
            want.push((re(p), q));
        }
        for _ in 0..n {
            let (i, j, f) = (r.below(n), r.below(n), r.int(1));
            if i != j {
                for m in [&mut a, &mut b] {
                    (0..n).for_each(|c| m[i + c * n] += f * m[j + c * n]);
                }
            }
            let (i, j, f) = (r.below(n), r.below(n), r.int(1));
            if i != j {
                for m in [&mut a, &mut b] {
                    (0..n).for_each(|c| m[c + i * n] += f * m[c + j * n]);
                }
            }
        }
        expect(&eigvals(&a, &b, n, &never).unwrap(), &want, 1e-12);
        let z = |v: &[f64]| v.iter().map(|&x| C64::new(0.6 * x, 0.8 * x)).collect::<Vec<_>>();
        expect(&zeigvals(&z(&a), &z(&b), n, &never).unwrap(), &want, 1e-12);
    }
}

#[test]
fn several_infinite_eigenvalues() {
    // B of rank n - k with a full set of vectors at infinity: k eigenvalues at infinity, to rounding
    for seed in 0..500u64 {
        let mut r = Rng(seed + 9);
        let n = 2 + r.below(9);
        let k = 1 + r.below(n);
        let a: Vec<f64> = (0..n * n).map(|_| r.normal()).collect();
        let mut b: Vec<f64> = (0..n * n).map(|_| r.normal()).collect();
        for j in 0..k {
            for i in 0..n {
                b[i + j * n] = if k < n { 2.0 * b[i + (n - 1) * n] * (j + 1) as f64 } else { 0.0 };
            }
        }
        let e = eigvals(&a, &b, n, &never).unwrap();
        assert!(!e.regularity.singular);
        let mut size: Vec<f64> = (0..n).map(|j| e.beta[j] / e.alpha[j].abs().hypot(e.beta[j])).collect();
        size.sort_by(f64::total_cmp);
        assert!(size[k - 1] < 1e-10, "seed {seed}, n {n}, k {k}: {size:?}");
        assert!(k == n || size[k] > 1e-8, "seed {seed}, n {n}, k {k}: {size:?}");
        if k == n {
            assert!(e.beta.iter().all(|x| *x == 0.0) && e.w.iter().all(|w| *w == re(f64::INFINITY)));
        }
    }
}

#[test]
fn triangular_input_comes_back() {
    let s = [1.0, 0.0, 0.0, 2.0, 3.0, 0.0, 4.0, 5.0, 6.0];
    let t = [2.0, 0.0, 0.0, 7.0, 0.0, 0.0, 8.0, 9.0, 1.0];
    let x = qz::qz(&s, &t, 3, &never).unwrap();
    assert_eq!((x.s, x.t, x.q, x.z), (s.to_vec(), t.to_vec(), eye(3), eye(3)));
    assert_eq!(values(&x.alpha, &x.beta), [re(0.5), re(f64::INFINITY), re(6.0)]);
}

#[test]
fn quotient_rule() {
    let z = C64::ZERO;
    let w = values(&[re(1.0), z, re(-1.0), re(3.0)], &[0.0, 0.0, 0.0, 2.0]);
    assert!(w[0] == re(f64::INFINITY) && w[1].re.is_nan() && w[1].im == 0.0 && w[2] == re(f64::INFINITY) && w[3] == re(1.5));
    let w = values(&[z, C64::new(1.0, 2.0), C64::new(1.0, -2.0)], &[0.0, 1.0, 1.0]);
    assert!(w[0].re.is_nan() && w[0].im.is_nan() && w[1] == C64::new(1.0, 2.0));
}

#[test]
fn regions() {
    use Region::*;
    let all = [Lhp, Rhp, Iuc, Ouc, MatlabLhp, MatlabRhp, MatlabUdi, MatlabUdo];
    let f = |a: C64, b: f64| all.map(|r| r.holds(a, b));
    let (t, o) = (true, false);
    assert_eq!(f(re(-0.5), 1.0), [t, o, t, o, t, o, t, o]);
    assert_eq!(f(re(2.0), 1.0), [o, t, o, t, o, t, o, t]);
    assert_eq!(f(re(0.0), 1.0), [o, o, t, o, o, t, t, o]);
    assert_eq!(f(re(1.0), 1.0), [o, t, o, o, o, t, o, t]);
    assert_eq!(f(C64::new(-3.0, 4.0), 5.0), [t, o, o, o, t, o, o, t]);
    assert_eq!(f(re(1.0), 0.0), [o, o, o, t, o, t, o, t]);
    assert_eq!(f(re(0.0), 0.0), [o; 8]);
    assert_eq!(f(C64::new(0.0, 1e300), 1e300), [o, o, o, o, o, t, o, t]);
    assert_eq!(f(re(1e-310), 1.0), [o, t, t, o, o, t, t, o]);
    // |alpha| = sqrt(2) beta, where the modulus of the subnormal alpha rounds to beta
    let d = f64::from_bits(1);
    assert_eq!(f(C64::new(d, d), d), [o, t, o, t, o, t, o, t]);
}

#[test]
fn order_of_eigenvalues_of_a_given_form() {
    // T full in its 2 x 2 block, a negative entry on its diagonal
    let s = [2.0, 0.0, 0.0, 1.0, 0.0, -4.0, 5.0, 1.0, 0.0];
    let t = [-1.0, 0.0, 0.0, 3.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let (a, b, w) = ordeig(&s, &t, 3, &never).unwrap();
    assert!(b.iter().all(|x| *x > 0.0));
    assert!((w[0].re + 2.0).abs() < 1e-15 && w[0].im == 0.0);
    assert!(w[1].re.abs() < 1e-15 && (w[1].im - 2.0).abs() < 1e-14 && w[2] == w[1].conj(), "{w:?}");
    assert!((b[1] * b[2] - 1.0).abs() < 1e-14 && a[1].im > 0.0);
    // a block with real eigenvalues 1, 3 (MATLAB allows it), and one with a zero on T's diagonal
    let (_, _, w) = ordeig(&[2.0, 1.0, 1.0, 2.0], &eye(2), 2, &never).unwrap();
    let mut v = [w[0].re, w[1].re];
    v.sort_by(f64::total_cmp);
    assert!((v[0] - 1.0).abs() < 1e-15 && (v[1] - 3.0).abs() < 1e-15);
    let (_, b, w) = ordeig(&[1.0, 1.0, 1.0, 2.0], &[1.0, 0.0, 1.0, 0.0], 2, &never).unwrap();
    // det([1 1; 1 2] - w [1 1; 0 0]) = 1 - w: one eigenvalue 1, one infinite
    assert_eq!(b.iter().filter(|x| **x == 0.0).count(), 1);
    assert!(w.iter().any(|z| (z.re - 1.0).abs() < 1e-14) && w.iter().any(|z| z.re == f64::INFINITY), "{w:?}");
}

#[test]
fn packed_vectors() {
    let mut r = Rng(3);
    let n = 7;
    let (a, b) = family(0, n, &mut r);
    let e = eig(&a, &b, n, EigOpts::default(), &never).unwrap();
    assert!(e.alpha.iter().any(|z| z.im > 0.0));
    let v = pack_pairs(&e.vr, &e.alpha, n).unwrap();
    for j in 0..n {
        for i in 0..n {
            let z = if e.alpha[j].im > 0.0 {
                C64::new(v[i + j * n], v[i + (j + 1) * n])
            } else if e.alpha[j].im < 0.0 {
                C64::new(v[i + (j - 1) * n], -v[i + j * n])
            } else {
                re(v[i + j * n])
            };
            assert_eq!(z, e.vr[i + j * n]);
        }
    }
}

/// The condition number bounds how far an eigenvalue moves: perturb and look.
#[test]
fn condition_numbers() {
    for seed in 0..300u64 {
        let mut r = Rng(seed + 31);
        let n = 2 + r.below(6);
        let (a, b) = family([0, 3, 6, 13][seed as usize % 4], n, &mut r);
        let o = EigOpts { left: true, right: true, ..Default::default() };
        let e = eig(&a, &b, n, o, &never).unwrap();
        let f = |x: &[f64]| x.iter().map(|v| v * v).sum::<f64>().sqrt();
        let (na, nb) = (f(&a), f(&b));
        // for j: the rank-one change along y x^H that moves it most, first order: distance = condition * eps
        let j = r.below(n);
        assert!(e.condition[j] >= 0.7, "{}", e.condition[j]);
        // a real one, apart from the others (one of several at infinity moves while another stays)
        let near = |i: usize| chordal(e.alpha[i], e.beta[i] * na / nb, e.alpha[j], e.beta[j] * na / nb) < 1e-3;
        if e.alpha[j].im != 0.0 || (0..n).any(|i| i != j && near(i)) {
            continue;
        }
        let k = e.condition[j];
        let eps = 1e-5 / k / k.max(1.0);
        let (al, be) = (e.alpha[j].re / na, e.beta[j] / nb);
        let h = al.hypot(be);
        let (x, y) = (&e.vr[j * n..], &e.vl[j * n..]);
        let (mut a1, mut b1) = (a.clone(), b.clone());
        for q in 0..n {
            for p in 0..n {
                let m = y[p].re * x[q].re * eps;
                a1[p + q * n] -= m * na * be / h;
                b1[p + q * n] += m * nb * al / h;
            }
        }
        let g = eigvals(&a1, &b1, n, &never).unwrap();
        let d = (0..n).map(|i| chordal(C64::new(g.alpha[i].re / na, g.alpha[i].im / na), g.beta[i] / nb, re(al), be)).fold(f64::MAX, f64::min);
        assert!((d / (k * eps) - 1.0).abs() < 0.05, "seed {seed}: moved {d:e}, condition {k:e} * {eps:e}");
    }
}

#[test]
fn cancel_at_every_poll() {
    use std::cell::Cell;
    let mut r = Rng(8);
    let n = 12;
    let (a, b) = family(0, n, &mut r);
    let z = |v: &[f64]| v.iter().map(|&x| re(x)).collect::<Vec<_>>();
    let (za, zb) = (z(&a), z(&b));
    let o = EigOpts { left: true, ..Default::default() };
    type Run<'a> = &'a dyn Fn(Cancel) -> Option<QzError>;
    let s = qz::qz(&a, &b, n, &never).unwrap();
    let key: Vec<usize> = (0..n).collect();
    let sel = |x: C64, _: f64| x.re < 0.0;
    let runs: [Run; 6] = [
        &|c| qz::qz(&a, &b, n, c).err(),
        &|c| eig(&a, &b, n, o, c).err(),
        &|c| zeig(&za, &zb, n, o, c).err(),
        &|c| zordqz(&za, &zb, n, &sel, c).err(),
        &|c| reorder(&s.s, &s.t, &s.q, &s.z, n, &key, c).err(),
        &|c| eigvals(&a, &b, n, c).err(),
    ];
    for (i, run) in runs.iter().enumerate() {
        let polls = Cell::new(0);
        assert_eq!(run(&|| { polls.set(polls.get() + 1); false }), None);
        let all = polls.get();
        assert!(all >= n, "routine {i}: {all} polls");
        for k in 0..all {
            let left = Cell::new(k);
            let c = || {
                let l = left.get();
                left.set(l.saturating_sub(1));
                l == 0
            };
            assert_eq!(run(&c), Some(QzError::Cancelled), "routine {i}, poll {k}");
        }
    }
}

#[test]
fn eigvals_agree_with_the_schur_form() {
    for k in 0..16 {
        for n in [2, 5, 9, 17] {
            let mut r = Rng((k * 31 + n) as u64);
            let (a, b) = family(k, n, &mut r);
            let s = eig(&a, &b, n, EigOpts { left: true, right: true, ..Default::default() }, &never).unwrap();
            if s.regularity.singular {
                continue;
            }
            let worst = s.condition.iter().fold(0.0f64, |m, x| m.max(*x));
            let f = |x: &[f64]| x.iter().fold(0.0f64, |m, v| m.max(v.abs())).max(1e-300);
            let (na, nb) = (f(&a), f(&b));
            let scale = |al: &[C64], be: &[f64]| -> (Vec<C64>, Vec<f64>) { (al.iter().map(|z| C64::new(z.re / na, z.im / na)).collect(), be.iter().map(|x| x / nb).collect()) };
            let (p, q) = scale(&s.alpha, &s.beta);
            let mut e = eigvals(&a, &b, n, &never).unwrap();
            (e.alpha, e.beta) = scale(&e.alpha, &e.beta);
            let want: Vec<(C64, f64)> = p.into_iter().zip(q).collect();
            expect(&e, &want, (1e-13 * n as f64 * worst).min(1.0));
        }
    }
}

/// One Jordan block: each step of the substitution divides by a pivot of the size of a rounding error, so without
/// scaling the vectors overflow.
#[test]
fn vectors_that_would_overflow() {
    let n = 60;
    let mut a = eye(n);
    for i in 1..n {
        a[i - 1 + i * n] = 1.0;
    }
    let o = EigOpts { left: true, right: true, ..Default::default() };
    let e = eig(&a, &eye(n), n, o, &never).unwrap();
    check_eig(&qz_check::Mat::real(n, &a), &qz_check::Mat::real(n, &eye(n)), &e, o).unwrap();
    for j in 0..n {
        assert!(e.vr[j * n].re > 1.0 - 1e-12 && e.vl[n - 1 + j * n].re > 1.0 - 1e-12);
    }
}
