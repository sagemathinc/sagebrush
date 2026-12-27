//! The pre-parse scan (json_tree_bound) checks for Stop every 64 KB of the
//! text, inside a long string, escaped string or number as well, and a
//! Stop requested there ends the scan at that check; so do the two scans for
//! the request's fn, in a whole call.  One test: the hooks and the flag are
//! global.

use sagebrush_interrupt::hooks;
use sagebrush_web::{call, json_tree_bound};

#[test]
fn the_scan_checks_for_stop_inside_long_tokens() {
    let mib = 1 << 20;
    let tokens = [
        ("a string", format!("\"{}\"", "a".repeat(mib))),
        ("an escaped string", format!("\"{}\"", "\\n".repeat(mib / 2))),
        ("a number", "7".repeat(mib)),
        ("a matrix", format!("[{}]", vec!["[0,1,2,3]"; mib / 10].join(","))),
    ];
    for (what, text) in &tokens {
        sagebrush_interrupt::clear();
        hooks::reset();
        let _ = json_tree_bound(text);
        let checks = hooks::total();
        let want = (text.len() / 0x10000) as u64;
        assert!(checks >= want, "{}: {} checks for {} bytes (at least {})", what, checks, text.len(), want);
        // (and not one a byte)
        assert!(checks <= want + 2, "{}: {} checks for {} bytes", what, checks, text.len());
    }
    // a Stop requested at the third check ends the scan there
    for (what, text) in &tokens {
        sagebrush_interrupt::clear();
        hooks::reset();
        hooks::arm_at(3);
        let r = sagebrush_interrupt::catch(|| json_tree_bound(text));
        assert!(r.is_err(), "{}: the scan ran past a requested Stop", what);
        assert_eq!(hooks::total(), 3, "{}", what);
    }
    // a whole call reads its request three times before an op starts (for a
    // series op's name, for a capped op's, for the bound); the first two
    // were silent, most of a quarter of a second for 15 MB
    for (what, text) in &tokens {
        let req = format!(r#"{{"x":{},"fn":"no such fn"}}"#, text);
        sagebrush_interrupt::clear();
        hooks::reset();
        // (an unknown fn, or a number out of range)
        assert!(call(&req).contains("error"), "{}", what);
        let checks = hooks::total();
        let each = (req.len() / 0x10000) as u64;
        assert!(checks >= 3 * (each - 1), "{}: {} checks for {} bytes read three times", what, checks, req.len());
        hooks::reset();
        hooks::arm_at(each / 2);
        let r = sagebrush_interrupt::catch(|| call(&req));
        assert!(r.is_err(), "{}: the call ran past a requested Stop", what);
        assert_eq!(hooks::total(), each / 2, "{}", what);
        sagebrush_interrupt::clear();
    }
    sagebrush_interrupt::clear();
    hooks::reset();
}
