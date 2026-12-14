//! Use the wire directly so the symbolic constructors cannot simplify
//! sin(pi), log(-1), or the zero denominator before the enclosure.
use sagebrush_poly::{with_default_limits, Limits};
use sagebrush_sym::api::call;

fn enclose(s: &str) -> String {
    call(&format!("enclose_ball\x1f{s}\x1f80"))
}

#[test]
fn bounds_and_refusals() {
    let ans = enclose("F3:sin1{cp}");
    let parts: Vec<_> = ans.split('\x1f').collect();
    assert_eq!(parts.len(), 9);
    assert!(parts[1].starts_with('-') && !parts[3].starts_with('-'));
    assert_eq!(&parts[5..], ["0", "0", "0", "0"]);

    for s in ["F3:log1{n-1/1;}", "P{n-2/1;}{n1/2;}", "F6:arctan1{z0/1;2/1;}", "F6:arcsin1{n1/3;}", "s1:x"] {
        assert_eq!(enclose(s), "ok", "{s}");
    }
    for s in ["P{F3:sin1{cp}}{n-1/1;}", "F3:log1{F3:sin1{cp}}", "P{n0/1;}{n-1/1;}"] {
        assert_eq!(enclose(s), "ok\x1fretry", "{s}");
    }
    let work = with_default_limits(Limits { work: 1, ..Limits::DEFAULT }, || enclose("cp"));
    assert!(work.starts_with("err\x1fNotImplementedError"), "{work}");
    let space = with_default_limits(Limits { memory: 1, ..Limits::DEFAULT }, || enclose("cp"));
    assert!(space.starts_with("err\x1fMemoryError"), "{space}");

    sagebrush_interrupt::request();
    let stopped = sagebrush_interrupt::catch(|| enclose("cp"));
    sagebrush_interrupt::clear();
    assert!(stopped.is_err());
}
