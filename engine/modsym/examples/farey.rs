//! cargo run --release -p sagebrush-modsym --example farey
//! Or pass levels to time the two constructions and T_2 (sign +).
use num_traits::ToPrimitive;
use sagebrush_bigint::BigInt;
use sagebrush_modsym::{
    exact, farey_hecke, farey_space,
    general::{primes_one_mod, Character, GeneralSpace},
    general_exact, linalg,
    presentation::Presentation,
    space::Space,
};

/// The tests' admission: every reservation is granted (the bindings reserve
/// in the ledger).
struct Free;
impl sagebrush_modsym::hecke_q::Admit for Free {
    fn admit(&mut self, _work: u64, _bytes: u64) -> Result<(), String> {
        Ok(())
    }
}

pub fn dimensions(n: u64) {
    let eps = Character::trivial(n);
    let (_, g, c, _, plus) = exact::level_data(n);
    let total = 2 * g + c - 1;
    for (s, d) in [(0, total), (1, plus), (-1, total - plus)] {
        let f = farey_space(n, s, &mut Free).unwrap();
        assert_eq!(f.dim as u64, d, "N={n} sign={s}");
        assert_eq!(
            f.dim,
            GeneralSpace::new(n, 2, &eps, s).unwrap().dimension(),
            "N={n} sign={s}"
        );
    }
}

pub fn polynomial(n: u64, s: i32, q: u64) {
    let a = farey_hecke(n, s, q, &mut Free).unwrap();
    let want: Vec<BigInt> = if s == 1 && n % q != 0 {
        exact::exact_charpoly(n, q).unwrap().coeffs
    } else {
        general_exact::exact_charpoly(n, 2, &Character::trivial(n), s, q)
            .unwrap()
            .coeffs
            .into_iter()
            .map(|mut c| c.remove(0))
            .collect()
    };
    // Every eigenvalue is bounded by the maximum absolute row sum.
    // Compare modulo enough primes to prove equality over the integers,
    // without assuming the candidate satisfies a Hecke eigenvalue bound.
    let norm = a
        .iter()
        .map(|r| r.iter().map(|x| x.unsigned_abs()).sum::<u64>())
        .max()
        .unwrap_or(0);
    let bound = BigInt::from(norm + 1).pow(a.len() as u32)
        + want
            .iter()
            .map(|x| if x < &BigInt::from(0) { -x } else { x.clone() })
            .max()
            .unwrap();
    let mut modulus = BigInt::from(1);
    for p in primes_one_mod(1, 1 << 31) {
        let matrix = a
            .iter()
            .map(|r| r.iter().map(|x| x.rem_euclid(p as i64) as u64).collect())
            .collect();
        let target: Vec<_> = want
            .iter()
            .map(|x| (x % BigInt::from(p)).to_i64().unwrap().rem_euclid(p as i64) as u64)
            .collect();
        assert_eq!(linalg::charpoly(matrix, p), target, "N={n} sign={s} q={q} mod {p}");
        modulus *= p;
        if modulus > bound {
            return;
        }
    }
    panic!("insufficient primes");
}

pub fn grid() {
    for n in 1..=3000 {
        dimensions(n);
        if n % 250 == 0 {
            println!("{} dimensions", 3 * n);
        }
    }
    let mut levels: Vec<_> = (1..=400).filter(|&n| n < 20 || !exact::is_prime(n)).collect();
    levels.extend([405, 512, 625, 729, 1024, 1155, 1215, 1729, 2048, 2187, 2310, 2730, 3000]);
    let mut count = 0;
    for (i, &n) in levels.iter().enumerate() {
        let mut primes = vec![2, 3, 5];
        if let Some(&(p, _)) = exact::factor(n).first() {
            if !primes.contains(&p) {
                primes.push(p);
            }
        }
        for q in primes {
            polynomial(n, 1, q);
            count += 1;
        }
        if i % 25 == 0 || n > 400 {
            println!("{} levels through {n}, {count} exact polynomials", i + 1);
        }
    }
}

#[allow(dead_code)]
fn main() {
    use std::time::Instant;
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.is_empty() {
        return grid();
    }
    for arg in args {
        let n = arg.parse().unwrap();
        let a = Instant::now();
        let f = farey_space(n, 1, &mut Free).unwrap();
        let b = Instant::now();
        let h = farey_hecke(n, 1, 2, &mut Free).unwrap();
        let c = Instant::now();
        let old = Space::new(&Presentation::new(n), 67108859);
        let d = Instant::now();
        assert_eq!(h.len(), f.dim);
        assert_eq!(old.dimension(), f.dim);
        println!(
            "{n} {} {} {} {}",
            f.dim,
            (b - a).as_secs_f64() * 1e3,
            (c - b).as_secs_f64() * 1e3,
            (d - c).as_secs_f64() * 1e3
        );
    }
}
