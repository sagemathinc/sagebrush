//! tests/cases.txt: answers computed by check/check.py from the definitions (Python decimal), by check/make_cases.py.
#[allow(dead_code)]
#[path = "brought/nf.rs"]
mod nf;

#[test]
fn recomputed_cases() {
    let mut n = 0;
    for line in include_str!("cases.txt").lines() {
        let (q, want) = line.split_once("\t=>\t").unwrap();
        // (an answer that ends in a blank has "\." after it)
        let want = want.strip_suffix("\\.").unwrap_or(want);
        let f: Vec<&str> = q.split('\t').collect();
        let got = nf::run(&f).unwrap_or_else(|e| format!("!{e:?}"));
        assert_eq!(got, want, "{q}");
        n += 1;
    }
    assert!(n > 700, "{n}");
}
