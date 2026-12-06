//! small_primes at n = 65535^2, a bound below 2^32 (Codex audit EN09-p2 F1): on wasm32 the outer
//! square test wrapped at 65537^2 and the sieve cleared primes such as 262147.  n and n - 1 differ
//! by the composite 65535^2, so both have the same 203,274,368 primes (PARI 2.17.1 and Sage 10.10),
//! the last 4294836197.  It runs by default on 32-bit targets (wasm32-wasip1), where the wrap lived;
//! natively it is opt-in (`--ignored`): about 1 GB, the bit set and the list of primes.

use sagebrush_primes::sieve::small_primes;

#[test]
#[cfg_attr(target_pointer_width = "64", ignore = "about 1 GB; the wrap was 32-bit: run under wasm32-wasip1 or with --ignored")]
fn small_primes_at_65535_squared() {
    for n in [65_535u64 * 65_535 - 1, 65_535 * 65_535] {
        let ps = small_primes(n);
        assert_eq!(ps.len(), 203_274_368, "n = {}", n);
        assert!(ps.binary_search(&262_147).is_ok(), "n = {}: 262147 is prime", n);
        assert_eq!(ps.last(), Some(&4_294_836_197), "n = {}", n);
    }
}
