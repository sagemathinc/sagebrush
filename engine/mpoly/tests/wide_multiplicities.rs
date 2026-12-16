//! A separate binary for the process-wide ledger fixture. These sparse
//! powers need only a few terms after monomial or Frobenius extraction,
//! but admission accounts for a potential dense image.
use sagebrush_bigint::BigInt;
use sagebrush_mpoly::{factor::factor_z, factor_p::factor_p, ZPoly};

fn poly(terms: &[(u64, i64)]) -> ZPoly {
    ZPoly::from_terms(1, terms.iter().map(|&(e, c)| (vec![e], BigInt::from(c))).collect()).unwrap()
}

// ZPoly::pow checks monomial powers against u32. Multiply with the full
// returned exponent, reducing after each step in characteristic two.
fn product(unit: BigInt, fs: &[(ZPoly, u64)], p: u64) -> ZPoly {
    let mul = |a: &ZPoly, b: &ZPoly| {
        let c = a.mul(b).unwrap();
        if p == 0 { c } else { c.reduce_mod(p) }
    };
    let mut prod = ZPoly::from_terms(1, vec![(vec![0], unit)]).unwrap();
    for (h, e) in fs {
        let (mut b, mut k) = (h.clone(), *e);
        while k > 0 {
            if k & 1 != 0 {
                prod = mul(&prod, &b);
            }
            k >>= 1;
            if k > 0 {
                b = mul(&b, &b);
            }
        }
    }
    prod
}

#[test]
fn wide_multiplicities_z() {
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1 << 50, 0, None)]));
    let x = poly(&[(1, 1)]);
    let linear = poly(&[(1, 1), (0, 1)]);
    // Sage 10.10 sparse products: x^e, 3 x^e and x^e (x + 1).
    for e in [(1u64 << 32) - 1, 1 << 32, (1 << 32) + 1, (1 << 40) + 3] {
        for (f, unit, count) in [(poly(&[(e, 1)]), 1, 1), (poly(&[(e, 3)]), 3, 1), (poly(&[(e + 1, 1), (e, 1)]), 1, 2)] {
            let (c, fs) = factor_z(&f).unwrap();
            assert_eq!(c, BigInt::from(unit));
            assert_eq!(fs.len(), count);
            assert!(fs.iter().any(|(h, m)| h.equals(&x) && *m == e), "expected x^{e} in {fs:?}");
            if count == 2 {
                assert!(fs.iter().any(|(h, m)| h.equals(&linear) && *m == 1), "{fs:?}");
            }
            assert!(product(c, &fs, 0).equals(&f), "{f:?}");
        }
    }
}

#[test]
fn wide_multiplicities_p() {
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1 << 50, 0, None)]));
    for e in [(1u64 << 32) - 1, 1 << 32, (1 << 32) + 1] {
        assert!(factor_p(&poly(&[(e + 1, 1), (e, 1)]), 7).is_err());
    }
    // Sage 10.10 over GF(2): x^e + 1 = (x + 1)^e.
    for e in [1 << 16, 1 << 29] {
        let f = poly(&[(e, 1), (0, 1)]);
        let (u, fs) = factor_p(&f, 2).unwrap();
        assert_eq!((u, fs.len()), (1, 1));
        assert_eq!(fs[0].1, e);
        assert!(fs[0].0.equals(&poly(&[(1, 1), (0, 1)])));
        assert!(product(BigInt::from(u), &fs, 2).equals(&f));
    }
}
