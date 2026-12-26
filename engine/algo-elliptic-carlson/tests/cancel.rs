//! `sagebrush_interrupt::request` stops every loop; in a binary of its own, as the request holds for the whole process.
use sagebrush_ball::{Ball, CBall};
use sf_carlson::ball::*;

#[test]
fn a_request_stops_each_loop() {
    let b = |x: i64| Ball::from_i64(x);
    let c = |x: i64, y: i64| CBall::new(b(x), b(y));
    let calls: Vec<(&str, Box<dyn Fn()>)> = vec![
        ("rf", Box::new(move || drop(rf(&b(1), &b(2), &b(3), 2000)))),
        ("rc", Box::new(move || drop(rc(&b(1), &b(2), 2000)))),
        ("rd", Box::new(move || drop(rd(&b(1), &b(2), &b(3), 2000)))),
        ("rj", Box::new(move || drop(rj(&b(1), &b(2), &b(3), &b(1 << 40), 2000)))),
        ("rj_c", Box::new(move || drop(rj_c(&c(1, 1), &c(1, -1), &c(3, 0), &c(0, 7), 2000)))),
        ("rg", Box::new(move || drop(rg(&b(1), &b(2), &b(3), 2000)))),
        ("rf_c", Box::new(move || drop(rf_c(&c(1, 1), &c(2, -1), &c(3, 0), 2000)))),
        ("rc_c", Box::new(move || drop(rc_c(&c(1, 1), &c(2, -1), 2000)))),
        ("rd_c", Box::new(move || drop(rd_c(&c(1, 1), &c(2, -1), &c(3, 0), 2000)))),
        ("rg_c", Box::new(move || drop(rg_c(&c(1, 1), &c(2, -1), &c(3, 0), 2000)))),
        ("rc, principal value", Box::new(move || drop(rc(&b(1), &b(-2), 2000)))),
        ("rj, principal value", Box::new(move || drop(rj(&b(1), &b(2), &b(3), &b(-4), 2000)))),
        ("f", Box::new(move || drop(ellip_f(&b(2), &b(-1), 2000)))),
        ("e", Box::new(move || drop(ellip_e(&b(2), &b(-1), 2000)))),
        ("pi", Box::new(move || drop(ellip_pi(&b(-9), &b(2), &b(-1), 2000)))),
    ];
    // (the payload is not a message: keep the default hook quiet)
    std::panic::set_hook(Box::new(|_| {}));
    for (name, f) in &calls {
        f();
        sagebrush_interrupt::request();
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f));
        sagebrush_interrupt::clear();
        assert!(r.is_err_and(|e| e.is::<sagebrush_interrupt::Interrupted>()), "{name}");
        f();
    }
}
