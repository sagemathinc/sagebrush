//! Fixed numbers.  `fixed.txt` is written by check/make_fixed.py, which computes every sign and every sum and product
//! in exact Python integers and shares nothing with `src/`; the format is described there.
use predicates::stages::*;
use predicates::*;

const TABLE: &str = include_str!("fixed.txt");

/// (kind, name, arguments, answers) of each line
fn lines() -> impl Iterator<Item = (&'static str, &'static str, Vec<&'static str>, Vec<&'static str>)> {
    TABLE.lines().map(|l| {
        let (head, out) = l.split_once('|').unwrap();
        let mut head = head.split_whitespace();
        (head.next().unwrap(), head.next().unwrap(), head.collect(), out.split_whitespace().collect())
    })
}

fn double(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap())
}

fn points<const D: usize, T: Copy>(v: &[T]) -> Vec<[T; D]> {
    v.chunks(D).map(|c| std::array::from_fn(|i| c[i])).collect()
}

/// Every `f64` predicate: sign, deciding stage, each stage alone, and all rows once more as one batch.
#[test]
fn signs_and_stages_f64() {
    let mut total = 0;
    macro_rules! go {
        ($name:literal, $d:literal, $f:ident $staged:ident $batch:ident $a:ident $b:ident $c:ident $i:ident, $($k:literal)*) => {
            let (mut rows, mut want) = (Vec::new(), Vec::new());
            for (kind, name, args, out) in lines() {
                if (kind, name) != ("f", $name) {
                    continue;
                }
                let p = points::<$d, f64>(&args.iter().map(|h| double(h)).collect::<Vec<_>>());
                let sign: i8 = out[0].parse().unwrap();
                assert_eq!($f($(&p[$k]),*), Ok(sign), "{name} {args:?}");
                let (s, stage) = $staged($(&p[$k]),*).unwrap();
                assert_eq!((s, format!("{stage:?}").as_str()), (sign, out[1]), "{name} {args:?}");
                let alone = [$a($(&p[$k]),*), $b($(&p[$k]),*), $c($(&p[$k]),*), $i($(&p[$k]),*)];
                let expect: [Option<i8>; 4] = std::array::from_fn(|j| out[2 + j].parse().ok());
                assert_eq!(alone, expect, "stages of {name} {args:?}");
                rows.push(p);
                want.push(sign);
            }
            for s in [-1, 0, 1] {
                assert!(want.contains(&s));
            }
            total += rows.len();
            $(let _ = $k;)*
            let col = |k: usize| rows.iter().map(|p| p[k]).collect::<Vec<_>>();
            assert_eq!($batch($(&col($k)),*, &mut || false), Ok(want));
        };
    }
    go!("orient2d", 2, orient2d orient2d_staged orient2d_batch
        filter_orient2d translated_orient2d expansion_orient2d integer_orient2d, 0 1 2);
    go!("orient3d", 3, orient3d orient3d_staged orient3d_batch
        filter_orient3d translated_orient3d expansion_orient3d integer_orient3d, 0 1 2 3);
    go!("incircle", 2, incircle incircle_staged incircle_batch
        filter_incircle translated_incircle expansion_incircle integer_incircle, 0 1 2 3);
    go!("insphere", 3, insphere insphere_staged insphere_batch
        filter_insphere translated_insphere expansion_insphere integer_insphere, 0 1 2 3 4);
    assert_eq!(total, lines().filter(|l| l.0 == "f").count());
    assert!(total > 900);
}

#[test]
fn signs_i64() {
    let mut total = 0;
    macro_rules! go {
        ($name:literal, $d:literal, $f:ident $batch:ident, $($k:literal)*) => {
            let (mut rows, mut want) = (Vec::new(), Vec::new());
            for (kind, name, args, out) in lines() {
                if (kind, name) == ("i", $name) {
                    let p = points::<$d, i64>(&args.iter().map(|v| v.parse().unwrap()).collect::<Vec<_>>());
                    let sign: i8 = out[0].parse().unwrap();
                    assert_eq!($f($(&p[$k]),*), sign, "{name} {args:?}");
                    rows.push(p);
                    want.push(sign);
                }
            }
            total += rows.len();
            let col = |k: usize| rows.iter().map(|p| p[k]).collect::<Vec<_>>();
            assert_eq!($batch($(&col($k)),*, &mut || false), Ok(want));
        };
    }
    go!("orient2d", 2, orient2d_i64 orient2d_i64_batch, 0 1 2);
    go!("orient3d", 3, orient3d_i64 orient3d_i64_batch, 0 1 2 3);
    go!("incircle", 2, incircle_i64 incircle_i64_batch, 0 1 2 3);
    go!("insphere", 3, insphere_i64 insphere_i64_batch, 0 1 2 3 4);
    assert_eq!(total, lines().filter(|l| l.0 == "i").count());
    assert!(total > 250);
}

/// The exact sum of doubles in units of 2^-1074: 40 digits to the base 2^56 with signs, then carried through.
fn exact(v: &[f64]) -> [i128; 40] {
    let mut d = [0i128; 40];
    for &x in v {
        let b = x.to_bits();
        let (ex, fr) = ((b >> 52 & 0x7ff) as usize, i128::from(b & ((1 << 52) - 1)));
        let (m, sh) = if ex == 0 { (fr, 0) } else { (fr | 1 << 52, ex - 1) };
        let m = (if x < 0.0 { -m } else { m }) << (sh % 56);
        d[sh / 56] += m & ((1 << 56) - 1);
        d[sh / 56 + 1] += m >> 56;
    }
    for i in 0..39 {
        d[i + 1] += d[i] >> 56;
        d[i] &= (1 << 56) - 1;
    }
    d
}

/// Highest and lowest set bit, in units of 2^-1074.
fn ends(x: f64) -> (u32, u32) {
    let b = x.to_bits();
    let (ex, fr) = ((b >> 52 & 0x7ff) as u32, b & ((1 << 52) - 1));
    let (m, sh) = if ex == 0 { (fr, 0) } else { (fr | 1 << 52, ex - 1) };
    (sh + 63 - m.leading_zeros(), sh + m.trailing_zeros())
}

/// Sums, differences and products of expansions: value, sign, order, no overlap, and the reason of each refusal.
#[test]
fn expansion_values() {
    let mut total = 0;
    for (_, op, args, out) in lines().filter(|l| l.0 == "e") {
        let cut = args.iter().position(|a| *a == ";").unwrap();
        let list = |a: &[&str]| a.iter().map(|h| double(h)).collect::<Vec<_>>();
        let x = Expansion::from_components(&list(&args[..cut]));
        let y = Expansion::from_components(&list(&args[cut + 1..])).unwrap();
        let got = match op {
            "make" => x,
            "add" => x.unwrap().add(&y),
            "sub" => x.unwrap().sub(&y),
            "mul" => x.unwrap().mul(&y),
            _ => unreachable!(),
        };
        total += 1;
        match got {
            Err(e) => assert_eq!([format!("{e:?}").as_str()], out[..], "{op} {args:?}"),
            Ok(e) => {
                assert_eq!(e.sign().to_string(), out[0], "{op} {args:?}");
                assert_eq!(exact(e.components()), exact(&list(&out[1..])), "{op} {args:?}");
                assert!(e.components().iter().all(|&c| c != 0.0 && c.abs() < 2f64.powi(990)));
                assert!(e.components().windows(2).all(|w| ends(w[0]).0 < ends(w[1]).1), "overlap: {op} {args:?}");
            }
        }
    }
    assert!(total > 200);
}

/// Every batch form: length, cancelling and its rhythm, the row of a bad coordinate, the empty batch.
#[test]
fn batch_forms() {
    assert_eq!((CANCEL_STRIDE, MAX_COMPONENTS), (1024, 1 << 30));
    let n = 2049; // three times asked: before rows 0, 1024 and 2048
    macro_rules! go {
        ($batch:ident, $t:ty, $d:literal, $m:literal, $sign:literal, $p:expr, $bad:expr, $($k:literal)*) => {
            let p: [[$t; $d]; $m] = $p;
            let v = p.map(|q| vec![q; n]);
            let mut asked = 0;
            assert_eq!($batch($(&v[$k]),*, &mut || { asked += 1; false }), Ok(vec![$sign; n]));
            assert_eq!(asked, 3);
            for at in 1..=3 {
                let mut asked = 0;
                let got = $batch($(&v[$k]),*, &mut || { asked += 1; asked == at });
                assert_eq!((got, asked), (Err(BatchError::Cancelled), at));
            }
            asked = 0;
            assert_eq!($batch($(&v[$k][..1024]),*, &mut || { asked += 1; false }), Ok(vec![$sign; 1024]));
            assert_eq!(asked, 1);
            assert_eq!($batch($(&v[$k][..0]),*, &mut || false), Ok(vec![]));
            for short in 0..$m {
                let len = |k: usize| if k == short { n - 1 } else { n };
                assert_eq!($batch($(&v[$k][..len($k)]),*, &mut || false), Err(BatchError::LengthMismatch));
            }
            let bad: Option<$t> = $bad;
            if let Some(x) = bad {
                for (k, row) in [(0, 0), ($m - 1, 1023), (1, 1024), (0, 2048)] {
                    let mut w = v.clone();
                    w[k][row][$d - 1] = x;
                    w[0][2048][0] = x;
                    assert_eq!($batch($(&w[$k]),*, &mut || false), Err(BatchError::NonFinite { row }));
                }
            }
        };
    }
    let nan = Some(f64::NAN);
    go!(orient2d_batch, f64, 2, 3, 1, [[0., 0.], [1., 0.], [0., 1.]], nan, 0 1 2);
    go!(orient2d_i64_batch, i64, 2, 3, 1, [[0, 0], [1, 0], [0, 1]], None, 0 1 2);
    go!(orient3d_batch, f64, 3, 4, 1, [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.], [0., 0., -1.]], nan, 0 1 2 3);
    go!(orient3d_i64_batch, i64, 3, 4, 1, [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, -1]], None, 0 1 2 3);
    go!(incircle_batch, f64, 2, 4, -1, [[1., 0.], [0., 1.], [-1., 0.], [0., -2.]], nan, 0 1 2 3);
    go!(incircle_i64_batch, i64, 2, 4, -1, [[1, 0], [0, 1], [-1, 0], [0, -2]], None, 0 1 2 3);
    go!(insphere_batch, f64, 3, 5, 1, [[0., 0., 0.], [4., 0., 0.], [0., 4., 0.], [0., 0., -4.], [1., 1., -1.]], nan, 0 1 2 3 4);
    go!(insphere_i64_batch, i64, 3, 5, 1, [[0, 0, 0], [4, 0, 0], [0, 4, 0], [0, 0, -4], [1, 1, -1]], None, 0 1 2 3 4);
}

/// NaN and infinity: an error from every `*_staged`, no answer from any stage.
#[test]
fn nonfinite_in_stages() {
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for k in 0..15 {
            let mut x = [1.0, 2.0, 5.0, 3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0, 5.0, 3.0, 5.0, 8.0];
            x[k] = bad;
            let (p, q) = (points::<2, f64>(&x[..14]), points::<3, f64>(&x));
            macro_rules! go {
                ($p:ident, $n:literal, $staged:ident $a:ident $b:ident $c:ident $i:ident, $($k:literal)*) => {
                    if k < $n {
                        assert_eq!($staged($(&$p[$k]),*), Err(NonFinite));
                        assert_eq!([$a($(&$p[$k]),*), $b($(&$p[$k]),*), $c($(&$p[$k]),*), $i($(&$p[$k]),*)], [None; 4]);
                    }
                };
            }
            go!(p, 6, orient2d_staged filter_orient2d translated_orient2d expansion_orient2d integer_orient2d, 0 1 2);
            go!(q, 12, orient3d_staged filter_orient3d translated_orient3d expansion_orient3d integer_orient3d, 0 1 2 3);
            go!(p, 8, incircle_staged filter_incircle translated_incircle expansion_incircle integer_incircle, 0 1 2 3);
            go!(q, 15, insphere_staged filter_insphere translated_insphere expansion_insphere integer_insphere, 0 1 2 3 4);
        }
    }
}

/// SPEC.md section 7: the limit 2^990 holds for the components, also when the sum is just below it.
#[test]
fn sum_just_below_the_limit_is_refused() {
    let h = 2f64.powi(989);
    assert_eq!(Expansion::from_components(&[h, h, -1.0]).unwrap_err(), ExpansionError::OutsideWindow);
    let ok = Expansion::from_components(&[h, h - 2f64.powi(937), -1.0]).unwrap();
    assert_eq!(ok.sign(), 1);
}

#[test]
fn messages() {
    assert_eq!(NonFinite.to_string(), "a coordinate is NaN or infinite");
    assert_eq!(BatchError::LengthMismatch.to_string(), "the point arrays differ in length");
    assert_eq!(BatchError::NonFinite { row: 7 }.to_string(), "a coordinate of row 7 is NaN or infinite");
    assert_eq!(BatchError::Cancelled.to_string(), "cancelled");
    assert_eq!(BatchError::OutOfMemory.to_string(), "out of memory");
    assert_eq!(ExpansionError::NonFinite.to_string(), "a component is NaN or infinite");
    assert_eq!(ExpansionError::OutsideWindow.to_string(), "outside the exponent window of expansion arithmetic");
    assert_eq!(ExpansionError::TooLong.to_string(), "too many components");
}

/// SPEC.md section 8: a thread with 1 MiB of stack is enough for every stage, also in a debug build.
#[test]
fn a_small_stack_is_enough() {
    let run = || {
        let p = [[0.3, 0.1, 0.7], [1e-40, 0.9, 0.2], [0.5, 1e-45, 0.6], [0.8, 0.4, 1e-30], [0.2, 0.6, 0.1]];
        let q = p.map(|q| q.map(|v: f64| v * 1e300));
        let s = integer_insphere(&p[0], &p[1], &p[2], &p[3], &p[4]);
        assert_eq!(expansion_insphere(&p[0], &p[1], &p[2], &p[3], &p[4]), s);
        let tiny = [5e-324, 0.0, -5e-324];
        let huge = [f64::MAX, f64::MAX, f64::MAX];
        assert_eq!(integer_insphere(&huge, &tiny, &huge, &q[3], &q[4]), Some(0));
    };
    std::thread::Builder::new().stack_size(1 << 20).spawn(run).unwrap().join().unwrap();
}
