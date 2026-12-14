//! Separate binary for the process-wide ledger fixture.
use sagebrush_mpoly::{call, QPoly};

fn lex(d: u32) -> Result<Vec<String>, String> {
    let f = QPoly::from_text(2, &format!("{d},0:1;0,0:-1")).unwrap();
    let y = QPoly::from_text(2, "0,1:1").unwrap();
    let out = call("groebner", &[b"lex", &f.to_bytes(), &y.to_bytes()])?;
    Ok(out.iter().map(|b| QPoly::from_bytes(b).unwrap().to_text()).collect())
}

#[test]
fn fglm_rows_use_the_ledger() {
    // Fail safely even with admission removed: first try the smaller
    // quotient under a total too low for its dense rows.
    for (total, d) in [(1 << 20, 100), (1 << 30, 1_000_000)] {
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(total, 0, None)]));
        let e = lex(d).unwrap_err();
        assert!(e.starts_with("FGLM:") && e.contains("do not fit"), "{e}");
        assert_eq!(sagebrush_ledger::outstanding_bytes(), 0);
    }
    // Sage 10.10: [x^100 - 1, y]. The same small quotient now fits.
    assert_eq!(lex(100).unwrap(), ["100,0:1;0,0:-1", "0,1:1"]);
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0);
}
