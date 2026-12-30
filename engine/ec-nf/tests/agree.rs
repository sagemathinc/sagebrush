//! Over Q, the field of degree 1 at p against sagebrush-ec-local's own Zp; over quadratic and cubic fields, the
//! same data for other equations of the same curve.
use sagebrush_bigint::BigInt;
use sagebrush_ec_local::zp::Zp;
use sagebrush_ec_local::{local_data, Model};
use sagebrush_ec_nf::{all_local_data, conductor_norm, local_data_at, tate_at, Curve};
use sagebrush_nf::{Elt, Field};

struct Gen(u64);
impl Gen {
    fn rnd(&mut self, n: u64) -> i64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 33) % n) as i64
    }
}

fn field(f: &[i64]) -> Field {
    Field::new(&f.iter().map(|&c| BigInt::from(c)).collect::<Vec<_>>()).unwrap()
}

#[test]
fn over_q_as_zp() {
    let k = field(&[0, 1]);
    let mut g = Gen(1);
    let mut seen = 0;
    for p in [2u64, 3, 5, 7, 11] {
        let q = &k.primes_above(p).unwrap()[0];
        let z = Zp::new(p);
        for _ in 0..3000 {
            let c: Vec<i64> = [1u32, 2, 3, 4, 6].iter().map(|&w| (g.rnd(7) - 3) * (p as i64).pow(g.rnd(w as u64 + 2) as u32)).collect();
            let a: Curve = c.iter().map(|&x| k.int(x)).collect::<Vec<_>>().try_into().unwrap();
            let ours = local_data_at(&k, q, &a).unwrap();
            let theirs = local_data(&z, &Model(c.map_or_vec()));
            assert_eq!(ours, theirs, "p = {p}, {c:?}");
            seen += ours.is_some() as u32;
        }
    }
    assert!(seen > 10000);
}

trait V {
    fn map_or_vec(&self) -> [BigInt; 5];
}
impl V for Vec<i64> {
    fn map_or_vec(&self) -> [BigInt; 5] {
        std::array::from_fn(|i| BigInt::from(self[i]))
    }
}

#[test]
fn other_equations() {
    let mut g = Gen(7);
    for f in [&[1i64, 0, 1][..], &[-5, 0, 1], &[3, 0, 1], &[-2, 0, 0, 1], &[-8, -2, -1, 1]] {
        let k = field(f);
        let n = k.degree();
        let el = |g: &mut Gen, r: u64| Elt::from_i64(&(0..n).map(|_| g.rnd(2 * r + 1) - r as i64).collect::<Vec<_>>());
        for _ in 0..150 {
            let a: Curve = std::array::from_fn(|i| k.mul_int(&el(&mut g, 2), &BigInt::from(6i64.pow(g.rnd([2, 3, 3, 4, 5][i]) as u32))));
            // (a prime factor >= 2^32 is not on the fast route: skipped)
            let Ok(Some(bad)) = all_local_data(&k, &a) else { continue };
            // x = X + r, y = Y + sX + t
            let (r, s, t) = (el(&mut g, 3), el(&mut g, 3), el(&mut g, 3));
            let b = Model(a.clone()).change(&sagebrush_ec_nf::At::new(&k, &k.primes(2).unwrap()[0]).unwrap(), &r, &s, &t).0;
            // and a_i u^i for u = 6
            let c: Curve = std::array::from_fn(|i| k.mul_int(&a[i], &BigInt::from(6i64.pow([1, 2, 3, 4, 6][i]))));
            // (which primes are listed, and the number of divisions, belong to the equation; the bad primes and their
            // data don't, nor does the conductor)
            let strip = |v: Vec<sagebrush_ec_nf::AtPrime>| v.into_iter().filter(|x| x.data.f > 0).map(|mut x| { x.data.rounds = 0; x }).collect::<Vec<_>>();
            for m in [&b, &c] {
                let other = all_local_data(&k, m).unwrap().unwrap();
                assert_eq!(conductor_norm(&other), conductor_norm(&bad));
                assert_eq!(strip(other), strip(bad.clone()), "{f:?} {a:?}");
            }
            // the minimal model reached has the minimal discriminant
            for x in &bad {
                let q = &k.primes(x.p).unwrap()[x.index];
                let (d, mm) = tate_at(&k, q, &a).unwrap().unwrap();
                assert_eq!(d, x.data);
                assert_eq!(q.valuation(&k, &sagebrush_ec_nf::discriminant(&k, &mm.model.0)), Some(d.v_disc));
            }
            assert!(conductor_norm(&bad) >= BigInt::from(1));
        }
    }
}
