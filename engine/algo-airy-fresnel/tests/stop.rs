//! Stop is asked for in every loop. (Alone in this file: the counter belongs to the whole process.)
use sagebrush_interrupt::hooks;
use spf_fresnel::*;

fn questions(x: f64, y: f64) -> u64 {
    hooks::reset();
    fresnel(C64::new(x, y));
    hooks::total()
}

#[test]
fn every_loop_asks() {
    fresnel(C64::new(5.0, 0.1)); // (pi is kept from here on)
    // |theta| = 45.96: the asymptotic series is tried until its terms grow, 46 steps, and in vain. The power series needs its terms
    // up to |theta|^(2n)/(2n)! < 2^-104, that is n = 79 or more.
    let (x, y) = (5.4f64, 0.3f64);
    let theta = std::f64::consts::FRAC_PI_2 * (x * x + y * y);
    let (mut t, mut n) = (1.0f64, 0);
    while t > 2f64.powi(-104) {
        n += 1;
        t *= theta * theta / (2 * n * (2 * n - 1)) as f64;
    }
    let k = theta.floor() as u64;
    let q = questions(x, y);
    assert!(q >= n + k, "{q} questions, {n} terms and {k} steps");
    // (nothing else asks more than a few times: a loop that is silent would be seen)
    assert!(q < n + k + 20, "{q} questions, {n} terms and {k} steps");

    // f(8): x^2 = 0 mod 4, so no sine is computed. theta = 100.5: N steps for 80 bits, where at least (1/2)_N/theta^N is below
    // 2^-84/(x theta), and two sums of N/2 - 1 terms
    let theta = std::f64::consts::FRAC_PI_2 * 64.0;
    let (mut t, mut n) = (1.0f64, 0u64);
    while t > 2f64.powi(-84) / (8.0 * theta) {
        t *= (n as f64 + 0.5) / theta;
        n += 1;
    }
    hooks::reset();
    auxiliary(8.0);
    let q = hooks::total();
    assert!(q >= 2 * n - 2 && q < 2 * n + 20, "{q} questions, {n} steps");

    // `stop` is asked before a zero is computed, not after it
    hooks::reset();
    assert_eq!(zeros(Kind::C, 1, 1, &mut || true), Err(Error::Stopped));
    assert_eq!(hooks::total(), 0);

    // and Stop works: the call unwinds with the engine's own payload
    let stopped = |f: &dyn Fn()| {
        sagebrush_interrupt::request();
        let r = sagebrush_interrupt::catch(f);
        sagebrush_interrupt::clear();
        r.is_err()
    };
    assert!(stopped(&|| { fresnel(C64::new(1.0, 1.0)); }));
    assert!(stopped(&|| { auxiliary(3.0); }));
    assert!(stopped(&|| { modified_plus(30.0); }));
    assert!(stopped(&|| { let _ = zero(Kind::C, 5); }));
}
