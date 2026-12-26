//! Fixed answers, so that a changed constant, factor or sign shows without any other program.
//! The strings and the numbers come from check/fixed.py: the definitions of SPEC.md in rational numbers (real exponents: 50 digits), not from this crate.
//! One character per point: a capital is a core point of cluster A, B, ..., a small letter a border point, a dot noise.
mod common;
use common::all_ways;
use dbscan::*;

/// The same formula as in check/fixed.py.
fn data(n: i64, d: i64, m: i64) -> Vec<i64> {
    (0..n).flat_map(|k| (0..d).map(move |c| (k * k * 7 + k * (5 * c + 3) + (k * k * k) % (11 + c)) % m)).collect()
}
fn real(x: &[i64], unit: f64) -> Vec<f64> {
    x.iter().map(|&v| v as f64 * unit).collect()
}
fn whole() -> Vec<f64> {
    (0..60).map(|k| (k * 5 % 7 - 2) as f64).collect()
}
fn tenths() -> Vec<f64> {
    (0..60).map(|k| (k * 5 % 9 - 2) as f64 * 0.1).collect()
}

fn read(s: &str) -> Clustering {
    let labels: Vec<i64> = s.bytes().map(|b| if b == b'.' { -1 } else { (b.to_ascii_lowercase() - b'a') as i64 }).collect();
    let core = (0..s.len()).filter(|&i| s.as_bytes()[i].is_ascii_uppercase()).collect();
    let n_clusters = (labels.iter().max().unwrap() + 1) as usize;
    Clustering { labels, core, n_clusters }
}

/// Every search on 60 points.
fn see(d: i64, m: i64, unit: f64, p: Params, w: Option<&[f64]>, want: &str) {
    assert_eq!(all_ways(&real(&data(60, d, m), unit), d as usize, &p, w), read(want), "{p:?}");
}
fn par(metric: Metric, eps: f64, min_samples: usize) -> Params {
    Params { metric, ..Params::new(eps, min_samples) }
}

/// The example in the documentation of scikit-learn's DBSCAN (1.9.1): labels 0 0 0 1 1 -1.
#[test]
fn published_example() {
    let x = [1., 2., 2., 2., 2., 3., 8., 7., 8., 8., 25., 80.];
    let c = dbscan(&x, 6, 2, &Params::new(3.0, 2), None, &mut || false).unwrap();
    assert_eq!(c, Clustering { labels: vec![0, 0, 0, 1, 1, -1], core: vec![0, 1, 2, 3, 4], n_clusters: 2 });
}

#[test]
fn defaults() {
    let p = Params::new(0.5, 7);
    assert_eq!((p.eps, p.min_samples, p.metric, p.arithmetic, p.search), (0.5, 7, Metric::Euclidean, Arithmetic::Exact, Search::Auto));
}

#[test]
fn metrics_and_exponents() {
    see(2, 29, 1.0, par(Metric::Euclidean, 3.0, 4), None, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec.");
    see(2, 29, 1.0, par(Metric::Minkowski(2.0), 3.0, 4), None, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec.");
    see(2, 29, 1.0, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Euclidean, 3.0, 4) }, None, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec.");
    see(2, 29, 1.0, par(Metric::Euclidean, 5.0, 9), None, ".....AB..b..cba.bAc.bac.Aa.a.ca..CaaAab.bcc.a.A.b.accaaAAbCa");
    see(2, 29, 1.0, par(Metric::Minkowski(2.0), 5.0, 9), None, ".....AB..b..cba.bAc.bac.Aa.a.ca..CaaAab.bcc.a.A.b.accaaAAbCa");
    see(2, 29, 1.0, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Euclidean, 5.0, 9) }, None, ".....AB..b..cba.bAc.bac.Aa.a.ca..CaaAab.bcc.a.A.b.accaaAAbCa");
    see(2, 29, 1.0, par(Metric::Manhattan, 4.0, 4), None, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa");
    see(2, 29, 1.0, par(Metric::Minkowski(1.0), 4.0, 4), None, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa");
    see(2, 29, 1.0, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Manhattan, 4.0, 4) }, None, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa");
    see(2, 29, 1.0, par(Metric::Chebyshev, 2.0, 3), None, "dA.bBfC..CbADEFACFGA.fD.FHAF.gI..giHFhC.EG..FiFAE.FdgHFFF.gh");
    see(2, 29, 1.0, par(Metric::Minkowski(f64::INFINITY), 2.0, 3), None, "dA.bBfC..CbADEFACFGA.fD.FHAF.gI..giHFhC.EG..FiFAE.FdgHFFF.gh");
    see(2, 29, 1.0, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Chebyshev, 2.0, 3) }, None, "dA.bBfC..CbADEFACFGA.fD.FHAF.gI..giHFhC.EG..FiFAE.FdgHFFF.gh");
    see(3, 13, 1.0, par(Metric::Minkowski(3.0), 6.0, 9), None, "aAAaAaaAAAAAAaAAAAAaAAAAAAaAAAAaAAAAAAAAAAAAAaAAAAAAAAAAAAaA");
    see(2, 29, 1.0, par(Metric::Minkowski(1.5), 3.3, 4), None, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec.");
    see(3, 17, 1.0, par(Metric::Minkowski(2.5), 4.4, 4), None, "bAA.aAAAAbAAAAAaAAAAaacA.B.AAACAAAbcAAAA.aAaAaAAAA.AAcAAAAaA");
    see(2, 29, 1.0, par(Metric::Minkowski(2000.0), 2.0005, 3), None, "cb...fA..A.BCDfEAFGb.fC.FHeF.gI...iHfhA.D...FiFeD.Fc.HFFF.gh");
    see(9, 13, 1.0, par(Metric::Euclidean, 11.0, 4), None, ".AA.Aa.AAAAAAaAAAAaaAAaaAAAAAAa.AAAAAa.AAAAAA.aaAaaAaAaAAaaA");
    see(19, 13, 1.0, par(Metric::Euclidean, 17.5, 5), None, ".Aaa...AaA.AA.A.aa..AaAAA...Aaa..Aaaa...aAAa...AaAaA...a...a");
    see(9, 13, 1.0, par(Metric::Manhattan, 28.0, 4), None, ".AAaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAaAAAAAAAAAAAAAA");
    see(1, 211, 1.0, par(Metric::Euclidean, 3.0, 4), None, "d..A..eB.C...CBbbcD...A.f.C..EeeF.C...F..A.dCC...A.dF...C.fA");
}

#[test]
fn exact_and_rounded() {
    see(2, 29, 0.1, par(Metric::Euclidean, 0.5, 8), None, ".ba..AB..b..cBa.bAc.bac.Aa.a.ca...aAAab.bc..AbA.b.AccaaAAbCa");
    see(2, 29, 0.1, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Euclidean, 0.5, 8) }, None, ".ba..AB..b..cBa.bAc.bac.Aa.A.ca...aAAab.bc..AbA.b.AccaaAAbCa");
    see(2, 29, 0.1, par(Metric::Manhattan, 0.4, 3), None, "eA.BBCDb.D.AEFcADCEADcE.CCAC.EC..ECCcCD.FEe.CcCAFbCEECCCCFEC");
    see(2, 29, 0.1, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Manhattan, 0.4, 3) }, None, "AB.CCDEC.ECBAFdBEDABEdA.DDBD.AD..ADDdDEcFAa.DdDBFcDAADDDDFAD");
    see(2, 29, 0.1, par(Metric::Chebyshev, 0.2, 3), None, ".b....A..A.B.Cf.ADEB....Dh.F.eG...g...A.C...DgDbC.f..HdDD.eh");
    see(2, 29, 0.1, Params { arithmetic: Arithmetic::Rounded, ..par(Metric::Chebyshev, 0.2, 3) }, None, ".b....A..A.B.Cf.ADEB....Dh.F.eG...g...A.C...DgDbC.f..HdDD.eh");
    // Units far from 1: powers of two change no answer.
    for unit in [2f64.powi(-1000), 2f64.powi(-520), 2f64.powi(500), 2f64.powi(1000)] {
        for (metric, eps, min, want) in [

            (Metric::Euclidean, 3.0, 4, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec."),
            (Metric::Manhattan, 4.0, 4, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa"),
            (Metric::Chebyshev, 2.0, 3, "dA.bBfC..CbADEFACFGA.fD.FHAF.gI..giHFhC.EG..FiFAE.FdgHFFF.gh"),
            (Metric::Minkowski(1.5), 3.3, 4, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec."),
        ] {
            see(2, 29, unit, par(metric, eps * unit, min), None, want);
        }
    }
}

#[test]
fn weights() {
    let (whole, tenths) = (whole(), tenths());
    see(2, 29, 1.0, par(Metric::Euclidean, 4.0, 5), Some(&whole), "cA..be.b.dBACf.AdeCAD.C.EEAe.C..dc.EEedbFC..eaEAF.eCcEeeEFCE");
    see(2, 29, 1.0, par(Metric::Manhattan, 4.0, 3), Some(&whole), "AB..dB.dC.DBAEbB.bAB.bAFBBBb.Ab.GaBBBB.dEA.FbBBBE.BAABBBBEAB");
    see(2, 29, 1.0, par(Metric::Euclidean, 5.0, 1), Some(&tenths), ".aAAAAAAaaAaaAAAaAAaaAaAAAaAAaA..AAAAAaAaAAAaAAaaAAaAAaAAAAA");
    // All in one ball: the weights add up to 57.
    see(2, 29, 1.0, par(Metric::Euclidean, 100.0, 57), Some(&whole), "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    see(2, 29, 1.0, par(Metric::Euclidean, 100.0, 58), Some(&whole), "............................................................");
}

#[test]
fn integers() {
    let (whole, tenths) = (whole(), tenths());
    let see = |d, m, metric, num, den, min, w: Option<&[f64]>, want: &str| {
        for search in [Search::Auto, Search::Brute, Search::Tree] {
            let r = dbscan_int(&data(60, d, m), 60, d as usize, metric, IntRadius { num, den }, min, search, w, &mut || false);
            assert_eq!(r, Ok(read(want)), "{metric:?} {num}/{den} {search:?}");
        }
    };
    see(2, 29, IntMetric::Power(2), 9, 1, 4, None, ".d...bA..A.d.ebdABCD.b..B.dB.c...c..b.A.EC..B.BDE.B.c.BBBec.");
    see(2, 29, IntMetric::Power(2), 25, 1, 9, None, ".....AB..b..cba.bAc.bac.Aa.a.ca..CaaAab.bcc.a.A.b.accaaAAbCa");
    see(2, 29, IntMetric::Power(1), 4, 1, 4, None, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa");
    see(2, 29, IntMetric::Chebyshev, 2, 1, 3, None, "dA.bBfC..CbADEFACFGA.fD.FHAF.gI..giHFhC.EG..FiFAE.FdgHFFF.gh");
    see(3, 13, IntMetric::Power(3), 216, 1, 9, None, "aAAaAaaAAAAAAaAAAAAaAAAAAAaAAAAaAAAAAAAAAAAAAaAAAAAAAAAAAAaA");
    see(3, 13, IntMetric::Power(2), 77, 4, 5, None, "bAAaAcBAAaAAABAAAAccAAAAAAcAAAAbCAAAAAABAAAABCAAAAAABAAAABbA");
    see(3, 13, IntMetric::Chebyshev, 11, 4, 5, None, "..a.a..Aa.....AaaA..Aa.Aa..AAA...aaAAa...a.a..AaAAA..AaA....");
    see(2, 29, IntMetric::Power(2), 16, 1, 5, Some(&whole), "cA..be.b.dBACf.AdeCAD.C.EEAe.C..dc.EEedbFC..eaEAF.eCcEeeEFCE");
    see(2, 29, IntMetric::Power(2), 25, 1, 1, Some(&tenths), ".aAAAAAAaaAaaAAAaAAaaAaAAAaAAaA..AAAAAaAaAAAaAAaaAAaAAaAAAAA");
    // 2^64 - 1 apart; the squares of two such gaps don't fit in u128.
    let ends = [i64::MIN, i64::MIN, i64::MAX, i64::MAX];
    let far = |metric, num| dbscan_int(&ends, 2, 2, metric, IntRadius { num, den: 1 }, 2, Search::Tree, None, &mut || false).unwrap().n_clusters;
    assert_eq!(far(IntMetric::Power(2), u128::MAX), 0);
    assert_eq!(far(IntMetric::Chebyshev, u64::MAX as u128), 1);
    assert_eq!(far(IntMetric::Chebyshev, u64::MAX as u128 - 1), 0);
}

/// The Manhattan distances of the integer points, as a matrix and as lists.
#[test]
fn matrix_and_lists() {
    let x = data(60, 2, 29);
    let (whole, tenths) = (whole(), tenths());
    let m: Vec<f64> = (0..3600).map(|k| (0..2).map(|c| (x[k / 60 * 2 + c] - x[k % 60 * 2 + c]).abs()).sum::<i64>() as f64).collect();
    let (mut indptr, mut indices, mut dist) = (vec![0], vec![], vec![]);
    for i in 0..60 {
        for j in (0..60).filter(|&j| j != i && m[60 * i + j] <= 4.0) {
            indices.push(j);
            dist.push(m[60 * i + j]);
        }
        indptr.push(indices.len());
    }
    let bare = Graph { n: 60, indptr: &indptr, indices: &indices, distances: None };
    for (eps, min, w, want) in [

        (4.0, 4, None, "dA.BBACB.CBaDDAaCADACAD.AAAA.Da..DAAAACbDDd.AAAADbAdDAAAADDa"),
        (4.0, 3, Some(&whole[..]), "AB..dB.dC.DBAEbB.bAB.bAFBBBb.Ab.GaBBBB.dEA.FbBBBE.BAABBBBEAB"),
        (3.0, 3, None, "ed.AaBC..C.DEFbGCBHd.bE.BIgB.hJ..KjIbiC.Fk..BjBgFaBekIBBBFhi"),
        (3.0, 1, Some(&tenths[..]), ".....A........d..A...d.BaC.D..f..EFC.c...e.B..A...d.eC.aa..c"),
    ] {
        assert_eq!(dbscan_matrix(&m, 60, eps, min, w, &mut || false), Ok(read(want)));
        assert_eq!(dbscan_graph(&Graph { distances: Some((&dist, eps)), ..bare }, min, w, &mut || false), Ok(read(want)));
        if eps == 4.0 {
            assert_eq!(dbscan_graph(&bare, min, w, &mut || false), Ok(read(want)));
        }
    }
}

/// Two gaps equal to eps: the distance is eps 2^(1/p), so it is outside for every finite p; one gap is inside.
#[test]
fn large_exponents() {
    for p in [3.0, 512.0, 513.0, 2000.0, 1e6] {
        for eps in [1.0, 1.9, 1e-300, 1e300] {
            let see = |y| all_ways(&[0.0, 0.0, eps, y], 2, &par(Metric::Minkowski(p), eps, 2), None).n_clusters;
            assert_eq!((see(0.0), see(eps)), (1, 0), "{p} {eps}");
        }
    }
    // (0.9994^2000 + 0.9994^2000)^(1/2000) = 0.99974...; with 0.9998 it is 1.00014...
    let see = |y| all_ways(&[0.0, 0.0, y, y], 2, &par(Metric::Minkowski(2000.0), 1.0, 2), None).n_clusters;
    assert_eq!((see(0.9994), see(0.9998)), (1, 0));
    // 2^(-1/513) = 0.9986497..., 2^(-1/512) = 0.9986471...: between them the exponent 513 says near, and 512 would not.
    let see = |p| all_ways(&[0.0, 0.0, 0.998648, 0.998648], 2, &par(Metric::Minkowski(p), 1.0, 2), None).n_clusters;
    assert_eq!((see(513.0), see(512.0)), (1, 0));
}

/// x = 1 and a box of ten points from -2^-60 to 0: the difference to its far side rounds to 1, but the first point is outside.
#[test]
fn a_box_that_ends_just_outside() {
    let mut x = vec![0.0; 10];
    x[0] = -(2f64.powi(-60));
    x.extend([1.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0]);
    for metric in [Metric::Chebyshev, Metric::Manhattan, Metric::Euclidean] {
        // The ball of 1 has ten points, that of -2^-60 ten, those of the zeros eleven.
        assert_eq!(all_ways(&x, 1, &par(metric, 1.0, 11), None), read("aAAAAAAAAAa........."), "{metric:?}");
    }
}

/// Three squares of 1.49 units of 2^-1074 make 4.47 of them; each alone rounds to 1. The squares of eps are 4.4 and 4.5 units.
#[test]
fn squares_among_the_subnormal_numbers() {
    let unit = 2f64.powi(-537);
    let g = 1.49f64.sqrt() * unit;
    let see = |e: f64| all_ways(&[0.0, 0.0, 0.0, g, g, g], 3, &Params::new(e.sqrt() * unit, 2), None).n_clusters;
    assert_eq!((see(4.4), see(4.5)), (0, 1));
}

/// The edges of the grid's cells.
#[test]
fn cells() {
    // Exactly 1 apart, but two cells away from each other if a cell is shorter than 1.
    let y = 1.0 - 1.5 * 2f64.powi(-20);
    assert_eq!(all_ways(&[0.0, y, y + 1.0], 1, &Params::new(1.0, 2), None), read("AAA"));
    // Cell numbers around 2^21 in the second coordinate, with a side of eps.
    let mut x = vec![0.0, 0.0, 4194304.0, 4194304.0];
    for k in 0..40 {
        x.extend([1.5, 2097135.0 + k as f64]);
    }
    let want = format!("..{}", "A".repeat(40));
    assert_eq!(all_ways(&x, 2, &Params::new(1.0, 2), None), read(&want));
}

#[test]
fn messages() {
    for (e, want) in [
        (Error::Shape, "the lengths of the input don't fit together"),
        (Error::BadEps, "eps must be a finite number > 0"),
        (Error::BadMinSamples, "min_samples must be at least 1 (and at most 2^53 with weights)"),
        (Error::BadP, "the Minkowski exponent must be at least 1"),
        (Error::NonFinite(3), "the value at position 3 is not finite"),
        (Error::Negative(4), "the distance at position 4 is negative"),
        (Error::Asymmetric(1, 2), "the distances of (1, 2) and (2, 1) differ"),
        (Error::Diagonal(5), "the distance of point 5 to itself is not 0"),
        (Error::Duplicate(6, 7), "row 6 lists the neighbour 7 twice"),
        (Error::TooLarge, "the input is too large"),
        (Error::OutOfMemory, "not enough memory"),
        (Error::GridUnsupported, "the grid search can't be used for this input"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), want);
    }
}
