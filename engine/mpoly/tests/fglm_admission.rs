//! Separate binary for the process-wide ledger fixture.
use sagebrush_bigint::nmod::Modulus;
use sagebrush_mpoly::{call, fglm::{fglm_p, FglmError}, order::{Order, Packing}, QPoly};

static LEDGER: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn lex(d: u32, fits: bool) {
    // Check admission separately: direct F4 gives the same answer.
    let pk = Packing { n: 2, bits: 32 };
    let g = [vec![(pk.pack(&[d as u64, 0]), 1), (0, 32002)], vec![(1, 1)]];
    let walk = fglm_p(pk, Order::DegRevLex, &g, Order::Lex, &Modulus::new(32003));
    if fits {
        assert!(walk.unwrap().is_some());
    } else {
        assert!(matches!(walk, Err(FglmError::Ledger(sagebrush_ledger::EngineError::Memory(_)))));
    }
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0);

    let f = QPoly::from_text(2, &format!("{d},0:1;0,0:-1")).unwrap();
    let y = QPoly::from_text(2, "0,1:1").unwrap();
    let out = call("groebner", &[b"lex", &f.to_bytes(), &y.to_bytes()]).unwrap();
    let got: Vec<_> = out.iter().map(|b| QPoly::from_bytes(b).unwrap().to_text()).collect();
    assert_eq!(got, [f.to_text(), y.to_text()]);
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0);
}

#[test]
fn fglm_rows_use_the_ledger() {
    let _lock = LEDGER.lock().unwrap();
    // Measure one image at a time: QQ can run two primes concurrently.
    std::env::set_var("SAGEBRUSH_THREADS", "1");
    // Fail safely even with admission removed: first try the smaller
    // quotient under a total too low for its dense rows.
    for (total, d) in [(1 << 20, 100), (1 << 30, 1_000_000)] {
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(total, 0, None)]));
        lex(d, false);
    }
    // At 1,260,000 bytes the ledger allows 120,000: enough for two
    // squares and triangular tr with scratch and headers, but not three
    // squares with that overhead. Sage 10.10: [x^100 - 1, y].
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1_260_000, 0, None)]));
    lex(100, true);
}

#[test]
fn declined_fglm_uses_target_order_f4() {
    let _lock = LEDGER.lock().unwrap();
    // A previous peak leaves no room even for the first dense row.
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1 << 30, 1 << 29, None)]));
    let poly = |s| call("newp", &[b"2", b"32003", s]).unwrap().remove(0);
    let f = poly(b"3,0:1;0,1:-1");
    let g = poly(b"1,1:1;0,0:-1");
    // Sage 10.10 for [x^3 - y, x*y - 1] over GF(32003):
    // lex [x - y^3, y^4 - 1], invlex [y - x^3, x^4 - 1].
    for (order, want) in [
        ("lex", ["1,0:1;0,3:32002", "0,4:1;0,0:32002"]),
        ("invlex", ["3,0:32002;0,1:1", "4,0:1;0,0:32002"]),
    ] {
        let out = call("groebner", &[order.as_bytes(), &f, &g]).unwrap();
        let got: Vec<_> = out.iter().map(|b| QPoly::from_bytes(b).unwrap().to_text()).collect();
        assert_eq!(got, want);
    }
    // With z - x over QQ the ordinary F4 fallback gives
    // [x - z, y - z^3, z^4 - 1] (Sage 10.10).
    let q = |s| QPoly::from_text(3, s).unwrap().to_bytes();
    let out = call("groebner", &[b"lex", &q("3,0,0:1;0,1,0:-1"), &q("1,1,0:1;0,0,0:-1"), &q("0,0,1:1;1,0,0:-1")]).unwrap();
    let got: Vec<_> = out.iter().map(|b| QPoly::from_bytes(b).unwrap().to_text()).collect();
    assert_eq!(got, ["1,0,0:1;0,0,1:-1", "0,1,0:1;0,0,3:-1", "0,0,4:1;0,0,0:-1"]);
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0);
}
