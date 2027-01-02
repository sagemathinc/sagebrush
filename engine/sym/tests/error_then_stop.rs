//! An error that was answered, or settled inside a call, is not the answer to a call that is then stopped. In its own
//! test binary, as one test: the last error and the Stop request are the process's.
use sagebrush_sym::{api::call, err::take_last_error};

#[test]
fn a_caught_error_then_a_stop() {
    // (erf's series polls the Stop)
    let n = "n\u{1f}F3:erf1{f3fe0000000000000;}";
    assert!(call(n).starts_with("ok\u{1f}"), "{:?}", call(n));
    for (what, bad) in [("thrown", "str\u{1f}!"), ("returned", "degree\u{1f}F3:sin1{s1:x}\u{1f}x")] {
        let r = call(bad);
        assert!(r.starts_with("err\u{1f}"), "{what}: {r:?}");
        // (natively a Stop that comes as this call ends is reported for it: the error isn't kept beside the reply)
        assert_eq!(take_last_error(), None, "{what}: the reply's error is kept");
        sagebrush_interrupt::request();
        let r = sagebrush_interrupt::catch(|| call(n));
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "{what}: the call ran past a Stop: {r:?}");
        // (what the host asks for after a stopped call: symCall in src/runtime/engine.ts)
        assert_eq!(take_last_error(), None, "{what}: an earlier error would be the stopped call's answer");
    }
    // an error settled inside a call: 1/x has no value at 0 for dirac_delta(x) to sift, and the integral stays as it is
    let p = |s: &str| sagebrush_sym::api::encode(&sagebrush_sym::parse::parse(s));
    let r = call(&["integrate", &p("dirac_delta(x)*(1/x)"), "x", &p("-1"), &p("1")].join("\u{1f}"));
    assert!(r.starts_with("ok\u{1f}"), "{r:?}");
    assert_eq!(take_last_error(), None, "an error the call settled itself is kept");
}
