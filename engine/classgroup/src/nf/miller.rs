#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_inclusive_endpoint() {
        // Sage 10.10, RealField(384). The last two inputs round to the
        // same binary64 value, but the floors differ.
        for (n, expected) in [
            (3_317_044_064_679_887_385_961_981u128, 6375),
            (5_735_810_255_125_460_509_068_411, 6499),
            (5_735_810_255_125_460_509_068_412, 6500),
        ] {
            let n = BigInt::from(n);
            let last = bound(&n, &allowance()).unwrap();
            assert_eq!(last, expected);
            let mut next = 2;
            assert!(bases(&n, last, |_, a| {
                assert_eq!(a.to_u64(), Some(next));
                next += 1;
                true
            }));
            assert_eq!(next, expected + 1);
        }
    }

    #[test]
    fn pseudoprimes_without_the_lucas_screen() {
        // Jaeschke-type p(2p-1). Each product passes the indicated
        // initial prime bases. Test Miller itself, independently of BPSW.
        for (p, count) in [(399165290221u64, 12), (1287836182261, 13),
                           (2000692653181, 8), (2001798717421, 8), (2002307472541, 9)] {
            let n = BigInt::from(p) * (2 * p - 1);
            for &a in &[2u32, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41][..count] {
                assert!(strong_prp(&n, &BigInt::from(a)));
            }
            assert!(!prove(&n, &allowance()).unwrap());
        }
    }

    #[test]
    fn refusal_and_release() {
        let n = (BigInt::one() << 89u64) - 1u32;
        let b = allowance();
        let before = b.work_left();
        assert!(prove(&n, &b).unwrap());
        let used = before - b.work_left();
        assert_eq!(b.live(), 0);
        with_work(used - 1, || assert!(matches!(prove(&n, &allowance()), Err(Error::Limit(_)))));
        with_work(used, || assert!(prove(&n, &allowance()).unwrap()));
        assert_eq!(allowance().work_left(), before);
        // The same admission boundary governs an exponent-one factor
        // in a maximal order. Refusal must preserve the assumption.
        let f = [-&n, BigInt::zero(), BigInt::one()];
        let assumptions = || super::super::order::maximal_order_assuming(&f).unwrap().2;
        assert_eq!(with_work(used - 1, assumptions), vec![n.clone()]);
        assert!(with_work(used, assumptions).is_empty());
        let mut policy = *b.limits();
        policy.memory = 0;
        assert!(matches!(prove(&n, &Budget::new(policy)), Err(Error::Limit(e)) if e.what == "memory"));
        assert!(work(u64::MAX, 2).is_none());
    }
}
