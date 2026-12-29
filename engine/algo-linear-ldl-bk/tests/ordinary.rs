//! Ordinary matrices of the kinds that have broken other codes, thousands of them, with every status looked at: low rank, nearly equal rows,
//! layers of size, element growth, small integers; n small and around the block sizes. The truth is the checker's eigenvalues.
mod common;
use common::*;
use ldl_bk::front::*;
use ldl_bk::*;
use Symmetry::*;

fn matrix<T: Scalar>(r: &mut Rng, n: usize, kind: usize) -> Mat<T> {
    let z = |r: &mut Rng| T::from_parts(r.unit(), r.unit());
    match kind {
        // rank n/2 or so, alone or with a perturbation
        0 | 1 => {
            let k = 1 + n / 2;
            let x: Vec<T> = (0..n * k).map(|_| z(r)).collect();
            let e = if kind == 0 { 0.0 } else { [1e-3, 1e-6, 1e-9][r.below(3)] };
            build(n, Hermitian, |i, j| (0..k).fold(z(r).scale(e), |t, l| t + (x[i + l * n] * x[j + l * n].conj()).scale(if l % 2 == 0 { 1.0 } else { -1.0 })))
        }
        // rows and columns 0 and n - 1 nearly equal
        2 => {
            let a = random::<T>(r, n, Hermitian);
            let e = [1e-2, 1e-5, 1e-8][r.below(3)];
            let q = |i: usize| if i == n - 1 { 0 } else { i };
            build(n, Hermitian, |i, j| a.get(q(i), q(j)).unwrap() + if i == n - 1 { z(r).scale(e) } else { T::default() })
        }
        3 => {
            let d: Vec<f64> = (0..n).map(|_| [1.0, 1e-3, 1e-6][r.below(3)]).collect();
            build(n, Hermitian, |i, j| z(r).scale(d[i] * d[j]))
        }
        // each step adds nearly 1/alpha times the largest entry to the rest
        4 => build(n, Hermitian, |i, j| if i == j { T::from_re(if i == n - 1 { 1.0 } else { 0.6404 }) } else if i == n - 1 || i == j + 1 { T::ONE } else { z(r).scale(0.01) }),
        5 => build(n, Hermitian, |_, _| T::from_parts(r.below(3) as f64 - 1.0, r.below(3) as f64 - 1.0)),
        _ => random(r, n, Hermitian),
    }
}
fn run<T: Scalar>(seed: u64) {
    let mut r = Rng(seed);
    let (mut sure, mut certified, mut singular) = (0, 0, 0);
    let cases = some(2100, 210);
    for t in 0..cases {
        let n = if t % 30 == 0 { [47, 48, 49, 63, 64, 65, 66, 111, 112, 113, 114, 129][(t / 30) % 12] } else { 1 + r.below(16) };
        if T::COMPLEX && n > 66 {
            continue;
        }
        let kind = (t + t / 30) % 7;
        let a = matrix::<T>(&mut r, n, kind);
        let w = ldl_check::eigenvalues(n, &pairs(&a));
        let (small, large) = w.iter().fold((f64::INFINITY, 0.0f64), |m, x| (m.0.min(x.abs()), m.1.max(x.abs())));
        let ratio = if large > 0.0 { small / large } else { 0.0 };
        let i = Inertia { positive: w.iter().filter(|x| **x > 0.0).count(), negative: w.iter().filter(|x| **x < 0.0).count(), zero: 0 };
        let b = Mat::new(n, 2, (0..2 * n).map(|_| T::from_parts(r.unit(), r.unit())).collect()).unwrap();
        for o in every(Hermitian).into_iter().skip(t % 4).step_by(4) {
            let what = format!("kind {kind} n {n} {o:?} ratio {ratio:e}");
            let f = ldl(&a, &o, &go).unwrap();
            let c = claim(&a, &f);
            if o.pivoting == Pivoting::Rook { c.verify(tol(n)) } else { c.verify_growth(tol(n)) }.unwrap_or_else(|e| panic!("{what} {e:?}"));
            assert!(o.pivoting == Pivoting::BunchKaufman || f.factor_max() < 2.79);
            assert!(f.loaded_exactly() && f.d_is_exact());
            let cert = certify_inertia(&a, &f, &go).unwrap();
            let q = f.rcond(&go).unwrap();
            // 1-norm and 2-norm condition numbers differ by at most n
            assert!(q <= 10.0 * n as f64 * (ratio + 1e-15) && q * n as f64 >= 0.99 * ratio - 1e-14, "{what} {q}");
            if ratio > 1e-11 {
                sure += 1;
                assert!(f.zero_pivot().is_none(), "{what}");
                assert_eq!(f.inertia().unwrap(), i, "{what}");
                f.solve(&b, &go).unwrap();
            }
            if ratio > 1e-9 {
                assert!(cert.certified, "{what}");
            }
            if cert.certified {
                certified += 1;
                assert_eq!(cert.inertia, i);
                assert!(cert.smallest_eigenvalue_bound <= small * (1.0 + 1e-9) + 1e-14 * large, "{what}");
            }
        }
        match scipy_solve(&a, &b, t % 2 == 0, true, &go) {
            Ok(x) => {
                assert!(x.backward_error <= 20.0 * tol(n), "kind {kind} n {n} {}", x.backward_error);
                assert!(ratio < 1e-14 || !x.ill_conditioned);
                assert!(ratio > 1e-14 || x.rcond < 1e-12);
            }
            Err(e) => {
                singular += 1;
                assert!(matches!(e, LdlError::Singular { .. }) && ratio < 1e-14, "kind {kind} n {n} {e} {ratio:e}");
            }
        }
    }
    println!("{sure} with a sure inertia, {certified} certified, {singular} singular");
    assert!(sure > 4 * cases && certified > 4 * cases && singular > if wide() { 20 } else { 0 });
}
#[test]
fn ordinary_real() {
    run::<f64>(121);
}
#[test]
fn ordinary_hermitian() {
    run::<C64>(122);
}
