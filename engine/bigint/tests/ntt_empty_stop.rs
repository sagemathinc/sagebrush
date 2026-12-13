//! A product with an empty operand is all zeros without a transform, but a
//! pending Stop is still seen before the zeros are allocated and charged, on
//! a warm cache too.  Its own test binary: Stop is process-wide.

use sagebrush_bigint::ntt::{conv_ntt_prime, conv_prime, PRIMES};
use sagebrush_interrupt::{catch, clear, request};

#[test]
fn an_empty_operand_sees_a_pending_stop() {
    let b = vec![1u64; 65537];
    // (warm the shared cache at this length, so no table build polls first)
    assert_eq!(conv_prime(&[1], &b, 0), b);
    for empty_left in [true, false] {
        request();
        let r = catch(|| if empty_left { conv_prime(&[], &b, 0) } else { conv_prime(&b, &[], 0) });
        clear();
        assert!(r.is_err(), "conv_prime with an empty operand (left: {empty_left}) ignored a pending Stop");
    }
    request();
    let r = catch(|| conv_ntt_prime(&[], &b, PRIMES[0].0));
    clear();
    assert!(r.is_err(), "conv_ntt_prime with an empty operand ignored a pending Stop");
    // without a Stop: the zeros, of the product's length
    assert_eq!(conv_prime(&[], &b, 0), vec![0u64; 65536]);
    assert_eq!(conv_ntt_prime(&b, &[], PRIMES[0].0), vec![0u64; 65536]);
}
