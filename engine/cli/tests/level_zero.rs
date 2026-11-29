//! `sagebrush modsym N --level` (EN13-F2): level 0 is refused with an error
//! and a nonzero exit, never printed as data; a positive level prints it.

use std::process::Command;

fn run(args: &[&str]) -> (i32, String, String) {
    let o = Command::new(env!("CARGO_BIN_EXE_sagebrush")).args(args).output().expect("the CLI runs");
    (o.status.code().unwrap_or(-1), String::from_utf8_lossy(&o.stdout).into_owned(), String::from_utf8_lossy(&o.stderr).into_owned())
}

#[test]
fn level_zero_is_refused() {
    let (code, out, err) = run(&["modsym", "0", "--level", "--threads", "1"]);
    assert_eq!(code, 2, "stdout {:?} stderr {:?}", out, err);
    assert!(out.is_empty(), "no data printed: {:?}", out);
    assert!(err.contains("the level must be a positive integer"), "{:?}", err);
    let (code, out, _) = run(&["modsym", "11", "--level", "--threads", "1"]);
    assert_eq!(code, 0);
    assert!(out.starts_with("N=11 psi=12 genus=1 cusps=2 eisenstein+=1 dim=2"), "{:?}", out);
}
