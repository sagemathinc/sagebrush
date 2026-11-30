//! modsym_dim and Stop: a Stop asked for before or during the call stops it
//! (Sage raises KeyboardInterrupt), never a dimension.  A test binary of its
//! own: the Stop flag is the process's, and tests in one binary run at once.

fn dim(n: u64, k: u64, sign: i64, chi: &str) -> u64 {
    let r: serde_json::Value = serde_json::from_str(&sagebrush_web::call(&format!(r#"{{"fn":"modsym_dim","n":{},"k":{},"sign":{},"chi":{}}}"#, n, k, sign, chi))).unwrap();
    r["ok"]["dim"].as_u64().unwrap_or_else(|| panic!("N = {} k = {}: {}", n, k, r))
}

#[test]
fn modsym_dim_honours_a_stop() {
    // a Stop asked for before or during the call stops it (Sage raises
    // KeyboardInterrupt), never a dimension; the next call works normally
    let req = r#"{"fn":"modsym_dim","n":1,"k":1501,"sign":0,"chi":null}"#;
    sagebrush_interrupt::request();
    let r = sagebrush_interrupt::catch(|| sagebrush_web::call(req));
    sagebrush_interrupt::clear();
    assert!(r.is_err(), "the Stop was not seen: {:?}", r.ok());
    assert_eq!(dim(1, 1501, 0, "null"), 0);
}
