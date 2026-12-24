//! Stop during a division of huge integers: it ends the division, wherever
//! it lands, and a /= d and a %= d leave a as it was.  Its own test binary:
//! Stop is process-wide, and no other test runs beside it.
#![cfg(not(feature = "num-backend"))]
use num_traits::One;
use sagebrush_bigint::newton::{newton_route, NEWTON_DIV_BITS};
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_interrupt::{catch, clear, hooks, request};

macro_rules! stops {
    ($t:ty, $la:expr, $ld:expr) => {{
        let ones = |bits: usize| (<$t>::one() << bits) - <$t>::one();
        let (a, d) = (ones($la), ones($ld));
        // (a Stop already asked for when the division starts)
        for quotient in [true, false] {
            let mut x = a.clone();
            hooks::reset();
            request();
            let r = catch(|| if quotient { x /= &d } else { x %= &d });
            clear();
            assert!(r.is_err(), "{} over {} bits: Stop was not seen", $la, $ld);
            assert!(x == a, "{} over {} bits: a changed", $la, $ld);
        }
        // (at the k-th check, until a division runs to its end)
        let (q, r) = (&a / &d, &a % &d);
        let mut seen = 0;
        for k in 1.. {
            let mut x = a.clone();
            hooks::reset();
            hooks::arm_after(k);
            let e = catch(|| x /= &d);
            clear();
            hooks::reset();
            if e.is_ok() {
                assert!(x == q);
                break;
            }
            assert!(x == a, "{} over {} bits, check {k}: a changed", $la, $ld);
            seen += 1;
        }
        // (and the next division is exact)
        assert!(&a / &d == q && &a % &d == r && &q * &d + &r == a);
        seen
    }};
}

#[test]
fn a_stop_ends_a_huge_division_and_keeps_its_operand() {
    const B: usize = NEWTON_DIV_BITS;
    // (three blocks and more, one a bit past two; and one by dashu's
    // division, which is checked before it starts)
    assert!(newton_route(5 * B, B) && newton_route(4 * B + 1, 2 * B) && !newton_route(3 * B, B));
    for (la, ld, least) in [(5 * B, B, 5), (4 * B + 1, 2 * B, 3), (3 * B, B, 1)] {
        assert!(stops!(BigInt, la, ld) >= least, "{la} over {ld} bits");
        assert!(stops!(BigUint, la, ld) >= least, "{la} over {ld} bits");
    }
}
