//! Every long loop polls `cancel`, at least every 4096 points, and stops the call where it says so.
use quad_sphere_lebedev::*;

/// `f` polls at least `least` times, and stops at the first, the middle and the last poll, without another.
fn polls<T>(what: &str, least: u64, f: impl Fn(Cancel) -> Result<T>) {
    let run = |stop_at: u64| {
        let mut polls = 0;
        let got = f(&mut || {
            polls += 1;
            polls == stop_at
        });
        (got.err(), polls)
    };
    let (none, all) = run(0);
    assert!(none.is_none() && all >= least, "{what}: {all} polls, not {least}");
    for k in [1, all.div_ceil(2), all] {
        assert_eq!(run(k), (Some(Error::Cancelled), k), "{what}: poll {k} of {all}");
    }
}

#[test]
fn loops_poll() {
    polls("lebedev", 100, |c| lebedev_rule(131, c));
    polls("design", 60, |c| design(40, c));
    polls("one ring", (1 << 20) / 4096 + (1 << 19) / 1024, |c| product_rule(1, 1 << 20, c));
    polls("many rings", 512 + 512 / 2, |c| product_rule(512, 2, c));
    polls("of a degree", 26 + 1 + 51, |c| product_rule_of_degree(100, c));
    polls("nodes", 500, |c| gauss_legendre(1000, c));
}
