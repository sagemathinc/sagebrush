//! How long a Stop can go unnoticed in a transform: a layer longer than
//! BLOCK butterflies runs in BLOCK-sized chunks with a poll between them, so
//! a product of 2^19 points (poly_mul's largest) never runs a whole top
//! layer of 2^18 butterflies between two polls.  Its own test binary: the
//! interrupt hooks are global.

use sagebrush_bigint::ntt::mul_words_local;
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
    let z = mul_words_local(&a, &b);
    let polls = hooks::total();
    let gap = hooks::max_gap_ns();
    let ntt = hooks::traced("ntt");
    hooks::reset();
    assert_eq!(z.len(), 2 * half);
    // per prime and transform, every layer above BLOCK polls once per 2^12
    // butterflies: at least 3 x 3 x (2^18 / 2^12) polls in the top layers
    assert!(polls >= 9 * 64, "{} polls in a product of 2^19 points", polls);
    eprintln!("product of 2^19 points: {} polls, longest gap {:.3} ms", polls, gap as f64 / 1e6);
    assert!(gap <= 20_000_000, "{:.2} ms between two polls in a transform", gap as f64 / 1e6);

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
