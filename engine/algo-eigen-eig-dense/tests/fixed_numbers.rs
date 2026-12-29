//! Every public function and every output field against fixed numbers, with the options that change them. The numbers are in
//! `fixed_data/mod.rs`, written by check/fixed_numbers.py: mpmath at 50 digits from the definitions of SPEC.md (balancing:
//! LAPACK's exact answers). Small whole numbers below follow from the definitions by hand.
mod fixed_data;
use eig_dense::frontend::{descending, order_decreasing_modulus, permute_columns};
use eig_dense::*;
use fixed_data::*;

/// Absolute tolerance: inputs have entries up to 10 and condition numbers below 2.
const TOL: f64 = 2e-14;
/// ones above the diagonal, else 0
const JORDAN3: [f64; 9] = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];

fn c(v: &[(f64, f64)]) -> Vec<C64> {
    v.iter().map(|&(re, im)| C64::new(re, im)).collect()
}
fn cx(v: &[f64]) -> Vec<C64> {
    v.iter().map(|&x| C64::new(x, 0.0)).collect()
}
#[track_caller]
fn near(what: &str, got: &[C64], want: &[C64], tol: f64) {
    assert_eq!(got.len(), want.len(), "{what}: length");
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g.re - w.re).abs() <= tol && (g.im - w.im).abs() <= tol, "{what}[{i}]: {g:?}, right is {w:?}");
    }
}
#[track_caller]
fn near_r(what: &str, got: &[f64], want: &[f64], tol: f64) {
    near(what, &cx(got), &cx(want), tol);
}
/// position of each computed eigenvalue in the sorted fixed list (a bijection, each within TOL)
#[track_caller]
fn places(got: &[C64], want: &[(f64, f64)]) -> Vec<usize> {
    let p: Vec<usize> = got
        .iter()
        .map(|g| want.iter().position(|w| (g.re - w.0).abs() <= TOL && (g.im - w.1).abs() <= TOL).unwrap_or_else(|| panic!("no fixed eigenvalue at {g:?}")))
        .collect();
    let mut q = p.clone();
    q.sort_unstable();
    assert_eq!(q, (0..want.len()).collect::<Vec<_>>(), "each eigenvalue once");
    p
}
/// The fixed vectors have a real positive largest component. `free`: the sign of a real vector, or of the real part of a pair's
/// largest component, is not promised (SPEC §3).
#[track_caller]
fn vectors(what: &str, got: &[C64], want: &[(f64, f64)], place: &[usize], free: bool) {
    let n = place.len();
    assert_eq!(got.len(), n * n, "{what}: size");
    for (j, &p) in place.iter().enumerate() {
        let (g, w) = (&got[j * n..(j + 1) * n], c(&want[p * n..(p + 1) * n]));
        let k = (0..n).max_by(|&a, &b| w[a].abs().total_cmp(&w[b].abs())).unwrap();
        let s = if free { g[k].re.signum() } else { 1.0 };
        let g: Vec<C64> = g.iter().map(|z| z.scale(s)).collect();
        near(&format!("{what}, vector {j}"), &g, &w, TOL);
    }
}
fn pairs(wr: &[f64], wi: &[f64]) -> Vec<C64> {
    assert_eq!(wr.len(), wi.len());
    wr.iter().zip(wi).map(|(&re, &im)| C64::new(re, im)).collect()
}

#[test]
fn eig_eigvals_condeig_real() {
    for (a, n, w, vr, vl, cond) in [
        (&R4[..], 4, &R4_W[..], &R4_VR[..], &R4_VL[..], &R4_C[..]),
        (&R3, 3, &R3_W, &R3_VR, &R3_VL, &R3_C),
        (&R2, 2, &R2_W, &R2_VR, &R2_VL, &R2_C),
    ] {
        for bits in 0..8 {
            let o = EigOpts { balance: bits & 1 != 0, left: bits & 2 != 0, right: bits & 4 != 0 };
            let e = eig(a, n, o, &never).unwrap();
            let p = places(&pairs(&e.wr, &e.wi), w);
            for j in 0..n {
                // a pair: +im first
                assert!(e.wi[j] <= 0.0 || (e.wi[j + 1] == -e.wi[j] && e.wr[j + 1] == e.wr[j]));
            }
            assert_eq!((e.vl.is_some(), e.vr.is_some()), (o.left, o.right));
            if let Some(v) = &e.vr {
                // the largest component of a pair's vector is real, exactly
                for j in (0..n).filter(|&j| e.wi[j] > 0.0) {
                    let (re, im) = (&v[j * n..(j + 1) * n], &v[(j + 1) * n..(j + 2) * n]);
                    let k = (0..n).max_by(|&a, &b| re[a].hypot(im[a]).total_cmp(&re[b].hypot(im[b]))).unwrap();
                    assert_eq!(im[k], 0.0);
                }
                vectors("vr", &pack_complex(n, &e.wi, v).unwrap(), vr, &p, true);
            }
            if let Some(v) = &e.vl {
                vectors("vl", &pack_complex(n, &e.wi, v).unwrap(), vl, &p, true);
            }
        }
        let (wr, wi) = eigvals(a, n, &never).unwrap();
        places(&pairs(&wr, &wi), w);
        let k = condeig(a, n, &never).unwrap();
        let p = places(&pairs(&k.wr, &k.wi), w);
        vectors("condeig vr", &pack_complex(n, &k.wi, &k.vr).unwrap(), vr, &p, true);
        near_r("condeig c", &k.c, &p.iter().map(|&i| cond[i]).collect::<Vec<_>>(), TOL);
    }
    assert_eq!(EigOpts::default(), EigOpts { balance: true, left: false, right: true });
    // nilpotent Jordan blocks, c = infinity: Inf from order 3 on; order 2 gives a huge number, as LAPACK's vectors do (SPEC §4)
    assert_eq!(condeig(&JORDAN3, 3, &never).unwrap().c, [f64::INFINITY; 3]);
    assert!(condeig(&[0.0, 0.0, 1.0, 0.0], 2, &never).unwrap().c.iter().all(|&c| c > 1e290));
}

#[test]
fn eig_eigvals_condeig_complex() {
    let (a, n) = (c(&Z3), 3);
    for bits in 0..8 {
        let o = EigOpts { balance: bits & 1 != 0, left: bits & 2 != 0, right: bits & 4 != 0 };
        let e = zeig(&a, n, o, &never).unwrap();
        let p = places(&e.w, &Z3_W);
        assert_eq!((e.vl.is_some(), e.vr.is_some()), (o.left, o.right));
        if let Some(v) = &e.vr {
            vectors("vr", v, &Z3_VR, &p, false);
        }
        if let Some(v) = &e.vl {
            vectors("vl", v, &Z3_VL, &p, false);
        }
    }
    places(&zeigvals(&a, n, &never).unwrap(), &Z3_W);
    let k = zcondeig(&a, n, &never).unwrap();
    let p = places(&k.w, &Z3_W);
    vectors("zcondeig vr", &k.vr, &Z3_VR, &p, false);
    near_r("zcondeig c", &k.c, &p.iter().map(|&i| Z3_C[i]).collect::<Vec<_>>(), TOL);
    assert_eq!(zcondeig(&cx(&JORDAN3), 3, &never).unwrap().c, [f64::INFINITY; 3]);
    assert!(zcondeig(&cx(&[0.0, 0.0, 1.0, 0.0]), 2, &never).unwrap().c.iter().all(|&c| c > 1e290));
}

#[test]
fn hessenberg_forms() {
    for want_q in [false, true] {
        let h = hessenberg(&R4, 4, want_q, &never).unwrap();
        near_r("h", &h.h, &R4_H, TOL);
        assert_eq!(h.q.is_some(), want_q);
        let z = zhessenberg(&c(&Z3), 3, want_q, &never).unwrap();
        near("zh", &z.h, &c(&Z3_H), TOL);
        assert_eq!(z.q.is_some(), want_q);
        if want_q {
            near_r("q", &h.q.unwrap(), &R4_Q, TOL);
            near("zq", &z.q.unwrap(), &c(&Z3_Q), TOL);
        }
    }
}

/// The deflation test compares a small subdiagonal c with the entry b above it too (Ahues and Tisseur). In [[1, 1e4], [6e-16, 2]] c is
/// below eps (1 + 2), but dropping it moves both eigenvalues by b c = 6e-12. Right: 1.5 -+ sqrt(1/4 + b c), by mpmath.
#[test]
fn small_subdiagonal_is_not_dropped() {
    let a = [1.0, 6e-16, 1e4, 2.0];
    let want = [0.999999999994, 2.000000000006];
    near_r("schur", &schur(&a, 2, true, &never).unwrap().wr, &want, 1e-15);
    let o = EigOpts { balance: false, left: false, right: false };
    near_r("eig", &eig(&a, 2, o, &never).unwrap().wr, &want, 1e-15);
    let mut w = zeig(&cx(&a), 2, o, &never).unwrap().w;
    w.sort_by(|x, y| x.re.total_cmp(&y.re));
    near("zeig", &w, &cx(&want), 1e-12);
}

/// The order of two close real eigenvalues is dlanv2's (its test z >= 4 eps): 1 + 1e-7 (1 -+ sqrt 2), the smaller first, as
/// LAPACK's dgees and dgeev give through SciPy.
#[test]
fn close_real_pair_keeps_lapack_order() {
    let a = [1.0, 1e-7, 1e-7, 1.0 + 2e-7];
    let want = [1.0 - 4.142135623730950e-8, 1.0 + 2.414213562373095e-7];
    near_r("schur", &schur(&a, 2, true, &never).unwrap().wr, &want, 1e-15);
    near_r("eigvals", &eigvals(&a, 2, &never).unwrap().0, &want, 1e-15);
}

type SchurTable = [([usize; 3], [(f64, f64); 9], [(f64, f64); 9]); 6];

/// T and Z against the table's entry for the order the pack returned; the columns' phases are free: z_j -> z_j p_j,
/// t_ij -> conj(p_i) t_ij p_j.
fn schur_matches(t: &[C64], z: &[C64], order: &[usize], table: &SchurTable) {
    let (_, tw, zw) = table.iter().find(|e| e.0[..] == *order).unwrap();
    let (tw, zw) = (c(tw), c(zw));
    let p: Vec<C64> = (0..3).map(|j| (0..3).fold(C64::ZERO, |s, i| s + zw[i + 3 * j].conj() * z[i + 3 * j])).collect();
    let zp: Vec<C64> = (0..9).map(|k| zw[k] * p[k / 3]).collect();
    let tp: Vec<C64> = (0..9).map(|k| p[k % 3].conj() * tw[k] * p[k / 3]).collect();
    near("z", z, &zp, TOL);
    near("t", t, &tp, 2.0 * TOL);
}

#[test]
fn schur_forms() {
    let s = schur(&R3, 3, true, &never).unwrap();
    let p = places(&pairs(&s.wr, &s.wi), &R3_W);
    schur_matches(&cx(&s.t), &cx(s.z.as_ref().unwrap()), &p, &R3_SCHUR);
    let s0 = schur(&R3, 3, false, &never).unwrap();
    assert!(s0.z.is_none());
    assert_eq!((s0.t, s0.wr, s0.wi), (s.t, s.wr, s.wi));

    let a = c(&Z3);
    let s = zschur(&a, 3, true, &never).unwrap();
    let p = places(&s.w, &Z3_W);
    schur_matches(&s.t, s.z.as_ref().unwrap(), &p, &Z3_SCHUR);
    let s0 = zschur(&a, 3, false, &never).unwrap();
    assert!(s0.z.is_none());
    assert_eq!((s0.t, s0.w), (s.t, s.w));

    // a complex pair: the standardized block has equal diagonal entries and off-diagonals of opposite sign
    let s = schur(&R2, 2, true, &never).unwrap();
    near_r("wr", &s.wr, &[2.5, 2.5], TOL);
    near_r("wi", &s.wi, &[R2_W[1].1, R2_W[0].1], TOL);
    let (b, d) = (s.t[2], s.t[1]);
    assert!(b * d < 0.0);
    near_r("block", &[s.t[0], s.t[3], b.abs().max(d.abs()), b.abs().min(d.abs())], &[R2_BLOCK[0], R2_BLOCK[0], R2_BLOCK[1], R2_BLOCK[2]], TOL);
    let z = s.z.unwrap();
    // A z1 = t11 z1 + t21 z2
    near_r("A z1", &[z[0] + 2.0 * z[1], -3.0 * z[0] + 4.0 * z[1]], &[s.t[0] * z[0] + s.t[1] * z[2], s.t[0] * z[1] + s.t[1] * z[3]], TOL);
}

#[test]
fn rsf2csf_blocks() {
    let id = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    for (t, tc, zc) in [(&CSF_PAIR_T, &CSF_PAIR_TC, &CSF_PAIR_ZC), (&CSF_REAL_T, &CSF_REAL_TC, &CSF_REAL_ZC)] {
        let (tg, zg) = rsf2csf(t, &id, 3).unwrap();
        // relative to ||T||, 1000 in the second case
        near("tc", &tg, &c(tc), TOL * if t[4] == 1000.0 { 500.0 } else { 1.0 });
        near("zc", &zg, &c(zc), TOL);
        // Zc = Z G: with Z the cyclic permutation (rows 2, 3, 1) the rows of G move
        let (_, zp) = rsf2csf(t, &[0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0], 3).unwrap();
        let want: Vec<C64> = (0..9).map(|k| zg[(k % 3 + 2) % 3 + k / 3 * 3]).collect();
        near("zc, Z a permutation", &zp, &want, TOL);
    }
    assert_eq!(rsf2csf(&[1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0], &id, 3), Err(EigError::BadArgument));
}

#[test]
fn symmetric_and_hermitian() {
    let vfix = |w: usize| (0..w).collect::<Vec<_>>();
    for uplo in [Uplo::Lower, Uplo::Upper] {
        // the other triangle, and the imaginary parts of a Hermitian diagonal, are not read
        let unread = |i: usize, j: usize| if uplo == Uplo::Lower { i < j } else { i > j };
        let a: Vec<f64> = (0..16).map(|k| if unread(k % 4, k / 4) { f64::NAN } else { S4[k] }).collect();
        let h: Vec<C64> = (0..9)
            .map(|k| {
                let (i, j, z) = (k % 3, k / 3, C64::new(H3[k].0, H3[k].1));
                if unread(i, j) {
                    C64::new(f64::NAN, 7.0)
                } else if i == j {
                    C64::new(z.re, 5.0)
                } else {
                    z
                }
            })
            .collect();
        for want_v in [false, true] {
            let e = eigh(&a, 4, uplo, want_v, &never).unwrap();
            near_r("eigh w", &e.w, &S4_W, TOL);
            let z = zeigh(&h, 3, uplo, want_v, &never).unwrap();
            near_r("zeigh w", &z.w, &H3_W, TOL);
            assert_eq!((e.v.is_some(), z.v.is_some()), (want_v, want_v));
            if want_v {
                vectors("eigh v", &cx(&e.v.unwrap()), &S4_V, &vfix(4), true);
                // phases are free: turn each vector so that its largest component is real and positive
                let mut v = z.v.unwrap();
                for col in v.chunks_mut(3) {
                    let k = (0..3).max_by(|&a, &b| col[a].abs().total_cmp(&col[b].abs())).unwrap();
                    let u = col[k].unit().conj();
                    col.iter_mut().for_each(|x| *x = *x * u);
                }
                vectors("zeigh v", &v, &H3_V, &vfix(3), false);
            }
        }
    }
}

#[test]
fn tridiagonal() {
    for want_z in [false, true] {
        for (d, e, w) in [(&W21_D[..], &W21_E[..], &W21_W[..]), (&T40_D, &T40_E, &T40_W)] {
            let (got, z) = tridiag_eig(d, e, want_z, &never).unwrap();
            near_r("w", &got, w, 2.0 * TOL);
            assert_eq!(z.is_some(), want_z);
            if let (Some(z), 40) = (z, d.len()) {
                for (j, want) in [(0, &T40_V_FIRST), (39, &T40_V_LAST)] {
                    let g = &z[40 * j..40 * (j + 1)];
                    let s = g.iter().zip(want).map(|(a, b)| a * b).sum::<f64>().signum();
                    near_r("z", &g.iter().map(|x| x * s).collect::<Vec<_>>(), want, TOL);
                }
            }
        }
    }
}

#[test]
fn balancing() {
    let jobs = [BalanceJob::None, BalanceJob::Permute, BalanceJob::Scale, BalanceJob::Both];
    for (k, (ilo, ihi, scale, b)) in BAL.into_iter().enumerate() {
        let (a0, job) = (if k < 4 { G5 } else { P5 }, jobs[k % 4]);
        let mut a = a0;
        let r = gebal(&mut a, 5, job, &never).unwrap();
        assert_eq!((r.ilo, r.ihi, &r.scale[..], &a[..]), (ilo, ihi, &scale[..], &b[..]), "case {k}, {job:?}");
        let mut z = cx(&a0);
        let r = zgebal(&mut z, 5, job, &never).unwrap();
        assert_eq!((r.ilo, r.ihi, &r.scale[..], &z[..]), (ilo, ihi, &scale[..], &cx(&b)[..]), "case {k}, complex {job:?}");
        if job != BalanceJob::Both {
            continue;
        }
        // [T, B] = balance(A): T = P D, column j of T is d_j times the unit vector of the row that moved to j
        let mut row: Vec<usize> = (0..5).collect();
        for j in (ihi..5).rev().chain(0..ilo) {
            row.swap(j, scale[j] as usize);
        }
        let mut t = vec![0.0; 25];
        for j in 0..5 {
            t[row[j] + 5 * j] = if (ilo..ihi).contains(&j) { scale[j] } else { 1.0 };
        }
        assert_eq!(balance_matlab(&a0, 5, &never).unwrap(), (t.clone(), b.to_vec()));
        assert_eq!(zbalance_matlab(&cx(&a0), 5, &never).unwrap(), (t, cx(&b)));
    }
}

#[test]
fn front_end_orders_and_layout() {
    // moduli 5, 13, 13, 0, 6; the pair keeps its order
    assert_eq!(order_decreasing_modulus(&[3.0, 5.0, 5.0, 0.0, -6.0], &[4.0, 12.0, -12.0, 0.0, 0.0]), [1, 2, 4, 0, 3]);
    assert_eq!(permute_columns(&[1, 2, 3, 4, 5, 6], 2, &[2, 0]), [5, 6, 1, 2]);
    assert_eq!(permute_columns(&[1, 2, 3, 4], 2, &[7, 1]), [3, 4], "an index out of range is skipped");
    assert_eq!(descending(&[1.0, 2.0], Some(&[1, 2, 3, 4][..]), 2), (vec![2.0, 1.0], Some(vec![3, 4, 1, 2])));
    assert_eq!(descending::<f64>(&[1.0, 2.0], None, 2), (vec![2.0, 1.0], None));
    let got = pack_complex(3, &[2.0, -2.0, 0.0], &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0]).unwrap();
    assert_eq!(got, c(&[(1.0, 4.0), (2.0, 5.0), (3.0, 6.0), (1.0, -4.0), (2.0, -5.0), (3.0, -6.0), (7.0, 0.0), (8.0, 0.0), (9.0, 0.0)]));
    assert_eq!(pack_complex(2, &[0.0], &[0.0; 4]), Err(EigError::BadLength));
}

#[test]
fn complex_scalar() {
    let (z, w) = (C64::new(3.0, -4.0), C64::new(1.0, 2.0));
    assert_eq!((C64::ZERO, C64::ONE), (C64::new(0.0, 0.0), C64::new(1.0, 0.0)));
    assert_eq!((z.conj(), z.abs1(), z.abs(), z.norm_sqr()), (C64::new(3.0, 4.0), 7.0, 5.0, 25.0));
    assert_eq!((z.scale(2.0), z.unscale(2.0)), (C64::new(6.0, -8.0), C64::new(1.5, -2.0)));
    near("unit", &[z.unit()], &[C64::new(0.6, -0.8)], 1e-16);
    assert_eq!((z + w, z - w, z * w, -z), (C64::new(4.0, -2.0), C64::new(2.0, -6.0), C64::new(11.0, 2.0), C64::new(-3.0, 4.0)));
    // (3 - 4i)/(1 + 2i) = (3 - 4i)(1 - 2i)/5 = -1 - 2i, and the other branch: (3 - 4i)/(2 + i) = (2 - 11i)/5
    assert_eq!(z.div(w), C64::new(-1.0, -2.0));
    near("div", &[z.div(C64::new(2.0, 1.0))], &[C64::new(0.4, -2.2)], 5e-16);
    // (2 - i)^2 = 3 - 4i, (1 - 2i)^2 = -3 - 4i, (1 + 2i)^2 = -3 + 4i; principal values
    assert_eq!(z.sqrt(), C64::new(2.0, -1.0));
    assert_eq!(C64::new(-3.0, -4.0).sqrt(), C64::new(1.0, -2.0));
    assert_eq!(C64::new(-3.0, 4.0).sqrt(), C64::new(1.0, 2.0));
    let mut s = z;
    s += w;
    assert_eq!(s, C64::new(4.0, -2.0));
    s -= z;
    assert_eq!(s, w);
    assert!(z.is_finite() && !C64::new(0.0, f64::NAN).is_finite() && !C64::new(f64::INFINITY, 0.0).is_finite());
}

#[test]
fn small_helpers_and_errors() {
    assert!(!never() && !cancelled(&never) && cancelled(&|| true));
    // the true bound of the arithmetic, and no smaller one
    let bytes = |n: usize| n.checked_mul(n).and_then(|x| x.checked_mul(16));
    assert!(bytes(MAX_N).is_some_and(|b| b <= isize::MAX as usize) && bytes(MAX_N + 1).is_none_or(|b| b > isize::MAX as usize));
    assert_eq!(check_square(3, 9), Ok(9));
    assert_eq!(check_square(3, 8), Err(EigError::BadLength));
    assert_eq!(check_square(MAX_N, MAX_N * MAX_N), Ok(MAX_N * MAX_N));
    assert_eq!(check_square(MAX_N + 1, usize::MAX), Err(EigError::TooLarge));
    for (e, text) in [
        (EigError::TooLarge, "matrix order exceeds MAX_N"),
        (EigError::BadLength, "buffer shorter than the matrix order requires"),
        (EigError::NonFinite, "array must not contain infs or NaNs"),
        (EigError::NoConvergence { index: 3 }, "eigenvalues did not converge (info 3)"),
        (EigError::Cancelled, "cancelled"),
        (EigError::BadArgument, "bad argument"),
        (EigError::Overflow, "a result overflows the floating-point range"),
    ] {
        assert_eq!(e.to_string(), text);
    }
    // every routine refuses a larger order before it looks at the buffer
    let n = MAX_N + 1;
    let o = EigOpts::default();
    let big = Err::<(), _>(EigError::TooLarge);
    assert_eq!(eig(&[], n, o, &never).map(|_| ()), big);
    assert_eq!(eigvals(&[], n, &never).map(|_| ()), big);
    assert_eq!(condeig(&[], n, &never).map(|_| ()), big);
    assert_eq!(schur(&[], n, true, &never).map(|_| ()), big);
    assert_eq!(hessenberg(&[], n, true, &never).map(|_| ()), big);
    assert_eq!(gebal(&mut [], n, BalanceJob::Both, &never).map(|_| ()), big);
    assert_eq!(balance_matlab(&[], n, &never).map(|_| ()), big);
    assert_eq!(rsf2csf(&[], &[], n).map(|_| ()), big);
    assert_eq!(pack_complex(n, &[], &[]).map(|_| ()), big);
    assert_eq!(eigh(&[], n, Uplo::Lower, true, &never).map(|_| ()), big);
    assert_eq!(zeig(&[], n, o, &never).map(|_| ()), big);
    assert_eq!(zeigvals(&[], n, &never).map(|_| ()), big);
    assert_eq!(zcondeig(&[], n, &never).map(|_| ()), big);
    assert_eq!(zschur(&[], n, true, &never).map(|_| ()), big);
    assert_eq!(zhessenberg(&[], n, true, &never).map(|_| ()), big);
    assert_eq!(zgebal(&mut [], n, BalanceJob::Both, &never).map(|_| ()), big);
    assert_eq!(zbalance_matlab(&[], n, &never).map(|_| ()), big);
    assert_eq!(zeigh(&[], n, Uplo::Lower, true, &never).map(|_| ()), big);
}

/// Closed form at sizes that run the blocked code: a circulant matrix with first column c has the eigenvalues
/// sum_k c_k exp(-2 pi i j k / n); c_k = 1/(1 + k)^2 (dense, normal, condition numbers 1).
#[test]
fn circulant_eigenvalues() {
    let n = 170;
    let first = |k: usize| 1.0 / ((1 + k) * (1 + k)) as f64;
    let lam = |f: &dyn Fn(usize) -> f64, j: usize| {
        (0..n).fold(C64::ZERO, |s, k| {
            let t = -2.0 * std::f64::consts::PI * ((j * k) % n) as f64 / n as f64;
            s + C64::new(t.cos(), t.sin()).scale(f(k))
        })
    };
    let matches = |what: &str, got: &[C64], want: &[C64]| {
        let mut left = want.to_vec();
        for g in got {
            let k = (0..left.len()).min_by(|&a, &b| (left[a] - *g).abs().total_cmp(&(left[b] - *g).abs())).unwrap();
            assert!((left[k] - *g).abs() <= 1e-13, "{what}: {g:?} is off by {:e}", (left[k] - *g).abs());
            left.swap_remove(k);
        }
    };
    let a: Vec<f64> = (0..n * n).map(|p| first((p % n + n - p / n) % n)).collect();
    let want: Vec<C64> = (0..n).map(|j| lam(&first, j)).collect();
    let (wr, wi) = eigvals(&a, n, &never).unwrap();
    matches("eigvals", &pairs(&wr, &wi), &want);
    let s = schur(&a, n, true, &never).unwrap();
    matches("schur", &pairs(&s.wr, &s.wi), &want);
    // times i for the complex path
    let ia: Vec<C64> = a.iter().map(|&x| C64::new(0.0, x)).collect();
    let iwant: Vec<C64> = want.iter().map(|z| C64::new(-z.im, z.re)).collect();
    matches("zeigvals", &zeigvals(&ia, n, &never).unwrap(), &iwant);
    matches("zschur", &zschur(&ia, n, true, &never).unwrap().w, &iwant);
    // symmetric: c_k = c_{n-k}; Hermitian: the same shifted by the phases of a diagonal unitary similarity
    let sfirst = |k: usize| first(k.min(n - k));
    let a: Vec<f64> = (0..n * n).map(|p| sfirst((p % n + n - p / n) % n)).collect();
    let mut want: Vec<f64> = (0..n).map(|j| lam(&sfirst, j).re).collect();
    want.sort_by(f64::total_cmp);
    let h: Vec<C64> = (0..n * n)
        .map(|p| {
            let t = 0.3 * ((p % n) as f64 - (p / n) as f64);
            C64::new(t.cos(), t.sin()).scale(a[p])
        })
        .collect();
    for v in [false, true] {
        near_r("eigh", &eigh(&a, n, Uplo::Lower, v, &never).unwrap().w, &want, 1e-13);
        near_r("zeigh", &zeigh(&h, n, Uplo::Upper, v, &never).unwrap().w, &want, 1e-13);
    }
}

/// The blocked Hessenberg reduction asks `cancel` before every column of a panel, not once per panel of 32: at n = 4000 a
/// panel can take many seconds.
#[test]
fn hessenberg_polls_every_column() {
    let n = 300;
    let mut s = 1u64;
    let a: Vec<f64> = (0..n * n)
        .map(|_| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 53) as f64
        })
        .collect();
    let z = cx(&a);
    let polls = std::cell::Cell::new(0usize);
    let count = || {
        polls.set(polls.get() + 1);
        false
    };
    hessenberg(&a, n, false, &count).unwrap();
    // the columns before the last 128 are reduced in panels
    assert!(polls.get() >= n - 128, "real: {} polls", polls.get());
    polls.set(0);
    zhessenberg(&z, n, false, &count).unwrap();
    assert!(polls.get() >= n - 160, "complex: {} polls", polls.get());
    // and stops at whichever poll says so
    for stop in [1, 2, 20, 33, 34, 35, 36, 100] {
        polls.set(0);
        let at = || {
            polls.set(polls.get() + 1);
            polls.get() == stop
        };
        assert_eq!(hessenberg(&a, n, true, &at).map(|_| ()), Err(EigError::Cancelled), "poll {stop}");
        assert_eq!(polls.get(), stop);
    }
}
