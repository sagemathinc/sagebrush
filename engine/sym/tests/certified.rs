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

    for s in ["F3:log1{n-1/1;}", "P{n-2/1;}{n1/2;}", "F6:arcsin1{n1/3;}", "F4:cosh1{n1/3;}"] {
        assert_eq!(enclose(s).split('\x1f').count(), 9, "{s}");
    }
    for f in ["arctan", "arcsinh", "arccosh", "arctanh", "sec", "csc", "cot", "sech", "csch", "coth"] {
        for z in ["z0/1;2/1;", "z1/1;1/1;"] {
            let s = format!("F{}:{f}1{{{z}}}", f.len());
            assert_eq!(enclose(&s).split('\x1f').count(), 9, "{s}");
        }
    }
    for s in [
        "F4:zeta1{n3/1;}", "F5:gamma1{z1/1;1/1;}", "F3:psi2{n1/1;}{n1/3;}",
        "A2{P{n0/1;}{n-1/1;}}{F3:erf1{n1/1;}}",
    ] {
        assert_eq!(enclose(s), "ok\x1fbase", "{s}");
    }
    // Gamma-family arguments that straddle zero refine rather than fall
    // back: 1 - cos(10^-12) is positive, about 5e-25.
    let tiny = "A2{n1/1;}{M2{n-1/1;}{F3:cos1{n1/1000000000000;}}}";
    let at = |s: &str, w: u32| call(&format!("enclose_ball\x1f{s}\x1f{w}"));
    for f in ["F9:log_gamma1", "F3:psi1", "F5:gamma1"] {
        let s = format!("{f}{{{tiny}}}");
        assert_eq!(at(&s, 30), "ok\x1fretry", "{s}");
        for w in [80, 400] {
            let fine = at(&s, w);
            assert_eq!(fine.split('\x1f').count(), 9, "{s} at {w}: {fine}");
        }
    }
    // Negative once refined: then the base evaluator, as before.
    let neg = "F9:log_gamma1{A2{n-1/1;}{F3:cos1{n1/1000000000000;}}}";
    assert_eq!(at(neg, 30), "ok\x1fretry");
    assert_eq!(at(neg, 400), "ok\x1fbase");
    for s in ["P{F3:sin1{cp}}{n-1/1;}", "F3:log1{F3:sin1{cp}}", "P{n0/1;}{n-1/1;}"] {
        assert_eq!(enclose(s), "ok\x1fretry", "{s}");
    }
    // Enough room for the enclosure but not the optional expansion.
    // With the default share the same expression has an exact proof.
    let identity = "A3{n-1/1;}{P{F3:sin1{n1/1;}}{n2/1;}}{P{F3:cos1{n1/1;}}{n2/1;}}";
    let prove = || call(&format!("enclose_ball\x1f{identity}\x1f80\x1fproof"));
    let small = with_default_limits(Limits { memory: 16384, ..Limits::DEFAULT }, prove);
    assert_eq!(small, enclose(identity));
    assert_ne!(small, prove());
    assert_eq!(prove(), enclose("n0/1;"));

    let work = with_default_limits(Limits { work: 1, ..Limits::DEFAULT }, || enclose("cp"));
    assert!(work.starts_with("err\x1fNotImplementedError"), "{work}");
    let space = with_default_limits(Limits { memory: 1, ..Limits::DEFAULT }, || enclose("cp"));
    assert!(space.starts_with("err\x1fMemoryError"), "{space}");

    sagebrush_interrupt::request();
    let stopped = sagebrush_interrupt::catch(|| enclose("cp"));
    sagebrush_interrupt::clear();
    assert!(stopped.is_err());
}
