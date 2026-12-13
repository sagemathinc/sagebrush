//! Work between polls in a product of 2^19 points (poly_mul's largest).
//! Its own test binary: the interrupt hooks are global.

use sagebrush_bigint::ntt::{mul_words_local, units};
use sagebrush_interrupt::hooks;

#[test]
fn layer_poll_gap_at_two_to_the_19() {
    let half = 1usize << 18;
    let mut s = 7u64;
    let mut rng = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    let a: Vec<u64> = (0..half).map(|_| rng()).collect();
    let b: Vec<u64> = (0..half).map(|_| rng()).collect();
    hooks::reset();
    hooks::trace();
    hooks::set_probe(|| units()[0]);
    let z = mul_words_local(&a, &b);
    let polls = hooks::total();
    let coarse = hooks::coarse();
    let gaps = hooks::probe_gaps();
    let ntt = hooks::traced("ntt");
    hooks::reset();
    assert_eq!(z.len(), 2 * half);
    // every check in the product is a host poll: a fine check in its place
    // would let a Stop wait out the gap after it
    assert_eq!(coarse, polls, "{} of {} checks are not polls", polls - coarse, polls);
    // per prime and transform, every layer above BLOCK polls once per 2^12
    // butterflies: at least 3 x 3 x (2^18 / 2^12) polls in the top layers
    assert!(polls >= 9 * 64, "{} polls in a product of 2^19 points", polls);
    // Each outer chunk polls before at most BLOCK butterflies. At the
    // recursion boundary two BLOCK-point leaves run together without
    // polling, each doing LEAF = (BLOCK/2) log2(BLOCK) butterflies. The
    // second forward transform ends with a chunk, a pair and the pointwise
    // products before the next poll.
    const BLOCK: u64 = 4096;
    const LEAF: u64 = BLOCK / 2 * BLOCK.ilog2() as u64;
    const PAIR: u64 = 2 * LEAF;
    // Native: 64-bit words, 2^19 points truncated to the product's
    // len = 2^19 - 1 coefficients. A truncated inverse level visits its
    // one-sided column alone, then a leaf (LEAF + 1) or a leaf pair
    // (PAIR + 1) before its next poll; a row one column short ends with a
    // BLOCK - 1 chunk; a truncated BLOCK-point leaf costs a whole one.
    #[cfg(not(target_arch = "wasm32"))]
    let (pointwise, truncated) = (2 * half as u64 - 1, [LEAF + 1, PAIR + 1]);
    // wasm32: 32-bit digits, a whole cyclic transform of 2^20 points.
    #[cfg(target_arch = "wasm32")]
    let (pointwise, truncated) = (4 * half as u64, [PAIR; 2]);
    assert_eq!(gaps.len() as u64 + 1, polls);
    let longest = gaps.iter().copied().max().unwrap();
    eprintln!("product of 2^19 points: {polls} polls, longest gap {longest} work units");
    assert_eq!(longest, BLOCK + PAIR + pointwise);
    // A single global bound would hide a missed poll inside a layer.
    for gap in gaps {
        assert!(
            gap <= BLOCK || [PAIR, BLOCK + PAIR, BLOCK + PAIR + pointwise].contains(&gap) || truncated.contains(&gap),
            "{gap} work units between polls"
        );
    }

    // a Stop at the transforms' first, a middle and their last poll stops the
    // product (an unwind; the op-local tables simply drop), and the next
    // product is the same (where a panic unwinds: in WebAssembly a Stop traps
    // and the host discards the instance)
    assert!(ntt.len() >= 3, "{} polls in the transforms", ntt.len());
    #[cfg(panic = "unwind")]
    for at in [ntt[0], ntt[ntt.len() / 2], ntt[ntt.len() - 1]] {
        hooks::reset();
        hooks::arm_at(at);
        let r = sagebrush_interrupt::catch(|| mul_words_local(&a, &b));
        let phase = hooks::stopped_in();
        hooks::reset();
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "no Stop at poll {}", at);
        assert_eq!(phase, "ntt", "stopped at poll {} in {:?}", at, phase);
    }
    #[cfg(panic = "unwind")]
    assert_eq!(mul_words_local(&a, &b), z, "the product after the Stops");

    // One prime, warm table, 8193 of 16384 frequencies. In the two
    // layers above a block the forward polls 2 + (2 + 1) times. The
    // inverse polls 1 for the full row, 2 for the mixed columns, 2
    // inside the partial row and 1 for the last column. Four checks
    // surround the square's load, pointwise pass and inverse.
    use sagebrush_bigint::ntt::conv_prime;
    let x = &a[..4097];
    drop(conv_prime(x, x, 0));
    hooks::reset();
    hooks::trace();
    drop(conv_prime(x, x, 0));
    let polls = hooks::total();
    hooks::reset();
    assert!(polls >= 5 + 6 + 4, "{polls} polls for the truncated square");

    // Stop throughout a warm four-term word square, including its CRT.
    #[cfg(panic = "unwind")]
    {
        use sagebrush_bigint::ntt::mul_words;
        let want = mul_words(x, x);
        hooks::reset();
        assert_eq!(mul_words(x, x), want);
        let polls = hooks::coarse();
        hooks::reset();
        // Each prime has two load chunks, at least eleven layer polls
        // and three square chunks, plus four stage checks. CRT adds three.
        assert!(polls >= 3 * (2 + 11 + 3 + 4) + 3);
        for at in 1..=polls {
            hooks::arm_at(at);
            let r = sagebrush_interrupt::catch(|| mul_words(x, x));
            hooks::reset();
            sagebrush_interrupt::clear();
            assert!(r.is_err(), "no Stop at square poll {at}");
        }
        assert_eq!(mul_words(x, x), want);
    }
}
