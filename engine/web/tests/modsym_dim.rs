//! modsym_dim: dim M_k(N, chi)^sign from the space's presentation alone
//! (B19-F5: the Sage layer computed T_2's charpoly for its length, 48 s at
//! N = 5003).  Against Sage 10.10's ModularSymbols(...).dimension(), and
//! equal to the dimension the charpoly entry points report.

use serde_json::Value;

fn call(req: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(req)).unwrap()
}

fn dim(n: u64, k: u64, sign: i64, chi: &str) -> u64 {
    let r = call(&format!(r#"{{"fn":"modsym_dim","n":{},"k":{},"sign":{},"chi":{}}}"#, n, k, sign, chi));
    r["ok"]["dim"].as_u64().unwrap_or_else(|| panic!("N = {} k = {} sign = {}: {}", n, k, sign, r))
}

#[test]
fn modsym_dim_matches_sage_and_the_charpoly() {
    // Sage 10.10: ModularSymbols(N, k, sign=s).dimension(), and with
    // chi = DirichletGroup(13).gen()^2, which is (6, [2], [1]) here
    for (n, k, sign, chi, want) in [
        (11, 2, 0, "null", 3),
        (389, 2, 1, "null", 33),
        (1380, 2, 0, "null", 577),
        (5003, 2, 0, "null", 835),
        (5003, 2, 1, "null", 418),
        (389, 4, -1, "null", 97),
        (1, 12, 0, "null", 3),
        (13, 2, 0, "[6,[2],[1]]", 4),
        (13, 2, 1, "[6,[2],[1]]", 3),
        (13, 4, 0, "[6,[2],[1]]", 6),
        (13, 4, 1, "[6,[2],[1]]", 4),
    ] {
        assert_eq!(dim(n, k, sign, chi), want, "N = {} k = {} sign = {} chi = {}", n, k, sign, chi);
    }
    // the dimension charpoly_mod reports, over levels, weights, signs and a
    // character
    for n in [1u64, 2, 11, 12, 23, 36, 37, 63, 100] {
        for k in [2u64, 3, 4, 6] {
            for sign in [-1i64, 0, 1] {
                let r = call(&format!(r#"{{"fn":"charpoly_mod","n":{},"k":{},"q":2,"sign":{}}}"#, n, k, sign));
                let d = call(&format!(r#"{{"fn":"modsym_dim","n":{},"k":{},"sign":{}}}"#, n, k, sign));
                assert_eq!((r["ok"]["dim"].as_u64(), r["error"].is_string()), (d["ok"]["dim"].as_u64(), d["error"].is_string()), "N = {} k = {} sign = {}: {} {}", n, k, sign, r, d);
            }
        }
    }
    // (with the character, both answer or both refuse: weight 3 has the
    // wrong parity for this even character)
    for (k, sign) in [(2u64, 0i64), (2, 1), (2, -1), (3, 0), (4, 1)] {
        let r = call(&format!(r#"{{"fn":"charpoly_mod","n":13,"k":{},"q":2,"sign":{},"chi":[6,[2],[1]]}}"#, k, sign));
        let d = call(&format!(r#"{{"fn":"modsym_dim","n":13,"k":{},"sign":{},"chi":[6,[2],[1]]}}"#, k, sign));
        assert_eq!((r["ok"]["dim"].as_u64(), r["error"].is_string()), (d["ok"]["dim"].as_u64(), d["error"].is_string()), "k = {} sign = {}: {} {}", k, sign, r, d);
    }
    // the arguments are checked as charpoly_mod checks them
    for bad in [r#"{"fn":"modsym_dim","n":0,"k":2}"#, r#"{"fn":"modsym_dim","n":11,"k":1}"#, r#"{"fn":"modsym_dim","n":11,"k":2,"sign":2}"#] {
        assert!(call(bad)["error"].is_string(), "{}", bad);
    }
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
