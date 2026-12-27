//! Once a stop is requested, the calls with long loops end at their next check (a file of its own: the request is the whole process's).
use sagebrush_interrupt::{catch, clear, request};
use zeta_polylog::*;

#[test]
fn stops_early() {
    let phi = |x: f64, s: f64, a: f64| {
        lerch_phi(C64 { re: x, im: 0.0 }, s, a);
    };
    let li = |s: f64, x: f64, y: f64| {
        polylog(s, C64 { re: x, im: y });
    };
    let calls: [(&str, &dyn Fn()); 5] = [
        ("the sum for zeta(s, q)", &|| {
            hurwitz_zeta(1000.5, 800.0);
        }),
        ("the series for Li_s", &|| li(-1e6, 1e-285, 1e-286)),
        ("the images for Li_s", &|| li(-15.5, 1.5, 0.25)),
        ("the series for Phi", &|| phi(0.5, -100.0, 50.0)),
        ("the powers for Phi(-1, s, a)", &|| phi(-1.0, -200.5, 100.25)),
    ];
    for (name, f) in calls {
        clear();
        assert!(catch(f).is_ok(), "{name}");
        request();
        let stopped = catch(f).is_err();
        clear();
        assert!(stopped, "{name}: no check was reached");
    }
    // and the next call is as before
    clear();
    assert_eq!(hurwitz_zeta(1000.5, 800.0), hurwitz_zeta(1000.5, 800.0));
    // a short call has no check: it ends by itself
    request();
    assert!(catch(|| zeta(3.0)).is_ok());
    clear();
}
