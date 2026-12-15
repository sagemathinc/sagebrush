//! Stop during dims (#3784): the dimension formulas walk the residues and
//! divisors of N (Character::trivial, conductor, restrict, from_exponents'
//! multiplicativity check, one row per residue, level_data, the character
//! sums, the newspace's divisor loop) and each checks for Stop, so a Stop
//! armed partway through a dims call stops it there, and the next call
//! works.  One test: the hooks and the request flag are process-wide.

use sagebrush_interrupt::hooks;

/// (the reply, the checks the call made) with no Stop armed
fn whole(req: &str) -> (String, u64) {
    sagebrush_interrupt::clear();
    hooks::reset();
    let r = sagebrush_interrupt::catch(|| sagebrush_web::call(req));
    let made = hooks::total();
    hooks::reset();
    (r.expect("no Stop armed"), made)
}

/// (whether a Stop armed at check `at` stopped the call, the checks made)
fn stopped_at(req: &str, at: u64) -> (bool, u64) {
    sagebrush_interrupt::clear();
    hooks::reset();
    hooks::arm_at(at);
    let r = sagebrush_interrupt::catch(|| sagebrush_web::call(req));
    let made = hooks::total();
    hooks::reset();
    sagebrush_interrupt::clear();
    (r.is_err(), made)
}

#[test]
fn dims_checks_for_stop() {
    // N = 4096: from_exponents checks once a row for every divisor M of N
    // (restrict(M)), sum of the divisors 8191 rows; a nontrivial character
    // (mod 4096, order 2, conductor 4: zeta_2^1 at -1, trivial at 5)
    let reqs = [
        r#"{"fn":"dims","n":4096,"k":2}"#,
        r#"{"fn":"dims","n":4096,"k":3,"chi":[2,[4095,5],[1,0]]}"#,
    ];
    for req in reqs {
        let (reply, checks) = whole(req);
        assert!(reply.contains("\"ok\""), "{}: {}", req, reply);
        assert!(checks >= 8191, "{}: {} checks", req, checks);
        // a Stop at the middle check, and at the last, ends the call there
        for at in [checks / 2, checks] {
            assert_eq!(stopped_at(req, at), (true, at), "{}", req);
        }
        // then the call works, and gives the same dimensions
        assert_eq!(whole(req).0, reply, "{}", req);
    }
    // a large prime level, whose sign-0 restriction to N itself takes N^2
    // steps (10^12 here): a Stop armed at the 1000th check stops it
    let big = r#"{"fn":"dims","n":1000003,"k":2}"#;
    assert_eq!(stopped_at(big, 1000), (true, 1000));
    // and a small call afterwards works: S_2(Gamma0(11)) is one-dimensional
    let (small, _) = whole(r#"{"fn":"dims","n":11,"k":2}"#);
    assert!(small.contains("\"cusp\":1"), "{}", small);
}
