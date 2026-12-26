//! Regression pins: the best point after a fixed number of evaluations, recorded from OUR OWN run.
//! They are no evidence that the values are right (that is in fixed.rs and in check/); they only make a
//! changed constant visible that leaves the final optimum alone, such as a radius rule.
use sagebrush_dfo::*;

fn no() -> bool {
    false
}
fn rosen(x: &[f64]) -> f64 {
    100.0 * (x[1] - x[0] * x[0]) * (x[1] - x[0] * x[0]) + (1.0 - x[0]) * (1.0 - x[0])
}
fn wood(x: &[f64]) -> f64 {
    let q = |v: f64| v * v;
    100.0 * q(x[1] - x[0] * x[0]) + q(1.0 - x[0]) + 90.0 * q(x[3] - x[2] * x[2]) + q(1.0 - x[2])
        + 10.0 * q(x[1] + x[3] - 2.0) + 0.1 * q(x[1] - x[3])
}
fn valley(x: &[f64]) -> f64 {
    let q = |v: f64| v * v;
    1e4 * q(x[0] + x[1] - 1.0) + q(x[0] - x[1] * x[2]) + q(x[2] - 3.0) + q(q(x[0]))
}
fn suzuki(x: &[f64], c: &mut [f64]) -> f64 {
    let (a, b, d, e) = (x[0], x[1], x[2], x[3]);
    c[0] = 8.0 - a * a - b * b - d * d - e * e - a + b - d + e;
    c[1] = 10.0 - a * a - 2.0 * b * b - d * d - 2.0 * e * e + a + e;
    c[2] = 5.0 - 2.0 * a * a - b * b - d * d - 2.0 * a + b + e;
    a * a + b * b + 2.0 * d * d + e * e - 5.0 * a - 5.0 * b - 21.0 * d + 7.0 * e
}
fn hs71(x: &[f64], c: &mut [f64]) -> f64 {
    c[0] = x[0] * x[1] * x[2] * x[3] - 25.0;
    c[1] = x.iter().map(|v| v * v).sum::<f64>() - 40.0;
    x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2]
}

fn runs(evals: usize) -> Vec<Outcome> {
    let common = Common { max_evals: evals, ..Default::default() };
    let at = |x0| Problem { x0, ..Default::default() };
    let r2: &[f64] = &[-1.2, 1.0];
    let w4: &[f64] = &[-3.0, -1.0, -3.0, -1.0];
    let v3: &[f64] = &[2.0, 0.5, -1.0];
    let boxed = Problem { x0: w4, lower: Some(&[-10.0, -1.5, -3.25, -10.0]), upper: Some(&[-0.5, 10.0, 0.25, 0.5]), scale: None };
    let quad = |f: &mut dyn FnMut(&[f64]) -> f64, p: &Problem<'_>, points| {
        minimize_quadratic(f, p, &QuadraticOptions { common, points, rho_end: 1e-4, ..Default::default() }, &no).unwrap()
    };
    let lin = LinearOptions { common, rho_end: 1e-4, ..Default::default() };
    let p71 = Problem { x0: &[1.0, 5.0, 5.0, 1.0], lower: Some(&[1.0; 4]), upper: Some(&[5.0; 4]), scale: None };
    let mut resid = |x: &[f64], r: &mut [f64]| {
        r[0] = 10.0 * (x[1] - x[0] * x[0]);
        r[1] = 1.0 - x[0];
        r[2] = x[0] * x[1] - 2.0;
    };
    let ps = PatternOptions { common, ..Default::default() };
    vec![
        quad(&mut |x| rosen(x), &at(r2), 0),
        quad(&mut |x| wood(x), &at(w4), 0),
        quad(&mut |x| wood(x), &boxed, 0),
        quad(&mut |x| valley(x), &at(v3), 5),
        quad(&mut |x| valley(x), &at(v3), 10),
        minimize_constrained(&mut suzuki, 3, 0, &at(&[0.0; 4]), &lin, &no).unwrap(),
        minimize_constrained(&mut hs71, 1, 1, &p71, &lin, &no).unwrap(),
        minimize_constrained(&mut |x, _| valley(x), 0, 0, &at(v3), &lin, &no).unwrap(),
        least_squares(&mut resid, 3, &at(r2), &lin, &no).unwrap(),
        pattern_search(&mut |x| rosen(x), &at(r2), &Default::default(), &ps, &no).unwrap().outcome,
        nelder_mead(&mut |x| wood(x), &at(w4), &NelderMeadOptions { common, ..Default::default() }, &no).unwrap(),
    ]
}

#[test]
fn pinned_paths() {
    let mut bad = String::new();
    let mut k = 0;
    for n in [12, 25, 45, 80] {
        for r in runs(n) {
            let want = PINS.get(k).copied().unwrap_or((0.0, 0.0));
            k += 1;
            let got = (r.f, r.x[0]);
            if (got.0 - want.0).abs() > 1e-5 * want.0.abs() + 1e-9 || (got.1 - want.1).abs() > 1e-5 * (1.0 + want.1.abs()) {
                bad += &format!("    {got:?}, // entry {}\n", k - 1);
            }
        }
    }
    assert!(bad.is_empty() && k == PINS.len(), "\n{bad}");
}

/// (f, x[0]) of the best point.
#[rustfmt::skip]
const PINS: &[(f64, f64)] = &[
    (4.607983781817144, -1.1361356833506626),
    (1152.1298316584366, -1.9962598428402125),
    (1128.3595214092406, -1.959824119009201),
    (18.272764369394455, 1.0538063421299135),
    (7.836660289749168, 1.010073195393525),
    (-36.81005894699123, 0.1871121078899952),
    (17.0677877244632, 1.0),
    (74.27318141531555, 1.2184589305661948),
    (3.043390259210394, 0.6654448136695349),
    (4.454220503347462, -1.096484375),
    (12805.91265017789, -2.409374999999997),
    (4.45829909452799, -1.1114534703902803),
    (295.42142072027775, -1.9212282787264545),
    (290.08175834535626, -1.6623119975154907),
    (17.310991775039145, 1.0689243326079434),
    (0.2817264857798655, 0.7137699331621518),
    (-41.28151547156956, -0.32229167068527914),
    (17.0677877244632, 1.0),
    (10.598787035848552, 1.1823091937528152),
    (0.06461263431281113, 1.2484863738646887),
    (4.454220503347462, -1.096484375),
    (1078.0886728865537, 0.5467300415039293),
    (1.950221805018416, -0.38661553673144144),
    (192.54355226920654, -1.726631978757103),
    (17.566080058746575, -1.4833895093375946),
    (16.10317465559331, 1.0882939876335807),
    (0.2766853633138592, 0.7022517658867523),
    (-43.72852838213879, 0.013535374640963903),
    (17.014017663847465, 1.0),
    (10.426228289245294, 1.1850229428532373),
    (0.06461263433098793, 1.2484857711100668),
    (4.26679940701635, -1.065509033203125),
    (612.1782035289228, -0.2826576487190988),
    (0.48947055748311474, 0.31688520168724865),
    (89.99914913374533, -0.8237493303066317),
    (8.879948022818878, -1.3750928862995537),
    (13.179418363764647, 1.1239801399203397),
    (0.27668532647659616, 0.7022172456788149),
    (-44.000001063596784, 0.0002986533093327347),
    (17.014017663847465, 1.0),
    (10.278336211343394, 1.1754610325186081),
    (0.06461263433098793, 1.2484857711100668),
    (3.7153415856893854, -0.873187255859375),
    (85.02812222153746, -0.151197920841106),
];
