//! Fixed numbers for every public function and every field of its result. The constants are computed by `tools/fixed.py` from the
//! definitions in SPEC.md, with 60 digits, and share nothing with src/ (`fixed.py --check` compares them with this file).
use pade_fh::*;
fn no() -> bool {
    false
}
/// Relative to the larger of the size of the number wanted and `unit`.
#[track_caller]
fn near(got: &[f64], want: &[f64], unit: f64, tol: f64) {
    assert_eq!(got.len(), want.len());
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= tol * w.abs().max(unit), "{i}: {g:e} for {w:e}");
    }
}
#[track_caller]
fn cnear(got: &[C64], want: &[C64], tol: f64) {
    assert_eq!(got.len(), want.len());
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g.re - w.re).hypot(g.im - w.im) <= tol * w.re.hypot(w.im), "{i}: {g:?} for {w:?}");
    }
}
const fn z(re: f64, im: f64) -> C64 {
    C64::new(re, im)
}
const C: [f64; 8] = [1.0, 0.5, -0.75, 2.0, 1.25, -3.0, 0.5, 1.75];
const CC: [C64; 6] = [z(1.0, 0.0), z(0.5, -1.0), z(-0.75, 0.25), z(2.0, 1.0), z(1.25, -0.5), z(-3.0, 2.0)];

// ---- tools/fixed.py
#[rustfmt::skip]
mod numbers {
    use super::C64;
pub const P42_A: [f64; 5] = [1.0, 1.128099173553719, 0.6714876033057852, 2.0826446280991737, 1.6756198347107438];
pub const P42_B: [f64; 3] = [1.0, 0.628099173553719, 1.1074380165289257];
pub const P42_SIGMA_B0: [f64; 2] = [0.7503029267364335, 0.6176927351144421];
pub const P42_R: [f64; 2] = [1.3181006493506493, 9.155141037306642];
pub const P14_A: [f64; 2] = [1.0, 0.7741935483870968];
pub const P14_B: [f64; 5] = [1.0, 0.27419354838709675, 0.6129032258064516, -2.100806451612903, -0.28830645161290325];
pub const P14_SIGMA_B0: [f64; 2] = [0.059194261699689985, 0.41005167132294484];
pub const P14_R: [f64; 2] = [1.3737676276051416, -0.033858064516129036];
pub const P42_RC: [C64; 1] = [C64::new(-6.572759669497074, 4.3178775511243925)];
pub const PC32_A: [C64; 4] = [C64::new(1.0, 0.0), C64::new(-0.011485451761102604, -1.2113323124042878), C64::new(-0.11738131699846861, -0.8898162327718223), C64::new(1.4406584992343032, -0.8418836140888208)];
pub const PC32_B: [C64; 3] = [C64::new(1.0, 0.0), C64::new(-0.5114854517611026, -0.2113323124042879), C64::new(1.0996937212863707, -1.545635528330781)];
pub const PC32_SIGMA_B0: [f64; 2] = [0.5075546433231699, 0.45154232073872763];
pub const PC32_R: [C64; 2] = [C64::new(1.2492484808281943, -0.19650387878442244), C64::new(-2.657302869098192, -0.10850013395078266)];
pub const G_AB: [f64; 2] = [2.00001, -0.49999];
pub const G_KEPT_DROPPED_B0_RES: [f64; 4] = [0.4841343098421921, 7.888397996806887e-06, 0.8944307686943688, 5.809696925956785e-06];
pub const Z_RES: [f64; 1] = [1.4142135623713272e-06];
pub const PLAIN23: [f64; 8] = [1.0, 0.44936708860759494, 0.7563291139240507, 2.8037974683544302, 1.0, -0.05063291139240506, 1.5316455696202531, 0.11773472429210134];
pub const PLAIN31: [f64; 7] = [1.0, 0.6739130434782609, 1.0, 0.17391304347826086, 0.6630434782608695, -2.2010869565217392, 0.14056531703590527];
pub const PLAINC: [C64; 7] = [C64::new(1.0, 0.0), C64::new(-0.7, -1.0666666666666667), C64::new(-1.9833333333333334, -1.2166666666666666), C64::new(1.0, 0.0), C64::new(-1.2, -0.06666666666666667), C64::new(-0.5666666666666667, -2.6333333333333333), C64::new(0.06129534380249644, 0.0)];
pub const PLAIN_NEAR: [f64; 7] = [1.0, 2.0, -1.000000082740371e-09, 1.0, 1.0, -2.000000001, 8.333334015197535e-11];
pub const SVD_S: [f64; 2] = [4.777705853124798, 3.1102293775567498];
pub const SVD_U: [f64; 6] = [0.43142614368229953, 0.2786932975536728, 0.32942795482377946, 0.836742742444133, 0.8398504063986882, 0.4713720705193842];
pub const SVD_V: [f64; 4] = [0.7589654749242356, 0.6511308684688735, 0.6511308684688735, 0.7589654749242356];
pub const SVDC_S: [f64; 2] = [5.274979895949685, 3.342841171417907];
pub const SVDC_U: [f64; 6] = [0.42856501886095394, 0.31931201874064774, 0.541788163617983, 0.6743940200699938, 0.723047446833307, 0.6657571181606735];
pub const SVDC_V: [f64; 4] = [0.8515950064888982, 0.5242002908461358, 0.5242002908461358, 0.8515950064888982];
pub const X: [f64; 8] = [-1.0, -0.375, 0.25, 0.5, 1.5, 2.0, 3.25, 4.0];
pub const Y: [f64; 8] = [1.0, -2.0, 0.5, 3.0, -1.0, 2.5, 0.25, 1.5];
pub const ZS: [f64; 9] = [0.3, 1.0, -0.9, 1.5, 4.25, -1.5, 9.0, -40.0, 1000000.0];
pub const W0: [f64; 8] = [1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0];
pub const R0_0: [f64; 9] = [1.3079525913285466, -0.7531486146095718, 0.8094975717024513, -1.0, 2.329919451664443, 1.0293203824922326, 15.983401825265517, -78.68139672269031, 2000000.8382150014];
pub const R0_1: [f64; 9] = [15.039456500460792, -7.969747920486774, -2.346530257020453, 5.819047619047619, 3.431408547375113, 0.9652415916440176, 2.387397806265136, 2.011353350580047, 2.0000000000202927];
pub const W1: [f64; 8] = [-1.6, 3.2, -5.6, 5.0, -3.0, 2.8, -2.1333333333333333, 1.3333333333333333];
pub const R1_0: [f64; 9] = [1.1241009442159422, 0.9508239375542065, 0.7909195005443042, -1.0, 3.614628735205138, -0.1794946373386657, 91.56273661438615, -630.6160900551623, 15666655.233017106];
pub const R1_1: [f64; 9] = [12.222017250606825, -8.832963845839267, -2.8306879478230638, 3.038730158730159, 9.944660328677658, 5.813273593893845, 19.424880300209956, 15.842698496362035, 15.666666666982895];
pub const W2: [f64; 8] = [1.28, -4.388571428571429, 10.88, -9.238095238095237, 3.942857142857143, -3.3333333333333335, 1.5238095238095237, -0.6666666666666666];
pub const R2_0: [f64; 9] = [1.0509555592691373, 2.1484612817089452, 0.8977617548299124, -1.0, 7.714692054387757, -5.110347898691901, 1476.3190524193549, -306434.7154167001, 4.36735262653282e+18];
pub const R2_1: [f64; 9] = [11.012710834710813, -9.145951992324138, -2.505999777274491, 0.6035610766045548, 32.74760498282619, 26.442238788322484, 688.324817428638, 22357.206447851448, 13102075853523.549];
pub const R2_2: [f64; 9] = [-2.729805403758033, -11.384869511222186, -26.95867125749427, 34.96343754913433, 66.7515808193238, -66.19118073461814, 201.00304370477565, -1084.128682963045, 26204187.654809613];
pub const R2_5: [f64; 9] = [2603.357393626765, -2780.4477701657506, -67.19125743993982, 763.4776692006592, 21.586307491705888, 55.91763287859091, 0.022479905291489806, -1.0077075813379063e-05, -5.099326098736534e-32];
pub const W3: [f64; 8] = [-0.8533333333333334, 3.900952380952381, -12.06857142857143, 10.528138528138529, -3.6266666666666665, 2.6285714285714286, -0.7757575757575758, 0.26666666666666666];
pub const R3_0: [f64; 9] = [1.036662427066178, 2.868043956043956, 1.2077573048282086, -1.0, 17.510120383595186, -15.358048208469055, 7435.535874093504, -1885674.3898183084, 2.7298941913533727e+19];
pub const R3_1: [f64; 9] = [10.751303333179244, -8.340788568208348, -0.7953729955985231, -1.8624649859943978, 89.785219041223, 70.2039973676376, 3849.2605323363573, 138729.29432804236, 81896931446867.06];
pub const R3_2: [f64; 9] = [-1.2800043308405213, -20.773066671125438, -50.67168554208765, 38.62101452345644, 227.70132791575378, -191.8394751703335, 1264.3957682585003, -6763.669412442998, 163794074.30476192];
pub const R3_5: [f64; 9] = [1394.4206649503235, -1908.7103657357397, -269.95306572087003, -101.57073195869965, -116.88349562693476, -139.66390411691833, 4.979496664384807, -0.00033616415529882373, -2.2643165914922908e-30];
pub const W7: [f64; 8] = [-0.005354248366013072, 0.041426759015766014, -0.20805079365079365, 0.2110904968047825, -0.07801904761904761, 0.04277360066833751, -0.004795565038972747, 0.000928798185941043];
pub const R7_0: [f64; 9] = [1.0749579922759804, 2.7913518365603953, 3.9116880946724457, -1.0, 115.04792478152785, -123.88616632860041, 831315.9128856624, -127456811198.00795, 6.261800020125486e+41];
pub const R7_1: [f64; 9] = [11.30558083710613, -7.288402022151874, 13.987779999842695, -3.4786987753359058, 725.4251092727472, 586.2987986802707, 799824.4436552842, 21643176658.220737, 4.383265694560319e+36];
pub const RCP_0: [C64; 2] = [C64::new(0.9690992326069612, 8.275553008531647), C64::new(82.6610810383214, 154.03148697141071)];
pub const RCP_1: [C64; 2] = [C64::new(29.718305739885892, 1.5264469272097212), C64::new(62.87629659053093, -326.2304813729749)];
pub const RCP_2: [C64; 2] = [C64::new(16.240955646039776, -91.91122539585004), C64::new(-331.71771041261667, 277.40822539464915)];
pub const CW_GIVEN: [C64; 5] = [C64::new(0.5, 0.5), C64::new(0.24, -0.68), C64::new(-0.4764705882352941, 0.19411764705882353), C64::new(-0.09801217038539553, -0.027910750507099392), C64::new(-0.16551724137931034, 0.013793103448275862)];
pub const CR_GIVEN_0: [C64; 2] = [C64::new(0.9743622436026271, -0.0781889448565362), C64::new(-9.63507055555777, -6.698022212746626)];
pub const CR_GIVEN_1: [C64; 2] = [C64::new(0.621236759227841, 1.269043054817752), C64::new(6.352783392912127, 6.216567530592784)];
pub const CR_GIVEN_2: [C64; 2] = [C64::new(-2.828475992836741, -2.34792417304613), C64::new(-1.398491094720821, -2.391650207301126)];
pub const CW_LEX: [C64; 5] = [C64::new(0.5, -0.5), C64::new(-0.3, -0.1), C64::new(-0.04482758620689655, -0.03793103448275862), C64::new(-0.038461538461538464, 0.8076923076923077), C64::new(-0.11671087533156499, -0.16976127320954906)];
pub const CR_LEX_0: [C64; 2] = [C64::new(0.9166177349650798, -0.2558634811486908), C64::new(-6.842875731945348, -10.906961613532856)];
pub const CR_LEX_1: [C64; 2] = [C64::new(0.408031115557672, 1.2490931456773484), C64::new(2.3629152883918967, 7.951506997685537)];
pub const CR_LEX_2: [C64; 2] = [C64::new(-3.195850443331479, -2.258798597469225), C64::new(0.0032992645968458216, -1.388674388408397)];
pub const CX_REACH: [f64; 1] = [402141.03146750457];
pub const BOUNDS: [f64; 4] = [5.914522010116032e-14, 1.291819889492429e-10, 1.2940403355416793e-10, 0.00023857861253093041];
}
use numbers::*;
// ----

fn paper() -> PadeOptions {
    PadeOptions { steps: Steps::Paper, ..Default::default() }
}

#[test]
fn pade_fields_and_values() {
    for o in [PadeOptions::default(), paper()] {
        for (m, n, a, b, s, r) in [(4, 2, &P42_A[..], &P42_B[..], P42_SIGMA_B0, P42_R), (1, 4, &P14_A, &P14_B, P14_SIGMA_B0, P14_R)] {
            let p = pade(&C, m, n, &o, &no).unwrap();
            near(&p.a, a, 1.0, 1e-13);
            near(&p.b, b, 1.0, 1e-13);
            near(&[p.sigma_kept, p.b0], &s, 0.0, 1e-13);
            assert_eq!((p.mu, p.nu, p.defect, p.matched, p.hops, p.scale, p.status, p.sigma_dropped), (Some(m), n, 0, m + n + 1, 0, 0, Status::Fits, 0.0));
            assert!(p.fits(m + n + 1) && !p.fits(m + n + 2) && p.residual < 1e-14);
            near(&[p.eval(0.5), p.eval(-3.0)], &r, 0.0, 1e-12);
        }
    }
    // (a denominator of degree 0: the Taylor polynomial, and no singular value)
    let p = pade(&C, 3, 0, &PadeOptions::default(), &no).unwrap();
    assert_eq!((&p.a[..], &p.b[..], p.sigma_kept, p.sigma_dropped, p.b0), (&C[..4], &[1.0][..], f64::INFINITY, 0.0, 1.0));
    let p = pade(&C, 4, 2, &PadeOptions::default(), &no).unwrap();
    cnear(&[p.eval_complex(z(0.5, 2.0))], &P42_RC, 1e-12);
    let p = pade_complex(&CC, 3, 2, &PadeOptions::default(), &no).unwrap();
    cnear(&p.a, &PC32_A, 1e-12);
    cnear(&p.b, &PC32_B, 1e-13);
    near(&[p.sigma_kept, p.b0], &PC32_SIGMA_B0, 0.0, 1e-13);
    assert_eq!((p.mu, p.nu, p.defect, p.matched, p.status), (Some(3), 2, 0, 6, Status::Fits));
    cnear(&[p.eval(z(0.5, 0.25)), p.eval(z(-3.0, 1.0))], &PC32_R, 1e-12);
}

#[test]
fn a_reduced_type() {
    // 2/(1 - z/2) with errors of 1e-5, tol = 1e-3: (3, 3) goes down to (1, 1) in one step, and a_1 is dropped
    let c = [2.0 + 1e-5, 1.0, 0.5 - 1e-5, 0.25, 0.125 + 1e-5, 0.0625, 0.03125 - 1e-5];
    for steps in [Steps::Guarded, Steps::Paper] {
        let p = pade(&c, 3, 3, &PadeOptions { tol: 1e-3, steps, ..Default::default() }, &no).unwrap();
        assert_eq!((p.mu, p.nu, p.defect, p.hops, p.matched, p.status), (Some(0), 1, 2, 1, 7, Status::Fits));
        near(&[p.a[0], p.b[1]], &G_AB, 0.0, 1e-13);
        near(&[p.sigma_kept, p.sigma_dropped, p.b0, p.residual], &G_KEPT_DROPPED_B0_RES, 0.0, 1e-9);
        // (to the default tolerance the errors are data)
        assert_eq!(pade(&c, 3, 3, &PadeOptions { steps, ..Default::default() }, &no).unwrap().nu, 3);
    }
    // b_1 = -0.3 b_0 is dropped at tol = 0.4, a_1 isn't: 1 + 0.7 z, b0 = 1, and (f q - p)_1 = (f q - p)_2 = 0.3, by hand
    let p = pade(&[1.0, 1.0, 0.3], 1, 1, &PadeOptions { tol: 0.4, ..paper() }, &no).unwrap();
    near(&[&p.a[..], &p.b, &[p.b0, p.residual, p.sigma_kept]].concat(), &[1.0, 0.7, 1.0, 1.0, 0.3 / 2.09f64.sqrt(), (1.09f64 / 2.09).sqrt()], 0.0, 1e-14);
    // the defect is the smaller of m - mu and n - nu: 1/(1 - z) at (4, 2), and 1 + z at (3, 1)
    let p = pade(&[1.0; 7], 4, 2, &PadeOptions::default(), &no).unwrap();
    assert_eq!((p.mu, p.nu, p.defect), (Some(0), 1, 1));
    let p = pade(&[1.0, 1.0, 0.0, 0.0, 0.0], 3, 1, &PadeOptions::default(), &no).unwrap();
    assert_eq!((p.mu, p.nu, p.defect), (Some(1), 0, 1));
    // the default tolerance, 1e-14: an error of 1e-13 in 1/(1 - z) is kept, one of 1e-15 isn't
    for (e, nu) in [(1e-13, 2), (1e-15, 1)] {
        assert_eq!(pade(&[1.0, 1.0 + e, 1.0, 1.0, 1.0], 2, 2, &paper(), &no).unwrap().nu, nu, "{e}");
    }
}

#[test]
fn r_is_0() {
    let o = PadeOptions { tol: 1e-4, ..paper() };
    let p = pade(&[1e-6, 2e-6, 1.0, 1.0], 1, 2, &o, &no).unwrap();
    assert_eq!((&p.a[..], &p.b[..], p.mu, p.nu, p.defect, p.matched, p.hops, p.status), (&[0.0][..], &[1.0][..], None, 0, 2, 2, 0, Status::Negligible));
    near(&[p.residual], &Z_RES, 0.0, 1e-14);
    assert_eq!((p.sigma_kept, p.sigma_dropped, p.b0, p.fits(4), p.eval(0.5)), (f64::INFINITY, 0.0, 1.0, false, 0.0));
}

#[test]
fn tables() {
    let t = pade_table(&C, 4, 2, &PadeOptions::default(), &no).unwrap();
    assert_eq!((t.dims(), t.types().len()), ((4, 2), 15));
    near(&t.get(4, 2).unwrap().a, &P42_A, 1.0, 1e-13);
    // (row i = numerator degree, column j = denominator degree)
    assert!((0..=4).all(|i| (0..=2).all(|j| t.types()[3 * i + j] == (Some(i), j) && t.get(i, j) == Some(&pade(&C, i, j, &PadeOptions::default(), &no).unwrap()))));
    let t = pade_table_complex(&CC, 3, 2, &PadeOptions::default(), &no).unwrap();
    assert_eq!((t.dims(), t.types()[7]), ((3, 2), (Some(2), 1)));
    cnear(&t.get(3, 2).unwrap().b, &PC32_B, 1e-13);
}

#[test]
fn plain_convention() {
    for (m, n, want) in [(2, 3, &PLAIN23[..]), (3, 1, &PLAIN31)] {
        let r = pade_plain(&C, m, Some(n), &no).unwrap();
        assert_eq!((r.p.len(), r.q.len(), r.ill_conditioned), (n + 1, m + 1, false));
        near(&[&r.p[..], &r.q, &[r.rcond]].concat(), want, 0.0, 1e-13);
        assert_eq!(pade_plain(&C[..=m + n], m, None, &no).unwrap(), r);
        near(&[r.eval(0.5)], &[(0..=n).map(|k| want[k] * 0.5f64.powi(k as i32)).sum::<f64>() / (0..=m).map(|k| want[n + 1 + k] * 0.5f64.powi(k as i32)).sum::<f64>()], 0.0, 1e-13);
    }
    let r = pade_plain_complex(&CC, 2, Some(2), &no).unwrap();
    cnear(&[&r.p[..], &r.q, &[z(r.rcond, 0.0)]].concat(), &PLAINC, 1e-13);
    // rcond 8e-11 is no reason for the flag, one below 2^-52 is
    let r = pade_plain(&[1.0, 1.0, 1.0, 1.0 + 1e-9, 1.0], 2, Some(2), &no).unwrap();
    near(&[r.rcond], &PLAIN_NEAR[6..], 0.0, 1e-5);
    assert!(!r.ill_conditioned);
    assert!(pade_plain(&[1.0, 1.0, 1.0, 1.0 + f64::EPSILON, 1.0], 2, Some(2), &no).unwrap().ill_conditioned);
    assert_eq!(ILL_CONDITIONED, 2f64.powi(-52));
}

#[test]
fn singular_values_and_vectors() {
    let a = [1.0, 2.0, -0.5, 3.0, 4.0, 1.5];
    let c = [z(1.0, 1.0), z(2.0, -0.5), z(-0.5, 2.0), z(3.0, 0.0), z(4.0, -1.0), z(1.5, 0.5)];
    let (d, e) = (svd(&a, 3, 2, &no).unwrap(), svd_complex(&c, 3, 2, &no).unwrap());
    assert_eq!((d.rows, d.cols, e.rows, e.cols), (3, 2, 3, 2));
    let abs = |v: &[C64]| v.iter().map(|x| x.re.hypot(x.im)).collect::<Vec<_>>();
    let real = |v: &[f64]| v.iter().map(|x| x.abs()).collect::<Vec<_>>();
    near(&d.s, &SVD_S, 0.0, 1e-14);
    near(&e.s, &SVDC_S, 0.0, 1e-14);
    // (the vectors up to a factor of size 1)
    near(&real(&d.u), &SVD_U, 0.0, 1e-13);
    near(&real(&d.v), &SVD_V, 0.0, 1e-13);
    near(&abs(&e.u), &SVDC_U, 0.0, 1e-13);
    near(&abs(&e.v), &SVDC_V, 0.0, 1e-13);
    near(&singular_values(&a, 3, 2, &no).unwrap(), &SVD_S, 0.0, 1e-14);
    near(&singular_values_complex(&c, 3, 2, &no).unwrap(), &SVDC_S, 0.0, 1e-14);
}

fn fh(d: usize) -> FloaterHormann<f64> {
    FloaterHormann::<f64>::new(&X, &Y, 1, &FhOptions { d, ..Default::default() }, &no).unwrap()
}

#[test]
fn floater_hormann_weights_and_values() {
    let all: [(usize, &[f64], &[(usize, [f64; 9])]); 5] = [
        (0, &W0, &[(0, R0_0), (1, R0_1)]),
        (1, &W1, &[(0, R1_0), (1, R1_1)]),
        (2, &W2, &[(0, R2_0), (1, R2_1), (2, R2_2), (5, R2_5)]),
        (3, &W3, &[(0, R3_0), (1, R3_1), (2, R3_2), (5, R3_5)]),
        (7, &W7, &[(0, R7_0), (1, R7_1)]),
    ];
    for (d, w, r) in all {
        let f = fh(d);
        assert_eq!((f.nodes(), f.cols(), f.d()), (X.to_vec(), 1, d));
        let top = f.weights().iter().fold(0.0f64, |s, w| s.max(w.abs()));
        assert!((1.0..2.0).contains(&top));
        near(&f.weights().iter().map(|w| w * 2f64.powi(f.weights_exponent() as i32)).collect::<Vec<_>>(), w, 0.0, 1e-14);
        for (k, r) in r {
            let v = f.derivative(&ZS, *k, &no).unwrap();
            // (order 5 at 1e6 is 1e-30 beside a value of 1e18: its size there is that of x^d/x^k)
            near(&v[..8], &r[..8], if *k == 5 { 1e-3 } else { 0.0 }, 1e-11);
            near(&v[8..], &r[8..], if *k == 5 { 1e-12 } else { 0.0 }, 1e-11);
            if *k == 0 {
                assert_eq!(f.eval(&ZS, &no).unwrap(), v);
            }
        }
    }
    // nodes that are scaled inside: the paper's weights have the dimension of length^-d
    let big = FloaterHormann::<f64>::new(&X.map(|x| x * 2f64.powi(600)), &Y, 1, &FhOptions::default(), &no).unwrap();
    assert_eq!((big.d(), big.weights(), big.weights_exponent()), (3, fh(3).weights(), fh(3).weights_exponent() - 1800));
    assert_eq!(big.nodes(), X.map(|x| x * 2f64.powi(600)));
}

#[test]
fn floater_hormann_complex() {
    let points = [z(0.3, 0.5), z(-2.0, 1.0)];
    let f = fh(3).to_complex();
    assert_eq!(f.nodes(), X.map(|x| z(x, 0.0)));
    for (k, r) in [RCP_0, RCP_1, RCP_2].iter().enumerate() {
        cnear(&f.derivative(&points, k, &no).unwrap(), r, 1e-12);
    }
    cnear(&f.eval(&points, &no).unwrap(), &RCP_0, 1e-13);
    // values (y, -2y) as complex numbers: two columns
    let y = Y.map(|y| z(y, -2.0 * y));
    let g = FloaterHormann::<f64>::new_complex_values(&X, &y, 1, &FhOptions::default(), &no).unwrap();
    assert_eq!(g.cols(), 2);
    let v = g.eval(&ZS[..3], &no).unwrap();
    near(&v, &[R3_0[0], -2.0 * R3_0[0], R3_0[1], -2.0 * R3_0[1], R3_0[2], -2.0 * R3_0[2]], 0.0, 1e-13);
    // complex nodes, in the order given and in SciPy's
    let x = [z(1.0, 0.0), z(0.0, 0.0), z(0.0, 1.0), z(2.0, 1.5), z(1.0, -1.0)];
    let y = [z(1.0, 1.0), z(2.0, -1.0), z(0.0, 0.5), z(-1.0, 0.0), z(3.0, 2.0)];
    for (order, w, r) in [(NodeOrder::Given, CW_GIVEN, [CR_GIVEN_0, CR_GIVEN_1, CR_GIVEN_2]), (NodeOrder::Lexicographic, CW_LEX, [CR_LEX_0, CR_LEX_1, CR_LEX_2])] {
        let f = FloaterHormann::<C64>::new(&x, &y, 1, &FhOptions { d: 2, order, ..Default::default() }, &no).unwrap();
        let s = 2f64.powi(f.weights_exponent() as i32);
        cnear(&f.weights().iter().map(|w| z(w.re * s, w.im * s)).collect::<Vec<_>>(), &w, 1e-14);
        for (k, r) in r.iter().enumerate() {
            cnear(&f.derivative(&points, k, &no).unwrap(), r, 1e-12);
        }
        cnear(&f.eval(&points, &no).unwrap(), &r[0], 1e-13);
    }
    // far out: a value up to where 3 digits are left, by the sizes that make the weights, then NaN
    let f = FloaterHormann::<C64>::new(&x, &y, 1, &FhOptions { d: 2, ..Default::default() }, &no).unwrap();
    let v = f.eval(&[0.93, 1.07].map(|s| z(0.6 * s * CX_REACH[0], 0.8 * s * CX_REACH[0])), &no).unwrap();
    assert!(v[0].re.is_finite() && v[1].re.is_nan(), "{v:?}");
    assert_eq!(FhOptions::scipy(2), FhOptions { d: 2, repeated: Repeated::KeepFirst, non_finite: NonFinite::DropRow, order: NodeOrder::Lexicographic });
}

#[test]
fn bounds_have_the_size_that_is_proved() {
    // SPEC.md 3.3: the plain form between the nodes; outside, the least of three (here the second, the second and the third)
    let shift = Y.map(|y| y + 1000.0);
    let mut last = Y;
    last[7] = 1e6;
    for ((at, y), e) in [(1.0, Y), (9.0, Y), (9.0, shift), (40.0, last)].iter().zip(BOUNDS) {
        let f = FloaterHormann::<f64>::new(&X, y, 1, &FhOptions::default(), &no).unwrap();
        near(&f.eval_with_bound(&[*at], &no).unwrap().1, &[e], 0.0, 1e-4);
    }
    let (v, e) = fh(3).eval_with_bound(&ZS, &no).unwrap();
    assert!((0..8).all(|i| (v[i] - R3_0[i]).abs() <= e[i] + 2.3e-16 * R3_0[i].abs()));
}

#[test]
fn limits_and_messages() {
    // no size is refused but one that can't be addressed: large ones are begun
    let (o, c) = (PadeOptions::default(), [1.0; 4500]);
    assert_eq!(pade_table(&c, 300, 300, &o, &|| true).unwrap_err(), Error::Cancelled);
    assert_eq!(pade_plain(&c, 2100, None, &|| true), Err(Error::Cancelled));
    assert_eq!(pade_plain(&c, usize::MAX, None, &no), Err(Error::TooFewCoefficients { needed: usize::MAX, given: 4500 }));
    assert_eq!(pade_plain(&c, usize::MAX, Some(1), &no), Err(Error::TooLarge));
    for (e, text) in [
        (Error::Cancelled, "cancelled"),
        (Error::Empty, "no interpolation nodes"),
        (Error::Shape, "the dimensions don't fit together"),
        (Error::NonFinite(3), "value 3 is not finite"),
        (Error::TooFewCoefficients { needed: 5, given: 4 }, "5 Taylor coefficients are needed, 4 given"),
        (Error::BadTolerance, "the tolerance must satisfy 0 <= tol < 1"),
        (Error::TooLarge, "too large"),
        (Error::Singular(1), "the matrix is singular (pivot 1 is 0)"),
        (Error::Range, "out of the range of double precision"),
        (Error::NoConvergence, "the singular value decomposition did not converge"),
        (Error::BadDegree { d: 4, nodes: 3 }, "d must satisfy 0 <= d < 3, it is 4"),
        (Error::RepeatedNode(2), "node 2 repeats an earlier one"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

#[test]
fn every_call_stops_when_told() {
    let yes = || true;
    let o = PadeOptions::default();
    assert_eq!(pade_complex(&CC, 3, 2, &o, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(pade_table_complex(&CC, 3, 2, &o, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(pade_plain(&C, 2, Some(3), &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(pade_plain_complex(&CC, 2, Some(2), &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(svd(&C, 4, 2, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(svd_complex(&CC, 3, 2, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(singular_values_complex(&CC, 3, 2, &yes).unwrap_err(), Error::Cancelled);
    let (f, y) = (fh(3), Y.map(|y| z(y, 0.0)));
    assert_eq!(f.derivative(&ZS, 2, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(f.eval_with_bound(&ZS, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(f.to_complex().eval(&CC, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(f.to_complex().derivative(&CC, 1, &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(FloaterHormann::<f64>::new_complex_values(&X, &y, 1, &FhOptions::default(), &yes).unwrap_err(), Error::Cancelled);
    assert_eq!(FloaterHormann::<C64>::new(&X.map(|x| z(x, 0.0)), &y, 1, &FhOptions::default(), &yes).unwrap_err(), Error::Cancelled);
}

#[test]
fn derivatives_with_some_digits_left_are_given() {
    // f(x) = x is reproduced, so r' = 1 (an exact value). The sums cancel, by up to 1e12 or so: some digits go, but not all, and NaN would be wrong
    for (n, d, at) in [(7, 4, 3856.0), (7, 5, 2416.0), (8, 5, 106.0)] {
        let x: Vec<f64> = (0..n).map(|i| 16f64.powi(i as i32 - n as i32 / 2)).collect();
        let f = FloaterHormann::<f64>::new(&x, &x, 1, &FhOptions { d, ..Default::default() }, &no).unwrap();
        near(&f.derivative(&[at], 1, &no).unwrap(), &[1.0], 0.0, 1e-3);
    }
}

#[test]
fn a_result_that_misses_says_so() {
    // log(1.2 - z) at (20, 20) comes down to (10, 10); `matched`, `residual` and `status` from their definitions, summed here
    let c: Vec<f64> = (0..41).map(|k| if k == 0 { 1.2f64.ln() } else { -(1.2f64).powi(-k) / k as f64 }).collect();
    let p = pade(&c, 20, 20, &paper(), &no).unwrap();
    assert_eq!((p.mu, p.nu, p.defect, p.status), (Some(10), 10, 10, Status::Misses));
    let norm = |v: &[f64]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    let r: Vec<f64> = (0..41).map(|j| ((0..=j.min(10)).map(|i| p.b[i] * c[j - i]).sum::<f64>() - p.a.get(j).unwrap_or(&0.0)).abs() / norm(&c) / norm(&p.b)).collect();
    let limit = 8.0 * 21.0 * 2f64.powi(-53); // above tol = 1e-14
    assert_eq!(p.matched, r.iter().position(|x| *x > limit).unwrap());
    near(&[p.residual], &[r[..31].iter().fold(0.0, |s, x| f64::max(s, *x))], 0.0, 1e-3);
    assert!(!p.fits(41) && p.residual > limit);
}
