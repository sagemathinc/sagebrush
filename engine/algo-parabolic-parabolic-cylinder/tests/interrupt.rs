//! A requested stop ends a call (alone in their process, one after the other: the request and the count are global).
use sagebrush_interrupt::{catch, clear, hooks, request};
use spf_parabolic_cylinder::*;

/// Every kind of call, the variants with options too.
const CALLS: [(&str, fn()); 9] = [
    ("u", || _ = pcfu(-20.3, 7.0)),
    ("v", || _ = pcfv(20.3, -7.0)),
    ("w", || _ = pcfw(3.0, 4.0)),
    ("d", || _ = pcfd(20.3, 7.0)),
    ("vv", || _ = pcfvv(20.3, 7.0)),
    ("u in balls", || _ = pcfu(-81.22404979424856, -1e5)),
    ("d_seq", || _ = pcfd_seq(50.5, 3.0)),
    ("vv_seq", || _ = pcfvv_seq(50.5, 3.0)),
    ("int_c", || _ = pcfd_int_c(50, 1.0, 1.0)),
];

#[test]
fn a_stop_request_ends_every_kind_of_call() {
    for (name, f) in CALLS {
        request();
        assert!(catch(f).is_err(), "{name}");
        clear();
        // and at any later check: the last one, and one half way (counted in the second call: the first one also
        // computes pi and such, which are kept)
        f();
        hooks::reset();
        f();
        let n = hooks::total();
        assert!(n >= 2, "{name}: {n}");
        for k in [n / 2, n] {
            hooks::arm_after(k);
            assert!(catch(f).is_err(), "{name}: check {k} of {n}");
            clear();
            hooks::reset();
        }
    }
    assert_eq!(pcfu(-20.3, 7.0).f.status, Status::Ok);

    // a long sequence is looked at also while its entries are filled: here one check an order
    // (nothing is computed at |x| > 10^9), and one for every 4096 entries before
    let n = 40_000;
    hooks::reset();
    assert_eq!(pcfd_seq(n as f64, 2e9).map(|s| s.len()), Some(n + 1));
    let extra = hooks::total() - (n as u64 + 1);
    assert_eq!(extra, 10, "{extra}");
    // the third check of the filling comes before the first order
    hooks::reset();
    hooks::arm_after(3);
    assert!(catch(move || pcfd_seq(n as f64, 2e9)).is_err());
    assert_eq!(hooks::total(), 3);
    clear();
    hooks::reset();

    // and the caller's own `stop`, which works also where nothing can unwind: asked before every direct value, at least
    // at every 256th order, and at every order of the complex sequence; nothing is handed over after it
    let o = Options::default();
    for k in [1, 2, 5] {
        let (mut asked, mut put, mut after) = (0, 0, 0);
        let mut stop = || (asked += 1, asked == k).1;
        // (here the recurrence serves long runs of orders)
        assert_eq!(pcfvv_seq_into(-3000.5, 3000, 3.0, &o, &mut |_, _| put += 1, &mut stop), Err(Halt::Stopped));
        assert!(put <= 256 * (k - 1), "{k}: {put}");
        asked = 0;
        let mut stop = || (asked += 1, asked == k).1;
        assert_eq!(pcfd_int_c_into(3000, 3.0, 1.0, &mut |_, _| after += 1, &mut stop), Err(Halt::Stopped));
        assert!(after < k, "{k}: {after}");
    }
}
