//! Series at negative orders. Expected texts are Sage 10.10's.
use sagebrush_sym::{parse::parse, series::taylor, to_string};

// taylor(f, x, a, n) at a negative order is 0, as Sage gives it: a composed
// series truncated below its first term has no coefficients (it indexed one)
#[test]
fn taylor_negative_order() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, a, n) in [
        ("sinh(sin(x))", "1", -3),
        ("sinh(sin(x))", "0", -3),
        ("sinh(sin(x))", "1", -1),
        ("erf(x)", "1", -2),
        ("acos(x/2)", "1", -1),
        ("exp(sin(x))", "1", -3),
        ("exp(x)+sinh(sin(x))", "1", -2),
        ("sin(sin(x))", "1", -3),
        ("log(1+x)", "1", -2),
    ] {
        let r = sagebrush_sym::err::catch(|| taylor(&parse(f), "x", &parse(a), n)).unwrap_or_else(|e| panic!("taylor({f}, x, {a}, {n}): {e:?}"));
        assert_eq!(to_string(&r), "0", "taylor({f}, x, {a}, {n})");
    }
    for (f, a, sage) in [("sinh(sin(x))", "1", "sinh(sin(1))"), ("exp(x)", "2", "e^2")] {
        let r = sagebrush_sym::err::catch(|| taylor(&parse(f), "x", &parse(a), 0)).unwrap();
        assert_eq!(to_string(&r), sage, "taylor({f}, x, {a}, 0)");
    }
}
