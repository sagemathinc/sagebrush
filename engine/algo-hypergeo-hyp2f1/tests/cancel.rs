//! The engine's interrupt, in a process of its own (the request is global).
//! Each call reaches one of the pack's three places that ask.
use spf_hyp2f1::*;

#[test]
fn a_request_stops_every_kind_of_loop() {
    let calls: [(&str, fn() -> Status); 3] = [
        ("terms of a series", || real(0.5, 0.25, 1.3, 0.7).status),
        ("gamma functions", || real(0.5, 0.25, 1.3, 1.0).status),
        ("the exact sum of a polynomial", || real(-1.0, 4.0, 3.0, 0.75).status),
    ];
    for (name, f) in calls {
        assert_eq!(f(), Status::Ok, "{name}");
        sagebrush_interrupt::request();
        let r = sagebrush_interrupt::catch(f);
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "{name}: not asked");
        assert_eq!(f(), Status::Ok, "{name}");
    }
}
