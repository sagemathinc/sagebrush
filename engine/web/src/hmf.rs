//! Hilbert modular forms over Q(sqrt 5) (engine/hmf) in the JSON ABI, for
//! lib/_sage_hmf.py. Elements of O_F = Z[w], w^2 = w + 1, are pairs [a, b]
//! meaning a + b w; ideals are given by generators [[a, b], ...]. Spaces are
//! kept for the last few levels, so that a session's calls at one level
//! build it once.

use sagebrush_hmf::field::{primes_of_bounded_norm, Elt, Hnf, Ideal, Prime};
use sagebrush_hmf::fpoly::{FInt, FPoly};
use sagebrush_hmf::weight::Weight;
use sagebrush_hmf::weightnew::WeightNewspaces;
use sagebrush_hmf::newspace::{aplists, HeckeOp, Newspaces};
use sagebrush_hmf::Space;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;

const CACHE: usize = 4;

thread_local! {
    static SPACES: RefCell<Vec<(Hnf, Rc<Space>)>> = RefCell::new(vec![]);
    static NEWSPACES: RefCell<Vec<(Hnf, Rc<Newspaces>)>> = RefCell::new(vec![]);
    static WEIGHT_NEWSPACES: RefCell<Vec<((Hnf, Weight), Rc<WeightNewspaces>)>> = RefCell::new(vec![]);
}

/// The weight [k1, k2] in "weight", other than [2, 2].
fn weight(v: &Value) -> Result<Weight, String> {
    let k = v.get("weight").and_then(Value::as_array).ok_or("missing argument 'weight': [k1, k2]")?;
    // the shape first (the hardening review HARD-A95-2)
    if k.len() != 2 {
        return Err("a weight is [k1, k2]".into());
    }
    let k: Vec<u32> = k.iter().map(|x| x.as_u64().filter(|&x| x <= 1000).map(|x| x as u32).ok_or("weights are integers")).collect::<Result<_, _>>()?;
    match k.as_slice() {
        [2, 2] => Err("weight [2, 2] is the hmf_* space without a weight".into()),
        &[a, b] => Weight::new(a, b),
        _ => Err("a weight is [k1, k2]".into()),
    }
}

fn weight_newspaces(n: &Ideal, w: Weight) -> Result<Rc<WeightNewspaces>, String> {
    let key = (n.hnf, w);
    if let Some(x) = WEIGHT_NEWSPACES.with(|c| c.borrow().iter().find(|(h, _)| *h == key).map(|(_, x)| x.clone())) {
        return Ok(x);
    }
    let x = Rc::new(WeightNewspaces::new(n.clone(), w)?);
    WEIGHT_NEWSPACES.with(|c| {
        let mut c = c.borrow_mut();
        if c.len() >= CACHE {
            c.remove(0);
        }
        c.push((key, x.clone()));
    });
    Ok(x)
}

/// The orbit number, as a usize without truncation on 32-bit targets
/// (API-3AE-5).
fn orbit(v: &Value) -> Result<usize, String> {
    let x = v.get("orbit").and_then(Value::as_u64).ok_or("missing integer argument 'orbit'")?;
    usize::try_from(x).map_err(|_| format!("orbit {} out of range", x))
}

fn fint_json(c: &FInt) -> Value {
    json!([c.a.to_string(), c.b.to_string()])
}

/// A polynomial over O_F: its coefficients [a, b] (a + b w, strings),
/// constant term first.
fn fpoly_json(f: &FPoly) -> Value {
    json!(f.iter().map(fint_json).collect::<Vec<_>>())
}

fn elt(v: &Value) -> Result<Elt, String> {
    let a = v.get(0).and_then(Value::as_i64);
    let b = v.get(1).and_then(Value::as_i64);
    match (a, b) {
        (Some(a), Some(b)) => Ok(Elt::new(a, b)),
        _ => Err("an element of O_F is a pair [a, b] of integers (a + b w)".into()),
    }
}

fn ideal(v: &Value, k: &str) -> Result<Ideal, String> {
    let gens = v.get(k).and_then(Value::as_array).ok_or_else(|| format!("missing argument '{}': generators [[a, b], ...]", k))?;
    let gens: Vec<Elt> = gens.iter().map(elt).collect::<Result<_, _>>()?;
    Ideal::from_gens(&gens)
}

/// A prime for a Hecke operator: Theta(p) costs about N(p)/60 lattice
/// searches, so N(p) is limited.
fn prime(v: &Value, k: &str) -> Result<Prime, String> {
    let i = ideal(v, k)?;
    match i.factors.as_slice() {
        [(p, 1)] if p.norm <= 10_000_000 => Ok(*p),
        [(p, 1)] => Err(format!("the norm {} of the prime must be at most 10^7", p.norm)),
        _ => Err(format!("({}) is not a prime ideal", i.gen)),
    }
}

fn e(x: Elt) -> Value {
    json!([x.a, x.b])
}

fn prime_json(p: &Prime) -> Value {
    json!({ "p": p.p, "norm": p.norm, "gen": e(p.gen) })
}

fn ideal_json(i: &Ideal) -> Value {
    json!({ "gen": e(i.gen), "norm": i.norm(), "hnf": [i.hnf.a, i.hnf.b, i.hnf.c],
            "factors": i.factors.iter().map(|(p, k)| json!([prime_json(p), k])).collect::<Vec<_>>() })
}

fn cached<T>(cache: &'static std::thread::LocalKey<RefCell<Vec<(Hnf, Rc<T>)>>>, n: &Ideal, make: impl FnOnce() -> Result<T, String>) -> Result<Rc<T>, String> {
    if let Some(x) = cache.with(|c| c.borrow().iter().find(|(h, _)| *h == n.hnf).map(|(_, x)| x.clone())) {
        return Ok(x);
    }
    let x = Rc::new(make()?);
    cache.with(|c| {
        let mut c = c.borrow_mut();
        if c.len() >= CACHE {
            c.remove(0);
        }
        c.push((n.hnf, x.clone()));
    });
    Ok(x)
}

fn space(n: &Ideal) -> Result<Rc<Space>, String> {
    cached(&SPACES, n, || Space::from_ideal(n.clone()))
}

fn newspaces(n: &Ideal) -> Result<Rc<Newspaces>, String> {
    cached(&NEWSPACES, n, || Newspaces::new(n.clone()))
}

fn rows_json(rows: &[Vec<(u32, u32)>]) -> Value {
    json!(rows.iter().map(|r| r.iter().map(|&(j, n)| json!([j, n])).collect::<Vec<_>>()).collect::<Vec<_>>())
}

fn op_json(op: &HeckeOp) -> Value {
    json!(op.iter().map(|(p, c)| json!([prime_json(p), c])).collect::<Vec<_>>())
}

pub fn dispatch(f: &str, v: &Value) -> Result<Value, String> {
    match f {
        // the ideal generated by "gens", factored, with its totally positive generator
        "hmf_ideal" => Ok(ideal_json(&ideal(v, "gens")?)),
        // the primes of norm <= bound, sorted by norm
        "hmf_primes" => {
            let b = v.get("bound").and_then(Value::as_u64).ok_or("missing integer argument 'bound'")?;
            if b > 10_000_000 {
                return Err("bound must be at most 10^7".into());
            }
            Ok(json!(primes_of_bounded_norm(b).iter().map(prime_json).collect::<Vec<_>>()))
        }
        "hmf_dimension" => {
            let s = space(&ideal(v, "level")?)?;
            Ok(json!({ "dim": s.dimension(), "cusp_dim": s.cusp_dimension() }))
        }
        // every argument is parsed before a space is built or cached
        // (the hardening review HARD-A95-3)
        "hmf_hecke_matrix" => {
            let (n, p) = (ideal(v, "level")?, prime(v, "p")?);
            let s = space(&n)?;
            Ok(rows_json(&s.hecke_matrix(&p)?.rows))
        }
        "hmf_hecke_rows" => {
            let (n, p) = (ideal(v, "level")?, prime(v, "p")?);
            // checked: x as usize would truncate on 32-bit targets (API-3AE-5)
            let rows: Vec<usize> = v.get("rows").and_then(Value::as_array).ok_or("missing argument 'rows'")?.iter().map(|x| x.as_u64().and_then(|x| usize::try_from(x).ok()).ok_or("rows are indices")).collect::<Result<_, _>>()?;
            let s = space(&n)?;
            Ok(rows_json(&s.hecke_rows(&p, &rows)?))
        }
        "hmf_degeneracy" => {
            let (n, p) = (ideal(v, "level")?, prime(v, "p")?);
            let s = space(&n)?;
            let d = s.degeneracy(&p)?;
            Ok(json!({ "lower": ideal_json(&d.lower.level), "lower_dim": d.lower.dimension(), "map": d.map }))
        }
        "hmf_new_dimension" => Ok(json!(newspaces(&ideal(v, "level")?)?.new_dimension())),
        "hmf_newform_orbits" => {
            let ns = newspaces(&ideal(v, "level")?)?;
            let o = ns.newform_orbits()?;
            Ok(json!({ "op": op_json(&o.op),
                       "orbits": o.orbits.iter().map(|g| g.iter().map(|c| c.to_string()).collect::<Vec<_>>()).collect::<Vec<_>>() }))
        }
        // the Hecke eigenvalues of the k-th newform orbit (in the order of
        // hmf_newform_orbits) at the primes of norm <= bound: polynomials in
        // a root theta of the orbit's polynomial g, num / den
        "hmf_newform_eigenvalues" => {
            let n = ideal(v, "level")?;
            let k = orbit(v)?;
            let bound = v.get("bound").and_then(Value::as_u64).unwrap_or(100);
            if bound > 100_000 {
                return Err("bound must be at most 10^5".into());
            }
            let ns = newspaces(&n)?;
            let o = ns.newform_orbits()?;
            if k >= o.orbits.len() {
                return Err(format!("orbit {} out of range: there are {}", k, o.orbits.len()));
            }
            let e = ns.orbit_eigenspace(&o, k)?;
            let mut aps = vec![];
            for p in primes_of_bounded_norm(bound) {
                let a = e.eigenvalue(&ns, &p)?;
                aps.push(json!([prime_json(&p), a.num.iter().map(|c| c.to_string()).collect::<Vec<_>>(), a.den.to_string()]));
            }
            Ok(json!({ "g": e.g.iter().map(|c| c.to_string()).collect::<Vec<_>>(), "aplist": aps }))
        }
        "hmf_rational_newforms" => {
            let n = ideal(v, "level")?;
            let bound = v.get("bound").and_then(Value::as_u64).unwrap_or(100);
            if bound > 1_000_000 {
                return Err("bound must be at most 10^6".into());
            }
            let ns = newspaces(&n)?;
            let o = ns.newform_orbits()?;
            let forms = ns.rational_newforms_of(&o)?;
            let lists = aplists(ns.top(), &forms, bound)?;
            Ok(json!({ "op": op_json(&o.op),
                       "forms": forms.iter().zip(&lists).map(|(f, l)| json!({
                           "op_eigenvalue": f.op_eigenvalue,
                           "aplist": l.iter().map(|(p, a)| json!([prime_json(p), a])).collect::<Vec<_>>() })).collect::<Vec<_>>() }))
        }
        // weight [k1, k2] != [2, 2] (engine/hmf/src/weight.rs): S_k(N) and
        // its new subspace
        "hmf_weight_dimension" => {
            let (n, k) = (ideal(v, "level")?, weight(v)?);
            let ns = weight_newspaces(&n, k)?;
            Ok(json!({ "dim": ns.top().dimension(), "new_dim": ns.new_dimension()? }))
        }
        // the characteristic polynomial over O_F of T_p (U_p if p | N) on S_k(N)
        "hmf_weight_hecke_charpoly" => {
            let (n, k, p) = (ideal(v, "level")?, weight(v)?, prime(v, "p")?);
            let ns = weight_newspaces(&n, k)?;
            Ok(fpoly_json(&ns.hecke_charpoly(&p)?))
        }
        // the Galois orbits over F of the newforms: the separating operator
        // and its characteristic polynomial over O_F on each orbit
        "hmf_weight_newform_orbits" => {
            let (n, k) = (ideal(v, "level")?, weight(v)?);
            let ns = weight_newspaces(&n, k)?;
            let o = ns.newform_orbits()?;
            Ok(json!({ "op": op_json(&o.op), "orbits": o.orbits.iter().map(fpoly_json).collect::<Vec<_>>() }))
        }
        // for the k-th orbit and the primes of norm <= bound: the
        // characteristic polynomial over O_F of a_p on the orbit, and h with
        // a_p = h(theta)/g'(theta)
        "hmf_weight_newform_eigenvalues" => {
            let (n, w) = (ideal(v, "level")?, weight(v)?);
            let k = orbit(v)?;
            let bound = v.get("bound").and_then(Value::as_u64).unwrap_or(100);
            if bound > 10_000 {
                return Err("bound must be at most 10^4".into());
            }
            let ns = weight_newspaces(&n, w)?;
            let o = ns.newform_orbits()?;
            if k >= o.orbits.len() {
                return Err(format!("orbit {} out of range: there are {}", k, o.orbits.len()));
            }
            let one = sagebrush_hmf::weightnew::WeightOrbits { op: o.op.clone(), orbits: vec![o.orbits[k].clone()] };
            let primes = primes_of_bounded_norm(bound);
            let (cps, hs) = ns.orbit_data(&one, &primes)?;
            Ok(json!({ "g": fpoly_json(&o.orbits[k]),
                       "aplist": primes.iter().zip(cps[0].iter().zip(&hs[0])).map(|(p, (c, h))| json!([prime_json(p), fpoly_json(c), fpoly_json(h)])).collect::<Vec<_>>() }))
        }
        _ => Err(format!("unknown function {}", f)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::call;

    /// HARD-A95-2 and HARD-A95-3 (as in hmfq.rs): malformed arguments are
    /// refused before any space is built or cached.
    #[test]
    fn hmf_arguments_before_spaces() {
        let cached = || SPACES.with(|c| c.borrow().len()) + NEWSPACES.with(|c| c.borrow().len()) + WEIGHT_NEWSPACES.with(|c| c.borrow().len());
        let before = cached();
        let long: Value = serde_json::json!({ "level": [[7, 0]], "weight": vec![3u32; 1_000_000] });
        let t = std::time::Instant::now();
        assert_eq!(dispatch("hmf_weight_dimension", &long).unwrap_err(), "a weight is [k1, k2]");
        for (name, req) in [
            ("hmf_hecke_matrix", r#"{"level":[[7,0]]}"#),
            ("hmf_hecke_rows", r#"{"level":[[7,0]],"p":[[2,0]]}"#),
            ("hmf_degeneracy", r#"{"level":[[7,0]],"p":[[6,0]]}"#),
            ("hmf_newform_eigenvalues", r#"{"level":[[7,0]],"orbit":0,"bound":1000000}"#),
            ("hmf_rational_newforms", r#"{"level":[[7,0]],"bound":10000000}"#),
            ("hmf_weight_hecke_charpoly", r#"{"level":[[7,0]],"weight":[4,4]}"#),
            ("hmf_weight_newform_eigenvalues", r#"{"level":[[7,0]],"weight":[4,4],"bound":5}"#),
            ("hmf_weight_newform_eigenvalues", r#"{"level":[[7,0]],"weight":[4,4],"orbit":0,"bound":100000}"#),
        ] {
            let v: Value = serde_json::from_str(req).unwrap();
            assert!(dispatch(name, &v).is_err(), "{} {}", name, req);
        }
        assert!(t.elapsed().as_secs_f64() < 0.1, "{:?}", t.elapsed());
        assert_eq!(cached(), before);
    }

    #[test]
    fn hmf_calls() {
        let r = call(r#"{"fn":"hmf_dimension","level":[[-2,5]]}"#);
        assert_eq!(r, r#"{"ok":{"cusp_dim":1,"dim":2}}"#);
        let r = call(r#"{"fn":"hmf_hecke_matrix","level":[[-2,5]],"p":[[2,0]]}"#);
        assert!(r.starts_with(r#"{"ok":[["#), "{}", r);
        let r = call(r#"{"fn":"hmf_rational_newforms","level":[[-2,5]],"bound":12}"#);
        assert!(r.contains(r#""op_eigenvalue""#), "{}", r);
        let r = call(r#"{"fn":"hmf_hecke_matrix","level":[[-2,5]],"p":[[6,0]]}"#);
        assert!(r.contains("not a prime ideal"), "{}", r);
        let r = call(r#"{"fn":"hmf_ideal","gens":[[0,0]]}"#);
        assert!(r.contains("error"), "{}", r);
        // weight (2, 4) at level (3 + w): Dembélé 2005, Example 3.5
        let r = call(r#"{"fn":"hmf_weight_dimension","level":[[3,1]],"weight":[2,4]}"#);
        assert_eq!(r, r#"{"ok":{"dim":1,"new_dim":1}}"#);
        let r = call(r#"{"fn":"hmf_weight_hecke_charpoly","level":[[3,1]],"weight":[2,4],"p":[[2,0]]}"#);
        assert_eq!(r, r#"{"ok":[["12","-4"],["1","0"]]}"#);
        let r = call(r#"{"fn":"hmf_weight_dimension","level":[[3,1]],"weight":[2,3]}"#);
        assert!(r.contains("parity"), "{}", r);
    }

    /// the hardening review HARD-DDD-1: requests whose coefficient bounds were once
    /// infinite (and looped forever) or are merely enormous are refused at
    /// once.
    #[test]
    fn hmf_weight_refusals() {
        let t = std::time::Instant::now();
        // the original repro: weight (199, 199) now exceeds the coefficient
        // module limit
        let r = call(r#"{"fn":"hmf_weight_hecke_charpoly","level":[[1,0]],"weight":[199,199],"p":[[47,0]]}"#);
        assert!(r.contains("coefficient module"), "{}", r);
        // an odd weight: the space is 0, its charpoly 1, before any bound
        let r = call(r#"{"fn":"hmf_weight_hecke_charpoly","level":[[1,0]],"weight":[15,15],"p":[[47,0]]}"#);
        assert_eq!(r, r#"{"ok":[["1","0"]]}"#);
        // a full-space charpoly beyond the bit budget: dimension 2250, a
        // prime of norm 3137^2
        let r = call(r#"{"fn":"hmf_weight_hecke_charpoly","level":[[20,0]],"weight":[16,16],"p":[[3137,0]]}"#);
        assert!(r.contains("bits per coefficient"), "{}", r);
        // new charpolys of a separating operator beyond the budget, refused
        // before the separation test: new dimension 1653 at the prime level
        // (20 + 9w) of norm 499, T_2 bounded by 5 4^99
        let r = call(r#"{"fn":"hmf_weight_newform_orbits","level":[[20,9]],"weight":[2,200]}"#);
        assert!(r.contains("bits per coefficient"), "{}", r);
        assert!(t.elapsed().as_secs() < 60, "refusals took {:?}", t.elapsed());
    }
}
