//! Fixed numbers computed in 60 digits (mpmath) or in fractions, by the definitions in SPEC.md, rounded to the nearest double (the spline, pchip and makima
//! in `filling` by SciPy 1.18.1, in doubles); none comes from src/.
//! Cases worked out by hand are in hand.rs.

use sagebrush_stats_small::*;

const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

/// Every element within `tol` of the largest one in magnitude (a small one, alone, within tol of itself).
#[track_caller]
fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    let top = want.iter().filter(|v| v.is_finite()).fold(0.0f64, |m, v| m.max(v.abs()));
    let top = if top == 0.0 { 1.0 } else { top };
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        let same = if w.is_finite() { (g - w).abs() <= tol * top } else { g.to_bits() == w.to_bits() || g.is_nan() && w.is_nan() };
        assert!(same, "element {i}: {g:e} for {w:e}");
    }
}

#[track_caller]
fn marks(got: &[bool], want: &[usize]) {
    assert_eq!((0..got.len()).filter(|&i| got[i]).collect::<Vec<_>>(), want);
}

#[test]
fn moving_windows() {
    let x = &[2.5, -1.25, 7.0, 3.5, 0.75, 11.0, 3.5, -4.0, 6.25];
    let z = &[2.5, NAN, 7.0, 3.5, 0.75, NAN, 3.5, -4.0, 6.25];
    let t: &[f64] = &[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 6.0, 7.0];
    near(&movmad(x, Window::Length(3.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[1.875, 3.75, 3.5, 2.75, 2.75, 2.75, 7.5, 2.75, 5.125], 1e-14);
    near(&movmedian(x, Window::Length(3.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[0.625, 2.5, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5, 1.125], 1e-14);
    near(&movmad(x, Window::Length(4.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[1.875, 3.75, 2.25, 2.375, 3.125, 1.375, 3.75, 3.75, 2.75], 1e-14);
    near(&movmedian(x, Window::Length(4.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[0.625, 2.5, 3.0, 2.125, 5.25, 3.5, 2.125, 4.875, 3.5], 1e-14);
    near(&movmad(x, Window::Around(2.0, 1.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[1.875, 3.75, 2.25, 2.375, 3.125, 1.375, 3.75, 3.75, 2.75], 1e-14);
    near(&movmedian(x, Window::Around(2.0, 1.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[0.625, 2.5, 3.0, 2.125, 5.25, 3.5, 2.125, 4.875, 3.5], 1e-14);
    near(&movmad(x, Window::Length(4.0), NanFlag::Include, Endpoints::Discard, None, Cancel::NEVER).unwrap(), &[2.25, 2.375, 3.125, 1.375, 3.75, 3.75], 1e-14);
    near(&movmedian(x, Window::Length(4.0), NanFlag::Include, Endpoints::Discard, None, Cancel::NEVER).unwrap(), &[3.0, 2.125, 5.25, 3.5, 2.125, 4.875], 1e-14);
    near(&movmad(x, Window::Length(4.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[NAN, NAN, 2.25, 2.375, 3.125, 1.375, 3.75, 3.75, NAN], 1e-14);
    near(&movmedian(x, Window::Length(4.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[NAN, NAN, 3.0, 2.125, 5.25, 3.5, 2.125, 4.875, NAN], 1e-14);
    near(&movmad(x, Window::Length(4.0), NanFlag::Include, Endpoints::Value(1.5), None, Cancel::NEVER).unwrap(), &[0.5, 1.875, 2.25, 2.375, 3.125, 1.375, 3.75, 3.75, 2.375], 1e-14);
    near(&movmedian(x, Window::Length(4.0), NanFlag::Include, Endpoints::Value(1.5), None, Cancel::NEVER).unwrap(), &[1.5, 2.0, 3.0, 2.125, 5.25, 3.5, 2.125, 4.875, 2.5], 1e-14);
    near(&movmad(z, Window::Length(3.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, 2.75, NAN, NAN, NAN, 2.75, 5.125], 1e-14);
    near(&movmad(z, Window::Length(3.0), NanFlag::Omit, Endpoints::Shrink, None, Cancel::NEVER).unwrap(), &[0.0, 2.25, 1.75, 2.75, 1.375, 1.375, 3.75, 2.75, 5.125], 1e-14);
    near(&movmad(x, Window::Length(2.0), NanFlag::Include, Endpoints::Shrink, Some(t), Cancel::NEVER).unwrap(), &[1.875, 3.75, 3.75, 1.75, 5.125, 2.75, 2.75, 0.0, 5.125], 1e-14);
    near(&movmedian(x, Window::Length(2.0), NanFlag::Include, Endpoints::Shrink, Some(t), Cancel::NEVER).unwrap(), &[0.625, 2.5, 2.5, 5.25, 5.875, 3.5, 3.5, -4.0, 1.125], 1e-14);
    near(&movmad(x, Window::Around(1.0, 0.5), NanFlag::Include, Endpoints::Shrink, Some(t), Cancel::NEVER).unwrap(), &[1.875, 3.75, 3.75, 1.75, 5.125, 2.75, 2.75, 0.0, 5.125], 1e-14);
    near(&movmedian(x, Window::Around(1.0, 0.5), NanFlag::Include, Endpoints::Shrink, Some(t), Cancel::NEVER).unwrap(), &[0.625, 2.5, 2.5, 5.25, 5.875, 3.5, 3.5, -4.0, 1.125], 1e-14);
    let (m, s) = movmean_std(x, Window::Length(4.0), NanFlag::Include, None, Cancel::NEVER).unwrap();
    near(&m, &[0.625, 2.75, 2.9375, 2.5, 5.5625, 4.6875, 2.8125, 4.1875, 1.9166666666666667], 1e-14);
    near(&s, &[2.6516504294495533, 4.130677910464576, 3.393467990124557, 3.5765439556458225, 4.436472885825706, 4.403478738452134, 6.276195105316596, 6.276195105316596, 5.305264680799001], 1e-13);
    let (m, s) = movmean_std(z, Window::Around(2.0, 1.0), NanFlag::Omit, None, Cancel::NEVER).unwrap();
    near(&m, &[2.5, 4.75, 4.333333333333333, 3.75, 3.75, 2.5833333333333335, 0.08333333333333333, 1.9166666666666667, 1.9166666666666667], 1e-14);
    near(&s, &[0.0, 3.181980515339464, 2.3629078131263044, 3.132491021535417, 3.132491021535417, 1.5877132402714709, 3.79418414594407, 5.305264680799001, 5.305264680799001], 1e-13);
    let (m, s) = movmean_std(x, Window::Length(2.0), NanFlag::Include, Some(t), Cancel::NEVER).unwrap();
    near(&m, &[0.625, 2.75, 2.75, 5.25, 5.875, 5.083333333333333, 5.083333333333333, -4.0, 1.125], 1e-14);
    near(&s, &[2.6516504294495533, 4.130677910464576, 4.130677910464576, 2.4748737341529163, 7.247844507162112, 5.305264680799001, 5.305264680799001, 0.0, 7.247844507162112], 1e-13);
}

#[test]
fn long_windows() {
    let g: Vec<f64> = (0..300u32).map(|i| f64::from((i * i * 37 + 11 * i) % 101) / 4.0).collect();
    let m = movmad(&g, Window::Length(150.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap();
    near(&[m[0], m[40], m[160], m[299], m.iter().sum::<f64>()], &[5.25, 5.25, 5.25, 5.5, 1629.625], 1e-13);
    let m = movmedian(&g, Window::Length(150.0), NanFlag::Include, Endpoints::Shrink, None, Cancel::NEVER).unwrap();
    near(&[m[0], m[40], m[160], m[299], m.iter().sum::<f64>()], &[13.25, 12.5, 12.5, 11.625, 3684.375], 1e-13);
    let m = movmad(&g, Window::Length(150.0), NanFlag::Include, Endpoints::Value(-3.0), None, Cancel::NEVER).unwrap();
    near(&[m[0], m[40], m[160], m[299], m.iter().sum::<f64>()], &[1.5, 8.25, 5.25, 3.25, 1899.875], 1e-13);
    let m = movmedian(&g, Window::Length(150.0), NanFlag::Include, Endpoints::Value(-3.0), None, Cancel::NEVER).unwrap();
    near(&[m[0], m[40], m[160], m[299], m.iter().sum::<f64>()], &[-1.5, 8.25, 12.5, 0.25, 2999.875], 1e-13);
}

#[test]
fn outlier_methods() {
    let s: &[f64] = &[1.3, 0.2, 0.9, 1.1, 0.4, 9.0, 1.0, 0.7, 1.6, 0.8, -8.5, 1.2, 0.6, 1.4, 0.5];
    let t: &[f64] = &[0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0];
    let o = is_outlier(s, Method::Median, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.8791226622067223], 1e-13);
    near(&o.upper, &[2.6791226622067223], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Median, Some(2.0), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.28608177480448155], 1e-13);
    near(&o.upper, &[2.0860817748044815], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Mean, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[]);
    near(&o.lower, &[-9.198930575065635], 1e-13);
    near(&o.upper, &[10.825597241732302], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.8133333333333334], 1e-13);
    let o = is_outlier(s, Method::Mean, Some(1.5), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-4.19279862086615], 1e-13);
    near(&o.upper, &[5.819465287532817], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.8133333333333334], 1e-13);
    let o = is_outlier(s, Method::Quartiles, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.6000000000000001], 1e-13);
    near(&o.upper, &[2.4], 1e-13);
    near(&o.center.unwrap_or_default(), &[], 1e-13);
    let o = is_outlier(s, Method::Quartiles, Some(0.5), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[0.14999999999999997], 1e-13);
    near(&o.upper, &[1.6500000000000001], 1e-13);
    near(&o.center.unwrap_or_default(), &[], 1e-13);
    let o = is_outlier(s, Method::Percentiles(12.0, 80.0), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[1, 5, 8, 10, 13]);
    near(&o.lower, &[0.26], 1e-13);
    near(&o.upper, &[1.35], 1e-13);
    near(&o.center.unwrap_or_default(), &[], 1e-13);
    let o = is_outlier(s, Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.12502602240268154], 1e-13);
    near(&o.upper, &[1.9250260224026816], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Grubbs, Some(0.5), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[0.09882525905557883], 1e-13);
    near(&o.upper, &[1.7011747409444211], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Gesd(None), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.12502602240268154], 1e-13);
    near(&o.upper, &[1.9250260224026816], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Gesd(Some(4)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-0.12502602240268154], 1e-13);
    near(&o.upper, &[1.9250260224026816], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::Gesd(Some(6)), Some(0.6), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[0.12287013440522408], 1e-13);
    near(&o.upper, &[1.677129865594776], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9], 1e-13);
    let o = is_outlier(s, Method::MovMedian(Window::Length(5.0)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 10]);
    near(&o.lower, &[-0.8791226622067223, 0.11043866889663889, -0.8791226622067223, -1.3239033277584027, 0.5552193344483191, -0.3343419966550419, -1.6686839933100832, -0.3343419966550419, -0.08956133110336087, -0.9791226622067218, -0.9791226622067218, -0.9791226622067218, -2.068683993310083, -0.6567323294308819, 0.1552193344483195], 1e-13);
    near(&o.upper, &[2.6791226622067223, 1.8895613311033612, 2.6791226622067223, 3.123903327758403, 1.444780665551681, 2.334341996655042, 3.668683993310083, 2.334341996655042, 1.689561331103361, 2.579122662206722, 2.579122662206722, 2.579122662206722, 3.2686839933100833, 2.456732329430882, 1.0447806655516805], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.9, 1.0, 0.9, 0.9, 1.0, 1.0, 1.0, 1.0, 0.8, 0.8, 0.8, 0.8, 0.6, 0.8999999999999999, 0.6], 1e-13);
    let o = is_outlier(s, Method::MovMean(Window::Around(2.0, 3.0)), Some(1.2), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[1, 5, 10]);
    near(&o.lower, &[0.30054373534619716, 0.22100089445509846, -1.9078812205386197, -1.9785879909596162, -1.835084265672524, -1.6683548228453562, -1.7470989479871522, -5.901994368353781, -5.232473680247862, -5.265516048627418, -5.217126738204315, -5.2904313665621965, -6.03885026359313, 0.3939632781059299, 0.2413873898553837], 1e-13);
    near(&o.upper, &[1.449456264653803, 1.3389991055449015, 6.20788122053862, 6.178587990959616, 6.20175093233919, 6.268354822845356, 6.247098947987152, 7.435327701687115, 4.165807013581196, 4.065516048627418, 4.250460071537648, 3.957098033228863, 4.118850263593129, 1.45603672189407, 1.425279276811283], 1e-13);
    near(&o.center.unwrap_or_default(), &[0.875, 0.78, 2.15, 2.1, 2.1833333333333336, 2.3, 2.25, 0.7666666666666667, -0.5333333333333333, -0.6, -0.48333333333333334, -0.6666666666666667, -0.9600000000000001, 0.9249999999999999, 0.8333333333333333], 1e-13);
    let o = is_outlier(s, Method::MovMedian(Window::Length(2.0)), None, Some(t), Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 8, 10]);
    near(&o.upper, &[3.196293660534243, 2.6791226622067223, 1.8895613311033612, 2.206732329430882, 2.5567323294308824, 2.606732329430882, 2.1843419966550415, 3.301512994982563, 1.567170998327521, 2.751512994982563, 2.7791226622067224, 2.0343419966550416, 2.679122662206722, 2.456732329430882, 1.0447806655516805], 1e-13);
    let g = gesd_table(s, 6, 0.1, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![10, 5, 8, 1, 4, 14]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[2.790577661118384, 3.416562952848971, 1.6813456149534152, 1.7098450279846609, 1.507556722888818, 1.486301082920587], 1e-13);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[2.409038420590098, 2.371653580343809, 2.330540210276904, 2.2849530395577813, 2.2339077064682864, 2.176068394194221], 1e-13);
}

#[test]
fn student_t_tails() {
    near(&[t_upper_quantile(0.3, 1.0).unwrap()], &[0.7265425280053609], 2e-14);
    near(&[t_upper_quantile(0.025, 2.0).unwrap()], &[4.302652729749464], 2e-14);
    near(&[t_upper_quantile(0.025, 10.0).unwrap()], &[2.228138851986275], 2e-14);
    near(&[t_upper_quantile(1e-06, 41.0).unwrap()], &[5.53184421590212], 2e-14);
    near(&[t_upper_quantile(0.001, 1000.0).unwrap()], &[3.098402163912923], 2e-14);
    near(&[t_upper_quantile(1e-40, 7.0).unwrap()], &[1040517.3233730398], 2e-14);
    near(&[t_two_sided(0.5, 1.0).unwrap()], &[0.7048327646991335], 2e-14);
    near(&[t_two_sided(1.7, 4.0).unwrap()], &[0.16435494127005015], 2e-14);
    near(&[t_two_sided(1.8, 4.0).unwrap()], &[0.1462383811890283], 2e-14);
    near(&[t_two_sided(3.0, 12.0).unwrap()], &[0.011066695686033695], 2e-14);
    near(&[t_two_sided(0.2, 90.0).unwrap()], &[0.8419317983573789], 2e-14);
    near(&[t_two_sided(6.0, 1000.0).unwrap()], &[2.755369173377469e-09], 2e-14);
    near(&[grubbs_critical(3, 0.05).unwrap()], &[1.1543048513440384], 1e-14);
    near(&[grubbs_critical(8, 0.1).unwrap()], &[2.0316520015499435], 1e-14);
    near(&[grubbs_critical(30, 0.01).unwrap()], &[3.2360783014308505], 1e-14);
    near(&[grubbs_critical(500, 0.05).unwrap()], &[3.8631270330685505], 1e-14);
}

#[test]
fn filling() {
    let x = &[1.0, 50.0, 2.5, 4.0, -40.0, 60.0, 3.0, 7.0, 90.0];
    let t: &[f64] = &[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 6.0, 7.0];
    let f = &[false, true, false, false, true, true, false, false, true];
    near(&fill_outliers(x, f, None, Fill::Previous, None).unwrap(), &[1.0, 1.0, 2.5, 4.0, 4.0, 4.0, 3.0, 7.0, 7.0], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Previous, Some(t)).unwrap(), &[1.0, 1.0, 2.5, 4.0, 4.0, 4.0, 3.0, 7.0, 7.0], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Next, None).unwrap(), &[1.0, 2.5, 2.5, 4.0, 3.0, 3.0, 3.0, 7.0, NAN], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Next, Some(t)).unwrap(), &[1.0, 2.5, 2.5, 4.0, 3.0, 3.0, 3.0, 7.0, NAN], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Nearest, None).unwrap(), &[1.0, 2.5, 2.5, 4.0, 4.0, 3.0, 3.0, 7.0, 7.0], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Nearest, Some(t)).unwrap(), &[1.0, 2.5, 2.5, 4.0, 3.0, 3.0, 3.0, 7.0, 7.0], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Linear, None).unwrap(), &[1.0, 1.75, 2.5, 4.0, 3.6666666666666665, 3.3333333333333335, 3.0, 7.0, 11.0], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Linear, Some(t)).unwrap(), &[1.0, 1.75, 2.5, 4.0, 3.4, 3.2, 3.0, 7.0, 9.666666666666666], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Spline, None).unwrap(), &[1.0, 0.7077294685990339, 2.5, 4.0, 3.572463768115942, 2.548309178743962, 3.0, 7.0, 16.62077294685991], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Spline, Some(t)).unwrap(), &[1.0, 1.6005087209302324, 2.5, 4.0, 3.382267441860465, 3.0372093023255817, 3.0, 7.0, 15.357558139534882], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Pchip, None).unwrap(), &[1.0, 1.5528846153846154, 2.5, 4.0, 3.7407407407407405, 3.2592592592592595, 3.0, 7.0, 7.333333333333332], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Pchip, Some(t)).unwrap(), &[1.0, 1.75, 2.5, 4.0, 3.352, 3.104, 3.0, 7.0, 9.898148148148147], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Makima, None).unwrap(), &[1.0, 1.5732536764705882, 2.5, 4.0, 4.111331488600418, 3.285414848242861, 3.0, 7.0, 9.044785799624506], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Makima, Some(t)).unwrap(), &[1.0, 1.75, 2.5, 4.0, 3.457632933104632, 3.0645626072041177, 3.0, 7.0, 9.580190573439666], 1e-12);
    near(&fill_outliers(&[2.0, 9.0, 3.0, 9.0, 7.0, 9.0], &[false, true, false, true, false, true], None, Fill::Spline, None).unwrap(), &[2.0, 2.125, 3.0, 4.625, 7.0, 10.125], 1e-12);
    near(&fill_outliers(x, f, None, Fill::Value(-1.0), None).unwrap(), &[1.0, -1.0, 2.5, 4.0, -1.0, -1.0, 3.0, 7.0, -1.0], 1e-14);
    let th = Thresholds { lower: &[0.0], upper: &[55.0], center: Some(&[3.5]) };
    near(&fill_outliers(x, f, Some(th), Fill::Center, None).unwrap(), &[1.0, 3.5, 2.5, 4.0, 3.5, 3.5, 3.0, 7.0, 3.5], 1e-14);
    near(&fill_outliers(x, f, Some(th), Fill::Clip, None).unwrap(), &[1.0, 50.0, 2.5, 4.0, 0.0, 55.0, 3.0, 7.0, 55.0], 1e-14);
}

#[test]
fn least_squares() {
    let a = &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 4.21, 1.2, 1.06, 3.49, -4.51, -6.04, 5.0, -0.77, 5.84, 0.79, -4.93, 5.17];
    let b = &[26.5, 7.9, -11.8, 39.9, -18.9, 34.7];
    let w = &[1.0, 2.0, 0.0, 1.0, 0.5, 1e-09];
    let c = &[5.0, 2.0, 0.0, 2.0, 0.0, 1.0, 2.0, 2.0, 2.0, 1.0, 1.0, 0.0, 0.0, 2.0, 5.0, 3.0, 2.0, 1.0, 2.0, 1.0, 3.0, 11.0, 1.0, 3.0, 0.0, 1.0, 2.0, 1.0, 6.0, 2.0, 1.0, 0.0, 1.0, 3.0, 2.0, 3.0];
    let c5 = &[4.0, 2.0, 0.0, 2.0, 0.0, 0.0, 2.0, 2.0, 2.0, 1.0, 1.0, 0.0, 0.0, 2.0, 5.0, 3.0, 2.0, 1.0, 2.0, 1.0, 3.0, 11.0, 1.0, 3.0, 0.0, 1.0, 2.0, 1.0, 6.0, 2.0, 0.0, 0.0, 1.0, 3.0, 2.0, 2.0];
    let s = lscov(a, 6, 3, b, 1, Weighting::None, Cancel::NEVER).unwrap();
    near(&s.x, &[9.141392662529874, 0.9562756551633863, 2.163589789312356], 1e-10);
    near(&s.std_err, &[12.99935754191104, 3.1068766250994546, 3.079562111673508], 1e-10);
    near(&s.mse, &[813.6796163104237], 1e-10);
    near(&s.covariance.unwrap(), &[168.98329650243946, 5.112154380021483, -17.76612537117121, 5.112154380021483, 9.652682363589376, -2.2502561878928984, -17.76612537117121, -2.2502561878928984, 9.483702799654994], 1e-10);
    assert_eq!((s.rank, s.used), (3, vec![true; 3]));
    let s = lscov(a, 6, 3, b, 1, Weighting::Weights(w), Cancel::NEVER).unwrap();
    near(&s.x, &[1.3984517105884644, 9.081044160987986, -2.6800134669983846], 1e-10);
    near(&s.std_err, &[6.074033657750661, 3.3103529380918544, 2.89603222235521], 1e-10);
    near(&s.mse, &[63.63385427956467], 1e-10);
    near(&s.covariance.unwrap(), &[36.89388487548788, -15.699344822675746, 11.637385031864007, -15.699344822675746, 10.958436574733373, -8.58368801147142, 11.637385031864007, -8.58368801147142, 8.387002632919657], 1e-10);
    assert_eq!((s.rank, s.used), (3, vec![true; 3]));
    let s = lscov(a, 6, 3, b, 1, Weighting::Covariance { c, orthogonal: false }, Cancel::NEVER).unwrap();
    near(&s.x, &[20.56088744208062, -3.038089202454409, -0.4042387256708109], 1e-10);
    near(&s.std_err, &[18.982925145924483, 2.6164364371008015, 1.6265853483287576], 1e-10);
    near(&s.mse, &[261.5476429791989], 1e-10);
    near(&s.covariance.unwrap(), &[360.3514470957721, 37.30439084253734, 2.128331830185849, 37.30439084253734, 6.845739629388737, -2.0405995833318276, 2.128331830185849, -2.0405995833318276, 2.6457798953977854], 1e-10);
    assert_eq!((s.rank, s.used), (3, vec![true; 3]));
    let s = lscov(a, 6, 3, b, 1, Weighting::Covariance { c, orthogonal: true }, Cancel::NEVER).unwrap();
    near(&s.x, &[20.56088744208062, -3.038089202454409, -0.4042387256708109], 1e-10);
    near(&s.std_err, &[18.982925145924483, 2.6164364371008015, 1.6265853483287576], 1e-10);
    near(&s.mse, &[261.5476429791989], 1e-10);
    near(&s.covariance.unwrap(), &[360.3514470957721, 37.30439084253734, 2.128331830185849, 37.30439084253734, 6.845739629388737, -2.0405995833318276, 2.128331830185849, -2.0405995833318276, 2.6457798953977854], 1e-10);
    assert_eq!((s.rank, s.used), (3, vec![true; 3]));
    let s = lscov(a, 6, 3, b, 1, Weighting::Covariance { c: c5, orthogonal: false }, Cancel::NEVER).unwrap();
    near(&s.x, &[21.213394248257785, -3.152574331483483, -0.09846963449871275], 1e-10);
    near(&s.std_err, &[18.839853273455006, 2.5730097999664867, 0.6317383453140484], 1e-10);
    near(&s.mse, &[265.16692586917435], 1e-10);
    near(&s.covariance.unwrap(), &[354.94007136531326, 39.64496352975208, -2.7147427891350153, 39.64496352975208, 6.62037943072358, -1.2139315623950668, -2.7147427891350153, -1.2139315623950668, 0.3990933369401318], 1e-10);
    assert_eq!((s.rank, s.used), (3, vec![true; 3]));
    let b2 = &[26.5, 7.9, -11.8, 39.9, -18.9, 34.7, 1.0, 0.0, 2.0, 1.0, 0.5, 0.25];
    let s = lscov(a, 6, 3, b2, 2, Weighting::None, Cancel::NEVER).unwrap();
    near(&s.x, &[9.141392662529874, 0.9562756551633863, 2.163589789312356, 0.6686677581872524, 0.05660234553163552, 0.06949448961622974], 1e-10);
    near(&s.std_err, &[12.99935754191104, 3.1068766250994546, 3.079562111673508, 0.3390948980168175, 0.08104446769328989, 0.08033195462372562], 1e-10);
    near(&s.mse, &[813.6796163104237, 0.5536715006319979], 1e-10);
    assert_eq!(s.covariance, None);
    let s = lscov(&[1.0, 2.0, 3.0, 4.0, 2.0, 4.0, 6.0, 8.0, 1.0, -1.0, 1.0, 0.0], 4, 3, &b[..4], 1, Weighting::None, Cancel::NEVER).unwrap();
    near(&s.x, &[0.0, 2.8249999999999997, -1.5000000000000002], 1e-12);
    near(&s.std_err, &[0.0, 2.612624482402037, 16.523688070217872], 1e-12);
    near(&s.mse, &[782.6925], 1e-12);
    assert_eq!((s.rank, s.used), (2, vec![false, true, true]));
}

#[test]
fn trends() {
    let x = &[2.5, -1.25, 7.0, 3.5, 0.75, 11.0, 3.5, -4.0, 6.25];
    let z = &[2.5, NAN, 7.0, 3.5, 0.75, NAN, 3.5, -4.0, 6.25];
    let t: &[f64] = &[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 6.0, 7.0];
    let tr = Trend { degree: 0, breaks: &[], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[-0.75, -4.5, 3.75, 0.25, -2.5, 7.75, 0.25, -7.25, 3.0], 1e-13);
    let tr = Trend { degree: 0, breaks: &[4.0, 6.5], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[-0.75, -4.5, 3.75, 0.25, -2.5, 7.75, 0.25, -7.25, 3.0], 1e-13);
    let tr = Trend { degree: 0, breaks: &[4.0, 6.5], continuous: false };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[-0.25, -4.0, 4.25, -1.5833333333333333, -4.333333333333333, 5.916666666666667, 1.5833333333333333, -5.916666666666667, 4.333333333333333], 1e-13);
    let tr = Trend { degree: 0, breaks: &[1.0, 3.7], continuous: true };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[-0.75, -4.5, 3.75, 0.25, -2.5, 7.75, 0.25, -7.25, 3.0], 1e-13);
    let tr = Trend { degree: 0, breaks: &[1.0, 3.7], continuous: false };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[1.875, -1.875, 3.25, -0.25, -3.0, 6.8125, -0.6875, -8.1875, 2.0625], 1e-13);
    let tr = Trend { degree: 1, breaks: &[], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[-0.26666666666666666, -4.1375, 3.9916666666666667, 0.37083333333333335, -2.5, 7.629166666666666, 0.008333333333333333, -7.6125, 2.5166666666666666], 1e-13);
    let tr = Trend { degree: 1, breaks: &[4.0, 6.5], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[1.0632183908045978, -3.531609195402299, 3.8735632183908044, -0.47126436781609193, -3.62816091954023, 6.214942528735632, -0.8557471264367816, -7.090229885057472, 4.425287356321839], 1e-13);
    let tr = Trend { degree: 1, breaks: &[4.0, 6.5], continuous: false };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[2.0, -4.0, 2.0, 2.1666666666666665, -4.333333333333333, 2.1666666666666665, 2.9583333333333335, -5.916666666666667, 2.9583333333333335], 1e-13);
    let tr = Trend { degree: 1, breaks: &[1.0, 3.7], continuous: true };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[1.8621558915710485, -3.724311783142097, 2.689220542144757, -0.8755947245025385, -3.722817624473482, 6.736509042030525, -0.39300809158036476, -6.7815594924130345, 4.209406240365186], 1e-13);
    let tr = Trend { degree: 1, breaks: &[1.0, 3.7], continuous: false };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.39473684210526316, -0.6578947368421053, 0.2631578947368421, 4.266483516483516, -2.3076923076923075, -7.03021978021978, 5.071428571428571], 1e-13);
    let tr = Trend { degree: 2, breaks: &[], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[1.1196969696969696, -3.790909090909091, 3.5955627705627706, -0.4708874458874459, -3.49025974025974, 6.787445887445887, -0.38777056277056277, -7.265909090909091, 3.903030303030303], 1e-13);
    let tr = Trend { degree: 2, breaks: &[4.0, 6.5], continuous: true };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[1.2010523556287918, -3.6031570668863755, 3.6031570668863755, -0.9300052430529548, -0.9034903752527901, 1.355235562879185, -1.355235562879185, 0.9034903752527901, -0.271047112575837], 1e-13);
    let tr = Trend { degree: 2, breaks: &[4.0, 6.5], continuous: false };
    near(&detrend(x, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 1e-13);
    let tr = Trend { degree: 2, breaks: &[1.0, 3.7], continuous: true };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[0.0, 0.0, -0.6660076274525358, 1.7629613667861241, -5.994068647072818, 5.258358005017413, 1.4983877652363384, -3.3605642326036285, 1.5009333700891065], 1e-13);
    let tr = Trend { degree: 2, breaks: &[1.0, 3.7], continuous: false };
    near(&detrend(x, tr, Some(t), NanFlag::Include, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.0, 0.0, 0.0, -0.2330508474576271, 0.3728813559322034, -0.2330508474576271, 0.09322033898305085], 1e-13);
    let tr = Trend { degree: 1, breaks: &[4.0], continuous: true };
    near(&detrend(z, tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-1.1842105263157894, NAN, 3.5526315789473686, 0.17105263157894737, -2.25, NAN, 1.1578947368421053, -6.0131578947368425, 4.565789473684211], 1e-13);
    near(&detrend(z, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN], 1e-14);
}

#[test]
fn breakpoints_and_ends() {
    let tr = Trend { degree: 0, breaks: &[3.0], continuous: false };
    near(&detrend(&[1.0, 2.0, 9.0, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-0.5, 0.5, 0.0, NAN], 1e-14);
    let tr = Trend { degree: 0, breaks: &[3.0], continuous: true };
    near(&detrend(&[1.0, 2.0, 9.0, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-3.0, -2.0, 5.0, NAN], 1e-14);
    let tr = Trend { degree: 1, breaks: &[5.0], continuous: false };
    near(&detrend(&[1.0, 2.0, 4.0, 7.0, 30.0, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[0.5, -0.5, -0.5, 0.5, 0.0, NAN], 1e-14);
    let tr = Trend { degree: 1, breaks: &[5.0], continuous: true };
    near(&detrend(&[1.0, 2.0, 4.0, 7.0, 30.0, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[4.8, -0.5, -4.8, -8.1, 8.6, NAN], 1e-14);
    let tr = Trend { degree: 0, breaks: &[3.0], continuous: false };
    near(&detrend(&[1.0, 2.0, 9.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-0.5, 0.5, 0.0], 1e-14);
    let tr = Trend { degree: 0, breaks: &[3.0], continuous: true };
    near(&detrend(&[1.0, 2.0, 9.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-3.0, -2.0, 5.0], 1e-14);
    let tr = Trend { degree: 0, breaks: &[2.0, 4.5], continuous: false };
    near(&detrend(&[1.0, 2.0, 9.0, NAN, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[0.0, -3.5, 3.5, NAN, NAN], 1e-14);
    let tr = Trend { degree: 0, breaks: &[2.0, 4.5], continuous: true };
    near(&detrend(&[1.0, 2.0, 9.0, NAN, NAN], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-3.0, -2.0, 5.0, NAN, NAN], 1e-14);
    let tr = Trend { degree: 0, breaks: &[2.0, 3.0], continuous: false };
    near(&detrend(&[NAN, 2.0, 9.0, 3.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[NAN, 0.0, 3.0, -3.0], 1e-14);
    let tr = Trend { degree: 0, breaks: &[2.0, 3.0], continuous: true };
    near(&detrend(&[NAN, 2.0, 9.0, 3.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[NAN, -2.6666666666666665, 4.333333333333333, -1.6666666666666667], 1e-14);
    let tr = Trend { degree: 0, breaks: &[1.0, 3.5], continuous: false };
    near(&detrend(&[1.0, 2.0, 9.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-3.0, -2.0, 5.0], 1e-14);
    let tr = Trend { degree: 0, breaks: &[1.0, 3.5], continuous: true };
    near(&detrend(&[1.0, 2.0, 9.0], tr, None, NanFlag::Omit, Cancel::NEVER).unwrap(), &[-3.0, -2.0, 5.0], 1e-14);
    let tr = Trend { degree: 1, breaks: &[6.0], continuous: false };
    near(&detrend(&[4.0, 1.0, 2.0, 9.0], tr, Some(&[0.0, 1.0, 3.0, 6.0]), NanFlag::Omit, Cancel::NEVER).unwrap(), &[1.0, -1.5, 0.5, 0.0], 1e-14);
    let tr = Trend { degree: 1, breaks: &[6.0], continuous: true };
    near(&detrend(&[4.0, 1.0, 2.0, 9.0], tr, Some(&[0.0, 1.0, 3.0, 6.0]), NanFlag::Omit, Cancel::NEVER).unwrap(), &[2.5, -1.5, -2.5, 1.5], 1e-14);
    let tr = Trend { degree: 1, breaks: &[1e+308], continuous: false };
    near(&detrend(&[4.0, 1.0, 2.0, 9.0], tr, Some(&[-1.5e+308, 0.0, 1e+308, 1.5e+308]), NanFlag::Omit, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.0, 0.0], 1e-14);
    let tr = Trend { degree: 1, breaks: &[1e+308], continuous: true };
    near(&detrend(&[4.0, 1.0, 2.0, 9.0], tr, Some(&[-1.5e+308, 0.0, 1e+308, 1.5e+308]), NanFlag::Omit, Cancel::NEVER).unwrap(), &[0.47368421052631576, -1.1842105263157894, 0.7105263157894737, 0.0], 1e-14);
    let q: Vec<f64> = (0..70u32).map(|i| f64::from(i * 37 % 11)).collect();
    let tr = Trend { degree: 69, breaks: &[], continuous: false };
    assert_eq!(detrend(&q, tr, None, NanFlag::Include, Cancel::NEVER).unwrap(), vec![0.0; 70]);
}

#[test]
fn student_t_far_out() {
    near(&[t_two_sided(37.0, 1e+20).unwrap()], &[1.1451142445049207e-299], 1e-12);
    near(&[t_two_sided(12.0, 1e+20).unwrap()], &[3.552964224155358e-33], 1e-12);
    near(&[t_two_sided(8.0, 1e+18).unwrap()], &[1.2441921148543582e-15], 1e-12);
    near(&[t_two_sided(1.0, 1e+18).unwrap()], &[0.3173105078629141], 1e-12);
    near(&[t_two_sided(5.0, 1e+300).unwrap()], &[5.733031437583878e-07], 1e-12);
    near(&[t_two_sided(0.7, 1e+300).unwrap()], &[0.48392730444614607], 1e-12);
    near(&[t_two_sided(1.72, 3e+17).unwrap()], &[0.08543244158265788], 1e-12);
    near(&[t_two_sided(1.75, 3e+17).unwrap()], &[0.08011831372763419], 1e-12);
    near(&[t_upper_quantile(1e-20, 1e+19).unwrap()], &[9.262340089798407], 1e-14);
    near(&[t_upper_quantile(1e-20, 1e+300).unwrap()], &[9.262340089798407], 1e-14);
    near(&[t_upper_quantile(1e-200, 1e+16).unwrap()], &[30.205594179580334], 1e-14);
    near(&[t_upper_quantile(1e-300, 1e+99).unwrap()], &[37.0470962993612], 1e-14);
    near(&[t_upper_quantile(1e-300, 1.0).unwrap()], &[3.1830988618379066e+299], 1e-13);
    near(&[t_upper_quantile(1e-300, 50.0).unwrap()], &[6675289.062943936], 1e-14);
    near(&[t_upper_quantile(0.3, 1e+18).unwrap()], &[0.5244005127080408], 1e-14);
    near(&[t_upper_quantile(0.499999, 1.0).unwrap()], &[3.141592653516074e-06], 1e-14);
    near(&[t_upper_quantile(0.4999999999, 12.0).unwrap()], &[2.559336469986305e-10], 1e-14);
    near(&[t_upper_quantile(0.26, 5.0).unwrap()], &[0.691568936647646], 1e-14);
    near(&[t_upper_quantile(0.24, 5.0).unwrap()], &[0.7628054187848894], 1e-14);
}

#[test]
fn ends_of_the_range() {
    near(&fill_outliers(&[-1.7e308, 0.0, 1.7e308, 0.0], &[false, true, false, true], None, Fill::Linear, Some(&[0.0, 1.0, 4.0, 3.0e300])).unwrap()[..3], &[-1.7e+308, -8.5e+307, 1.7e+308], 1e-14);
    near(&fill_outliers(&[1.0, 9.0, 9.0, 3.0], &[false, true, true, false], None, Fill::Nearest, Some(&[-1.7e308, -1e308, 1e308, 1.7e308])).unwrap(), &[1.0, 1.0, 3.0, 3.0], 1e-14);
    near(&fill_outliers(&[1.0, 9.0, 3.0], &[false, true, false], None, Fill::Linear, Some(&[-1.7e308, 8.5e307, 1.7e308])).unwrap(), &[1.0, 2.5, 3.0], 1e-14);
    near(&fill_outliers(&[1.0, 9.0, 3.0], &[false, true, false], None, Fill::Pchip, Some(&[-1.7e308, 8.5e307, 1.7e308])).unwrap(), &[1.0, 2.5, 3.0], 1e-14);
}

#[test]
fn moving_far_from_zero() {
    let f = &[1000000000000000.0, 1000000000000001.0, 1000000000000004.0, 1000000000000009.0, 1000000000000016.0, 999999999999997.0, 1000000000000000.5, 1000000000000002.0, 1000000000000007.0, 1000000000000001.0];
    let (m, s) = movmean_std(f, Window::Length(5.0), NanFlag::Include, None, Cancel::NEVER).unwrap();
    near(&m, &[1000000000000001.6, 1000000000000003.5, 1000000000000006.0, 1000000000000005.4, 1000000000000005.2, 1000000000000004.9, 1000000000000004.5, 1000000000000001.5, 1000000000000002.6, 1000000000000003.4], 1e-16);
    near(&s, &[2.0816659994661326, 4.041451884327381, 6.59545297913646, 7.368853370776216, 7.446475676452586, 7.586171630012071, 7.365459931328117, 3.605551275463989, 2.9825883613622133, 3.2145502536643185], 1e-14);
    let o = is_outlier(f, Method::MovMean(Window::Length(5.0)), Some(1.2), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 8]);
    near(&o.lower, &[999999999999999.1, 999999999999998.6, 999999999999998.1, 999999999999996.5, 999999999999996.4, 999999999999995.8, 999999999999995.6, 999999999999997.1, 999999999999999.0, 999999999999999.5], 2e-16);
    near(&o.upper, &[1000000000000004.1, 1000000000000008.4, 1000000000000013.9, 1000000000000014.2, 1000000000000014.2, 1000000000000014.0, 1000000000000013.4, 1000000000000005.9, 1000000000000006.2, 1000000000000007.2], 2e-16);
    let (m, s) = movmean_std(&[1.7e+308, -1.7e+308, 1.6e+308], Window::Length(2.0), NanFlag::Include, None, Cancel::NEVER).unwrap();
    near(&m, &[1.7e+308, 0.0, -4.999999999999998e+306], 1e-14);
    near(&s[..1], &[0.0], 1e-14);
}

#[test]
fn weights_far_apart() {
    let (a, b) = (&[1.0, 0.0, 1.0, 2.0, 0.0, 1.0, 1.0, 1.0], &[1.0, 2.0, 4.0, 3.0]);
    let s = lscov(a, 4, 2, b, 1, Weighting::Weights(&[1e+300, 1e-300, 1e-300, 2e-300]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.0, 1.75], 1e-13);
    near(&[s.std_err[0]], &[1.1726039399558574e-300], 1e-13);
    near(&[s.std_err[1]], &[0.5863019699779287], 1e-13);
    near(&s.mse, &[1.375e-300], 1e-13);
    let c = s.covariance.unwrap();
    near(&[c[0]], &[0.0], 1e-13);
    near(&[c[1]], &[-0.0], 1e-13);
    near(&[c[2]], &[-0.0], 1e-13);
    near(&[c[3]], &[0.34375], 1e-13);
    assert_eq!((s.rank, s.used), (2, vec![true; 2]));
    let s = lscov(a, 4, 2, b, 1, Weighting::Weights(&[1e+200, 1e-200, 1.0, 1e-200]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.0, 3.0], 1e-13);
    near(&[s.std_err[0]], &[1.5811388300841897e-200], 1e-13);
    near(&[s.std_err[1]], &[1.5811388300841897e-100], 1e-13);
    near(&s.mse, &[2.5e-200], 1e-13);
    let c = s.covariance.unwrap();
    near(&[c[0]], &[0.0], 1e-13);
    near(&[c[1]], &[-0.0], 1e-13);
    near(&[c[2]], &[-0.0], 1e-13);
    near(&[c[3]], &[2.5e-200], 1e-13);
    assert_eq!((s.rank, s.used), (2, vec![true; 2]));
    let s = lscov(a, 4, 2, b, 1, Weighting::Weights(&[1e-300, 1e-300, 3e-300, 1e-300]), Cancel::NEVER).unwrap();
    near(&s.x, &[0.6666666666666666, 2.7333333333333334], 1e-13);
    near(&[s.std_err[0]], &[0.6912147117775908], 1e-13);
    near(&[s.std_err[1]], &[0.8743251365736001], 1e-13);
    near(&s.mse, &[1.4333333333333334e-300], 1e-13);
    let c = s.covariance.unwrap();
    near(&[c[0]], &[0.4777777777777778], 1e-13);
    near(&[c[1]], &[-0.4777777777777778], 1e-13);
    near(&[c[2]], &[-0.4777777777777778], 1e-13);
    near(&[c[3]], &[0.7644444444444445], 1e-13);
    assert_eq!((s.rank, s.used), (2, vec![true; 2]));
    let s = lscov(&[1.0, 0.0, 0.0, 1.0], 2, 2, &[1.0, 2.0], 1, Weighting::Weights(&[1e300, 1e-300]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.0, 2.0], 1e-14);
    assert_eq!((s.rank, s.mse), (2, vec![0.0]));
}

#[test]
fn small_beside_huge() {
    let o = is_outlier(&[0.11, 0.12, 0.13, 0.17, 500000000000000.0, 600000000000000.0, 700000000000000.0, 800000000000000.0, 900000000000000.0], Method::Gesd(Some(7)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 6, 7, 8]);
    near(&o.lower, &[0.0935437820872906], 1e-14);
    near(&o.upper, &[0.1714562179127094], 1e-14);
    near(&o.center.unwrap(), &[0.1325], 1e-14);
    let o = is_outlier(&[0.11, 0.12, 0.13, 0.17, 5.0000000000000004e+36, 6e+36, 7.000000000000001e+36, 8e+36, 9e+36], Method::Gesd(Some(7)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 6, 7, 8]);
    near(&o.lower, &[0.0935437820872906], 1e-14);
    near(&o.upper, &[0.1714562179127094], 1e-14);
    near(&o.center.unwrap(), &[0.1325], 1e-14);
    let o = is_outlier(&[0.11, 0.12, 0.13, 0.17, 5e+299, 6e+299, 7e+299, 8e+299, 9e+299], Method::Gesd(Some(7)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 6, 7, 8]);
    near(&o.lower, &[0.0935437820872906], 1e-14);
    near(&o.upper, &[0.1714562179127094], 1e-14);
    near(&o.center.unwrap(), &[0.1325], 1e-14);
    let o = is_outlier(&[1.0, 2.0, 3.0, 4.0, 1e+17, 1e+34, 1e+51, 1e+68, 1e+85], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 6, 7, 8]);
    near(&o.lower, &[0.5877144728100879], 1e-14);
    near(&o.upper, &[4.412285527189912], 1e-14);
    near(&o.center.unwrap(), &[2.5], 1e-14);
    let o = is_outlier(&[-3e+290, 1.0, 2.0, 4.0, 1e+30, 1e+100, 1e+299, 2.0], Method::Grubbs, Some(0.3), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[0, 1, 3, 4, 5, 6]);
    near(&o.lower, &[NAN], 1e-14);
    near(&o.upper, &[NAN], 1e-14);
    near(&o.center.unwrap(), &[2.0], 1e-14);
    let o = is_outlier(&[1.1e-306, 1.2e-306, 1.3e-306, 1.7000000000000002e-306, 5.0000000000000005e+290, 6e+290, 7e+290, 8e+290, 9.000000000000001e+290], Method::Gesd(Some(7)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5, 6, 7, 8]);
    near(&o.lower, &[9.35437820872906e-307], 1e-14);
    near(&o.upper, &[1.714562179127094e-306], 1e-14);
    near(&o.center.unwrap(), &[1.3250000000000001e-306], 1e-14);
    let o = is_outlier(&[0.0, 1.0, 2.0, 3.0, 1.7e+308, 1.6e+308], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[]);
    near(&o.lower, &[-1.0590609801009902e+308], 1e-14);
    near(&o.upper, &[INF], 1e-14);
    near(&o.center.unwrap(), &[5.5e+307], 1e-14);
    let o = is_outlier(&[0.0, -1.0, -2.0, -3.0, -1.7e+308, -1.6e+308], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[]);
    near(&o.lower, &[-INF], 1e-14);
    near(&o.upper, &[1.0590609801009902e+308], 1e-14);
    near(&o.center.unwrap(), &[-5.5e+307], 1e-14);
    let o = is_outlier(&[1000000001.3, 1000000000.2, 1000000000.9, 1000000001.1, 1000000000.4, 1000000009.0, 1000000001.0, 1000000000.7, 1000000001.6, 1000000000.8, 999999991.5, 1000000001.2, 1000000000.6, 1000000001.4, 1000000000.5], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[999999999.874974], 1e-14);
    near(&o.upper, &[1000000001.925026], 1e-14);
    near(&o.center.unwrap(), &[1000000000.9], 1e-14);
    let o = is_outlier(&[1.3e+300, 2e+299, 9e+299, 1.1000000000000002e+300, 4e+299, 9.000000000000001e+300, 1e+300, 7e+299, 1.6e+300, 8e+299, -8.500000000000001e+300, 1.2e+300, 6e+299, 1.4e+300, 5e+299], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[5, 10]);
    near(&o.lower, &[-1.2502602240268154e+299], 1e-14);
    near(&o.upper, &[1.9250260224026816e+300], 1e-14);
    near(&o.center.unwrap(), &[9e+299], 1e-14);
    let g = gesd_table(&[0.11, 0.12, 0.13, 0.17, 5.0000000000000004e+36, 6e+36, 7.000000000000001e+36, 8e+36, 9e+36], 7, 0.1, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![8, 7, 6, 5, 4, 3, 2]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[1.3258356169124919, 1.3284068670664397, 1.3590044213675705, 1.4580296087995106, 1.7888543819998317, 1.4258795636800754, 1.0000000000000002], 1e-14);
    let g = gesd_table(&[-3e+290, 1.0, 2.0, 4.0, 1e+30, 1e+100, 1e+299, 2.0], 7, 0.1, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![6, 0, 5, 4, 3, 1]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[2.4748737341529163, 2.2677868380553634, 2.041241452319315, 1.7888543819998317, 1.390758974918296, 1.1547005383792515], 1e-14);
    let (m, s) = movmean_std(&[1e+290, 1e-300, 2e-300, 3e-300, 1e-310], Window::Length(1.0), NanFlag::Include, None, Cancel::NEVER).unwrap();
    assert_eq!((m, s), (vec![1e+290, 1e-300, 2e-300, 3e-300, 1e-310], vec![0.0; 5]));
    let o = is_outlier(&[1.7e+308, -1.7e+308, 1e-300, 2e-300, 3.3e-300, 5e-300], Method::MovMean(Window::Around(2.0, 0.0)), Some(0.5), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[1, 3, 4, 5]);
    near(&o.lower[..4], &[1.7e+308, -1.2020815280171307e+308, -8.5e+307, -1.0574143954778486e+308], 1e-14);
    near(&o.upper[..4], &[1.7e+308, 1.2020815280171307e+308, 8.5e+307, -7.591893785548477e+306], 1e-14);
    near(&[o.lower[4]], &[1.52337187026646e-300], 1e-14);
    near(&[o.upper[4]], &[2.67662812973354e-300], 1e-14);
    near(&[o.center.as_ref().unwrap()[4]], &[2.1e-300], 1e-14);
    near(&[o.lower[5]], &[2.6811143935735495e-300], 1e-14);
    near(&[o.upper[5]], &[4.185552273093117e-300], 1e-14);
    near(&[o.center.as_ref().unwrap()[5]], &[3.433333333333333e-300], 1e-14);
    let o = is_outlier(&[1.7e+308, -1.7e+308, 1e-300, 2e-300, 3.3e-300, 5e-300], Method::MovMedian(Window::Around(2.0, 0.0)), Some(0.5), None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[1, 3, 4, 5]);
    near(&o.lower[..4], &[1.7e+308, -1.2602118857297615e+308, -1.2602118857297615e+308, 2.5869889074719908e-301], 1e-14);
    near(&o.upper[..4], &[1.7e+308, 1.2602118857297615e+308, 1.2602118857297615e+308, 1.741301109252801e-300], 1e-14);
    near(&[o.lower[4]], &[1.2586988907471991e-300], 1e-14);
    near(&[o.upper[4]], &[2.7413011092528008e-300], 1e-14);
    near(&[o.center.as_ref().unwrap()[4]], &[2e-300], 1e-14);
    near(&[o.lower[5]], &[2.336308557971359e-300], 1e-14);
    near(&[o.upper[5]], &[4.2636914420286415e-300], 1e-14);
    near(&[o.center.as_ref().unwrap()[5]], &[3.3e-300], 1e-14);
    let o = is_outlier(&[-1.7e+308, -1.6e+308, 1e-310, 1.6e+308, 1.7e+308], Method::Median, None, None, Cancel::NEVER).unwrap();
    assert_eq!((o.lower[0], o.upper[0], o.center), (-INF, INF, Some(vec![1e-310])));
    let f = fill_outliers(&[1e+300, 1e-20, 0.0, 3e-20, 7e-20, 0.0, 1e-20], &[false, false, true, false, false, true, false], None, Fill::Linear, None).unwrap();
    near(&[f[2]], &[2.0000000000000002e-20], 1e-14);
    near(&[f[5]], &[4e-20], 1e-14);
    let tr = Trend { degree: 0, breaks: &[4.0], continuous: false };
    let d = detrend(&[1e+300, 2e+300, 4e+300, 1e-20, 2e-20, 4e-20, 1e-20], tr, None, NanFlag::Include, Cancel::NEVER).unwrap();
    near(&d[..3], &[-1.3333333333333334e+300, -3.3333333333333335e+299, 1.6666666666666668e+300], 1e-14);
    near(&d[3..], &[-1e-20, 0.0, 2e-20, -1e-20], 1e-14);
}

#[test]
fn rows_of_any_size() {
    let s = lscov(&[1.0, 1.0, 0.0, 1e-20, 2.0, -1.0], 3, 2, &[1e+300, 1.2345678901e-20, 3e-20], 1, Weighting::Weights(&[1e-300, 1e+300, 1e+299]), Cancel::NEVER).unwrap();
    near(&[s.x[0]], &[7.2345678901e-20], 1e-13);
    near(&[s.x[1]], &[-3e-20], 1e-13);
    near(&[s.std_err[0]], &[6.4031242374328485], 1e-13);
    near(&[s.std_err[1]], &[3.1622776601683795], 1e-13);
    near(&[s.mse[0]], &[1.0000000000000002e+300], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[0]], &[41.0], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[1]], &[-20.0], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[2]], &[-20.0], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[3]], &[10.0], 1e-13);
    let s = lscov(&[1.0, 1.0, 0.0, 1e-20, 2.0, -1.0], 3, 2, &[1e+300, 1.2345678901e-20, 3e-20], 1, Weighting::Covariance { c: &[1e+300, 0.0, 0.0, 0.0, 1.2345678901e-20, 1e-21, 0.0, 1e-21, 3e-20], orthogonal: false }, Cancel::NEVER).unwrap();
    near(&[s.x[0]], &[2.0869135780200002e-19], 1e-13);
    near(&[s.x[1]], &[-9.100000000000001e-20], 1e-13);
    near(&[s.std_err[0]], &[3.6925015761811126e+140], 1e-13);
    near(&[s.std_err[1]], &[1.7320508075688774e+140], 1e-13);
    near(&[s.mse[0]], &[1e+300], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[0]], &[1.3634567890100003e+281], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[1]], &[-6.100000000000001e+280], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[2]], &[-6.100000000000001e+280], 1e-13);
    near(&[s.covariance.as_ref().unwrap()[3]], &[3.0000000000000005e+280], 1e-13);
    let s = lscov(&[1.0, 0.0, 0.0, 0.0, 1.0, 3.0], 3, 2, &[1.0, 2.0, 5.5], 1, Weighting::Weights(&[1e+300, 1e-320, 3e-320]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.0, 1.8392857142857142], 1e-14);
    near(&[s.std_err[1]], &[0.030929478706587094], 1e-13);
    let s = lscov(&[1.0, 1.0, 1.0, 0.0, 1.0, 3.0], 3, 2, &[1.0, 2.0, 5.0], 1, Weighting::Covariance { c: &[2e+40, 1e+40, 0.0, 1e+40, 3e+40, -1e+40, 0.0, -1e+40, 1.5e+40], orthogonal: false }, Cancel::NEVER).unwrap();
    near(&s.x, &[0.9672131147540983, 1.2950819672131149], 1e-13);
    near(&s.std_err, &[0.25396612106278144, 0.10624165079357148], 1e-13);
    near(&s.mse, &[3.2786885245901636e-42], 1e-13);
    near(&s.covariance.unwrap(), &[0.06449879064767536, -0.023112066648750335, -0.023112066648750335, 0.011287288363343187], 1e-13);
    let s = lscov(&[1.0, 1.0, 1.0, 0.0, 1.0, 3.0], 3, 2, &[1.0, 2.0, 5.0], 1, Weighting::Covariance { c: &[2e+40, 1e+40, 0.0, 1e+40, 3e+40, -1e+40, 0.0, -1e+40, 1.5e+40], orthogonal: true }, Cancel::NEVER).unwrap();
    near(&s.x, &[0.9672131147540983, 1.2950819672131149], 1e-13);
    near(&s.std_err, &[0.25396612106278144, 0.10624165079357148], 1e-13);
    near(&s.mse, &[3.2786885245901636e-42], 1e-13);
    near(&s.covariance.unwrap(), &[0.06449879064767536, -0.023112066648750335, -0.023112066648750335, 0.011287288363343187], 1e-13);
    assert_eq!(lscov(&[1.0, 1.0], 2, 1, &[1.0, 1.0], 1, Weighting::Covariance { c: &[1e-320, 1e308, 1e308, 1e-320], orthogonal: false }, Cancel::NEVER), Err(Error::NotSemidefinite));
}

#[test]
fn fills_in_any_unit() {
    let x = &[1.0, 4.0, 9.0, 99.0, 25.0, 36.0, 50.0];
    let f = &[false, false, false, true, false, false, false];
    for s in [1e-300, 1e-106, 1e-52, 1.0, 1e108, 1e200, 2.9e307] {
        let t: Vec<f64> = (0..7).map(|i| f64::from(i) * s).collect();
        for y in [1.0, 1e150, 1e-200] {
            let z: Vec<f64> = x.iter().map(|v| v * y).collect();
            near(&[fill_outliers(&z, f, None, Fill::Linear, Some(&t)).unwrap()[3] / y], &[17.0], 1e-14);
        }
    }
    for s in [1e-300, 1e-106, 1e-52, 1.0, 1e108, 1e200, 2.9e307] {
        let t: Vec<f64> = (0..7).map(|i| f64::from(i) * s).collect();
        for y in [1.0, 1e150, 1e-200] {
            let z: Vec<f64> = x.iter().map(|v| v * y).collect();
            near(&[fill_outliers(&z, f, None, Fill::Pchip, Some(&t)).unwrap()[3] / y], &[16.142857142857142], 1e-14);
        }
    }
    for s in [1e-300, 1e-106, 1e-52, 1.0, 1e108, 1e200, 2.9e307] {
        let t: Vec<f64> = (0..7).map(|i| f64::from(i) * s).collect();
        for y in [1.0, 1e150, 1e-200] {
            let z: Vec<f64> = x.iter().map(|v| v * y).collect();
            near(&[fill_outliers(&z, f, None, Fill::Spline, Some(&t)).unwrap()[3] / y], &[16.03125], 1e-14);
        }
    }
    for s in [1e-300, 1e-106, 1e-52, 1.0, 1e108, 1e200, 2.9e307] {
        let t: Vec<f64> = (0..7).map(|i| f64::from(i) * s).collect();
        for y in [1.0, 1e150, 1e-200] {
            let z: Vec<f64> = x.iter().map(|v| v * y).collect();
            near(&[fill_outliers(&z, f, None, Fill::Makima, Some(&t)).unwrap()[3] / y], &[16.208243243243242], 1e-14);
        }
    }
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Pchip, Some(&[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 7.0])).unwrap(), &[1.5333333333333334, 1.0, 3.0, 2.8714482758620687, 2.0, -1.0, 4.0, -1.0], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Pchip, Some(&[0.0, 4.6663180925160944e-302, 9.332636185032189e-302, 1.8665272370064378e-301, 3.266422664761266e-301, 3.7330544740128755e-301, 4.199686283264485e-301, 6.532845329522532e-301])).unwrap(), &[1.5333333333333334, 1.0, 3.0, 2.8714482758620687, 2.0, -1.0, 4.0, -1.0], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Pchip, Some(&[0.0, 5.617791046444737e+306, 1.1235582092889474e+307, 2.247116418577895e+307, 3.932453732511316e+307, 4.49423283715579e+307, 5.056011941800263e+307, 7.864907465022632e+307])).unwrap(), &[1.5333333333333334, 1.0, 3.0, 2.8714482758620687, 2.0, -1.0, 4.0, -1.0], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Spline, Some(&[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 7.0])).unwrap(), &[-0.9625, 1.0, 3.0, 5.791071428571429, 2.0, -1.0, 4.0, 497.0625], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Spline, Some(&[0.0, 4.6663180925160944e-302, 9.332636185032189e-302, 1.8665272370064378e-301, 3.266422664761266e-301, 3.7330544740128755e-301, 4.199686283264485e-301, 6.532845329522532e-301])).unwrap(), &[-0.9625, 1.0, 3.0, 5.791071428571429, 2.0, -1.0, 4.0, 497.0625], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Spline, Some(&[0.0, 5.617791046444737e+306, 1.1235582092889474e+307, 2.247116418577895e+307, 3.932453732511316e+307, 4.49423283715579e+307, 5.056011941800263e+307, 7.864907465022632e+307])).unwrap(), &[-0.9625, 1.0, 3.0, 5.791071428571429, 2.0, -1.0, 4.0, 497.0625], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Makima, Some(&[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 7.0])).unwrap(), &[-1.1694611943201711, 1.0, 3.0, 3.6628460424299223, 2.0, -1.0, 4.0, -543.0945574491478], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Makima, Some(&[0.0, 4.6663180925160944e-302, 9.332636185032189e-302, 1.8665272370064378e-301, 3.266422664761266e-301, 3.7330544740128755e-301, 4.199686283264485e-301, 6.532845329522532e-301])).unwrap(), &[-1.1694611943201711, 1.0, 3.0, 3.6628460424299223, 2.0, -1.0, 4.0, -543.0945574491478], 1e-14);
    near(&fill_outliers(&[9.0, 1.0, 3.0, 9.0, 2.0, -1.0, 4.0, 9.0], &[true, false, false, true, false, false, false, true], None, Fill::Makima, Some(&[0.0, 5.617791046444737e+306, 1.1235582092889474e+307, 2.247116418577895e+307, 3.932453732511316e+307, 4.49423283715579e+307, 5.056011941800263e+307, 7.864907465022632e+307])).unwrap(), &[-1.1694611943201711, 1.0, 3.0, 3.6628460424299223, 2.0, -1.0, 4.0, -543.0945574491478], 1e-14);
}

#[test]
fn exact_ties() {
    // (equally far ends: the upper one goes first, however the mean is rounded)
    let g = gesd_table(&[0.0, 3.0, 3.0, 1.0, 1.0, 2.0], 2, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![0, 2]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[1.3762047064079508, 1.0], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[1.8871451177839331, 1.7150373123433638], 1e-13);
    let g = gesd_table(&[0.0, -1.0, -3.0, 0.0, 3.0, 3.0], 2, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![2, 5]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[1.4256648712805027, 1.0690449676496976], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[1.8871451177839331, 1.7150373123433638], 1e-13);
    let g = gesd_table(&[0.0, -0.0, -5.0, -5.0, -5.0, -5.0, -5.0], 2, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![1, 0]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[1.4638501094227998, 2.041241452319315], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[2.019968507679597, 1.8871451177839331], 1e-13);
    let g = gesd_table(&[1.1125369292536007e-308, 1.112536929253602e-308, 3.337610787760801e-308, 3.337610787760802e-308], 1, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![0]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[0.8660254037844393], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[1.48125], 1e-13);
    let g = gesd_table(&[1e-300, 2e-300, 3e-300, 5e-300, 1e+260], 2, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![4, 3]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[1.7888543819998317, 1.3174650984805198], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[1.7150373123433638, 1.48125], 1e-13);
    let g = gesd_table(&[3e-323, -2.5e-323, 4.4e-323, 4e-323, -3e-323, 5e-324, 2.77e-322], 5, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![6, 4, 1, 5, 0]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[2.1756556508940132, 1.2458879869921564, 1.51589011760902, 1.404878717372541, 1.0910894511799618], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[2.019968507679597, 1.8871451177839331, 1.7150373123433638, 1.48125, 1.1543048513440384], 1e-13);
    let g = gesd_table(&[5.99999999e-315, -4.99999999e-315, 8.999999986e-315, 7.99999999e-315, -5.99999999e-315, 1e-315, 5.599999991497e-312], 5, 0.05, Cancel::NEVER).unwrap();
    assert_eq!(g.iter().map(|s| s.index).collect::<Vec<_>>(), vec![6, 4, 1, 5, 0]);
    near(&g.iter().map(|s| s.statistic).collect::<Vec<_>>(), &[2.2677777686636817, 1.2458879869921564, 1.51589011760902, 1.404878717372541, 1.0910894511799618], 1e-14);
    near(&g.iter().map(|s| s.critical).collect::<Vec<_>>(), &[2.019968507679597, 1.8871451177839331, 1.7150373123433638, 1.48125, 1.1543048513440384], 1e-13);
    let o = is_outlier(&[0.0, 3.0, 3.0, 1.0, 1.0, 2.0], Method::Gesd(Some(5)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[0, 1, 2, 5]);
    near(&o.lower, &[NAN], 1e-13);
    near(&o.upper, &[NAN], 1e-13);
    near(&o.center.unwrap(), &[1.0], 1e-13);
    let o = is_outlier(&[4.0, 3.0, 5.0, 1.0, 3.0, 2.0, -51.0, 1.0, 5.0, 57.0], Method::Gesd(Some(8)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[0, 1, 2, 4, 5, 6, 8, 9]);
    near(&o.lower, &[NAN], 1e-13);
    near(&o.upper, &[NAN], 1e-13);
    near(&o.center.unwrap(), &[1.0], 1e-13);
    let o = is_outlier(&[-3.0, -115.0, -4.0, 8.0, -4.0, 6.0, 6.0, 5.0], Method::Gesd(Some(4)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[1]);
    near(&o.lower, &[-8.87786331907617], 1e-13);
    near(&o.upper, &[12.87786331907617], 1e-13);
    near(&o.center.unwrap(), &[2.0], 1e-13);
    let o = is_outlier(&[-19.0, -3.0, -1.0, 0.0, 5.0, 4.0, 0.0, 0.0, 5.0, 5.0, -2.0, -1.0], Method::Gesd(Some(6)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[0, 1, 4, 5, 8, 9]);
    near(&o.lower, &[-2.2075142030516988], 1e-13);
    near(&o.upper, &[0.8741808697183656], 1e-13);
    near(&o.center.unwrap(), &[-0.6666666666666666], 1e-13);
    let o = is_outlier(&[-54.0, 26.0, -15.0, -9.0, -14.0, -13.0, -19.0, -19.0, -9.0], Method::Gesd(Some(8)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[0, 1, 2, 3, 4, 5, 8]);
    near(&o.lower, &[NAN], 1e-13);
    near(&o.upper, &[NAN], 1e-13);
    near(&o.center.unwrap(), &[-19.0], 1e-13);
    let o = is_outlier(&[2.0, -1.0, 3.0, -1.0, 3.0, -1.0, 2.0, -3.0, 2.0, 3.0, -1.0, -3.0, 2.0, -1.0, -1.0, -1.0, 3.0, -3.0, 3.0, 1.0, 2.0, -1.0, 2.0, -3.0], Method::Gesd(Some(12)), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[]);
    near(&o.lower, &[-5.830448321850474], 1e-13);
    near(&o.upper, &[6.497114988517141], 1e-13);
    near(&o.center.unwrap(), &[0.3333333333333333], 1e-13);
    let o = is_outlier(&[5.0, 5.0, 5.0, 5.0, 5.0, 4.0, 6.0, -40.0, 50.0], Method::Grubbs, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[]);
    near(&o.lower, &[-44.849899085010684], 1e-13);
    near(&o.upper, &[54.849899085010684], 1e-13);
    near(&o.center.unwrap(), &[5.0], 1e-13);
}

#[test]
fn small_or_close() {
    // (a finite threshold keeps its digits beside an infinite one: plain arithmetic)
    let o = is_outlier(&[-INF, -1e300, -1e300, 1e-308, 1e-308, 1e-308, 1e-308, 3e-308], Method::Percentiles(5.0, 80.0), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[7]);
    assert_eq!((o.lower, o.upper), (vec![-INF], vec![1e-308]));
    let o = is_outlier(&[INF, 1e300, 1e300, -1e-308, -1e-308, -1e-308, -1e-308, -3e-308], Method::Percentiles(20.0, 95.0), None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[7]);
    assert_eq!((o.lower, o.upper), (vec![-1e-308], vec![INF]));
    // (the previous element is nearer by less than the rounding of the distances; then an exact tie)
    near(&fill_outliers(&[1.0, 9.0, 3.0], &[false, true, false], None, Fill::Nearest, Some(&[0.13, 1.27, 2.41])).unwrap(), &[1.0, 1.0, 3.0], 0.0);
    near(&fill_outliers(&[1.0, 9.0, 3.0], &[false, true, false], None, Fill::Nearest, Some(&[0.25, 1.25, 2.25])).unwrap(), &[1.0, 3.0, 3.0], 0.0);
    near(&fill_outliers(&[1.0, 9.0, 3.0], &[false, true, false], None, Fill::Nearest, Some(&[0.25, 1.25, 2.0])).unwrap(), &[1.0, 3.0, 3.0], 0.0);
}

#[test]
fn rows_far_apart_and_rank_0() {
    // (products of a heavy row beside a light one overflow unless the rows are brought to one size)
    let s = lscov(&[1.3131670534981554, 1.050352127177095, 0.10124087963365343, 0.011159204808052948], 2, 2, &[1.3769838587569928e-88, 1.4994194593760675e+54], 1, Weighting::Covariance { c: &[4.1986725672294305e-140, 0.0, 0.0, 4.351082437154956e+186], orthogonal: false }, Cancel::NEVER).unwrap();
    near(&s.x, &[1.655702526239423e+54, -2.1475653073331714e+55], 1e-13);
    near(&s.std_err, &[0.0, 0.0], 1e-13);
    near(&s.mse, &[0.0], 1e-13);
    near(&s.covariance.unwrap(), &[0.0, 0.0, 0.0, 0.0], 1e-13);
    let s = lscov(&[1.3131670534981554, 1.050352127177095, 0.10124087963365343, 0.011159204808052948], 2, 2, &[1.3769838587569928e-88, 1.4994194593760675e+54], 1, Weighting::Weights(&[2.3817051317718447e+139, 2.2982786799458352e-187]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.655702526239423e+54, -2.1475653073331714e+55], 1e-13);
    near(&s.std_err, &[0.0, 0.0], 1e-13);
    near(&s.mse, &[0.0], 1e-13);
    near(&s.covariance.unwrap(), &[0.0, 0.0, 0.0, 0.0], 1e-13);
    let s = lscov(&[1.0, 2.0, 0.5, -1.0, 1.5, 3.0], 3, 2, &[1.0, 2.0, -1.0], 1, Weighting::Weights(&[1e-270, 2e-270, 1e+300]), Cancel::NEVER).unwrap();
    near(&s.x, &[1.2727272727272727, -0.5454545454545454], 1e-13);
    near(&s.std_err, &[0.3305953782170872, 0.055099229702847856], 1e-13);
    near(&s.mse, &[8.181818181818182e-271], 1e-13);
    near(&s.covariance.unwrap(), &[0.1092933040984989, -0.01821555068308315, -0.01821555068308315, 0.0030359251138471917], 1e-13);
    let s = lscov(&[1.0, -0.5, 2.0, 0.7, 0.3, 1.1, 0.4, -1.3], 4, 2, &[1.0, 2.0, -0.5, 0.25], 1, Weighting::Covariance { c: &[1.0, 0.0, 0.0, 0.0, 0.0, 1e-16, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1e-16], orthogonal: true }, Cancel::NEVER).unwrap();
    near(&s.x, &[23.958333333330344, 12.708333333331826], 1e-13);
    near(&s.std_err, &[6.003150156938626e-06, 3.0324668879561698e-06], 1e-13);
    near(&s.mse, &[1789.4637586803335], 1e-13);
    near(&s.covariance.unwrap(), &[3.6037811806752246e-11, 1.814317421995113e-11, 1.814317421995113e-11, 9.195855426550578e-12], 1e-13);
    let s = lscov(&[1.0, -0.5, 2.0, 0.7, 0.3, 1.1, 0.4, -1.3], 4, 2, &[1.0, 2.0, -0.5, 0.25], 1, Weighting::Covariance { c: &[1.0, 0.0, 0.0, 0.0, 0.0, 1.499696813895631e-241, 0.0, 0.0, 0.0, 0.0, 1.6069380442589903e+60, 0.0, 0.0, 0.0, 0.0, 1.499696813895631e-241], orthogonal: true }, Cancel::NEVER).unwrap();
    near(&s.x, &[23.958333333333336, 12.708333333333334], 1e-13);
    near(&s.std_err, &[1.040318639286908e-118, 5.255127298314918e-119], 1e-13);
    near(&s.mse, &[358.3387586805556], 1e-13);
    near(&s.covariance.unwrap(), &[1.0822628712477638e-236, 5.44863376559219e-237, 5.44863376559219e-237, 2.761636292149466e-237], 1e-13);
    // (a solution of 1 beside one of 1e-100)
    let s = lscov(&[1.0, 0.0, 0.0, 1.0], 2, 2, &[1.0, 1e-100], 1, Weighting::None, Cancel::NEVER).unwrap();
    assert_eq!(s.x, vec![1.0, 1e-100]);
    // (rank 0: all of b is left)
    let s = lscov(&[0.0, 0.0, 0.0], 3, 1, &[1.0, 1.0, 2.0], 1, Weighting::None, Cancel::NEVER).unwrap();
    near(&s.x, &[0.0], 1e-14);
    near(&s.std_err, &[0.0], 1e-14);
    near(&s.mse, &[2.0], 1e-14);
    assert_eq!((s.covariance, s.rank, s.used), (Some(vec![0.0]), 0, vec![false]));
    let s = lscov(&[1.0, 2.0, 3.0], 3, 1, &[1.0, 1.0, 2.0], 1, Weighting::Weights(&[0.0, 0.0, 0.0]), Cancel::NEVER).unwrap();
    near(&s.x, &[0.0], 1e-14);
    near(&s.std_err, &[0.0], 1e-14);
    near(&s.mse, &[0.0], 1e-14);
    assert_eq!((s.covariance, s.rank, s.used), (Some(vec![0.0]), 0, vec![false]));
    let s = lscov(&[0.0, 0.0], 2, 1, &[1.0, 1.5, 2.0, -1.0], 2, Weighting::Weights(&[2.0, 3.0]), Cancel::NEVER).unwrap();
    near(&s.x, &[0.0, 0.0], 1e-14);
    near(&s.std_err, &[0.0, 0.0], 1e-14);
    near(&s.mse, &[4.375, 5.5], 1e-14);
    assert_eq!((s.covariance, s.rank, s.used), (None, 0, vec![false]));
    let s = lscov(&[0.0, 0.0], 2, 1, &[1.0, 1.5], 1, Weighting::Covariance { c: &[5.0, 2.0, 2.0, 1.0], orthogonal: false }, Cancel::NEVER).unwrap();
    near(&s.x, &[0.0], 1e-14);
    near(&s.std_err, &[0.0], 1e-14);
    near(&s.mse, &[3.125], 1e-14);
    assert_eq!((s.covariance, s.rank, s.used), (Some(vec![0.0]), 0, vec![false]));
    let s = lscov(&[0.0, 0.0], 2, 1, &[1.0, 1.5], 1, Weighting::Covariance { c: &[5.0, 2.0, 2.0, 1.0], orthogonal: true }, Cancel::NEVER).unwrap();
    near(&s.x, &[0.0], 1e-14);
    near(&s.std_err, &[0.0], 1e-14);
    near(&s.mse, &[3.125], 1e-14);
    assert_eq!((s.covariance, s.rank, s.used), (Some(vec![0.0]), 0, vec![false]));
}

#[test]
fn curves_on_unequal_distances() {
    // what SPEC.md says of distances q times apart: the spline can lose about 3e-16 q^2, makima 1e-16 q, pchip nothing.
    // (distances, values, the marked one, q, the smallest loss of the spline, then spline, pchip and makima in 100 digits;
    // a spline that no longer loses this much is no fault: then SPEC.md has to be changed)
    let cases: &[(&[f64], &[f64], usize, f64, f64, [f64; 3])] = &[
        (&[0.0, 4623975766.580262, 4623975768.010782, 4782218521.13313, 6596437707.9717455], &[-0.50553952012196, -2.3853161831390675, -0.17060045885971692, 0.9621316933314836, 1.0130026309316462], 3, 3.23e+09, 1.0, [233046646.89108786, 0.09202419525449233, 110407869.76436031]),
        (&[0.0, 8349932303.84711, 8349932321.888032, 8349932342.311776, 8349937845.358694], &[-0.4247421153374523, 0.7018467659100969, -0.3175109333550717, 0.4305347967599696, -0.24581198929231163], 1, 4.09e+08, 0.01, [-0.982899720674402, -0.31751093405012504, -0.6477121746063523]),
        (&[0.0, 665916169.0005639, 665916435.0979472, 2494374956.7399607, 2494375589.0603666], &[-0.7477453147809543, -0.1559101681029318, 0.24548026332040496, -1.947675574432834, -0.5684443842711705], 3, 6.87e+06, 0.001, [3.0043287136144756, -0.5684435398536436, -0.21076396925027083]),
        (&[0.0, 1312863.8886669625, 1312865.384504947, 2665460.969577073, 2665462.4067452466], &[-0.4182969879246577, 0.7500623467338586, -0.1310345956864047, -1.278442399618799, 1.0677134840850449], 3, 9.04e+05, 1e-05, [-0.6509832803625464, 1.0677096629896348, 0.7502603285926759]),
        (&[0.0, 122696.3150622141, 122697.67249945004, 244975.04925545008, 244976.38178192006], &[0.04038410694833185, -1.562883547914919, -0.7743819475482068, -0.01422234724558709, -0.010625587135091064], 3, 9.04e+04, 1e-07, [1.5347528115950853, -0.010625587135100924, 0.2796247736634707]),
    ];
    for &(t, x, j, q, least, want) in cases {
        let f: Vec<bool> = (0..5).map(|i| i == j).collect();
        let loss = |how, want: f64| {
            let got = fill_outliers(x, &f, None, how, Some(t)).unwrap()[j];
            (got - want).abs() / x.iter().fold(want.abs(), |m, v| m.max(v.abs()))
        };
        let e = [loss(Fill::Spline, want[0]), loss(Fill::Pchip, want[1]), loss(Fill::Makima, want[2])];
        assert!(e[0] > least && e[0] < 1e-15 * q * q && e[1] < 2e-15 && e[2] < 1e-15 + 3e-16 * q, "{q:e}: {e:?}");
    }
}

#[test]
fn short_last_piece() {
    near(&detrend(&[0.0, 0.0, 0.0, 1.0, 0.0], Trend { degree: 1, breaks: &[4.0], continuous: true }, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[0.2, -0.1, -0.4, 0.3, 0.0], 1e-14);
    near(&detrend(&[0.0, 0.0, 0.0, 1.0, 0.0], Trend { degree: 1, breaks: &[4.0], continuous: false }, None, NanFlag::Include, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.0, 0.0, 0.0], 0.0);
}

#[test]
fn sums_at_the_ends() {
    let (m, s) = movmean_std(&[1.0, INF, 2.0, -INF, 3.0, 5.0, 6.0], Window::Length(3.0), NanFlag::Include, None, Cancel::NEVER).unwrap();
    near(&m, &[INF, INF, NAN, -INF, -INF, 4.666666666666667, 5.5], 1e-14);
    near(&s[..5], &[NAN, NAN, NAN, NAN, NAN], 1e-14);
}

#[test]
fn windows_with_options() {
    let x = &[2.5, -1.25, 7.0, 3.5, 0.75, 11.0, 3.5, -4.0, 6.25];
    let z = &[2.5, NAN, 7.0, 3.5, 0.75, NAN, 3.5, -4.0, 6.25];
    let t: &[f64] = &[0.0, 0.5, 1.0, 2.0, 3.5, 4.0, 4.5, 6.0, 7.0];
    near(&movmad(z, Window::Around(3.0, 1.0), NanFlag::Omit, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[0.0, 2.25, 1.0, 1.375, 2.75, 1.375, 1.375, 2.75, 2.75], 1e-14);
    near(&movmedian(z, Window::Around(3.0, 1.0), NanFlag::Omit, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[2.5, 4.75, 3.5, 3.0, 3.5, 3.5, 2.125, 2.125, 3.5], 1e-14);
    near(&movmad(z, Window::Around(3.0, 1.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN], 1e-14);
    near(&movmedian(z, Window::Around(3.0, 1.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN], 1e-14);
    near(&movmad(z, Window::Around(3.0, 1.0), NanFlag::Include, Endpoints::Value(9.0), None, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN], 1e-14);
    near(&movmedian(z, Window::Around(3.0, 1.0), NanFlag::Include, Endpoints::Value(9.0), None, Cancel::NEVER).unwrap(), &[NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN, NAN], 1e-14);
    near(&movmad(x, Window::Length(131.0), NanFlag::Include, Endpoints::Value(9.0), None, Cancel::NEVER).unwrap(), &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 1e-14);
    let g: Vec<f64> = (0..140u32).map(|i| f64::from((i * i * 37 + 11 * i) % 101) / 4.0).collect();
    let m = movmad(&g, Window::Length(135.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap();
    assert_eq!(m.iter().filter(|v| v.is_nan()).count(), 134);
    near(&m[66..70], &[NAN, 5.25, 5.25, 5.0], 1e-14);
    near(&movmedian(x, Window::Length(131.0), NanFlag::Include, Endpoints::Value(9.0), None, Cancel::NEVER).unwrap(), &[9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0, 9.0], 1e-14);
    let g: Vec<f64> = (0..140u32).map(|i| f64::from((i * i * 37 + 11 * i) % 101) / 4.0).collect();
    let m = movmedian(&g, Window::Length(135.0), NanFlag::Include, Endpoints::Fill, None, Cancel::NEVER).unwrap();
    assert_eq!(m.iter().filter(|v| v.is_nan()).count(), 134);
    near(&m[66..70], &[NAN, 12.5, 12.5, 13.25], 1e-14);
    let (m, s) = movmean_std(x, Window::Around(1.0, 0.5), NanFlag::Include, Some(t), Cancel::NEVER).unwrap();
    near(&m, &[0.625, 2.75, 2.75, 5.25, 5.875, 5.083333333333333, 5.083333333333333, -4.0, 1.125], 1e-14);
    near(&s, &[2.6516504294495533, 4.130677910464576, 4.130677910464576, 2.4748737341529163, 7.247844507162112, 5.305264680799001, 5.305264680799001, 0.0, 7.247844507162112], 1e-13);
    let o = is_outlier(x, Method::MovMean(Window::Length(2.0)), Some(1.0), Some(t), Cancel::NEVER).unwrap();
    marks(&o.flags, &[2, 5]);
    near(&o.lower, &[-2.0266504294495533, -1.3806779104645766, -1.3806779104645766, 2.7751262658470837, -1.372844507162112, -0.22193134746566837, -0.22193134746566837, -4.0, -6.122844507162112], 1e-13);
    near(&o.upper, &[3.2766504294495533, 6.880677910464576, 6.880677910464576, 7.724873734152916, 13.122844507162112, 10.388598014132334, 10.388598014132334, -4.0, 8.372844507162112], 1e-13);
    near(&o.center.unwrap(), &[0.625, 2.75, 2.75, 5.25, 5.875, 5.083333333333333, 5.083333333333333, -4.0, 1.125], 1e-13);
}

#[test]
fn ends_and_tables() {
    // (P(T > t) at the ends of the range, and the sign of t)
    near(&[t_two_sided(0.0, 3.0).unwrap(), t_two_sided(INF, 3.0).unwrap(), t_two_sided(NAN, 3.0).unwrap()], &[1.0, 0.0, NAN], 1e-14);
    near(&[t_two_sided(-1.7, 4.0).unwrap()], &[0.16435494127005015], 2e-14);
    near(&[t_upper_quantile(0.5, 3.0).unwrap(), t_upper_quantile(0.0, 3.0).unwrap()], &[0.0, INF], 1e-14);
    // (one degree of freedom: 1 - 2 atan(|t|)/pi, for large t 2/(pi |t|))
    near(&[t_two_sided(1e12, 1.0).unwrap()], &[6.366197723675813e-13], 2e-14);
    near(&[t_two_sided(-1e200, 1.0).unwrap()], &[6.3661977236758134e-201], 2e-13);
    // (thresholds for each element; one marked element before all others)
    let th = Thresholds { lower: &[0.0, 1.0, 2.0], upper: &[5.0, 6.0, 7.0], center: Some(&[2.5, 3.5, 4.5]) };
    near(&fill_outliers(&[9.0, -9.0, 9.0], &[true; 3], Some(th), Fill::Clip, None).unwrap(), &[5.0, 1.0, 7.0], 0.0);
    near(&fill_outliers(&[9.0, -9.0, 9.0], &[true; 3], Some(th), Fill::Center, None).unwrap(), &[2.5, 3.5, 4.5], 0.0);
    near(&fill_outliers(&[9.0, 1.0, 2.0, 9.0], &[true, false, false, true], None, Fill::Nearest, None).unwrap(), &[1.0, 1.0, 2.0, 2.0], 0.0);
}

#[test]
fn least_squares_with_options() {
    let s = lscov(&[1.0, 1.0, 1.0, 1.0, 1.0, 1.00001, 1.0, 0.99998], 4, 2, &[1.0, 2.0, 3.0, 5.0], 1, Weighting::None, Cancel::NEVER).unwrap();
    assert_eq!(s.rank, 2);
    near(&s.x, &[110528.7894733384, -110526.31578912788], 1e-9);
    near(&s.std_err, &[55699.88835453415, 55700.02760129596], 1e-9);
    near(&s.mse, &[1.4736842105301908], 1e-9);
    near(&s.covariance.unwrap(), &[3102477562.7075696, -3102485318.552445, -3102485318.552445, 3102493074.785132], 1e-9);
    let s = lscov(&[3.0, 1.0, 2.0, 1.0], 4, 1, &[11.0, -8.0, 19.0, 7.0, -6.0, 5.0, -11.0, -4.0], 2, Weighting::Covariance { c: &[10.0, 1.0, 9.0, 4.0, 1.0, 5.0, -4.0, -1.0, 9.0, -4.0, 13.0, 5.0, 4.0, -1.0, 5.0, 2.0], orthogonal: false }, Cancel::NEVER).unwrap();
    assert_eq!(s.rank, 1);
    near(&s.x, &[2.0, -1.0], 1e-13);
    near(&s.std_err, &[5.0, 3.0], 1e-13);
    near(&s.mse, &[25.0, 9.0], 1e-13);
    assert_eq!(s.covariance, None);
    let s = lscov(&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 4.21, 1.2, 1.06, 3.49, -4.51, -6.04, 5.0, -0.77, 5.84, 0.79, -4.93, 5.17], 6, 3, &[26.5, 7.9, -11.8, 39.9, -18.9, 34.7, 1.0, 0.0, 2.0, 1.0, 0.5, 0.25], 2, Weighting::Weights(&[1.0, 2.0, 0.5, 1.0, 0.25, 3.0]), Cancel::NEVER).unwrap();
    assert_eq!(s.rank, 3);
    near(&s.x, &[15.282727853575556, -0.35854157028635353, 2.524495962366094, 0.29982901700210124, 0.08823379499970561, 0.10778318436385026], 1e-12);
    near(&s.std_err, &[11.523148989724964, 2.184256466592912, 3.05334566282205, 0.30380585975275703, 0.057587549579155226, 0.08050093815875806], 1e-12);
    near(&s.mse, &[556.1031934404292, 0.38654968801366724], 1e-12);
    assert_eq!(s.covariance, None);
    let s = lscov(&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 4.21, 1.2, 1.06, 3.49, -4.51, -6.04, 5.0, -0.77, 5.84, 0.79, -4.93, 5.17], 6, 3, &[26.5, 7.9, -11.8, 39.9, -18.9, 34.7, 1.0, 0.0, 2.0, 1.0, 0.5, 0.25], 2, Weighting::Covariance { c: &[5.0, 2.0, 0.0, 2.0, 0.0, 1.0, 2.0, 2.0, 2.0, 1.0, 1.0, 0.0, 0.0, 2.0, 5.0, 3.0, 2.0, 1.0, 2.0, 1.0, 3.0, 11.0, 1.0, 3.0, 0.0, 1.0, 2.0, 1.0, 6.0, 2.0, 1.0, 0.0, 1.0, 3.0, 2.0, 3.0], orthogonal: false }, Cancel::NEVER).unwrap();
    assert_eq!(s.rank, 3);
    near(&s.x, &[20.56088744208062, -3.038089202454409, -0.4042387256708109, -0.22770219944160222, 0.2220518487339975, 0.19102522370477765], 1e-11);
    near(&s.std_err, &[18.982925145924483, 2.6164364371008015, 1.6265853483287576, 0.776573213831817, 0.10703589868931579, 0.06654204248361596], 1e-11);
    near(&s.mse, &[261.5476429791989, 0.4377129070505417], 1e-11);
    assert_eq!(s.covariance, None);
    let s = lscov(&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 4.21, 1.2, 1.06, 3.49, -4.51, -6.04, 5.0, -0.77, 5.84, 0.79, -4.93, 5.17], 6, 3, &[26.5, 7.9, -11.8, 39.9, -18.9, 34.7, 1.0, 0.0, 2.0, 1.0, 0.5, 0.25], 2, Weighting::Covariance { c: &[5.0, 2.0, 0.0, 2.0, 0.0, 1.0, 2.0, 2.0, 2.0, 1.0, 1.0, 0.0, 0.0, 2.0, 5.0, 3.0, 2.0, 1.0, 2.0, 1.0, 3.0, 11.0, 1.0, 3.0, 0.0, 1.0, 2.0, 1.0, 6.0, 2.0, 1.0, 0.0, 1.0, 3.0, 2.0, 3.0], orthogonal: true }, Cancel::NEVER).unwrap();
    assert_eq!(s.rank, 3);
    near(&s.x, &[20.56088744208062, -3.038089202454409, -0.4042387256708109, -0.22770219944160222, 0.2220518487339975, 0.19102522370477765], 1e-11);
    near(&s.std_err, &[18.982925145924483, 2.6164364371008015, 1.6265853483287576, 0.776573213831817, 0.10703589868931579, 0.06654204248361596], 1e-11);
    near(&s.mse, &[261.5476429791989, 0.4377129070505417], 1e-11);
    assert_eq!(s.covariance, None);
    // (C symmetric but for a rounding, and not)
    let c = |q: f64| lscov(&[1.0, 2.0], 2, 1, &[1.0, 1.0], 1, Weighting::Covariance { c: &[1.0, 0.5, q, 1.0], orthogonal: false }, Cancel::NEVER);
    assert!(c(0.5 + f64::EPSILON).is_ok());
    assert_eq!(c(0.5 + 1e-10), Err(Error::NotSemidefinite));
    assert_eq!(c(1.5), Err(Error::NotSemidefinite));
}

#[test]
fn high_degree() {
    let x: Vec<f64> = (0..40u32).map(|i| f64::from((i * i * 7 + 3 * i) % 23)).collect();
    // (degree 20: the basis must be the Legendre polynomials; and a breakpoint given twice is one)
    let d = detrend(&x, Trend { degree: 20, breaks: &[], continuous: false }, None, NanFlag::Include, Cancel::NEVER).unwrap();
    near(&d, &[-0.001090025815318438, 0.0008495940531262306, 0.09009530779716807, -0.6883054259473478, 2.397640523943, -4.435877649190225, 3.4532166802950783, 2.175197180476637, -6.393887749668752, 2.3577152441251488, 4.174166665591876, -3.527352603826518, 1.0416260006940852, -4.383229968713748, 4.321233407882782, 4.125221178498942, -6.070322290022876, -4.046471474983154, 10.871355888266809, -5.461780483456713, -5.461780483456713, 10.871355888266809, -4.046471474983154, -6.070322290022876, 4.125221178498942, 4.321233407882782, -4.383229968713748, 1.0416260006940852, -3.527352603826518, 4.174166665591876, 2.3577152441251488, -6.393887749668752, 2.175197180476637, 3.4532166802950783, -4.435877649190225, 2.397640523943, -0.6883054259473478, 0.09009530779716807, 0.0008495940531262306, -0.001090025815318438], 1e-12);
    let d = detrend(&x, Trend { degree: 2, breaks: &[20.5, 9.0, 20.5], continuous: true }, None, NanFlag::Include, Cancel::NEVER).unwrap();
    near(&d, &[-3.8449670080944762, 4.930233382108734, 4.5729098002034645, -4.916937753810286, -0.539309279932517, -5.294204778163229, 3.8183757514975785, 3.798432309049905, -5.35403510550625, 4.1747479944408505, 4.358367921572998, -4.80317532410981, -0.30988174260757007, -5.161751333920284, 3.6412159019520485, 3.0990199650094272, -6.788339144748147, -3.0208614273206758, 14.401453117291842, -0.5213955109105928, -1.4206594128067531, 12.022982084640354, -6.452778693344835, -10.847941746762322, -1.162507075612105, -0.39647467989418483, -8.54984455960856, -2.622616714755235, -5.614791145334205, 5.473632148654528, 7.642653167210964, 0.8922719103351038, 8.222488378026947, 6.633302570286492, -3.875285512886258, -0.30327587149130597, -5.6506685055286505, 3.0825365850017086, 2.896339400099771, -6.209260060234464], 1e-13);
    let d = detrend(&x, Trend { degree: 2, breaks: &[20.5, 9.0, 20.5], continuous: false }, None, NanFlag::Include, Cancel::NEVER).unwrap();
    near(&d, &[-4.791666666666667, 5.065476190476191, 5.339285714285714, -3.9702380952380953, 0.13690476190476192, -5.339285714285714, 2.6011904761904763, 0.9583333333333334, -5.118131868131868, 4.830919080919081, 5.2789710289710285, -3.773976023976024, 0.672077922077922, -4.3828671328671325, 4.061188811188811, 3.0042457542457544, -7.553696303696304, -4.612637362637362, 11.827422577422578, -4.233516483516484, 1.135064935064935, 14.057826384142174, -4.891364775575302, -9.712508544087491, -0.4056049213943951, 0.02934609250398724, -8.407655502392345, -2.7166097060833905, -5.89751651856915, 5.049624060150376, 7.124812030075188, 0.3280473912052859, 7.65933014354067, 6.118660287081339, -4.293962178172705, -0.5785372522214628, -5.735064935064935, 3.2364547732968787, 3.336021872863978, -5.4363636363636365], 1e-13);
}

#[test]
fn small_beside_large() {
    let each = |got: &[f64], want: &[f64], tol: f64| {
        assert_eq!(got.len(), want.len());
        got.iter().zip(want).for_each(|(g, w)| near(&[*g], &[*w], tol));
    };
    let x = &[1.5e-60, 3.5e-60, -2.5e-60, 7.5e-61, 5e+80, -4e+90, 2.25e-60];
    let o = is_outlier(x, Method::Median, None, None, Cancel::NEVER).unwrap();
    marks(&o.flags, &[4, 5]);
    each(&[o.lower[0], o.upper[0], o.center.unwrap()[0]], &[-7.39561331103361e-60, 1.039561331103361e-59, 1.5e-60], 1e-14);
    each(&fill_outliers(x, &o.flags, None, Fill::Linear, None).unwrap(), &[1.5e-60, 3.5e-60, -2.5e-60, 7.5e-61, 1.25e-60, 1.7500000000000002e-60, 2.25e-60], 1e-14);
    each(&fill_outliers(x, &[false, false, false, false, false, true, false], None, Fill::Linear, None).unwrap(), &[1.5e-60, 3.5e-60, -2.5e-60, 7.5e-61, 5e+80, 2.5e+80, 2.25e-60], 1e-14);
}
