use sagebrush_modsym::{farey_coordinates, farey_hecke, farey_space, linalg, p1::P1List};

/// The tests' admission: every reservation is granted (the bindings reserve
/// in the ledger).
struct Free;
impl sagebrush_modsym::hecke_q::Admit for Free {
    fn admit(&mut self, _work: u64, _bytes: u64) -> Result<(), String> {
        Ok(())
    }
}

fn row(n: u64, sign: i32) {
    let p = P1List::new(n);
    let f = farey_coordinates(n, sign, &mut Free).unwrap_or_else(|e| panic!("{n} {sign} {e}"));
    let expand = |i: usize| {
        let (a, b, m) = f.paths[i];
        let mut v = vec![0; f.space.dim];
        for &(j, x) in &f.terms[a..b] {
            v[j] += m * x;
        }
        v
    };
    for (j, &i) in f.basis.iter().enumerate() {
        let mut v = vec![0; f.space.dim];
        v[j] = 1;
        assert_eq!(expand(i), v);
    }
    for i in 0..p.len() {
        let (c, d) = p.get(i);
        let (c, d) = (c as i64, d as i64);
        let x = expand(i);
        let y = expand(p.index(d, -c));
        let z = expand(p.index(d, -c - d));
        let w = expand(p.index(-c - d, c));
        let eta = expand(p.index(-c, d));
        for j in 0..x.len() {
            assert_eq!(x[j] + y[j], 0, "sigma {n} {sign} {i}");
            assert_eq!(x[j] + z[j] + w[j], 0, "tau {n} {sign} {i}");
            if sign != 0 {
                assert_eq!(x[j], i64::from(sign) * eta[j], "eta {n} {sign} {i}");
            }
        }
    }
}

#[test]
fn paths() {
    for n in (1..=160).chain([210, 325, 343, 512, 729, 1155, 1729]) {
        for sign in [0, 1, -1] {
            row(n, sign);
        }
    }
}

fn mat(n: u64, s: i32, q: u64) -> Vec<Vec<u64>> {
    farey_hecke(n, s, q, &mut Free)
        .unwrap()
        .into_iter()
        .map(|r| r.into_iter().map(|x| x.rem_euclid(67108859) as u64).collect())
        .collect()
}

#[test]
fn sage_rows() {
    // Sage 10.10: list(ModularSymbols(N,2,sign).hecke_matrix(q).charpoly()).
    for (n, s, q, poly) in [
        (1, 0, 2, vec![1]),
        (2, 1, 2, vec![-1, 1]),
        (3, 1, 3, vec![-1, 1]),
        (4, 0, 2, vec![0, -1, 1]),
        (9, 1, 2, vec![9, -6, 1]),
        (9, -1, 2, vec![3, 1]),
        (11, 0, 2, vec![-12, -8, 1, 1]),
        (13, 1, 3, vec![-4, 1]),
        (25, -1, 2, vec![1, 0, 1]),
        (37, -1, 3, vec![-3, 2, 1]),
        (25, -1, 5, vec![0, 0, 1]),
        (37, 1, 37, vec![1, -1, -1, 1]),
        (49, 1, 7, vec![0, 0, 0, 0, -1, 1]),
        (65, -1, 5, vec![1, 1, -2, -2, 1, 1]),
    ] {
        let want: Vec<_> = poly.into_iter().map(|x: i64| x.rem_euclid(67108859) as u64).collect();
        assert_eq!(linalg::charpoly(mat(n, s, q), 67108859), want, "{n} {s} {q}");
    }
}

#[test]
fn commute() {
    for (n, q, p) in [(25, 5, 2), (27, 3, 5), (65, 13, 3), (91, 7, 2), (210, 2, 11)] {
        for s in [0, 1, -1] {
            let (u, t) = (farey_hecke(n, s, q, &mut Free).unwrap(), farey_hecke(n, s, p, &mut Free).unwrap());
            for i in 0..u.len() {
                for j in 0..u.len() {
                    let entry: i64 = (0..u.len()).map(|k| u[i][k] * t[k][j] - t[i][k] * u[k][j]).sum();
                    assert_eq!(entry, 0, "N={n} sign={s} ({i},{j})");
                }
            }
        }
    }
}

#[test]
fn errors() {
    assert!(farey_space(0, 1, &mut Free).is_err());
    assert!(farey_space(7, 2, &mut Free).is_err());
    assert!(farey_hecke(11, 1, 4, &mut Free).is_err());
    assert!(farey_space(u64::MAX, 0, &mut Free).is_err());
}

#[path = "../examples/farey.rs"]
mod oracle;

#[test]
fn proven() {
    for n in [1, 2, 3, 4, 11, 13, 25, 65, 91] {
        oracle::dimensions(n);
        for s in [-1, 0, 1] {
            for q in [2, 3, 5] {
                oracle::polynomial(n, s, q);
            }
        }
    }
}

#[test]
#[ignore = "full exact polynomial grid: also run by the farey example"]
fn full_grid() {
    oracle::grid();
}

#[test]
fn compact_tables_agree_with_normalization() {
    use sagebrush_modsym::p1::{normalize, normalize_with_scalar};
    for n in (1..=64).chain([72, 90, 105, 169]) {
        let p = P1List::new(n);
        for c in 0..n {
            for d in 0..n {
                if let Some(pair) = normalize(n, c, d) {
                    let i = p.index(c as i64, d as i64);
                    assert_eq!(p.get(i), pair);
                    let (_, _, unit) = normalize_with_scalar(n, c, d).unwrap();
                    assert_eq!(p.index_scalar(c as i64, d as i64), (i, unit));
                }
            }
        }
    }
}

/// A refused admission is the op's error, before its tables are allocated.
#[test]
fn refused_admission() {
    struct Refuse;
    impl sagebrush_modsym::hecke_q::Admit for Refuse {
        fn admit(&mut self, _work: u64, bytes: u64) -> Result<(), String> {
            Err(format!("{bytes} bytes refused"))
        }
    }
    for e in [
        farey_space(389, 1, &mut Refuse).err(),
        farey_coordinates(5077, 0, &mut Refuse).map(|_| ()).err(),
        farey_hecke(37, -1, 2, &mut Refuse).map(|_| ()).err(),
    ] {
        assert!(matches!(e, Some(sagebrush_modsym::farey::Error::Refused(_))), "{e:?}");
    }
}

#[test]
fn printed_basis() {
    // Sage 10.10: ModularSymbols(n, 2, sign).manin_basis().
    for (n, sign, expected) in [
        (1, 0, vec![]),
        (11, 0, vec![1, 9, 10]),
        (25, -1, vec![26, 28]),
        (37, 1, vec![1, 30, 33]),
        (65, -1, vec![71, 74, 78, 79, 81]),
        (91, 1, vec![1, 92, 98, 99, 100, 101, 105, 108, 109, 111]),
        (169, 1, vec![1, 121, 139, 140, 149, 152, 154, 160, 165, 170, 176, 177, 178, 179, 180]),
    ] {
        let f = farey_coordinates(n, sign, &mut Free).unwrap();
        assert_eq!(f.sage_basis(sign, &mut Free).unwrap(), expected, "{n} {sign}");
    }
}

#[test]
fn integer_charpoly() {
    use sagebrush_arith::{nmod::Modulus, zmat::{charpoly, ZMat}};
    use sagebrush_bigint::BigInt;
    use sagebrush_modsym::{general::Character, general_exact};

    // Sage 10.10, ModularSymbols(N, 2, 1).hecke_matrix(2).charpoly().list().
    let rows: Vec<_> = include_str!("fixtures/farey_charpoly.txt")
        .lines()
        .map(|r| {
            let (n, c) = r.split_once(' ').unwrap();
            (n.parse::<u64>().unwrap(), Some(c))
        })
        .collect();
    assert_eq!(rows.len(), 30);
    let more = [166, 187, 210, 225, 256, 299, 310, 343, 385, 432, 527, 609, 625, 729, 819, 997, 1001, 1155, 1297, 1500];
    for (n, fixture) in rows.into_iter().chain(more.map(|n| (n, None))) {
        let rows = farey_hecke(n, 1, 2, &mut Free).unwrap();
        let a = ZMat::from_rows(rows.into_iter().map(|r| r.into_iter().map(BigInt::from).collect()).collect());
        let got = charpoly(&a);
        let exact = general_exact::exact_charpoly(n, 2, &Character::trivial(n), 1, 2).unwrap();
        let want: Vec<_> = exact.coeffs.into_iter().map(|mut c| c.remove(0)).collect();
        assert_eq!(got, want, "N={n}");
        if let Some(c) = fixture {
            assert_eq!(got.iter().map(ToString::to_string).collect::<Vec<_>>().join(","), c, "N={n}");
        } else {
            let b = a.reduce(&Modulus::new(67108859));
            assert_eq!(b.charpoly(), b.charpoly_hessenberg(), "N={n}");
        }
    }
}
