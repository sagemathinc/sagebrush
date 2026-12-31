//! Fixed numbers for every public function and every output field, each with the options that change it.
//! The right answers in fixed/values.rs come from check/fixed.py: 60 digits or exact fractions, from the definitions in
//! SPEC.md, without this crate. None of them is a published value; a few small ones are by hand and say so.
mod common;
#[path = "fixed/values.rs"]
mod values;
use choose_k::*;
use common::*;
use std::fmt::Debug;
use values::*;

/// Equal to `tol`, relative above 1 and absolute below. Reference data get 1e-13: the entries go up to 33.
fn same(got: &[f64], want: &[f64], tol: f64, what: &str) {
    assert_eq!(got.len(), want.len(), "{what}: length");
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= tol * w.abs().max(1.0), "{what}[{i}]: {g:?}, right is {w:?}");
    }
}
fn some(got: &[Option<f64>], want: &[Option<f64>], what: &str) {
    assert_eq!(got.iter().map(Option::is_some).collect::<Vec<_>>(), want.iter().map(Option::is_some).collect::<Vec<_>>(), "{what}");
    let f = |v: &[Option<f64>]| v.iter().flatten().copied().collect::<Vec<_>>();
    same(&f(got), &f(want), 1e-15, what);
}
fn matrix(p: usize, x: &[f64]) -> Matrix {
    Matrix::new(x.len() / p, p, x.to_vec()).unwrap()
}
fn own<T: Clone>(v: &[&[T]]) -> Vec<Vec<T>> {
    v.iter().map(|r| r.to_vec()).collect()
}
fn runs<'a>(items: &[&'a [u32]], labels: &[&'a [u32]]) -> Vec<Run<'a>> {
    items.iter().zip(labels).map(|(i, l)| Run { items: i, labels: l }).collect()
}

const SCHEMES: [Scheme; 2] = [Scheme::Ranges, Scheme::PrincipalAxes];

#[test]
fn matrix_and_dispersion() {
    let x = matrix(3, X);
    assert_eq!((x.rows(), x.cols(), x.data()), (7, 3, X));
    let s = x.select(&[6, 0, 6]).unwrap();
    assert_eq!((s.rows(), s.cols()), (3, 3));
    assert_eq!(s.data(), [20.6, 21.2, 3.3, 12.5, -3.1, 0.7, 20.6, 21.2, 3.3]);
    assert_eq!(x.select(&[0, 7]), Err(Error::BadIndex(7)));
    assert!(matches!(x.select(&[]), Err(Error::Empty(_))));
    for (k, l) in LABELS.iter().enumerate() {
        let (w, used) = within_dispersion(&x, l, &go).unwrap();
        assert_eq!((used, w.exp2, w.is_zero()), (USED[k], W_EXP2[k], false));
        same(&[w.value() / W[k], w.mant * 2f64.powi(w.exp2) / W[k], w.ln()], &[1.0, 1.0, LN_W[k]], 1e-15, "W");
    }
    let zero = Dispersion { mant: 0.0, exp2: 3 };
    assert_eq!((zero.is_zero(), zero.value(), zero.ln()), (true, 0.0, f64::NEG_INFINITY));
    assert_eq!(Dispersion { mant: 3.0, exp2: -2 }.value(), 0.75);
    // The largest entry allowed is 2^900.
    let top = 2f64.powi(900);
    assert!(Matrix::new(1, 2, vec![top, -top]).is_ok());
    let above = f64::from_bits(top.to_bits() + 1);
    assert_eq!(Matrix::new(2, 2, vec![0.0, 0.0, 0.0, -above]), Err(Error::BadValue(1, 1)));
}

#[test]
fn reference_boxes_and_data() {
    let x = matrix(3, X);
    let a = Reference::new(&x, Scheme::Ranges, &go).unwrap();
    assert_eq!(a.bounds(), (LO_A, HI_A, 0));
    assert!(a.axes().is_empty() && a.mean().is_empty());
    let b = Reference::new(&x, Scheme::PrincipalAxes, &go).unwrap();
    for (r, z) in [(&a, Z_A), (&b, Z_B)] {
        for (s, u) in U.iter().enumerate() {
            same(r.sample(u, s, &go).unwrap().data(), z[s], 1e-13, "reference data");
        }
    }
    // More rows than columns, more columns than rows, and an axis 1e9 times shorter than the first, which is kept.
    for (p, x, mean, axes, lo, hi, exp) in [
        (3, X, TALL_MEAN, TALL_AXES, TALL_LO, TALL_HI, TALL_EXP),
        (5, WIDE, WIDE_MEAN, WIDE_AXES, WIDE_LO, WIDE_HI, WIDE_EXP),
        (2, THIN, THIN_MEAN, THIN_AXES, THIN_LO, THIN_HI, THIN_EXP),
    ] {
        let r = Reference::new(&matrix(p, x), Scheme::PrincipalAxes, &go).unwrap();
        same(r.mean(), mean, 1e-15, "mean");
        same(r.axes(), axes, 1e-14, "axes");
        let (l, h, e) = r.bounds();
        assert_eq!(e, exp);
        same(l, lo, 1e-14, "lower ends");
        same(h, hi, 1e-14, "upper ends");
    }
    assert_eq!(a.sample(&[0.5; 20], 0, &go), Err(Error::Length("uniforms", 21, 20)));
    assert_eq!(a.sample(&[1.5; 21], 4, &go), Err(Error::BadDraw(4)));
    // No largest size: more than 1024 rows and columns, here with two axes.
    let mut wide = vec![0.0; 1100 * 1100];
    (wide[0], wide[1], wide[1100], wide[1101]) = (3.0, 4.0, -3.0, -4.0);
    (wide[2202], wide[3302]) = (1.0, -1.0);
    let r = Reference::new(&Matrix::new(1100, 1100, wide).unwrap(), Scheme::PrincipalAxes, &go).unwrap();
    assert_eq!(r.axes().len(), 2 * 1100);
    same(&r.axes()[..3], &[0.6, 0.8, 0.0], 1e-14, "first axis");
    let (l, h, e) = r.bounds();
    same(&[h[0] - l[0], h[1] - l[1]], &[10.0 / 2f64.powi(e), 2.0 / 2f64.powi(e)], 1e-14, "widths");
}

#[test]
fn gap_curve_from_labels_and_with_callbacks() {
    let x = matrix(3, X);
    let check = |g: &GapResult, scheme: Scheme| {
        let (ln, mean, gap, sd, s) = match scheme {
            Scheme::Ranges => (LN_REF_A, MEAN_A, GAP_A, SD_A, S_A),
            Scheme::PrincipalAxes => (LN_REF_B, MEAN_B, GAP_B, SD_B, S_B),
        };
        same(&g.w.iter().map(Dispersion::value).collect::<Vec<_>>(), W, 1e-15, "W");
        assert_eq!((&g.clusters_used[..], &g.short_refs[..]), (USED, SHORT));
        assert_eq!((g.curve.b, g.curve.stop, g.ln_w_ref.len()), (3, None, 3));
        g.ln_w_ref.iter().zip(ln).for_each(|(g, w)| same(g, w, 1e-14, "ln W*"));
        same(&g.curve.mean_ref, mean, 1e-14, "mean_ref");
        same(&g.curve.gap, gap, 1e-14, "Gap");
        same(&g.curve.sd, sd, 1e-14, "sd");
        same(&g.curve.s, s, 1e-14, "s");
    };
    for (scheme, z) in [(SCHEMES[0], Z_A), (SCHEMES[1], Z_B)] {
        let r = Reference::new(&x, scheme, &go).unwrap();
        let refs: Vec<_> = (0..3).map(|b| (r.sample(U[b], b, &go).unwrap(), own(REF_LABELS[b]))).collect();
        let a = gap_from_labels(&x, &own(LABELS), &refs, &go).unwrap();
        check(&a, scheme);
        let g = gap_statistic(
            &x,
            4,
            3,
            scheme,
            &mut |set, m, k| {
                same(m.data(), set.map_or(X, |b| z[b]), 1e-13, "data given to the callback");
                assert!(k > 1);
                Ok(set.map_or(LABELS, |b| REF_LABELS[b])[k - 1].to_vec())
            },
            &mut |b, u| {
                u.copy_from_slice(U[b]);
                Ok(())
            },
            &go,
        )
        .unwrap();
        check(&g, scheme);
        let c = gap_from_ln_w(LN_W, &own(if scheme == Scheme::Ranges { LN_REF_A } else { LN_REF_B })).unwrap();
        check(&GapResult { curve: c, ..g }, scheme);
    }
    let refuse = |b| gap_statistic(&x, 1, b, SCHEMES[0], &mut |_, _, _| Err("asked".into()), &mut |_, _| Err("draw".into()), &go);
    assert_eq!(refuse(usize::MAX), Err(Error::Callback("draw".into())));
}

#[test]
fn every_rule_on_one_curve() {
    // By hand. First maximum 1.0 at k = 3, largest 1.4 at k = 6.
    let gap = [0.0, 0.5, 1.0, 0.75, 0.875, 1.5, 1.25];
    let s = [2.0, 0.125, 0.5, 0.0, 0.25, 0.75, 0.0];
    for (rule, k) in [(Rule::Tibshirani, 2), (Rule::GlobalMax, 6), (Rule::FirstMax, 3), (Rule::GlobalSe, 3), (Rule::FirstSe, 2)] {
        assert_eq!(choose(&gap, &s, rule).unwrap(), Choice { k, status: Status::Qualified }, "{rule:?}");
    }
    let up = [0.0, 1.0, 1.5];
    for (rule, k, status) in [
        (Rule::Tibshirani, 2, Status::Qualified),
        (Rule::GlobalMax, 3, Status::MaxAtEnd),
        (Rule::FirstMax, 3, Status::MaxAtEnd),
        (Rule::GlobalSe, 2, Status::MaxAtEnd),
        (Rule::FirstSe, 2, Status::MaxAtEnd),
    ] {
        assert_eq!(choose(&up, &[0.0, 0.25, 0.5], rule).unwrap(), Choice { k, status }, "{rule:?}");
    }
    assert_eq!(choose(&up, &[0.0, 0.25, 0.25], Rule::Tibshirani).unwrap(), Choice { k: 3, status: Status::NoneQualified });
}

#[test]
fn k_means_labels_iterations_and_starts() {
    let x = matrix(2, P);
    for &(starts, max_iter, labels, iterations, converged) in KMEANS {
        let m = lloyd(&x, starts, max_iter, &go).unwrap();
        assert_eq!(m, KMeans { labels: labels.to_vec(), iterations, converged }, "{starts:?} {max_iter}");
    }
    // Many equal distances: the lowest index is taken.
    let g = matrix(2, GRID);
    for &(first, want) in MAXIMIN {
        assert_eq!(maximin_starts(&g, 7, first, &go).unwrap(), want);
    }
    assert_eq!(starts_from_uniforms(10, SHUFFLE_U).unwrap(), SHUFFLE);
    assert_eq!(starts_from_uniforms((1 << 22) + 2, &[0.5]).unwrap(), [(1 << 21) + 1]);
    // Largest entry above twice the smallest: taking 1 + e away would round and make the last two rows equal.
    let e = f64::EPSILON;
    let x = matrix(1, &[1.0 + e, 3.5, 3.5 + 2.0 * e]);
    assert_eq!(lloyd(&x, &[0, 1, 2], 9, &go).unwrap(), KMeans { labels: vec![0, 1, 2], iterations: 2, converged: true });
}

#[test]
fn consensus_matrix_and_its_summaries() {
    for q in 0..3 {
        let m = ConsensusMatrix::build(7, &runs(SETS, RUN_LABELS[0][q]), &go).unwrap();
        assert_eq!(m.items(), 7);
        let d = m.distribution(&go).unwrap();
        assert_eq!(d.values().iter().map(|(f, c)| (f.num, f.den, *c)).collect::<Vec<_>>(), VALUES[q]);
        assert_eq!((d.defined(), d.undefined()), DEFINED[q]);
        assert_eq!(d.ambiguous(Frac::new(1, 3), Frac::new(3, 4)).unwrap(), PAC[0][q]);
        assert_eq!(d.ambiguous(Frac::new(1, 10), Frac::new(9, 10)).unwrap(), PAC_USUAL[q]);
        let half = d.cdf(Frac::new(1, 2)).unwrap();
        assert_eq!(d.count_le(Frac::new(2, 4)).unwrap() as f64, (half * d.defined() as f64).round());
        same(&[half, d.area_printed(), d.area_step()], &[CDF[q], AREA_PRINTED[q], AREA_STEP[q]], 1e-15, "CDF and areas");
    }
    let m = ConsensusMatrix::build(7, &runs(SETS, RUN_LABELS[0][1]), &go).unwrap();
    let mut want = COUNTS.iter();
    for i in 0..7 {
        assert_eq!((m.get(i, i), m.get(i, 7)), (Some((1, 1)), None));
        for j in i + 1..7 {
            let c = *want.next().unwrap();
            assert_eq!((m.get(i, j), m.get(j, i)), ((c.1 > 0).then_some(c), (c.1 > 0).then_some(c)), "{i} {j}");
        }
    }
    let (cluster, item) = m.cluster_item(CUT, &go).unwrap();
    for (got, want, what) in [(cluster, CLUSTER, "cluster consensus"), (item.concat(), ITEM, "item consensus")] {
        some(&got.iter().map(|m| m.map(|m| m.mean)).collect::<Vec<_>>(), &want.iter().map(|m| m.map(|m| m.0)).collect::<Vec<_>>(), what);
        assert_eq!(got.iter().map(|m| m.map(|m| m.pairs)).collect::<Vec<_>>(), want.iter().map(|m| m.map(|m| m.1)).collect::<Vec<_>>());
    }
    assert_eq!(Frac::new(3, 8).value(), 0.375);
    assert_eq!(Frac::new(3, 8), Frac { num: 3, den: 8 });
}

#[test]
fn delta_and_the_suggested_k() {
    some(&delta(DELTA_IN, DeltaIndex::AsPrinted, false), DELTA_PRINTED, "as printed");
    some(&delta(DELTA_IN, DeltaIndex::AsPrinted, true), DELTA_PRINTED_MAX, "as printed, running maximum");
    some(&delta(DELTA_IN, DeltaIndex::Shifted, false), DELTA_SHIFTED, "shifted");
    some(&delta(DELTA_IN, DeltaIndex::Shifted, true), DELTA_SHIFTED_MAX, "shifted, running maximum");
    // By hand: 6/20, 5/20, 7/20.
    assert_eq!(suggest_k(&[(2, PAC[0][0]), (3, PAC[0][1]), (4, PAC[0][2])]), Ok(3));
}

#[test]
fn linkage_merges_heights_and_rounding() {
    let check = |m: &ConsensusMatrix, want: &[(usize, usize, Option<f64>)], exact: bool| {
        let p = average_linkage(m, 1, &go).unwrap();
        assert_eq!((p.exact, p.undefined_merges, p.labels.iter().max()), (exact, 0, Some(&0)));
        assert_eq!(p.merges.iter().map(|m| (m.a, m.b)).collect::<Vec<_>>(), want.iter().map(|m| (m.0, m.1)).collect::<Vec<_>>());
        some(&p.merges.iter().map(|m| m.height).collect::<Vec<_>>(), &want.iter().map(|m| m.2).collect::<Vec<_>>(), "heights");
    };
    let m = ConsensusMatrix::build(7, &runs(SETS, RUN_LABELS[0][1]), &go).unwrap();
    check(&m, MERGES, true);
    assert_eq!(average_linkage(&m, 3, &go).unwrap().labels, CUT);
    // Common denominator between 2^22 and 2^38, then above 2^45, where 1 - M is rounded to multiples of 2^-38.
    for (r, n, want, exact) in [(EXACT_RUNS, 8, EXACT_MERGES, true), (ROUNDED_RUNS, 9, ROUNDED_MERGES, false)] {
        let r: Vec<Run> = r.iter().map(|&(items, labels)| Run { items, labels }).collect();
        check(&ConsensusMatrix::build(n, &r, &go).unwrap(), want, exact);
    }
}

#[test]
fn sweep_and_calibration_fields() {
    let x = matrix(3, X);
    let sets = own(SETS);
    let ks = [2, 3, 4];
    let (u1, u2) = (Frac::new(1, 3), Frac::new(3, 4));
    let mut labels = |run: usize, m: &Matrix, k: usize| {
        assert_eq!(m, &x.select(SETS[run]).unwrap());
        Ok(RUN_LABELS[0][k - 2][run].to_vec())
    };
    for (q, s) in consensus_sweep(&x, &ks, &sets, u1, u2, &mut labels, &go).unwrap().iter().enumerate() {
        assert_eq!((s.k, s.pac), (ks[q], PAC[0][q]));
        same(&[s.area_printed, s.area_step], &[AREA_PRINTED[q], AREA_STEP[q]], 1e-15, "areas");
        let m = ConsensusMatrix::build(7, &runs(SETS, RUN_LABELS[0][q]), &go).unwrap();
        assert_eq!(consensus_for_k(&x, ks[q], &sets, &mut labels, &go).unwrap(), m);
        assert_eq!(s.distribution, m.distribution(&go).unwrap());
    }
    for (scheme, z) in [(SCHEMES[0], Z_A), (SCHEMES[1], Z_B)] {
        let c = calibrate(
            &x,
            &ks,
            &sets,
            (u1, u2),
            3,
            scheme,
            &mut |set, run, m, k| {
                let data = matrix(3, set.map_or(X, |b| z[b])).select(SETS[run]).unwrap();
                same(m.data(), data.data(), 1e-13, "rows given to the callback");
                Ok(RUN_LABELS[set.map_or(0, |b| b + 1)][k - 2][run].to_vec())
            },
            &mut |b, u| {
                u.copy_from_slice(U[b]);
                Ok(())
            },
            &go,
        )
        .unwrap();
        assert_eq!(c.len(), 3);
        for (q, c) in c.iter().enumerate() {
            assert_eq!((c.k, c.observed, c.at_most_observed), (ks[q], PAC[0][q], AT_MOST[q]));
            assert_eq!(c.null, (1..4).map(|b| PAC[b][q]).collect::<Vec<_>>());
            same(&[c.null_mean], &[NULL_MEAN[q]], 1e-15, "null_mean");
        }
    }
}

#[test]
fn messages_name_what_is_wrong() {
    fn is<E: std::error::Error + Debug>(e: E, want: &str) {
        assert_eq!(e.to_string(), want, "{e:?}");
    }
    is(Error::Empty("runs"), "runs: empty");
    is(Error::Length("labels", 3, 1), "labels: length 1, expected 3");
    is(Error::BadValue(1, 2), "row 1, column 2: not a finite number of size at most 2^900");
    is(Error::TooLarge("rows"), "too large: rows");
    is(Error::BadParameter("k"), "bad parameter: k");
    is(Error::BadIndex(7), "index 7 out of range");
    is(Error::TooManyClusters(2, 5), "5 different labels for k = 2");
    is(Error::ConflictingLabels(4, 6), "run 4: item 6 has two different labels");
    is(Error::BadDraw(3), "reference set 3: a draw is not in [0,1]");
    is(Error::EmptyCurve, "W_1 = 0 for the data or a reference set: there is no gap curve");
    is(Error::NoDefinedPair, "no pair of items was sampled together");
    is(Error::NoConvergence, "principal axes: no convergence");
    is(Error::Callback("no".into()), "callback: no");
    is(Error::Cancelled, "cancelled");
}
