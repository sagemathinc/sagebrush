//! Cross-check small integer matrices against FLINT, including the
//! transitions to the general algorithms. FLINT can return different
//! common factors, so compare rational entries by cross multiplication.
use sagebrush_arith::zmat::{self, ZMat};
use sagebrush_bigint::BigInt;
use sagebrush_flint::FMat;

fn flint(a: &ZMat) -> FMat {
    FMat::new(a.rows, a.cols, &a.d)
}

fn check_rref(a: &ZMat) {
    let (x, d, piv) = zmat::rref(a);
    let (y, e, rank) = flint(a).rref();
    assert_eq!(piv.len(), rank);
    assert_eq!((x.rows, x.cols), (rank, a.cols));
    assert!(d > BigInt::from(0));
    for (u, v) in x.d.iter().zip(y.entries()) {
        assert_eq!(u * &e, v * &d);
    }
}

fn check_system(a: &ZMat, b: &ZMat) {
    let f = flint(a);
    assert_eq!(zmat::det(a), f.det());
    match (zmat::solve(a, b), f.solve(&flint(b))) {
        (Some((x, d)), Some((y, e))) => {
            assert_eq!(x.scale(&e).d, y.entries().iter().map(|v| v * &d).collect::<Vec<_>>());
            assert_eq!(a.mul(&x), b.scale(&d));
        }
        (None, None) => {}
        _ => panic!("solvers disagree on singularity"),
    }
}

#[test]
fn small_systems_and_forms() {
    let mut seed = 0xf381_0ba2u64;
    for n in [1, 6, 7, 9, 10, 11, 12, 13] {
        for bits in [7, 12, 13, 41, 62, 63] {
            let mut random = |rows, cols| {
                let d = (0..rows * cols)
                    .map(|_| {
                        seed ^= seed << 13;
                        seed ^= seed >> 7;
                        seed ^= seed << 17;
                        let x = (seed >> (64 - bits)) as i64;
                        BigInt::from(if seed & 1 == 0 { x } else { -x })
                    })
                    .collect();
                ZMat { rows, cols, d }
            };
            let mut a = random(n, n);
            let b = random(n, 1);
            check_system(&a, &b);
            a.d[..n].fill(BigInt::from(0));
            check_system(&a, &b);
            check_rref(&a);
            let r = (n / 2).max(1);
            let wide = random(n, r).mul(&random(r, n + 5));
            check_rref(&wide);
        }
    }
}

#[test]
fn flint_boundary_rows() {
    let a = ZMat::identity(1);
    let b = ZMat { rows: 1, cols: 1, d: vec![BigInt::from((1i64 << 61) - 1)] };
    let (x, den) = flint(&a).solve(&flint(&b)).unwrap();
    assert_eq!(x.entries(), b.scale(&den).d);
    check_system(&a, &b);

    let mut swap = ZMat::identity(7);
    swap.d.swap(0, 7);
    swap.d.swap(1, 8);
    assert_eq!(flint(&swap).det(), BigInt::from(-1));
    check_system(&swap, &zmat::det_rhs(7));
    // Also pin the signed determinant behind the modular batch test.
    let mut border = ZMat::identity(6);
    for i in 0..5 {
        border.d[i * 6 + 5] = BigInt::from(-1);
        border.d[30 + i] = BigInt::from(-1);
    }
    border.d[35] = BigInt::from(0);
    assert_eq!(flint(&border).det(), BigInt::from(-5));
    check_system(&border, &zmat::det_rhs(6));

    let large = ZMat::identity(12).scale(&BigInt::from(4095));
    check_system(&large, &zmat::det_rhs(12));

    let a = ZMat {
        rows: 4,
        cols: 5,
        d: [0, 0, 0, 0, 0, 0, 0, 0, -6, 3, 0, 4, 2, 0, 1, 0, 4, 2, -6, 4].map(BigInt::from).to_vec(),
    };
    let (r, d, rank) = flint(&a).rref();
    assert_eq!(rank, 2);
    for (x, y) in r.entries().iter().zip([0, 4, 2, 0, 1, 0, 0, 0, 4, -2]) {
        assert_eq!(x * &BigInt::from(4), BigInt::from(y) * &d);
    }
    check_rref(&a);
}
