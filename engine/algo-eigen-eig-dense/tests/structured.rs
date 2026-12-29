//! Real nonsymmetric drivers on structured, graded, defective, clustered and edge-case matrices; every
//! output verified by the independent checker (eig-check).
mod common;
use common::*;
use eig_dense::*;

/// eig with both vector sets + schur + hessenberg, all verified by check/.
fn verify(name: &str, a: &[f64], n: usize) {
    let e = eig(a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|err| panic!("{name}: eig: {err}"));
    eig_check::real_eig_right(a, n, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: right: {m}"));
    eig_check::real_eig_left(a, n, &e.wr, &e.wi, e.vl.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: left: {m}"));
    let e2 = eig(a, n, EigOpts { balance: false, left: true, right: true }, &never).unwrap_or_else(|err| panic!("{name}: eig nobalance: {err}"));
    eig_check::real_eig_right(a, n, &e2.wr, &e2.wi, e2.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: nobalance right: {m}"));
    eig_check::real_eig_left(a, n, &e2.wr, &e2.wi, e2.vl.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: nobalance left: {m}"));
    let s = schur(a, n, true, &never).unwrap_or_else(|err| panic!("{name}: schur: {err}"));
    eig_check::real_schur(a, n, &s.t, s.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: schur: {m}"));
    let h = hessenberg(a, n, true, &never).unwrap_or_else(|err| panic!("{name}: hess: {err}"));
    eig_check::hessenberg(a, n, &h.h, h.q.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name}: hess: {m}"));
    // eigenvalues-only path gives the same multiset as the vector path up to rounding: compare sums
    let (wr, wi) = eigvals(a, n, &never).unwrap();
    let tr: f64 = (0..n).map(|i| a[i + i * n]).sum();
    let s1: f64 = wr.iter().sum();
    let si: f64 = wi.iter().sum();
    let an = fro(a).max(1e-300);
    assert!((s1 - tr).abs() <= 1e-10 * an * n as f64 + 1e-300, "{name}: trace {s1} vs {tr}");
    assert!(si.abs() <= 1e-10 * an * n as f64 + 1e-300, "{name}: imaginary parts don't cancel {si}");
    // rsf2csf
    let (tc, zc) = rsf2csf(&s.t, s.z.as_ref().unwrap(), n).unwrap();
    let ac: Vec<f64> = a.iter().flat_map(|&x| [x, 0.0]).collect();
    let tci: Vec<f64> = tc.iter().flat_map(|c| [c.re, c.im]).collect();
    let zci: Vec<f64> = zc.iter().flat_map(|c| [c.re, c.im]).collect();
    eig_check::complex_schur(&ac, n, &tci, &zci).unwrap_or_else(|m| panic!("{name}: rsf2csf: {m}"));
}

#[test]
fn empty_and_tiny() {
    verify("1x1", &[3.5], 1);
    verify("2x2 real", &[1.0, 3.0, 2.0, 4.0], 2);
    verify("2x2 rotation", &[0.0, 1.0, -1.0, 0.0], 2);
    verify("2x2 equal diag complex", &[1.0, -2.0, 3.0, 1.0], 2);
    verify("2x2 zero", &[0.0; 4], 2);
    verify("2x2 nilpotent", &[0.0, 0.0, 1.0, 0.0], 2);
    verify("2x2 lower nilpotent", &[0.0, 1.0, 0.0, 0.0], 2);
    let e = eig(&[], 0, EigOpts::default(), &never).unwrap();
    assert!(e.wr.is_empty() && e.vr.unwrap().is_empty());
    let s = schur(&[], 0, true, &never).unwrap();
    assert!(s.t.is_empty());
    let h = hessenberg(&[], 0, true, &never).unwrap();
    assert!(h.h.is_empty());
}

#[test]
fn errors_are_values() {
    assert_eq!(eig(&[1.0, f64::NAN, 0.0, 1.0], 2, EigOpts::default(), &never).unwrap_err(), EigError::NonFinite);
    assert_eq!(eig(&[1.0, f64::INFINITY, 0.0, 1.0], 2, EigOpts::default(), &never).unwrap_err(), EigError::NonFinite);
    assert_eq!(schur(&[f64::NEG_INFINITY], 1, true, &never).unwrap_err(), EigError::NonFinite);
    assert_eq!(hessenberg(&[f64::NAN; 9], 3, true, &never).unwrap_err(), EigError::NonFinite);
    assert_eq!(eig(&[1.0, 2.0, 3.0], 2, EigOpts::default(), &never).unwrap_err(), EigError::BadLength);
    assert_eq!(eig(&[], MAX_N + 1, EigOpts::default(), &never).unwrap_err(), EigError::TooLarge);
    assert_eq!(eig(&[], usize::MAX, EigOpts::default(), &never).unwrap_err(), EigError::TooLarge);
    let yes = || true;
    let a = randn(200, 3);
    assert_eq!(eig(&a, 200, EigOpts::default(), &yes).unwrap_err(), EigError::Cancelled);
    assert_eq!(schur(&a, 200, true, &yes).unwrap_err(), EigError::Cancelled);
    // a longer buffer is fine: only n*n entries are read
    let mut b = vec![2.0, 0.0, 0.0, 3.0];
    b.push(f64::NAN);
    let e = eig(&b, 2, EigOpts::default(), &never).unwrap();
    assert_eq!((e.wr[0], e.wr[1]), (2.0, 3.0));
}

#[test]
fn structured() {
    for n in [3usize, 6, 10, 12] {
        verify(&format!("frank {n}"), &frank(n), n);
    }
    verify("frank 30", &frank(30), 30);
    for n in [5usize, 20, 90] {
        verify(&format!("kahan {n}"), &kahan(n, 1.2), n);
        verify(&format!("grcar {n}"), &grcar(n, 3), n);
    }
    verify("grcar 200", &grcar(200, 3), 200);
    verify("companion 1..8", &companion(&[1., 2., 3., 4., 5., 6., 7., 8.]), 8);
    verify("companion 1..20", &companion(&(1..=20).map(|x| x as f64).collect::<Vec<_>>()), 20);
    verify("wilkinson 21", &wilkinson(21), 21);
    verify("wilkinson 101", &wilkinson(101), 101);
}

#[test]
fn defective_and_clustered() {
    verify("jordan 5", &jordan(&[(5, 2.0)]), 5);
    verify("jordan 3+3+1", &jordan(&[(3, 1.0), (3, 1.0), (1, 1.0)]), 7);
    verify("jordan mixed", &jordan(&[(4, -1.0), (2, 0.5), (3, 0.5)]), 9);
    let j = jordan(&[(6, 3.0), (4, 3.0), (2, -2.0)]);
    verify("jordan rotated", &similar_orth(&j, 12, 5), 12);
    let j = jordan(&[(40, 1.0), (40, 1.0)]);
    verify("jordan 80 rotated", &similar_orth(&j, 80, 6), 80);
    let j = jordan(&[(100, 0.0)]);
    verify("nilpotent 100", &j, 100);
    // clustered eigenvalues: Q diag(1 + 1e-12 k) Q^T plus a nonnormal part
    let n = 60;
    let mut d = vec![0.0; n * n];
    for i in 0..n {
        d[i + i * n] = 1.0 + 1e-12 * i as f64;
        if i + 1 < n {
            d[i + (i + 1) * n] = 1e-3;
        }
    }
    verify("clustered 60", &similar_orth(&d, n, 9), n);
    // identity, zero, scalar multiples
    let mut id = vec![0.0; 100 * 100];
    for i in 0..100 {
        id[i + i * 100] = 1.0;
    }
    verify("identity 100", &id, 100);
    verify("zero 100", &vec![0.0; 100 * 100], 100);
}

#[test]
fn already_schur_and_triangular() {
    let n = 120;
    let mut r = Rng(11);
    // upper triangular
    let mut t = vec![0.0; n * n];
    for j in 0..n {
        for i in 0..=j {
            t[i + j * n] = r.normal();
        }
    }
    verify("upper triangular 120", &t, n);
    // lower triangular (balancing permutes it)
    verify("lower triangular 120", &transpose(&t, n), n);
    // a real Schur form with standardized 2x2 blocks
    let mut q = vec![0.0; n * n];
    let mut j = 0;
    while j < n {
        if j + 1 < n && j % 3 == 0 {
            let (a, b, c) = (r.normal(), r.normal().abs() + 0.1, -(r.normal().abs() + 0.1));
            q[j + j * n] = a;
            q[j + 1 + (j + 1) * n] = a;
            q[j + (j + 1) * n] = b;
            q[j + 1 + j * n] = c;
            j += 2;
        } else {
            q[j + j * n] = r.normal();
            j += 1;
        }
    }
    for jj in 0..n {
        for i in 0..jj {
            if q[i + jj * n] == 0.0 && !(i + 1 == jj && q[jj + i * n] != 0.0) {
                q[i + jj * n] = r.normal();
            }
        }
    }
    verify("quasi-triangular 120", &q, n);
    // block upper triangular with exact zero subdiagonals (splitting)
    let mut b = randn(150, 12);
    for c in 0..150 {
        for rr in 0..150 {
            if (rr >= 50 && c < 50) || (rr >= 100 && c < 100) {
                b[rr + c * 150] = 0.0;
            }
        }
    }
    verify("block triangular 150", &b, 150);
}

#[test]
fn graded_and_scaled() {
    let n = 40;
    let a = randn(n, 21);
    // graded by a diagonal similarity with entries 2^-60..2^60 (balancing should undo it)
    let e: Vec<i32> = (0..n).map(|i| (i as i32 * 3) - 60).collect();
    verify("graded similarity 40", &diag_similar(&a, n, &e), n);
    // entries graded over 2^-760 .. 2^760: scaling before balancing would flush entries to zero (SPEC D2)
    let n2 = 20;
    let a2 = randn(n2, 23);
    let e2: Vec<i32> = (0..n2).map(|i| (i as i32 * 40) - 380).collect();
    let g2 = diag_similar(&a2, n2, &e2);
    let ev = eig(&g2, n2, EigOpts::default(), &never).unwrap();
    let ev0 = eig(&a2, n2, EigOpts::default(), &never).unwrap();
    // same spectrum as the ungraded matrix (D A D^-1 is similar to A)
    let mut s1: Vec<(f64, f64)> = ev.wr.iter().zip(&ev.wi).map(|(&x, &y)| (x, y)).collect();
    let mut s0: Vec<(f64, f64)> = ev0.wr.iter().zip(&ev0.wi).map(|(&x, &y)| (x, y)).collect();
    s1.sort_by(|p, q| p.partial_cmp(q).unwrap());
    s0.sort_by(|p, q| p.partial_cmp(q).unwrap());
    for (p, q) in s1.iter().zip(&s0) {
        assert!((p.0 - q.0).abs() + (p.1 - q.1).abs() < 1e-10 * fro(&a2), "graded 2^760 spectrum {p:?} vs {q:?}");
    }
    // graded entries a_ij * 10^-(i+j)/4
    let mut g = a.clone();
    for j in 0..n {
        for i in 0..n {
            g[i + j * n] *= 10f64.powf(-((i + j) as f64) / 4.0);
        }
    }
    verify("graded 40", &g, n);
    for &s in &[1e-305, 1e-300, 1e-200, 1e200, 1e300, 1.7e308 / 20.0] {
        let b: Vec<f64> = a.iter().map(|x| x * s).collect();
        verify(&format!("scaled {s:e}"), &b, n);
    }
    let big = randn(150, 22).iter().map(|x| x * 1e300).collect::<Vec<_>>();
    verify("scaled 1e300 150", &big, 150);
}

#[test]
fn random_sweep() {
    random_sweep_at(&[1, 2, 3, 4, 7, 15, 16, 17, 31, 60, 75, 76, 100]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn random_sweep_long() {
    random_sweep_at(&[1, 2, 3, 4, 7, 15, 16, 17, 31, 60, 75, 76, 77, 100, 160, 250]);
}

fn random_sweep_at(sizes: &[usize]) {
    for (k, &n) in sizes.iter().enumerate() {
        verify(&format!("randn {n}"), &randn(n, 500 + k as u64), n);
        // uniform [-1,1)
        let mut r = Rng(900 + k as u64);
        let u: Vec<f64> = (0..n * n).map(|_| r.unif()).collect();
        verify(&format!("unif {n}"), &u, n);
        // integer matrices with repeated entries (many exact ties)
        let m: Vec<f64> = (0..n * n).map(|_| (r.next() % 3) as f64 - 1.0).collect();
        verify(&format!("ternary {n}"), &m, n);
    }
}

#[test]
#[ignore = "long"]
fn large_random_long() {
    for &n in &[500usize] {
        verify(&format!("randn {n}"), &randn(n, 77), n);
    }
}

#[test]
fn balance_and_condeig() {
    for &n in &[1usize, 5, 30] {
        let a = randn(n, 40 + n as u64);
        let e: Vec<i32> = (0..n).map(|i| (i as i32 % 7) * 9 - 27).collect();
        let g = diag_similar(&a, n, &e);
        let (t, b) = balance_matlab(&g, n, &never).unwrap();
        eig_check::balance(&g, n, &t, &b).unwrap_or_else(|m| panic!("balance {n}: {m}"));
        let c = condeig(&g, n, &never).unwrap();
        eig_check::condeig(&g, n, &c.wr, &c.wi, &c.c).unwrap_or_else(|m| panic!("condeig {n}: {m}"));
        assert!(c.c.iter().all(|&x| x >= 1.0 - 1e-12), "condeig < 1");
    }
    // a matrix that permutation isolates (triangular parts)
    let k = kahan(12, 0.8);
    let (t, b) = balance_matlab(&transpose(&k, 12), 12, &never).unwrap();
    eig_check::balance(&transpose(&k, 12), 12, &t, &b).unwrap();
    // condition numbers of a normal matrix are 1
    let s = similar_orth(&jordan(&[(1, 1.0), (1, 2.0), (1, 3.0), (1, 5.0)]), 4, 3);
    let c = condeig(&s, 4, &never).unwrap();
    for &x in &c.c {
        assert!((x - 1.0).abs() < 1e-12, "normal matrix condeig {x}");
    }
    // Frank: condition numbers are large for the small eigenvalues and agree with inverse iteration
    let f = frank(8);
    let c = condeig(&f, 8, &never).unwrap();
    eig_check::condeig(&f, 8, &c.wr, &c.wi, &c.c).unwrap();
}

/// Subnormal entries: the eigenvalues themselves are subnormal, representable only to an absolute 2^-1074,
/// so the relative residual bound cannot hold for any f64 output (SPEC §5). Instead: power-of-2 scaling commutes
/// with the whole algorithm, so eig(A) must equal eig(2^1000 A) scaled back, up to that final rounding, and the
/// vectors must be identical.
#[test]
fn subnormal_input() {
    let n = 30;
    let a: Vec<f64> = randn(n, 31).iter().map(|x| x * 5e-314).collect();
    let s = 2f64.powi(1000);
    let b: Vec<f64> = a.iter().map(|x| x * s).collect();
    let ea = eig(&a, n, EigOpts::default(), &never).unwrap();
    let eb = eig(&b, n, EigOpts::default(), &never).unwrap();
    eig_check::real_eig_right(&b, n, &eb.wr, &eb.wi, eb.vr.as_ref().unwrap()).unwrap();
    for j in 0..n {
        assert!((ea.wr[j] - eb.wr[j] / s).abs() <= 2f64.powi(-1074), "wr {j}");
        assert!((ea.wi[j] - eb.wi[j] / s).abs() <= 2f64.powi(-1074), "wi {j}");
    }
    assert_eq!(ea.vr, eb.vr);
}

#[test]
fn frontend_orders() {
    use eig_dense::frontend::*;
    let wr = [1.0, 0.0, 0.0, -3.0, 2.0];
    let wi = [0.0, 2.0, -2.0, 0.0, 0.0];
    // moduli 1, 2, 2, 3, 2: stable descending -> 3 (idx 3), then 2s in order 1, 2, 4, then 1 (idx 0)
    assert_eq!(order_decreasing_modulus(&wr, &wi), vec![3, 1, 2, 4, 0]);
    let v = [1, 2, 3, 4, 5, 6];
    assert_eq!(permute_columns(&v, 2, &[2, 0]), vec![5, 6, 1, 2]);
    let (w, vv) = descending(&[1.0, 2.0, 3.0], Some(&[1, 1, 2, 2, 3, 3][..]), 2);
    assert_eq!(w, vec![3.0, 2.0, 1.0]);
    assert_eq!(vv.unwrap(), vec![3, 3, 2, 2, 1, 1]);
}
