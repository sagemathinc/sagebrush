//! Regression tests for the round-1 review findings (check, hostile and other reports). Each test
//! failed on the round-1 code (28c2e24347743a84); the inputs are generated families, not only the
//! reviewers' matrices. Thresholds are the ones of SPEC §5 and are not loosened here.
mod common;
use common::*;
use eig_dense::*;

/// ‖ZᵀZ − I‖_F / (n ε) and ‖T Z − Z diag(w)‖_F / (‖T‖_F n ε) for a symmetric tridiagonal T = (d, e).
fn tridiag_measures(d: &[f64], e: &[f64], w: &[f64], z: &[f64]) -> (f64, f64) {
    let n = d.len();
    let mut orth = 0.0f64;
    for i in 0..n {
        for j in 0..n {
            let s: f64 = (0..n).map(|r| z[r + i * n] * z[r + j * n]).sum::<f64>() - if i == j { 1.0 } else { 0.0 };
            orth += s * s;
        }
    }
    let tn = (d.iter().map(|x| x * x).sum::<f64>() + 2.0 * e.iter().map(|x| x * x).sum::<f64>()).sqrt();
    let mut res = 0.0f64;
    for j in 0..n {
        let v = &z[j * n..(j + 1) * n];
        for r in 0..n {
            let mut t = d[r] * v[r] - w[j] * v[r];
            if r > 0 {
                t += e[r - 1] * v[r - 1];
            }
            if r + 1 < n {
                t += e[r] * v[r + 1];
            }
            res += t * t;
        }
    }
    let ne = n as f64 * EPS;
    (orth.sqrt() / ne, res.sqrt() / (tn.max(f64::MIN_POSITIVE) * ne))
}

/// Divide and conquer on tridiagonals whose merges have nearly equal poles with tiny weights (a reviewer's /
/// check-report n = 26 matrix reached ‖ZᵀZ − I‖ = 1.1e-9): diagonals of 0 and ±1 in runs, couplings
/// 1, 1e-4, 1e-8, 1e-13 or random. Round 1 lost orthogonality because the secular deltas were updated
/// incrementally (dlaed4's DELTA = DELTA − ETA) from a far first guess.
#[test]
fn dc_orthogonality_near_equal_poles() {
    let mut rng = Rng(0x5eed_dc26);
    let mut worst = (0.0f64, 0.0f64);
    let couplings = [1.0, 1.0, 1.0, 1e-4, 1e-8, 1e-13, 0.0];
    for case in 0..600 {
        let n = 26 + (rng.next() % 50) as usize;
        let mut d = vec![0.0; n];
        let mut i = 0;
        while i < n {
            let run = 1 + (rng.next() % 12) as usize;
            let v = match rng.next() % 5 {
                0 | 1 => 0.0,
                2 => 1.0,
                3 => -1.0,
                _ => rng.unif(),
            };
            for x in d.iter_mut().skip(i).take(run) {
                *x = v;
            }
            i += run;
        }
        let e: Vec<f64> = (0..n - 1)
            .map(|_| {
                let c = couplings[(rng.next() % couplings.len() as u64) as usize];
                if c == 0.0 {
                    rng.unif()
                } else {
                    c
                }
            })
            .collect();
        let (w, z) = tridiag_eig(&d, &e, true, &never).expect("tridiag_eig");
        let z = z.expect("vectors");
        let (orth, res) = tridiag_measures(&d, &e, &w, &z);
        assert!(orth <= 10.0 && res <= 10.0, "case {case} n {n}: orth {orth:.3e} res {res:.3e}\nd={d:?}\ne={e:?}");
        worst = (worst.0.max(orth), worst.1.max(res));
    }
    // the reviewers' matrix
    let mut d = vec![0.0; 26];
    d[12] = -1.0;
    d[13] = -1.0;
    d[14] = 1.0;
    d[15] = 1.0;
    let mut e = vec![1.0; 25];
    e[8] = 1e-13;
    e[11] = 1e-8;
    e[13] = 1e-8;
    let (w, z) = tridiag_eig(&d, &e, true, &never).expect("tridiag_eig");
    let (orth, res) = tridiag_measures(&d, &e, &w, &z.expect("vectors"));
    assert!(orth <= 10.0 && res <= 10.0, "n = 26 review matrix: orth {orth:.3e} res {res:.3e}");
    eprintln!("dc near-equal poles: worst orth {:.3} res {:.3} (n eps units)", worst.0, worst.1);
}

// ------------------------------------------------------------------ shared generators and checks

fn il(v: &[C64]) -> Vec<f64> {
    v.iter().flat_map(|c| [c.re, c.im]).collect()
}

fn cx(a: &[f64]) -> Vec<C64> {
    a.iter().map(|&x| C64::new(x, 0.0)).collect()
}

/// Structured and low-rank families at size n (the reviewers' failures were low-rank complex matrices
/// at n >= 75): (name, complex matrix, is it real?).
fn families(n: usize, rng: &mut Rng) -> Vec<(String, Vec<C64>, bool)> {
    let mut out = Vec::new();
    let x: Vec<f64> = (0..n).map(|i| -1.0 + 2.0 * i as f64 / (n - 1) as f64).collect();
    let mut push = |name: &str, f: &dyn Fn(usize, usize) -> C64, real: bool| {
        let mut a = vec![C64::ZERO; n * n];
        for j in 0..n {
            for i in 0..n {
                a[i + j * n] = f(i, j);
            }
        }
        out.push((format!("{name} n={n}"), a, real));
    };
    push("ones", &|_, _| C64::new(1.0, 0.0), true);
    push("iones", &|_, _| C64::new(0.0, 1.0), false);
    push("checker", &|i, j| C64::new(((i + j) % 2 == 0) as u8 as f64, 0.0), true);
    push("blockones", &|i, j| if (i < n / 2) == (j < n / 2) { C64::new(1.0, 0.5) } else { C64::ZERO }, false);
    push("hilbert", &|i, j| C64::new(1.0 / (i + j + 1) as f64, 0.0), true);
    push("gauss", &|i, j| C64::new((-(x[i] - x[j]).powi(2)).exp(), 0.0), true);
    push("expixy", &|i, j| C64::new((x[i] * x[j]).cos(), (x[i] * x[j]).sin()), false);
    push("phase", &|i, j| {
        let t = 0.7 * (i as f64 - j as f64);
        C64::new(t.cos(), t.sin())
    }, false);
    push("dft", &|i, j| {
        let t = -2.0 * std::f64::consts::PI * ((i * j) % n) as f64 / n as f64;
        C64::new(t.cos(), t.sin())
    }, false);
    for r in [1usize, 2, 5, 20] {
        for cplx in [false, true] {
            let u: Vec<C64> = (0..n * r).map(|_| C64::new(rng.normal(), if cplx { rng.normal() } else { 0.0 })).collect();
            let v: Vec<C64> = (0..n * r).map(|_| C64::new(rng.normal(), if cplx { rng.normal() } else { 0.0 })).collect();
            let mut a = vec![C64::ZERO; n * n];
            for j in 0..n {
                for i in 0..n {
                    let mut s = C64::ZERO;
                    for k in 0..r {
                        let (p, q) = (u[i + k * n], v[k + j * r]);
                        s = C64::new(s.re + p.re * q.re - p.im * q.im, s.im + p.re * q.im + p.im * q.re);
                    }
                    a[i + j * n] = s;
                }
            }
            out.push((format!("rank{r}{} n={n}", if cplx { "c" } else { "r" }), a, !cplx));
        }
    }
    out
}

/// Every complex routine on a (and, if it is real, every real routine), through the independent checker.
fn run_all(name: &str, a: &[C64], n: usize, real: bool) {
    let ai = il(a);
    let z = zeig(a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|e| panic!("{name}: zeig {e}"));
    eig_check::complex_eig_right(&ai, n, &il(&z.w), &il(z.vr.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} zeig right: {m}"));
    eig_check::complex_eig_left(&ai, n, &il(&z.w), &il(z.vl.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} zeig left: {m}"));
    let w = zeigvals(a, n, &never).unwrap_or_else(|e| panic!("{name}: zeigvals {e}"));
    eig_check::complex_eigvals(&ai, n, &il(&w)).unwrap_or_else(|m| panic!("{name} zeigvals: {m}"));
    let s = zschur(a, n, true, &never).unwrap_or_else(|e| panic!("{name}: zschur {e}"));
    eig_check::complex_schur(&ai, n, &il(&s.t), &il(s.z.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} zschur: {m}"));
    let z0 = zeig(a, n, EigOpts { balance: false, left: false, right: true }, &never).unwrap_or_else(|e| panic!("{name}: zeig nobal {e}"));
    eig_check::complex_eig_right(&ai, n, &il(&z0.w), &il(z0.vr.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} zeig nobal: {m}"));
    if real {
        let ar: Vec<f64> = a.iter().map(|c| c.re).collect();
        let e = eig(&ar, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|e| panic!("{name}: eig {e}"));
        eig_check::real_eig_right(&ar, n, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name} eig right: {m}"));
        eig_check::real_eig_left(&ar, n, &e.wr, &e.wi, e.vl.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name} eig left: {m}"));
        let (wr, wi) = eigvals(&ar, n, &never).unwrap_or_else(|e| panic!("{name}: eigvals {e}"));
        eig_check::real_eigvals(&ar, n, &wr, &wi).unwrap_or_else(|m| panic!("{name} eigvals: {m}"));
        let s = schur(&ar, n, true, &never).unwrap_or_else(|e| panic!("{name}: schur {e}"));
        eig_check::real_schur(&ar, n, &s.t, s.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name} schur: {m}"));
        let (tc, zc) = rsf2csf(&s.t, s.z.as_ref().unwrap(), n).unwrap_or_else(|e| panic!("{name}: rsf2csf {e}"));
        eig_check::complex_schur(&il(&cx(&ar)), n, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("{name} rsf2csf: {m}"));
    }
}

/// Finding 1 (check report): zeig/zeigvals/zeigvecs/zschur returned NoConvergence on low-rank complex
/// matrices with n >= 75 (no test for negligible subdiagonals in the complex sweep, then a NaN from a
/// subnormal Givens rotation at n = 84). Sizes around the switch to the multishift QR (NMIN = 75), the
/// failing n = 84, block boundaries and up to 300.
#[test]
fn low_rank_and_structured_families() {
    low_rank_and_structured_families_at(&[60, 84]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn low_rank_and_structured_families_long() {
    low_rank_and_structured_families_at(&[60, 74, 75, 76, 84, 97, 128, 129, 150, 211, 300]);
}

fn low_rank_and_structured_families_at(sizes: &[usize]) {
    let mut rng = Rng(75);
    for &n in sizes {
        for (name, a, real) in families(n, &mut rng) {
            run_all(&name, &a, n, real);
        }
    }
}

/// 10^U(lo, hi) with a random sign.
fn pow10(rng: &mut Rng, lo: f64, hi: f64) -> f64 {
    let k = lo + (hi - lo) * 0.5 * (rng.unif() + 1.0);
    let s = if rng.next() % 2 == 0 { 1.0 } else { -1.0 };
    s * 10f64.powf(k)
}

fn tri_dense(d: &[f64], e: &[f64]) -> Vec<f64> {
    let n = d.len();
    let mut a = vec![0.0; n * n];
    for i in 0..n {
        a[i + i * n] = d[i];
        if i + 1 < n {
            a[i + 1 + i * n] = e[i];
            a[i + (i + 1) * n] = e[i];
        }
    }
    a
}

/// eigh (both triangles), zeigh and tridiag_eig, with and without vectors, through the checker (without
/// vectors: trace, sum of squares and Sturm counts on the checker's own tridiagonalization).
fn sym_all(name: &str, d: &[f64], e: &[f64]) {
    let n = d.len();
    let a = tri_dense(d, e);
    for want in [false, true] {
        let (w, z) = tridiag_eig(d, e, want, &never).unwrap_or_else(|er| panic!("{name}: tridiag_eig {er}"));
        eig_check::sym_eig(&a, n, true, &w, z.as_deref()).unwrap_or_else(|m| panic!("{name} tridiag_eig v={want}: {m}"));
        for (uplo, lower) in [(Uplo::Lower, true), (Uplo::Upper, false)] {
            let r = eigh(&a, n, uplo, want, &never).unwrap_or_else(|er| panic!("{name}: eigh {er}"));
            eig_check::sym_eig(&a, n, lower, &r.w, r.v.as_deref()).unwrap_or_else(|m| panic!("{name} eigh v={want} lower={lower}: {m}"));
        }
        let ac = cx(&a);
        let r = zeigh(&ac, n, Uplo::Lower, want, &never).unwrap_or_else(|er| panic!("{name}: zeigh {er}"));
        let v = r.v.as_ref().map(|v| il(v));
        eig_check::herm_eig(&il(&ac), n, true, &r.w, v.as_deref()).unwrap_or_else(|m| panic!("{name} zeigh v={want}: {m}"));
    }
}

/// Finding 2: eigh/zeigh/tridiag_eig without vectors returned wrong eigenvalues as Ok
/// ([[0,1e-161,0],[1e-161,0,3],[0,3,0]] gave 3.1623 for 3; zero diagonal with e = (1e96,1e258,1e213)).
/// dsterf (which LAPACK's values-only drivers use) squares e; values now come from the QL/QR of
/// dsteqr without vectors. Families: couplings 10^U(-300,300) next to O(1) ones, zero and graded
/// diagonals, n = 2..12.
#[test]
fn sym_values_only_wide_couplings() {
    sym_all("review 3x3", &[0.0, 0.0, 0.0], &[1e-161, 3.0]);
    sym_all("review 4x4", &[0.0; 4], &[1e96, 1e258, 1e213]);
    let mut rng = Rng(0x5e7f);
    for case in 0..3000 {
        let n = 2 + (rng.next() % 11) as usize;
        let d: Vec<f64> = (0..n)
            .map(|_| match rng.next() % 4 {
                0 | 1 => 0.0,
                2 => rng.unif(),
                _ => pow10(&mut rng, -300.0, 300.0),
            })
            .collect();
        let e: Vec<f64> = (0..n - 1)
            .map(|_| match rng.next() % 3 {
                0 => rng.unif() * 3.0,
                _ => pow10(&mut rng, -300.0, 300.0),
            })
            .collect();
        sym_all(&format!("case {case} d={d:?} e={e:?}"), &d, &e);
    }
}

/// Finding 3 (first part): ‖ZᵀZ − I‖ was lost on d = (-1e-57,0,0,0), e = (1e134,1e-135,1e-54): the
/// Givens generator did not rescale although SPEC said so. Tridiagonals with zero or tiny diagonals and
/// couplings 10^U(-300,300), n = 2..30 (steqr, and divide and conquer above 25).
#[test]
fn sym_vectors_subnormal_rotations() {
    let check = |name: &str, d: &[f64], e: &[f64]| {
        let (w, z) = tridiag_eig(d, e, true, &never).unwrap_or_else(|er| panic!("{name}: {er}"));
        eig_check::sym_eig(&tri_dense(d, e), d.len(), true, &w, z.as_deref()).unwrap_or_else(|m| panic!("{name}: {m}"));
    };
    check("review 4x4", &[-1e-57, 0.0, 0.0, 0.0], &[1e134, 1e-135, 1e-54]);
    check("review 4x4 b", &[0.0; 4], &[1e79, 1e62, 1e300]);
    let mut rng = Rng(0x1a27);
    for case in 0..3000 {
        let n = 2 + (rng.next() % 29) as usize;
        let d: Vec<f64> = (0..n).map(|_| if rng.next() % 2 == 0 { 0.0 } else { pow10(&mut rng, -300.0, 0.0) }).collect();
        let e: Vec<f64> = (0..n - 1).map(|_| pow10(&mut rng, -300.0, 300.0)).collect();
        check(&format!("case {case} d={d:?} e={e:?}"), &d, &e);
    }
}

/// x * 2^k for |k| up to a few thousand (test-side).
fn ldexp_t(mut x: f64, mut k: i32) -> f64 {
    while k > 1000 {
        x *= 2f64.powi(1000);
        k -= 1000;
    }
    while k < -1000 {
        x *= 2f64.powi(-1000);
        k += 1000;
    }
    x * 2f64.powi(k)
}

fn exp2_of(x: f64) -> i32 {
    // floor(log2|x|) for finite nonzero x, subnormals included
    if x.abs() < f64::MIN_POSITIVE {
        exp2_of(x * 2f64.powi(64)) - 64
    } else {
        ((x.abs().to_bits() >> 52) & 0x7ff) as i32 - 1023
    }
}

/// Eigenvectors in the coordinates of the balanced B = T^-1 A T (T = P D from balance_matlab, one
/// power of 2 per column): right x_B = T^-1 x, left y_B = T^T y, each column (pair) rescaled by a power
/// of 2 before forming the entries, so nothing overflows or underflows on the way.
fn balanced_coords(t: &[f64], n: usize, wi: &[f64], v: &[f64], left: bool) -> Vec<f64> {
    // T e_c = tv e_r
    let mut row_of = vec![(0usize, 1.0f64); n];
    for c in 0..n {
        for r in 0..n {
            if t[r + c * n] != 0.0 {
                row_of[c] = (r, t[r + c * n]);
            }
        }
    }
    let mut out = vec![0.0; n * n];
    let mut j = 0;
    while j < n {
        let w = if wi[j] != 0.0 && j + 1 < n { 2 } else { 1 };
        // exponent of each entry in B coordinates, and their maximum over the column (pair)
        let mut kmax = i32::MIN;
        for jj in j..j + w {
            for &(r, tv) in &row_of {
                let x = v[r + jj * n];
                if x != 0.0 {
                    let k = exp2_of(x) + if left { exp2_of(tv) } else { -exp2_of(tv) };
                    kmax = kmax.max(k);
                }
            }
        }
        for jj in j..j + w {
            for (c, &(r, tv)) in row_of.iter().enumerate() {
                let x = v[r + jj * n];
                let k = if left { exp2_of(tv) } else { -exp2_of(tv) };
                out[c + jj * n] = if x == 0.0 { 0.0 } else { ldexp_t(x * tv.signum(), k - kmax) };
            }
        }
        let nr = out[j * n..(j + w) * n].iter().map(|x| x * x).sum::<f64>().sqrt();
        if nr > 0.0 {
            out[j * n..(j + w) * n].iter_mut().for_each(|x| *x /= nr);
        }
        if w == 2 {
            // the convention the checker enforces: the largest component of a complex vector is real
            let k = (0..n).max_by(|&a, &b| out[a + j * n].hypot(out[a + (j + 1) * n]).total_cmp(&out[b + j * n].hypot(out[b + (j + 1) * n]))).unwrap();
            let (re, im) = (out[k + j * n], out[k + (j + 1) * n]);
            let r = re.hypot(im);
            let (c, sn) = (re / r, im / r);
            for i in 0..n {
                let (x, y) = (out[i + j * n], out[i + (j + 1) * n]);
                out[i + j * n] = c * x + sn * y;
                out[i + (j + 1) * n] = c * y - sn * x;
            }
            out[k + (j + 1) * n] = 0.0;
        }
        j += w;
    }
    out
}

/// Finding 4: Overflow (or NoConvergence) at mixed scales although the unit eigenvectors are
/// representable: the vectors were back-transformed through the balancing before being normalized.
/// The reviewers' matrices, and random n = 3..6 matrices with entries 0 or ±10^U(-150,150) whose
/// balancing factors are large. An Ok result must pass the checker; Overflow is never right here.
#[test]
fn no_false_overflow_in_vectors() {
    let reviewers: Vec<(usize, Vec<f64>)> = vec![
        (3, vec![0.0, 1e-16, 0.0, 0.0, 1e27, -1e14, -1.8e5, 0.0, 0.0]),
        (3, vec![-3e18, 0.0, 1e-16, 1.0, 0.0, 0.0, 0.0, 1e25, 0.0]),
        (3, vec![0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0, -1e58, 1e72]),
        (3, vec![0.0, 1e62, 0.0, 0.0, 1.0, 1.0, -1e33, -1e99, 1e29]),
    ];
    // with balancing, backward stability holds for B = T^-1 A T (LAPACK's guarantee too): the vectors
    // are checked in B's coordinates
    let run = |name: &str, n: usize, a: &[f64]| -> bool {
        match eig(a, n, EigOpts { balance: true, left: true, right: true }, &never) {
            Ok(e) => {
                let (t, b) = balance_matlab(a, n, &never).expect("balance");
                let vr = balanced_coords(&t, n, &e.wi, e.vr.as_ref().unwrap(), false);
                let vl = balanced_coords(&t, n, &e.wi, e.vl.as_ref().unwrap(), true);
                eig_check::real_eig_right(&b, n, &e.wr, &e.wi, &vr).unwrap_or_else(|m| panic!("{name} right: {m}"));
                eig_check::real_eig_left(&b, n, &e.wr, &e.wi, &vl).unwrap_or_else(|m| panic!("{name} left: {m}"));
                true
            }
            Err(EigError::Overflow) => panic!("{name}: false Overflow"),
            Err(EigError::NoConvergence { .. }) => false,
            Err(er) => panic!("{name}: {er}"),
        }
    };
    for (k, (n, a)) in reviewers.iter().enumerate() {
        assert!(run(&format!("reviewer {k}"), *n, a), "reviewer {k}: NoConvergence");
    }
    // complex: [[1e114, 1e23 i], [-1e-77, 0]]
    let a = [C64::new(1e114, 0.0), C64::new(-1e-77, 0.0), C64::new(0.0, 1e23), C64::ZERO];
    let z = zeig(&a, 2, EigOpts { balance: true, left: true, right: true }, &never).expect("complex reviewer");
    eig_check::complex_eig_right(&il(&a), 2, &il(&z.w), &il(z.vr.as_ref().unwrap())).expect("complex reviewer right");
    eig_check::complex_eig_left(&il(&a), 2, &il(&z.w), &il(z.vl.as_ref().unwrap())).expect("complex reviewer left");
    let mut rng = Rng(0x0f10);
    let mut nc = 0;
    for case in 0..4000 {
        let n = 3 + (rng.next() % 4) as usize;
        let a: Vec<f64> = (0..n * n).map(|_| if rng.next() % 2 == 0 { 0.0 } else { pow10(&mut rng, -150.0, 150.0) }).collect();
        if !run(&format!("case {case} n={n} a={a:?}"), n, &a) {
            nc += 1;
        }
    }
    assert!(nc == 0, "{nc} of 4000 NoConvergence");
}

/// Finding 5: rsf2csf returned Ok with a T that is not triangular (a 2x2 block whose rotation was
/// computed from overflowing or underflowing products was skipped). Standardized 2x2 blocks
/// [[a, b], [c, a]] with b c < 0 and |b|, |c| over 10^±300, and the Schur forms of scaled matrices.
#[test]
fn rsf2csf_always_triangular() {
    let mut cases: Vec<(f64, f64, f64)> = vec![(1e-310, 1e-310, -1e-310), (1.0, 1e300, -1e-300), (0.0, 1e300, -1e300)];
    let mut rng = Rng(0x2c5f);
    for _ in 0..3000 {
        let a = if rng.next() % 3 == 0 { 0.0 } else { pow10(&mut rng, -310.0, 300.0) };
        let b = pow10(&mut rng, -310.0, 300.0).abs();
        let c = -pow10(&mut rng, -310.0, 300.0).abs();
        cases.push((a, b, c));
    }
    for (k, &(a, b, c)) in cases.iter().enumerate() {
        let t = [a, c, b, a];
        let z = [1.0, 0.0, 0.0, 1.0];
        match rsf2csf(&t, &z, 2) {
            Ok((tc, zc)) => {
                assert!(tc[1] == C64::ZERO, "case {k} ({a:e},{b:e},{c:e}): T[1,0] = {:?}", tc[1]);
                if a.abs().max(b).max(-c) >= 1e-290 {
                    eig_check::complex_schur(&il(&cx(&t)), 2, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("case {k} ({a:e},{b:e},{c:e}): {m}"));
                } else {
                    // T's entries are subnormal: they carry absolute errors of 2^-1075, far above n eps ||T||,
                    // so only the shape and the unitarity of Z are checked
                    assert!(tc.iter().all(|x| x.is_finite()), "case {k}: T not finite");
                    let g = |i: usize, j: usize| {
                        let (x, y) = (zc[2 * i], zc[2 * j]);
                        let (u, v) = (zc[2 * i + 1], zc[2 * j + 1]);
                        C64::new(x.re * y.re + x.im * y.im + u.re * v.re + u.im * v.im, x.re * y.im - x.im * y.re + u.re * v.im - u.im * v.re)
                    };
                    let e = (g(0, 0).re - 1.0).abs().max((g(1, 1).re - 1.0).abs()).max(g(0, 1).abs());
                    assert!(e <= 10.0 * 2.0 * f64::EPSILON, "case {k}: Z not unitary ({e:e})");
                }
            }
            Err(EigError::NonFinite) | Err(EigError::Overflow) => {
                // only when the eigenvalues themselves (a ± i sqrt(-bc)) cannot be represented
                let lim = (b.sqrt() * (-c).sqrt()).is_finite() && a.is_finite();
                assert!(!lim, "case {k} ({a:e},{b:e},{c:e}): error although representable");
            }
            Err(er) => panic!("case {k}: {er}"),
        }
    }
    for s in [1e-310, 1e-300, 1e-160, 1e160, 1e300] {
        for n in [2usize, 5, 12, 40] {
            let a: Vec<f64> = randn(n, n as u64 + 7).iter().map(|x| x * s).collect();
            let sc = schur(&a, n, true, &never).expect("schur");
            let (tc, zc) = rsf2csf(&sc.t, sc.z.as_ref().unwrap(), n).expect("rsf2csf");
            if s >= 1e-290 {
                eig_check::complex_schur(&il(&cx(&a)), n, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("s={s:e} n={n}: {m}"));
            } else {
                // subnormal entries: shape only (see above)
                for j in 0..n {
                    for i in j + 1..n {
                        assert!(tc[i + j * n] == C64::ZERO, "s={s:e} n={n}: T[{i},{j}] = {:?}", tc[i + j * n]);
                    }
                }
            }
        }
    }
}

/// a reviewer's mixed-scale examples and the check report's D2 counterexamples: NoConvergence on tiny real matrices with
/// entries spread over 1e-300..1e300 that LAPACK (dhseqr) solves. Every routine must succeed on the
/// reviewers' matrix; on random 3x3 / 4x4 such matrices schur and eigvals are counted.
#[test]
fn mixed_scale_tiny_matrices_converge() {
    let a = [
        1.0041301209408202e-271, 4.514963189239514e-64, 1.1381058060509049e-287,
        1.444711175300988e+136, 3.919455491109939e-235, 5.983754836608982e+76,
        1.2278431917930067e-127, 1.5149838926571196e-60, -4.9294962703989574e-219,
    ];
    let s = schur(&a, 3, true, &never).expect("a reviewer's schur example");
    eig_check::real_schur(&a, 3, &s.t, s.z.as_ref().unwrap()).expect("a reviewer's schur example check");
    let (wr, wi) = eigvals(&a, 3, &never).expect("a reviewer's eigvals");
    eig_check::real_eigvals(&a, 3, &wr, &wi).expect("a reviewer's eigvals check");
    let mut rng = Rng(0xd2);
    let mut fails = Vec::new();
    for case in 0..6667 {
        let n = 3 + (rng.next() % 2) as usize;
        let a: Vec<f64> = (0..n * n).map(|_| pow10(&mut rng, -300.0, 300.0)).collect();
        for (what, r) in [
            ("schur", schur(&a, n, false, &never).map(|_| ())),
            ("eigvals", eigvals(&a, n, &never).map(|_| ())),
            ("eig", eig(&a, n, EigOpts::default(), &never).map(|_| ())),
        ] {
            if let Err(er) = r {
                fails.push(format!("case {case} {what}: {er} a={a:?}"));
            }
        }
    }
    assert!(fails.is_empty(), "{} failures, first: {}", fails.len(), fails[0]);
}

/// Hostile report: a 2x2 pair of subnormal size ([[2,-1],[1,0]] * 1.5e-323) came back as wi = (0, -0)
/// with pair columns in V. A pair must keep wi[j] > 0 > wi[j+1] (SPEC §3: ±2^-1074 if it underflows).
#[test]
fn subnormal_pair_keeps_nonzero_imaginary_parts() {
    for s in [1.5e-323, 5e-324, 1e-320, 3e-310, 1e-300] {
        for m in [[2.0, 1.0, -1.0, 0.0], [0.0, 1.0, -1.0, 0.0], [1.0, 3.0, -2.0, 1.0]] {
            let a: Vec<f64> = m.iter().map(|x| x * s).collect();
            if let Ok(e) = eig(&a, 2, EigOpts::default(), &never) {
                let pair = e.wi[0] != 0.0 || e.wi[1] != 0.0;
                if pair {
                    assert!(e.wi[0] > 0.0 && e.wi[1] < 0.0, "s={s:e} {m:?}: wi = {:?}", e.wi);
                } else {
                    // a pair that underflowed to two real values must also give real vectors
                    eig_check::real_eig_right(&a, 2, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|x| panic!("s={s:e}: {x}"));
                }
            }
            let sc = schur(&a, 2, true, &never).expect("schur");
            assert!(sc.wi[0] == -sc.wi[1], "s={s:e}: schur wi {:?}", sc.wi);
            if sc.t[1] != 0.0 {
                assert!(sc.wi[0] > 0.0, "s={s:e} {m:?}: 2x2 block with wi = {:?}", sc.wi);
            }
        }
    }
}

/// Hostile report: R's ordering by modulus used hypot, which overflows: 1.3e308(1±i) tied with
/// 1.5e308(1±i). Also tiny and mixed moduli.
#[test]
fn modulus_order_near_overflow_and_underflow() {
    let wr = [1.3e308, 1.3e308, 1.5e308, 1.5e308, 5e-324, 1e-320, 0.0, -1.0];
    let wi = [1.3e308, -1.3e308, 1.5e308, -1.5e308, 5e-324, 0.0, 0.0, 0.0];
    let p = eig_dense::frontend::order_decreasing_modulus(&wr, &wi);
    assert_eq!(p, vec![2, 3, 0, 1, 7, 5, 4, 6]);
    let mut rng = Rng(9);
    for _ in 0..200 {
        let n = 2 + (rng.next() % 9) as usize;
        let wr: Vec<f64> = (0..n).map(|_| pow10(&mut rng, -320.0, 308.0)).collect();
        let wi: Vec<f64> = (0..n).map(|_| if rng.next() % 2 == 0 { 0.0 } else { pow10(&mut rng, -320.0, 308.0) }).collect();
        let p = eig_dense::frontend::order_decreasing_modulus(&wr, &wi);
        // exact comparison in a scaled frame: |w|^2 via 2^-1000 scaling of the larger ones
        let m = |i: usize| {
            let s = if wr[i].abs().max(wi[i].abs()) > 1e150 { 2f64.powi(-600) } else { 2f64.powi(500) };
            ((wr[i] * s).hypot(wi[i] * s), s)
        };
        for k in 1..n {
            let ((a, sa), (b, sb)) = (m(p[k - 1]), m(p[k]));
            let (a, b) = (a / sa, b / sb);
            assert!(a >= b * (1.0 - 1e-15) || a.is_infinite(), "{wr:?} {wi:?} -> {p:?}");
        }
    }
}

/// Largest time between consecutive cancel polls (including the start and the end of the call), and the
/// call's total time, in seconds.
fn poll_gaps(run: &dyn Fn(Cancel)) -> (f64, f64) {
    use std::cell::RefCell;
    use std::time::Instant;
    let t0 = Instant::now();
    let stamps = RefCell::new(vec![0.0f64]);
    let poll = || {
        stamps.borrow_mut().push(t0.elapsed().as_secs_f64());
        false
    };
    run(&poll);
    let mut s = stamps.into_inner();
    s.push(t0.elapsed().as_secs_f64());
    let gap = s.windows(2).map(|w| w[1] - w[0]).fold(0.0, f64::max);
    (gap, *s.last().unwrap())
}

/// Finding 6: long stretches without a cancel check (gebal: 63 s at n = 4096 on a matrix whose
/// eigenvalues it isolates one per pass; the final products of eig; any other). For each front end on
/// matrices that stress its own stretch, no gap between polls may exceed a quarter of the call (or 50 ms),
/// and a cancel requested at any poll must end in Err(Cancelled), never Ok.
#[test]
fn cancel_is_polled_through_every_long_stretch() {
    cancel_is_polled_through_every_long_stretch_at(400, 300, 120);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn cancel_is_polled_through_every_long_stretch_long() {
    cancel_is_polled_through_every_long_stretch_at(1500, 900, 500);
}

fn cancel_is_polled_through_every_long_stretch_at(n: usize, m: usize, mz: usize) {
    // upper triangular: balancing isolates every eigenvalue, one per pass of the row search
    let mut tri = randn(n, 3);
    for j in 0..n {
        for i in j + 1..n {
            tri[i + j * n] = 0.0;
        }
    }
    // the hostile report's matrix: lower bidiagonal, diagonal 1..n, ones below (one row isolated per pass)
    let mut bid = vec![0.0; n * n];
    for i in 0..n {
        bid[i + i * n] = (i + 1) as f64;
        if i + 1 < n {
            bid[i + 1 + i * n] = 1.0;
        }
    }
    let r = randn(m, 4);
    let ar = r.clone();
    let sym: Vec<f64> = (0..n * n).map(|k| (k % n + k / n) as f64 % 7.0 - 3.0).collect();
    let zc: Vec<C64> = randn(mz, 5).chunks(1).zip(randn(mz, 6)).map(|(x, y)| C64::new(x[0], y)).collect();
    let mut ztri = zc.clone();
    for j in 0..mz {
        for i in j + 1..mz {
            ztri[i + j * mz] = C64::ZERO;
        }
    }
    let both = EigOpts { balance: true, left: true, right: true };
    let cases: Vec<(&str, Box<dyn Fn(Cancel) -> Result<(), EigError>>)> = vec![
        ("gebal triangular", Box::new(|c| gebal(&mut tri.clone(), n, BalanceJob::Both, c).map(|_| ()))),
        ("gebal bidiagonal", Box::new(|c| gebal(&mut bid.clone(), n, BalanceJob::Both, c).map(|_| ()))),
        ("balance_matlab triangular", Box::new(|c| balance_matlab(&tri, n, c).map(|_| ()))),
        ("eig triangular", Box::new(|c| eig(&tri, n, both, c).map(|_| ()))),
        ("eigvals bidiagonal", Box::new(|c| eigvals(&bid, n, c).map(|_| ()))),
        ("schur bidiagonal", Box::new(|c| schur(&bid, n, false, c).map(|_| ()))),
        ("eig bidiagonal", Box::new(|c| eig(&bid, n, both, c).map(|_| ()))),
        ("zeigvals triangular", Box::new(|c| zeigvals(&ztri, mz, c).map(|_| ()))),
        ("eig random", Box::new(|c| eig(&ar, m, both, c).map(|_| ()))),
        ("eigh", Box::new(|c| eigh(&sym, n, Uplo::Lower, true, c).map(|_| ()))),
        ("zeig", Box::new(|c| zeig(&zc, mz, both, c).map(|_| ()))),
        ("zeig triangular", Box::new(|c| zeig(&ztri, mz, both, c).map(|_| ()))),
        ("zgebal triangular", Box::new(|c| zgebal(&mut ztri.clone(), mz, BalanceJob::Both, c).map(|_| ()))),
        ("schur", Box::new(|c| schur(&ar, m, true, c).map(|_| ()))),
    ];
    for (name, f) in &cases {
        let (gap, total) = poll_gaps(&|c| f(c).unwrap_or_else(|e| panic!("{name}: {e}")));
        assert!(gap <= (0.25 * total).max(0.05), "{name}: {gap:.3} s without a cancel check, of {total:.3} s");
        // a cancel requested at the k-th poll (k = 1, 2, 4, ...) must give Err(Cancelled)
        let mut k = 1usize;
        loop {
            let count = std::cell::Cell::new(0usize);
            let poll = || {
                count.set(count.get() + 1);
                count.get() >= k
            };
            let res = f(&poll);
            if count.get() < k {
                break; // the call finished before the k-th poll
            }
            assert_eq!(res, Err(EigError::Cancelled), "{name}: cancel at poll {k}");
            k *= 2;
        }
    }
}

/// a review point: switching off the exceptional shifts (real lahqr and laqr0, complex lahqr and the
/// multishift driver) went unnoticed. Matrices on which the standard shifts stall: cyclic permutations
/// (orthogonal Hessenberg; the Francis shifts from a trailing [[0,0],[1,0]] are 0 and the QR step maps the
/// matrix to itself), alone and as blocks of larger Hessenberg matrices, at sizes for the small QR
/// (n < 75) and for the multishift QR with AED (n >= 75).
#[test]
fn exceptional_shifts_are_needed() {
    exceptional_shifts_are_needed_at(&[50, 75, 90]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn exceptional_shifts_are_needed_long() {
    exceptional_shifts_are_needed_at(&[31, 49, 50, 74, 75, 76, 90, 128, 160]);
}

fn exceptional_shifts_are_needed_at(large: &[usize]) {
    let cyclic = |n: usize, gamma: f64, phase: C64| -> (Vec<f64>, Vec<C64>) {
        let mut a = vec![0.0; n * n];
        let mut z = vec![C64::ZERO; n * n];
        for i in 0..n {
            let r = (i + 1) % n;
            let v = if i + 1 == n { gamma } else { 1.0 };
            a[r + i * n] = v;
            z[r + i * n] = C64::new(v * phase.re, v * phase.im);
        }
        (a, z)
    };
    let mut sizes: Vec<usize> = (2..=24).collect();
    sizes.extend(large);
    for &n in &sizes {
        for (gamma, phase) in [(1.0, C64::ONE), (-1.0, C64::ONE), (1.0, C64::new(0.6, 0.8)), (0.5, C64::new(0.0, 1.0))] {
            let (a, z) = cyclic(n, gamma, phase);
            let name = format!("cyclic n={n} gamma={gamma} phase={phase:?}");
            let s = schur(&a, n, true, &never).unwrap_or_else(|e| panic!("{name}: schur {e}"));
            eig_check::real_schur(&a, n, &s.t, s.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name} schur: {m}"));
            let (wr, wi) = eigvals(&a, n, &never).unwrap_or_else(|e| panic!("{name}: eigvals {e}"));
            eig_check::real_eigvals(&a, n, &wr, &wi).unwrap_or_else(|m| panic!("{name} eigvals: {m}"));
            let e = eig(&a, n, EigOpts { balance: false, left: false, right: true }, &never).unwrap_or_else(|e| panic!("{name}: eig {e}"));
            eig_check::real_eig_right(&a, n, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{name} eig: {m}"));
            let zs = zschur(&z, n, true, &never).unwrap_or_else(|e| panic!("{name}: zschur {e}"));
            eig_check::complex_schur(&il(&z), n, &il(&zs.t), &il(zs.z.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} zschur: {m}"));
            let w = zeigvals(&z, n, &never).unwrap_or_else(|e| panic!("{name}: zeigvals {e}"));
            eig_check::complex_eigvals(&il(&z), n, &il(&w)).unwrap_or_else(|m| panic!("{name} zeigvals: {m}"));
        }
    }
}

/// Check report H5 / a review point: scaling by a power of 2 changed the order of the eigenvalues and the
/// signs of the vectors ([[-1,1],[2,1]] * 2^-60 swapped (-1.73, 1.73)), because dlanv2's test z >= 4 eps
/// is absolute. With max|a| brought into [1, 2) before the QR (D6), eig and schur of 2^k A give the eigenvalues in the same order,
/// and vectors and Schur vectors without sign changes, as for A, on small integer matrices for k from
/// -1000 to 1000 (the front ends then rescale into range by another power of 2). Not bit for bit: a square
/// root of 2^odd times x is not 2^(odd/2) times the root of x, so values agree to rounding.
#[test]
fn power_of_two_scaling_gives_identical_results() {
    let mut rng = Rng(0x2a);
    let mut mats: Vec<(usize, Vec<f64>)> = vec![(2, vec![-1.0, 2.0, 1.0, 1.0])];
    for _ in 0..1500 {
        let n = 2 + (rng.next() % 4) as usize;
        mats.push((n, (0..n * n).map(|_| (rng.next() % 19) as f64 - 9.0).collect()));
    }
    let mut diffs = Vec::new();
    for (idx, (n, a)) in mats.iter().enumerate() {
        let n = *n;
        let opts = EigOpts { balance: true, left: true, right: true };
        let (Ok(e0), Ok(s0)) = (eig(a, n, opts, &never), schur(a, n, true, &never)) else { panic!("matrix {idx}: error") };
        // defective (or nearly) eigenvalues have no well-determined eigenvectors: compare their values only
        let cmax = condeig(a, n, &never).expect("condeig").c.iter().fold(0.0f64, |m, &c| m.max(c));
        let lmax = e0.wr.iter().chain(&e0.wi).fold(0.0f64, |m, x| m.max(x.abs())).max(1.0);
        let repeated = (0..n).any(|i| (0..i).any(|j| (e0.wr[i] - e0.wr[j]).hypot(e0.wi[i] - e0.wi[j]) <= 1e-6 * lmax));
        let vec_tol = if cmax < 1e6 && !repeated { 1e-10 } else { f64::INFINITY };
        for k in [-1000, -300, -100, -60, -1, 1, 60, 300, 700, 1000] {
            let f = 2f64.powi(k / 2) * 2f64.powi(k - k / 2);
            let sa: Vec<f64> = a.iter().map(|x| x * f).collect();
            let e = eig(&sa, n, opts, &never).expect("eig scaled");
            let s = schur(&sa, n, true, &never).expect("schur scaled");
            let lam = e0.wr.iter().chain(&e0.wi).fold(0.0f64, |m, x| m.max(x.abs())).max(1.0);
            let close = |x: &[f64], y: &[f64], g: f64, tol: f64| x.iter().zip(y).all(|(p, q)| (p / g - q).abs() <= tol);
            let tnorm = s0.t.iter().fold(0.0f64, |m, x| m.max(x.abs()));
            // vectors: componentwise, except that where the two largest moduli of a complex vector tie (to
            // 1e-12) the normalization may pick either, so such a vector is compared up to a unit factor
            let vec_same = |v: &[f64], v0: &[f64]| -> bool {
                if vec_tol.is_infinite() {
                    return true;
                }
                let (cv, cv0) = (pack_complex(n, &e.wi, v).unwrap(), pack_complex(n, &e0.wi, v0).unwrap());
                (0..n).all(|j| {
                    let (x, x0) = (&cv[j * n..(j + 1) * n], &cv0[j * n..(j + 1) * n]);
                    let mut m: Vec<f64> = x0.iter().map(|z| z.abs()).collect();
                    m.sort_by(|a, b| b.total_cmp(a));
                    let tie = e0.wi[j] != 0.0 && n > 1 && m[0] - m[1] <= 1e-12 * m[0];
                    if tie {
                        let (mut re, mut im) = (0.0, 0.0);
                        for (p, q) in x.iter().zip(x0) {
                            re += q.re * p.re + q.im * p.im;
                            im += q.re * p.im - q.im * p.re;
                        }
                        (1.0 - re.hypot(im)).abs() <= vec_tol
                    } else {
                        x.iter().zip(x0).all(|(p, q)| (p.re - q.re).abs() <= vec_tol && (p.im - q.im).abs() <= vec_tol)
                    }
                })
            };
            let same = close(&e.wr, &e0.wr, f, 1e-12 * lam)
                && close(&e.wi, &e0.wi, f, 1e-12 * lam)
                && vec_same(e.vr.as_ref().unwrap(), e0.vr.as_ref().unwrap())
                && vec_same(e.vl.as_ref().unwrap(), e0.vl.as_ref().unwrap())
                && close(&s.t, &s0.t, f, 1e-12 * tnorm)
                && close(s.z.as_ref().unwrap(), s0.z.as_ref().unwrap(), 1.0, 1e-10);
            if !same {
                let flags = [
                    close(&e.wr, &e0.wr, f, 1e-12 * lam),
                    close(&e.wi, &e0.wi, f, 1e-12 * lam),
                    vec_same(e.vr.as_ref().unwrap(), e0.vr.as_ref().unwrap()),
                    vec_same(e.vl.as_ref().unwrap(), e0.vl.as_ref().unwrap()),
                    close(&s.t, &s0.t, f, 1e-12 * tnorm),
                    close(s.z.as_ref().unwrap(), s0.z.as_ref().unwrap(), 1.0, 1e-10),
                ];
                diffs.push(format!("matrix {idx} (n={n}) a={a:?} k={k} [wr wi vr vl t z] ok = {flags:?} cmax={cmax:e} vr0={:?} vr={:?}", e0.vr, e.vr));
            }
        }
    }
    assert!(diffs.is_empty(), "{} differences:\n{}", diffs.len(), diffs[..diffs.len().min(12)].join("\n"));
}

/// a review point: balancing with FACTOR = 0.5 instead of dgebal's 0.95 went unnoticed. The balanced matrix
/// must be a fixed point of dgebal's scaling step: for every row/column i of the active block, the power of
/// 2 that dgebal's loops pick for (c, r) = (column, row) 2-norms in the block must not lower c + r below
/// 0.95 (c + r). Graded random matrices, real and complex, n = 2..40.
#[test]
fn balancing_stops_at_dgebal_fixed_point() {
    fn step(c: f64, r: f64) -> f64 {
        // dgebal's choice of f for one row/column (no range guards: the matrices here are tame)
        let (mut c, mut r, mut f) = (c, r, 1.0f64);
        let mut g = r / 2.0;
        while c < g {
            f *= 2.0;
            c *= 2.0;
            r /= 2.0;
            g /= 2.0;
        }
        g = c / 2.0;
        while g >= r {
            f /= 2.0;
            g /= 2.0;
            r *= 2.0;
        }
        f
    }
    let check = |name: &str, n: usize, ilo: usize, ihi: usize, absb: &dyn Fn(usize, usize) -> f64| {
        for i in ilo..ihi {
            let c = (ilo..ihi).map(|r| absb(r, i).powi(2)).sum::<f64>().sqrt();
            let r = (ilo..ihi).map(|cc| absb(i, cc).powi(2)).sum::<f64>().sqrt();
            if c == 0.0 || r == 0.0 {
                continue;
            }
            let f = step(c, r);
            assert!(c * f + r / f >= 0.95 * (c + r), "{name} n={n}: row/column {i} could still be balanced (c={c:e}, r={r:e}, f={f})");
        }
    };
    let mut rng = Rng(0xba1);
    for case in 0..400 {
        let n = 2 + (rng.next() % 39) as usize;
        let g: Vec<f64> = (0..n).map(|_| 2f64.powi((rng.next() % 41) as i32 - 20)).collect();
        let mut a: Vec<f64> = (0..n * n).map(|k| rng.normal() * g[k % n] / g[k / n]).collect();
        let ac: Vec<C64> = a.iter().map(|&x| C64::new(x, rng.normal() * x.abs())).collect();
        let b = gebal(&mut a, n, BalanceJob::Both, &never).expect("gebal");
        check(&format!("real case {case}"), n, b.ilo, b.ihi, &|i, j| a[i + j * n].abs());
        let mut ac = ac;
        let b = zgebal(&mut ac, n, BalanceJob::Both, &never).expect("zgebal");
        check(&format!("complex case {case}"), n, b.ilo, b.ihi, &|i, j| ac[i + j * n].abs());
    }
}

/// a review point: on row-graded matrices D·randn (D = 2^U(-20,20), n = 2..11) the right eigenvectors of eig
/// (balancing on) had residuals on A more than 10 times dgeev's in 146 of 1200 cases. The cause was the
/// formation of Q by compact WY (I - V T V^T), which computes Q's tiny entries as differences of O(1)
/// terms; dorgqr forms them one reflector at a time below NX = 128. Measured here as the residual of the
/// right-eigenvector residual on A, ||A V - V Λ||_F / (||A||_F √n n ε), over 1200 matrices n = 2..11 and
/// three at n = 140..300 (blocked Q): round 1 had median 18.0 and 366 cases above 100; now median 5.5 and
/// 237. Against dgeev (NumPy) with bench/rowgraded.py, whose measure has no √n: medians 6.6 (ours) and 5.6,
/// and a residual above 10 and 10 times the other's in 17 cases (ours) and 9 (dgeev); round 1: 141 and 8.
/// The bound here is median <= 8 and at most 300 cases above 100.
#[test]
fn row_graded_vectors_keep_their_accuracy() {
    let mut rng = Rng(0x9ade);
    let mut all = Vec::new();
    let sizes: Vec<usize> = (2..=11).cycle().take(1200).chain([140, 200, 300]).collect();
    for (case, &n) in sizes.iter().enumerate() {
        let d: Vec<f64> = (0..n).map(|_| 2f64.powf(20.0 * rng.unif())).collect();
        let a: Vec<f64> = (0..n * n).map(|k| d[k % n] * rng.normal()).collect();
        let e = eig(&a, n, EigOpts { balance: true, left: false, right: true }, &never).expect("eig");
        let v = pack_complex(n, &e.wi, e.vr.as_ref().unwrap()).unwrap();
        let an = a.iter().map(|x| x * x).sum::<f64>().sqrt();
        let mut r2 = 0.0;
        for j in 0..n {
            let lam = C64::new(e.wr[j], e.wi[j]);
            for i in 0..n {
                let mut s = C64::ZERO;
                for k in 0..n {
                    s = s + v[k + j * n].scale(a[i + k * n]);
                }
                r2 += (s - lam * v[i + j * n]).norm_sqr();
            }
        }
        let _ = case;
        all.push(r2.sqrt() / (an * (n as f64).sqrt() * n as f64 * EPS));
    }
    all.sort_by(f64::total_cmp);
    let med = all[all.len() / 2];
    let over = all.iter().filter(|&&r| r > 100.0).count();
    eprintln!("row-graded: median {med:.3}, 90% {:.3}, {over} of {} above 100", all[all.len() * 9 / 10], all.len());
    assert!(med <= 8.0 && over <= 300, "median {med:.3}, {over} above 100");
}

/// Complex version of `balanced_coords`: x_B = T^-1 x (right) or T^T y (left), each column rescaled by a
/// power of 2, normalized, and turned so that its largest component is real and positive (zgeev's rule,
/// which the checker enforces).
fn zbalanced_coords(t: &[f64], n: usize, v: &[C64], left: bool) -> Vec<C64> {
    let mut row_of = vec![(0usize, 1.0f64); n];
    for c in 0..n {
        for r in 0..n {
            if t[r + c * n] != 0.0 {
                row_of[c] = (r, t[r + c * n]);
            }
        }
    }
    let mut out = vec![C64::ZERO; n * n];
    for j in 0..n {
        let mut kmax = i32::MIN;
        for &(r, tv) in &row_of {
            let x = v[r + j * n];
            let m = x.re.abs().max(x.im.abs());
            if m != 0.0 {
                kmax = kmax.max(exp2_of(m) + if left { exp2_of(tv) } else { -exp2_of(tv) });
            }
        }
        for (c, &(r, tv)) in row_of.iter().enumerate() {
            let x = v[r + j * n];
            let k = (if left { exp2_of(tv) } else { -exp2_of(tv) }) - kmax;
            let s = tv.signum();
            out[c + j * n] = C64::new(if x.re == 0.0 { 0.0 } else { ldexp_t(x.re * s, k) }, if x.im == 0.0 { 0.0 } else { ldexp_t(x.im * s, k) });
        }
        let col = &mut out[j * n..(j + 1) * n];
        let nr = col.iter().map(|z| z.re * z.re + z.im * z.im).sum::<f64>().sqrt();
        if nr > 0.0 {
            col.iter_mut().for_each(|z| *z = C64::new(z.re / nr, z.im / nr));
        }
        let k = (0..n).max_by(|&a, &b| (col[a].re.hypot(col[a].im)).total_cmp(&col[b].re.hypot(col[b].im))).unwrap();
        let r = col[k].re.hypot(col[k].im);
        if r > 0.0 {
            let (c, s) = (col[k].re / r, -col[k].im / r);
            col.iter_mut().for_each(|z| *z = C64::new(z.re * c - z.im * s, z.re * s + z.im * c));
            col[k] = C64::new(col[k].re.abs(), 0.0);
        }
    }
    out
}

/// Check report, finding 7: the random-magnitude test (entries normal · 10^U(0,300)) asserted only that
/// eig with balancing returned finite values. With balancing on, backward stability holds for B = T^-1 A T
/// (LAPACK's guarantee as well, SPEC §4), so both eigenvector sides are now checked in B's coordinates, real
/// and complex, at n = 8, 40, 150 and on 300 further matrices of order 2..30 with magnitudes 10^U(-300,300).
#[test]
fn random_magnitudes_balanced_residual() {
    let mut rng = Rng(0xba1);
    let mut cases: Vec<(usize, Vec<f64>)> = Vec::new();
    for &n in &[8usize, 40, 150] {
        cases.push((n, (0..n * n).map(|_| rng.normal() * 10f64.powf(300.0 * rng.unif())).collect()));
    }
    for _ in 0..300 {
        let n = 2 + (rng.next() % 29) as usize;
        cases.push((n, (0..n * n).map(|_| pow10(&mut rng, -300.0, 300.0)).collect()));
    }
    for (k, (n, a)) in cases.iter().enumerate() {
        let n = *n;
        let nm = format!("case {k} n={n}");
        let e = eig(a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|er| panic!("{nm}: eig {er}"));
        let (t, b) = balance_matlab(a, n, &never).expect("balance");
        let vr = balanced_coords(&t, n, &e.wi, e.vr.as_ref().unwrap(), false);
        let vl = balanced_coords(&t, n, &e.wi, e.vl.as_ref().unwrap(), true);
        eig_check::real_eig_right(&b, n, &e.wr, &e.wi, &vr).unwrap_or_else(|m| panic!("{nm} right: {m}"));
        eig_check::real_eig_left(&b, n, &e.wr, &e.wi, &vl).unwrap_or_else(|m| panic!("{nm} left: {m}"));
        let ac: Vec<C64> = a.iter().zip(a.iter().rev()).map(|(&x, &y)| C64::new(x, y)).collect();
        let z = zeig(&ac, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|er| panic!("{nm}: zeig {er}"));
        let (tz, bz) = zbalance_matlab(&ac, n, &never).expect("zbalance");
        let zr = zbalanced_coords(&tz, n, z.vr.as_ref().unwrap(), false);
        let zl = zbalanced_coords(&tz, n, z.vl.as_ref().unwrap(), true);
        eig_check::complex_eig_right(&il(&bz), n, &il(&z.w), &il(&zr)).unwrap_or_else(|m| panic!("{nm} complex right: {m}"));
        eig_check::complex_eig_left(&il(&bz), n, &il(&z.w), &il(&zl)).unwrap_or_else(|m| panic!("{nm} complex left: {m}"));
    }
}

/// Finding 5 (second part): rsf2csf on quasi-triangular T with blocks that are not standardized (any
/// 2x2 [[a, b], [c, d]], isolated) gives an exactly triangular Tc with T = Zc Tc Zcᴴ (Z = I), through the
/// checker. A T that is not quasi-triangular (an entry below the first subdiagonal, or two consecutive
/// nonzero subdiagonals) is refused with BadArgument: round 1 returned an Ok whose Tc was not triangular
/// or not similar to T.
#[test]
fn rsf2csf_quasi_triangular_input_and_refusal() {
    let mut rng = Rng(0x4e55);
    for case in 0..600 {
        let n = 2 + (rng.next() % 30) as usize;
        let sc = pow10(&mut rng, -200.0, 200.0).abs();
        let mut t = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..=j {
                t[i + j * n] = rng.normal() * sc;
            }
        }
        // isolated 2x2 blocks, unstandardized
        let mut j = 0;
        while j + 1 < n {
            if rng.next() % 2 == 0 {
                t[j + 1 + j * n] = rng.normal() * sc;
                j += 2;
            } else {
                j += 1;
            }
        }
        let mut z = vec![0.0; n * n];
        for i in 0..n {
            z[i + i * n] = 1.0;
        }
        let (tc, zc) = rsf2csf(&t, &z, n).unwrap_or_else(|e| panic!("case {case}: {e}"));
        eig_check::complex_schur(&il(&cx(&t)), n, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("case {case} n={n}: {m}"));
        if n >= 3 {
            let mut bad = t.clone();
            if rng.next() % 2 == 0 {
                let i = 2 + (rng.next() as usize) % (n - 2);
                let j = (rng.next() as usize) % (i - 1);
                bad[i + j * n] = if rng.next() % 2 == 0 { 1e-300 } else { -1.0 };
            } else {
                let j = (rng.next() as usize) % (n - 2);
                bad[j + 1 + j * n] = sc;
                bad[j + 2 + (j + 1) * n] = -sc;
            }
            assert_eq!(rsf2csf(&bad, &z, n).map(|_| ()), Err(EigError::BadArgument), "case {case}");
        }
    }
}

/// a review point: the complex AED deflation test made 300 times looser (|s·v| ≤ 300·ulp·|t|) went unnoticed:
/// each such deflation stays within the checker's 10·n·ε, but the residuals grow. On 40 random complex
/// matrices (entries uniform in [−1, 1] + i[−1, 1], n = 75..224, the multishift QR with AED) the median Schur
/// residual ‖AZ − ZT‖_F / (‖A‖_F n ε) was 0.25 with LAPACK's test and 0.38 with the looser one (measured
/// with an instrumented copy; 6,522 deflations of 160 matrices fell between the two thresholds). The median
/// must stay ≤ 0.32.
#[test]
fn complex_aed_keeps_residuals_small() {
    let mut rng = Rng(0x5eed_aed);
    let mut res = Vec::new();
    for _ in 0..40 {
        let n = 75 + (rng.next() % 150) as usize;
        let a: Vec<C64> = (0..n * n).map(|_| C64::new(rng.unif(), rng.unif())).collect();
        let s = zschur(&a, n, true, &never).expect("zschur");
        let (t, z) = (&s.t, s.z.as_ref().unwrap());
        let (mut num, mut den) = (0.0f64, 0.0f64);
        for j in 0..n {
            // column j of A Z - Z T
            let mut col = vec![C64::ZERO; n];
            for k in 0..n {
                let (q, v) = (z[k + j * n], t[k + j * n]);
                for (x, (p, u)) in col.iter_mut().zip(a[k * n..(k + 1) * n].iter().zip(&z[k * n..(k + 1) * n])) {
                    *x += *p * q - *u * v;
                }
            }
            num += col.iter().map(|x| x.norm_sqr()).sum::<f64>();
            den += a[j * n..(j + 1) * n].iter().map(|x| x.norm_sqr()).sum::<f64>();
        }
        res.push(num.sqrt() / den.sqrt() / (n as f64 * f64::EPSILON));
    }
    res.sort_by(f64::total_cmp);
    let med = (res[19] + res[20]) / 2.0;
    assert!(med <= 0.32, "median Schur residual {med:.3} n eps (LAPACK's AED test gives about 0.25)");
}

/// Mutation check: zeig balancing first even above 2^1000 (instead of scaling into range first, as zgeev
/// does there) went unnoticed. Near f64::MAX the balancing 2-norms overflow, the balancing stops, and a graded
/// matrix is then reduced unbalanced. Graded complex matrices G = D M D⁻¹ (M small complex integers, n = 3..12,
/// D = diag 2^U(−30, 30), exact) scaled to max|g| in [2^1021, 2^1022): the eigenvalues of zeig and zeigvals
/// must be 2^k times those of M to 1e-9·max|λ(M)| (unbalanced, the error is of order ε‖G‖, 2^60 times larger).
#[test]
fn complex_graded_near_overflow_is_balanced() {
    let mut rng = Rng(0x9ade);
    for case in 0..300 {
        let n = 3 + (rng.next() % 10) as usize;
        let m: Vec<C64> = (0..n * n).map(|_| C64::new((rng.next() % 19) as f64 - 9.0, (rng.next() % 19) as f64 - 9.0)).collect();
        let d: Vec<i32> = (0..n).map(|_| (rng.next() % 61) as i32 - 30).collect();
        let mut g: Vec<C64> = (0..n * n).map(|ij| {
            let (i, j) = (ij % n, ij / n);
            let f = ldexp_t(1.0, d[i] - d[j]);
            C64::new(m[ij].re * f, m[ij].im * f)
        }).collect();
        let gmax = g.iter().fold(0.0f64, |a, z| a.max(z.re.abs()).max(z.im.abs()));
        if gmax == 0.0 {
            continue;
        }
        let k = 1021 - exp2_of(gmax);
        g.iter_mut().for_each(|z| *z = C64::new(ldexp_t(z.re, k), ldexp_t(z.im, k)));
        let want = zeigvals(&m, n, &never).expect("zeigvals M");
        let lmax = want.iter().fold(0.0f64, |a, z| a.max(z.abs()));
        if lmax == 0.0 {
            continue;
        }
        // distinct eigenvalues only (a cluster's error is not first order)
        let sep = (0..n).flat_map(|i| (0..i).map(move |j| (i, j))).map(|(i, j)| (want[i] - want[j]).abs()).fold(f64::INFINITY, f64::min);
        if sep < 1e-3 * lmax {
            continue;
        }
        let got_v = zeigvals(&g, n, &never).unwrap_or_else(|e| panic!("case {case}: zeigvals {e}"));
        let got_e = zeig(&g, n, EigOpts::default(), &never).unwrap_or_else(|e| panic!("case {case}: zeig {e}")).w;
        for got in [got_v, got_e] {
            for w in &want {
                let best = got.iter().map(|z| (C64::new(ldexp_t(z.re, -k), ldexp_t(z.im, -k)) - *w).abs()).fold(f64::INFINITY, f64::min);
                assert!(best <= 1e-9 * lmax, "case {case} n={n}: eigenvalue {w:?} missed by {best:e} (max |λ| {lmax:e})");
            }
        }
    }
}

/// Round 3 (hostile report, defect 1): rsf2csf on a 2x2 block with real eigenvalues formed lam - d = h + disc
/// with disc >= 0 also for h < 0, which cancels: [[0,1],[1,1000]] gave a residual of 34 n eps, [[0,1],[1,1e8]]
/// 5.7e6 n eps, as Ok. Now s = sign(h) for real disc. Blocks with real eigenvalues of graded size (diagonal
/// entries 10^U(-8,8) apart, h = 0, b c of either sign), complex pairs, at scales 10^±280, alone and inside
/// quasi-triangular T of order 2..9; every Ok must pass the checker (T = Zc Tc Zcᴴ, Tc triangular).
#[test]
fn rsf2csf_real_eigenvalue_blocks_do_not_cancel() {
    let check = |name: &str, t: &[f64], n: usize| {
        let mut z = vec![0.0; n * n];
        for i in 0..n {
            z[i + i * n] = 1.0;
        }
        let (tc, zc) = rsf2csf(t, &z, n).unwrap_or_else(|e| panic!("{name}: {e}"));
        eig_check::complex_schur(&il(&cx(t)), n, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("{name}: {m}"));
    };
    for (a, b, c, d) in [(0.0, 1.0, 1.0, 1000.0), (0.0, 1.0, 1.0, 1e6), (0.0, 1.0, 1.0, 1e8), (1.0, 3.0, 2.0, 1e7), (1e8, 1.0, 1.0, 0.0), (5.0, 1.0, 1.0, 5.0), (5.0, -1.0, 1.0, 5.0)] {
        check(&format!("[[{a},{b}],[{c},{d}]]"), &[a, c, b, d], 2);
    }
    let mut rng = Rng(0x7a3c);
    for case in 0..20000 {
        let n = 2 + (rng.next() % 8) as usize;
        // entries stay within 10^±290: the checker's relative bound cannot hold for subnormal entries
        let sc = pow10(&mut rng, -280.0, 280.0).abs();
        let mut t = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..=j {
                t[i + j * n] = rng.normal() * sc * pow10(&mut rng, -8.0, 8.0).abs();
            }
        }
        let mut j = 0;
        while j + 1 < n {
            if rng.next() % 2 == 0 {
                let kind = rng.next() % 3;
                if kind == 0 {
                    t[j + 1 + (j + 1) * n] = t[j + j * n]; // h = 0
                }
                t[j + 1 + j * n] = rng.normal() * sc * pow10(&mut rng, -8.0, 8.0).abs();
                if kind == 2 {
                    // same sign as T(j, j+1): real eigenvalues
                    t[j + 1 + j * n] = t[j + 1 + j * n].abs() * t[j + (j + 1) * n].signum();
                }
                j += 2;
            } else {
                j += 1;
            }
        }
        check(&format!("case {case} n={n} t={t:?}"), &t, n);
    }
}
