//! Fixed numbers for every public function and every output field. `fixed/values.rs` holds 60 digits, worked out by
//! `tools/fixed.py` from the defining integrals by quadrature (no duplication). The doubles must be the nearest ones, the
//! bounds neither too small nor too large.
use sagebrush_ball::{Ball, CBall};
use sagebrush_bigint::BigInt;
use sf_carlson::{scipy as sp, *};

type Z = (f64, f64);
type Row = (&'static str, &'static [Z], &'static str, &'static str);
const VALUES: &[Row] = // Written by tools/fixed.py: (function, arguments, real part, imaginary part), 60 digits.
&[
    ("rf", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0)], "5.65793412633939405638036126704623048791558721222689855054486e-1", "0"),
    ("rf", &[(0.0, 0.0), (0.3, 0.0), (11.0, 0.0)], "9.65546849498730540886750140556012824675452750215290972085188e-1", "0"), // a zero
    ("rf", &[(1e-200, 0.0), (1.0, 0.0), (3.0, 0.0)], "1.17142008414676985892633588009584183197624155146472567218371", "0"), // off the fast path
    ("rf", &[(1e+200, 0.0), (3e+200, 0.0), (2e+199, 0.0)], "9.68824078697454296495335038276359453306343479466851337050887e-101", "0"), // scaled
    ("rc", &[(1.75, 0.0), (5.5, 0.0)], "5.01671369864745986941264105521540466552648177378417578271030e-1", "0"), // x < y
    ("rc", &[(5.5, 0.0), (1.75, 0.0)], "6.06530947148065117817835236994782340671020678963115302577264e-1", "0"), // x > y
    ("rc", &[(0.0, 0.0), (0.7, 0.0)], "1.87746070922263807542353720643424121358137971823354280925956", "0"), // a zero
    ("rc", &[(3.0, 0.0), (-2.5, 0.0)], "4.03921338679711918538115473415733170906270180652628814469523e-1", "0"), // principal value
    ("rc", &[(1e-150, 0.0), (2.0, 0.0)], "1.11072073453959156175397024751517342465365542234392255577135", "0"), // off the fast path
    ("rd", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0)], "1.09571364280542842505429059542780779458804382398143024657566e-1", "0"),
    ("rd", &[(7.0, 0.0), (1.5, 0.0), (2.25, 0.0)], "2.25223512781708162090242368059433782429249545959930277546007e-1", "0"), // z in the middle
    ("rd", &[(0.0, 0.0), (3.5, 0.0), (0.6, 0.0)], "2.45073270014150787784825698817645690266169101316853468055172", "0"), // a zero
    ("rd", &[(2.0, 0.0), (5.0, 0.0), (1e-120, 0.0)], "9.48683298050513809747300061623804596950520786625985062490844e+59", "0"), // off the fast path
    ("rj", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0), (3.5, 0.0)], "1.72728842500627097453384476261499690660372277495347275034998e-1", "0"),
    ("rj", &[(0.0, 0.0), (2.25, 0.0), (0.4, 0.0), (0.125, 0.0)], "1.00008412652801732868149985690417839321131678900693168737902e+1", "0"), // a zero
    ("rj", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0), (1e+30, 0.0)], "1.69738023790181347077335875620892992720455115929841688008577e-30", "0"), // large p
    ("rj", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0), (-3.5, 0.0)], "-1.19264073021001567852278266731093001528695300076318506128260e-1", "0"), // principal value
    ("rj", &[(0.0, 0.0), (2.25, 0.0), (7.0, 0.0), (-0.8, 0.0)], "-5.07532013143231119263464542124378414929416174792576534482063e-1", "0"), // principal value, a zero
    ("rj", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0), (1e-110, 0.0)], "7.82644523272283128120109352010324659067362894627666561629849e+1", "0"), // off the fast path
    ("rg", &[(1.5, 0.0), (2.25, 0.0), (7.0, 0.0)], "1.85036749966196442441153328792598918115873786379895911418113", "0"),
    ("rg", &[(0.0, 0.0), (0.3, 0.0), (11.0, 0.0)], "1.71957419671857122210889765705565972676385162200932071261423", "0"), // a zero
    ("rg", &[(1e-110, 0.0), (1.0, 0.0), (3.0, 0.0)], "1.09221907137310059270241899471349681396411541090587229262580", "0"), // off the fast path
    ("rf", &[(1.0, 2.0), (-0.5, 3.0), (2.0, -1.0)], "6.32538684969934008299109122150328679769822172379110045657128e-1", "-2.81955306738279410492134582771247161176724272637804330067432e-1"),
    ("rf", &[(-3.0, 1.0), (-1.0, 2.0), (-0.5, 0.25)], "2.41385615262353972007306018584577714999646974163254772915605e-1", "-7.23397818504464216726089535091950086617123815378769801557046e-1"), // left, upper side
    ("rf", &[(-3.0, -1.0), (-1.0, -2.0), (-0.5, -0.25)], "2.41385615262353972007306018584577714999646974163254772915605e-1", "7.23397818504464216726089535091950086617123815378769801557046e-1"), // left, lower side
    ("rf", &[(-1.0, 1.0), (-1.0, -1.0), (2.5, 0.0)], "1.17498419413598511361212162074499921161892270609226277980632", "0"), // conjugate
    ("rf", &[(0.0, 0.0), (-1.0, 1.0), (0.0, 3.0)], "6.25178442494947685172374141304633425463721278726412491781621e-1", "-8.99241765228846008340860605152635936127661770191310016801476e-1"), // a zero
    ("rc", &[(1.0, 2.0), (-0.5, 3.0)], "4.35380963145602529241340388541771839510426026001477685241222e-1", "-4.23731302518082829222918190404045876259435322753437105088171e-1"),
    ("rc", &[(-3.0, 1.0), (-1.0, 2.0)], "2.54766149421740784438207870430897659067204530503161699305333e-1", "-5.85299100730321524474703805132581608792970423048592947890029e-1"), // left, upper side
    ("rc", &[(-3.0, -1.0), (-1.0, -2.0)], "2.54766149421740784438207870430897659067204530503161699305333e-1", "5.85299100730321524474703805132581608792970423048592947890029e-1"), // left, lower side
    ("rc", &[(2.0, 1.0), (-1.5, 0.0)], "5.43016457848955159336422574630859061521888250010051897124074e-1", "1.91425916912317833870153219624291682617454571092804097258481e-2"), // principal value
    ("rc", &[(-2.0, -1.0), (1.5, 0.0)], "7.96214244796901892011367217619335056888083818547395912794585e-1", "4.28821701252552777470412481503203821647754758342606267851143e-1"),
    ("rd", &[(1.0, 2.0), (-0.5, 3.0), (2.0, -1.0)], "2.93291816824387326947741265214448222533573613247091514806169e-1", "-1.53135550415233591225952822592811518849932123341763744976529e-1"),
    ("rd", &[(-3.0, 1.0), (-1.0, 2.0), (-0.5, 0.25)], "-6.45862148062920488492290988722089138363629235301103570391634e-1", "5.39495146346823028669357529748847568514204218771229953101398e-1"), // left, upper side
    ("rd", &[(-3.0, -1.0), (-1.0, -2.0), (-0.5, -0.25)], "-6.45862148062920488492290988722089138363629235301103570391634e-1", "-5.39495146346823028669357529748847568514204218771229953101398e-1"), // left, lower side
    ("rd", &[(-1.0, 1.0), (-1.0, -1.0), (2.5, 0.0)], "6.30580025095704383391618276631640692138123175890117178850050e-1", "0"), // conjugate
    ("rj", &[(1.0, 2.0), (0.5, -1.0), (3.0, 0.5), (2.0, -3.0)], "2.46639365337466380635755638743029969715355845849915579555081e-1", "1.43659350356184192834387046344361598878714623089907141940623e-1"), // class A
    ("rj", &[(0.5, 0.0), (2.0, 0.0), (3.0, 0.0), (-2.0, 1.0)], "-1.06208587719286270713679878172687921041237842176227274118397e-1", "-5.80559106255332748261661164776206416063628261927550252540357e-1"), // class B
    ("rj", &[(-1.0, 1.0), (2.5, 0.0), (-1.0, -1.0), (-3.0, 2.0)], "-2.12809938231115545037018102917787734210884918760655356627111e-1", "-7.46204977781714354117909776066790173511753695030756285734578e-1"), // class C
    ("rj", &[(-1.0, 1.0), (-2.0, -1.0), (0.0, 1.0), (-2.0, -1.0)], "-2.56942111207954444653039728410072842851494766746830293225611e-1", "1.84140765356124717707852764580853826058927061568863163307655"), // p = y
    ("rj", &[(0.5, 0.0), (2.0, 0.0), (3.0, 0.0), (-900.0, 5000.0)], "-7.13152884241630773920413900679616024136106417678880377403114e-5", "-4.50856779619759726378086983651319196089307642970958034665346e-4"), // large p
    ("rj", &[(-1.0, 1.0), (-1.0, -1.0), (1.0, 0.0), (4.0, 0.0)], "5.89892767892788512230838733276674565798824010446418900184785e-1", "0"), // real by symmetry
    ("rg", &[(1.0, 2.0), (-0.5, 3.0), (2.0, -1.0)], "1.17752835255436858790728507988264661801789633046006537626823", "5.90460085966145151543626290583470560184215958637269625644872e-1"),
    ("rg", &[(-3.0, 1.0), (-1.0, 2.0), (-0.5, 0.25)], "4.21561622017389778696114587758999056593726615482876761269915e-1", "1.28049797597397125527520806617286978808940343572640501447739"), // left, upper side
    ("rg", &[(-3.0, -1.0), (-1.0, -2.0), (-0.5, -0.25)], "4.21561622017389778696114587758999056593726615482876761269915e-1", "-1.28049797597397125527520806617286978808940343572640501447739"), // left, lower side
    ("rg", &[(0.0, 0.0), (0.0, 3.0), (-1.0, 1.0)], "6.76562826827183511139321455468763331770699783798854414798139e-1", "9.00227112751076983596458137788203657790290346627247409589886e-1"), // a zero
    ("rg", &[(-1.0, 1.0), (2.5, 0.0), (-1.0, -1.0)], "5.23412949416925484640496398782631066473421707780291516318225e-1", "0"), // conjugate
    ("f", &[(0.75, 0.0), (0.5, 0.0)], "7.85381841639308415040695231202441817572888604673497268030236e-1", "0"),
    ("f", &[(-1.25, 0.0), (-3.0, 0.0)], "-9.15766948798575060740100419173648567481908842432039520102133e-1", "0"), // phi < 0, m < 0
    ("f", &[(5.5, 0.0), (0.875, 0.0)], "9.03177009512793645738880411035043465626558191478691701191857", "0"), // past pi/2
    ("f", &[(0.5, 0.0), (3.0, 0.0)], "5.93784687154398021810881196145875020948155441403669008234645e-1", "0"), // m > 1
    ("f", &[(1.25, 0.0), (1.0, 0.0)], "1.82146831969933059541220586491154234426981347396639895793180", "0"), // m = 1
    ("f", &[(100.0, 0.0), (0.25, 0.0)], "1.07350983117695295043225713579153041136374275649138954435170e+2", "0"), // 32 periods
    ("e", &[(0.75, 0.0), (0.5, 0.0)], "7.17350716077166616604159258951610241356761760118313981468099e-1", "0"),
    ("e", &[(-1.25, 0.0), (-3.0, 0.0)], "-1.78869800070143902591518706165916363524445074353465715318738", "0"), // phi < 0, m < 0
    ("e", &[(5.5, 0.0), (0.875, 0.0)], "3.78230479277112656245924216240410957125456569265804188848633", "0"), // past pi/2
    ("e", &[(0.5, 0.0), (3.0, 0.0)], "4.31851964039485596111033973686510664716818849531346333975651e-1", "0"), // m > 1
    ("e", &[(4.0, 0.0), (1.0, 0.0)], "2.75680249530792825137263909451182909413591288733647257148542", "0"), // m = 1 past pi/2
    ("pi", &[(0.5, 0.0), (0.75, 0.0), (0.5, 0.0)], "8.65469314268853791956133065600974755223679682288754953909842e-1", "0"),
    ("pi", &[(-2.0, 0.0), (1.25, 0.0), (0.75, 0.0)], "9.30369245137452248837256516703673453242936305479910103924250e-1", "0"), // n < 0
    ("pi", &[(0.625, 0.0), (-5.5, 0.0), (-2.0, 0.0)], "-6.40628427021112385652674651317075670896525059634657390585621", "0"), // past pi/2
    ("pi", &[(2.5, 0.0), (0.5, 0.0), (0.5, 0.0)], "6.77666174466781819032300807909403088246313739823995597583411e-1", "0"), // n > 1 before the pole
    ("pi", &[(2.5, 0.0), (1.25, 0.0), (0.5, 0.0)], "7.70186360124718121268916585430522878790754789761482379961883e-2", "0"), // principal value
    ("pi", &[(-50.0, 0.0), (1.25, 0.0), (0.75, 0.0)], "2.24585607384620489215776598570689731050030079091751196354625e-1", "0"), // large n
    ("pi", &[(50.0, 0.0), (1.0, 0.0), (0.75, 0.0)], "3.96890945590651674722684400341894570251672661629149366339536e-3", "0"), // large n, principal value
    ("pi", &[(-50.0, 0.0), (7.0, 0.0), (-1.5, 0.0)], "1.01740244852433655991097608143393067226745019534749126195990", "0"), // large n past pi/2
    ("pi", &[(3.0, 0.0), (4.0, 0.0), (0.5, 0.0)], "7.42700126922138155434912534628862266011146499551850320497780e-2", "0"), // principal value past pi/2
    ("pi", &[(0.5, 0.0), (1.0, 0.0), (0.0, 0.0)], "1.17881507892743738986863357869566288974084658835353613038547", "0"), // m = 0
];

fn b(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap()
}
fn cb(z: Z) -> CBall {
    CBall::new(b(z.0), b(z.1))
}
fn c(z: Z) -> C64 {
    C64::new(z.0, z.1)
}
/// The decimal number with an error of 2 units of its last digit; "0" is exact.
fn dec(s: &str) -> Ball {
    if s == "0" {
        return Ball::zero();
    }
    let (m, e) = s.split_once('e').unwrap_or((s, "0"));
    let places = m.split_once('.').unwrap().1.len() as i32;
    let m: BigInt = m.replace('.', "").parse().unwrap();
    let e = e.parse::<i32>().unwrap() - places;
    let ten = Ball::from_i64(10).pow_i64(e.unsigned_abs() as i64, 400).unwrap();
    let unit = if e < 0 { ten.recip(400).unwrap() } else { ten };
    Ball::from_int(&m).mul(&unit, 400).add_error(unit.mul_i64(2, 400).upper_abs())
}
/// The nearest double; err at least the true error and at most that and 2^-65 of the value.
fn double(what: &str, value: f64, err: f64, digits: &str) {
    assert_eq!(value.to_bits(), digits.parse::<f64>().unwrap().to_bits(), "{what}: {value:e}, not {digits}");
    let off = b(value).sub(&dec(digits), 400).upper_abs();
    let most = off.add(b(value).upper_abs().mul_2exp(-65));
    let err = b(err).upper_abs();
    assert!(off <= err.add(b(value).upper_abs().mul_2exp(-190)) && err <= most, "{what}: bound {err:?} for {off:?}");
}
fn ball(what: &str, v: &Ball, prec: u64, digits: &str) {
    assert!(v.overlaps(&dec(digits)) && (v.rel_accuracy_bits() >= prec as i64 || digits == "0" && v.upper_abs().is_zero()), "{what} at {prec}: {v}, not {digits}");
}

#[test]
fn real_functions() {
    let mut seen = 0;
    for (f, z, re, im) in VALUES {
        if z.iter().any(|z| z.1 != 0.0) {
            continue;
        }
        let what = format!("{f} {z:?}");
        assert_eq!(*im, "0");
        let x: Vec<f64> = z.iter().map(|z| z.0).collect();
        let w: Vec<Ball> = x.iter().map(|x| b(*x)).collect();
        let v = match *f {
            "rf" => rf(x[0], x[1], x[2]),
            "rc" => rc(x[0], x[1]),
            "rd" => rd(x[0], x[1], x[2]),
            "rj" => rj(x[0], x[1], x[2], x[3]),
            "rg" => rg(x[0], x[1], x[2]),
            "f" => ellip_f(x[0], x[1]),
            "e" => ellip_e(x[0], x[1]),
            _ => {
                assert_eq!(ellip_pi_plus(-x[0], x[1], x[2]), ellip_pi(x[0], x[1], x[2]));
                ellip_pi(x[0], x[1], x[2])
            }
        }
        .unwrap();
        double(&what, v.value, v.err, re);
        for prec in [30, 160] {
            let v = match *f {
                "rf" => ball::rf(&w[0], &w[1], &w[2], prec),
                "rc" => ball::rc(&w[0], &w[1], prec),
                "rd" => ball::rd(&w[0], &w[1], &w[2], prec),
                "rj" => ball::rj(&w[0], &w[1], &w[2], &w[3], prec),
                "rg" => ball::rg(&w[0], &w[1], &w[2], prec),
                "f" => ball::ellip_f(&w[0], &w[1], prec),
                "e" => ball::ellip_e(&w[0], &w[1], prec),
                _ => ball::ellip_pi(&w[0], &w[1], &w[2], prec),
            };
            ball(&what, &v.unwrap(), prec, re);
        }
        let s = match *f {
            "rf" => sp::elliprf(x[0], x[1], x[2]),
            "rc" => sp::elliprc(x[0], x[1]),
            "rd" => sp::elliprd(x[0], x[1], x[2]),
            "rj" => sp::elliprj(x[0], x[1], x[2], x[3]),
            "rg" => sp::elliprg(x[0], x[1], x[2]),
            "f" => sp::ellipkinc(x[0], x[1]),
            "e" => sp::ellipeinc(x[0], x[1]),
            _ => v.value,
        };
        // (scipy::* follows SciPy, which has no value for m > 1; ours has: SPEC.md, "SciPy")
        assert_eq!(s, v.value, "{what}");
        seen += 1;
    }
    assert!(seen >= 40, "{seen}");
}

#[test]
fn complex_functions() {
    let mut seen = 0;
    for (f, z, re, im) in VALUES {
        if !f.starts_with('r') {
            continue;
        }
        let what = format!("{f}_c {z:?}");
        let x: Vec<C64> = z.iter().map(|z| c(*z)).collect();
        let w: Vec<CBall> = z.iter().map(|z| cb(*z)).collect();
        let v = match *f {
            "rf" => rf_c(x[0], x[1], x[2]),
            "rc" => rc_c(x[0], x[1]),
            "rd" => rd_c(x[0], x[1], x[2]),
            "rj" => rj_c(x[0], x[1], x[2], x[3]),
            _ => rg_c(x[0], x[1], x[2]),
        }
        .unwrap();
        double(&what, v.value.re, v.err_re, re);
        if *im == "0" {
            assert_eq!((v.value.im.to_bits(), v.err_im), (0, 0.0), "{what}");
        } else {
            double(&what, v.value.im, v.err_im, im);
        }
        for prec in [30, 160] {
            let v = match *f {
                "rf" => ball::rf_c(&w[0], &w[1], &w[2], prec),
                "rc" => ball::rc_c(&w[0], &w[1], prec),
                "rd" => ball::rd_c(&w[0], &w[1], &w[2], prec),
                "rj" => ball::rj_c(&w[0], &w[1], &w[2], &w[3], prec),
                _ => ball::rg_c(&w[0], &w[1], &w[2], prec),
            }
            .unwrap();
            ball(&what, &v.re, prec, re);
            ball(&what, &v.im, prec, im);
        }
        let s = match *f {
            "rf" => sp::elliprf_c(x[0], x[1], x[2]),
            "rc" => sp::elliprc_c(x[0], x[1]),
            "rd" => sp::elliprd_c(x[0], x[1], x[2]),
            "rj" => sp::elliprj_c(x[0], x[1], x[2], x[3]),
            _ => sp::elliprg_c(x[0], x[1], x[2]),
        };
        assert_eq!(s, v.value, "{what}");
        seen += 1;
    }
    assert!(seen >= 40, "{seen}");
}

/// The fast path alone, to 2^-77 of the value (2^-69 is promised); `None` exactly where SPEC.md says.
#[test]
fn double_double_functions() {
    let mut none = 0;
    for (f, z, re, _) in VALUES {
        if !f.starts_with('r') || z.iter().any(|z| z.1 != 0.0) {
            continue;
        }
        let x: Vec<Dw> = z.iter().map(|z| Dw::from_f64(z.0)).collect();
        let v = match *f {
            "rf" => dw::rf(x[0], x[1], x[2]),
            "rc" => dw::rc(x[0], x[1]),
            "rd" => dw::rd(x[0], x[1], x[2]),
            "rj" => dw::rj(x[0], x[1], x[2], x[3]),
            _ => dw::rg(x[0], x[1], x[2]),
        };
        let a = z.iter().map(|z| z.0.abs()).filter(|x| *x > 0.0);
        let far = a.clone().fold(f64::INFINITY, f64::min) < 2f64.powi(-300) * a.fold(0.0, f64::max);
        assert_eq!(v.is_none(), far, "{f} {z:?}");
        let Some(v) = v else {
            none += 1;
            continue;
        };
        let w = dec(re);
        let off = b(v.hi).add(&b(v.lo), 400).sub(&w, 400).upper_abs();
        assert!(off <= w.upper_abs().mul_2exp(-77) && v.hi == re.parse::<f64>().unwrap(), "{f} {z:?}: {v:?} {off:?}");
    }
    assert!(none >= 5, "{none}");
}

/// Two zeros in RG: RG(0, 0, z) = sqrt(z)/2 (SPEC.md, "Special arguments"), here in closed form.
#[test]
fn rg_with_two_zeros() {
    let (o, w) = (Ball::zero(), b(2.25));
    for z in [[&o, &o, &w], [&o, &w, &o], [&w, &o, &o]] {
        ball("rg", &ball::rg(z[0], z[1], z[2], 160).unwrap(), 160, "7.5e-1");
        let c = z.map(|x| CBall::real(x.clone()));
        ball("rg_c", &ball::rg_c(&c[0], &c[1], &c[2], 160).unwrap().re, 160, "7.5e-1");
        // sqrt(3 + 4i)/2 = 1 + i/2
        let c = z.map(|x| if x.is_positive() { cb((3.0, 4.0)) } else { CBall::zero() });
        let v = ball::rg_c(&c[0], &c[1], &c[2], 160).unwrap();
        ball("rg_c", &v.re, 160, "1.0");
        ball("rg_c", &v.im, 160, "5.0e-1");
    }
    assert_eq!(rg(0.0, 2.25, 0.0).unwrap().value, 0.75);
    assert_eq!(rg_c(0.0.into(), C64::new(3.0, 4.0), 0.0.into()).unwrap().value, C64::new(1.0, 0.5));
}

/// The largest inputs, and what is said beyond them.
#[test]
fn limits_of_the_input() {
    let (one, two) = (b(1.0), b(2.0));
    let (z, i) = (CBall::real(b(2.0)), cb((0.5, 1.0)));
    assert_eq!(ball::PREC_MAX, (1 << 31) - 2);
    for prec in [0, 1, ball::PREC_MAX + 1, u64::MAX] {
        for v in [
            ball::rf(&one, &one, &two, prec),
            ball::rc(&one, &two, prec),
            ball::rd(&one, &one, &two, prec),
            ball::rj(&one, &one, &two, &two, prec),
            ball::rg(&one, &one, &two, prec),
            ball::ellip_f(&one, &one, prec),
            ball::ellip_e(&one, &one, prec),
            ball::ellip_pi(&one, &one, &one, prec),
        ] {
            assert_eq!(v.unwrap_err(), Error::Range);
        }
        for v in [ball::rf_c(&i, &z, &z, prec), ball::rc_c(&i, &z, prec), ball::rd_c(&i, &z, &z, prec), ball::rj_c(&i, &z, &z, &z, prec), ball::rg_c(&i, &z, &z, prec)] {
            assert_eq!(v.unwrap_err(), Error::Range);
        }
    }
    let far = |k: i64| one.mul_2exp(k);
    for k in [1 << 30, -(1 << 30) - 2] {
        let (x, w) = (far(k), CBall::new(two.clone(), far(k)));
        for v in [ball::rf(&x, &one, &two, 53), ball::rc(&one, &x, 53), ball::rd(&one, &x, &two, 53), ball::rj(&one, &one, &two, &x, 53), ball::rg(&one, &x, &two, 53), ball::ellip_f(&one, &x.neg(), 53)] {
            assert_eq!(v.unwrap_err(), Error::Range);
        }
        for v in [ball::rf_c(&w, &z, &z, 53), ball::rc_c(&z, &w, 53), ball::rd_c(&z, &w, &z, 53), ball::rj_c(&z, &z, &z, &w, 53), ball::rg_c(&z, &z, &w, 53)] {
            assert_eq!(v.unwrap_err(), Error::Range);
        }
    }
    for f in [ball::ellip_f, ball::ellip_e] {
        assert!(f(&far(20_000), &b(0.5), 53).unwrap().rel_accuracy_bits() >= 53);
    }
    assert!(ball::ellip_pi(&b(0.5), &far(20_000), &b(0.5), 53).unwrap().rel_accuracy_bits() >= 53);
}

/// Past 10,000 bits: RC(0, 1) = pi/2, RF = RC and RD = RJ on the diagonal, and F of a large phi, by periods.
#[test]
fn many_bits() {
    let prec = 25_000;
    let near = |x: &Ball, y: &Ball| {
        assert!(x.rel_accuracy_bits() >= prec as i64 && y.rel_accuracy_bits() >= prec as i64);
        let d = x.sub(y, prec + 64);
        assert!(!d.is_positive() && !d.neg().is_positive(), "apart");
    };
    let (zero, one) = (Ball::zero(), b(1.0));
    near(&ball::rc(&zero, &one, prec).unwrap().mul_2exp(1), &sagebrush_ball::pi(prec + 64));
    let (x, y, z) = (b(1.5), b(2.25), b(7.0));
    near(&ball::rf(&x, &y, &y, prec).unwrap(), &ball::rc(&x, &y, prec).unwrap());
    near(&ball::rd(&x, &y, &z, prec).unwrap(), &ball::rj(&x, &y, &z, &z, prec).unwrap());
    // F(phi | 0) = phi, for phi above 2^20000 too
    let phi = b(1.0).mul_2exp(20_000);
    near(&ball::ellip_f(&phi, &zero, prec).unwrap(), &phi);
}

#[test]
fn small_types() {
    assert_eq!(C64::from(2.5), C64 { re: 2.5, im: 0.0 });
    assert_eq!(C64::new(1.0, -2.0), C64 { re: 1.0, im: -2.0 });
    use Error::*;
    for (e, s) in [
        (TwoZeros, "two of x, y, z are zero"),
        (Pole, "the last argument is zero"),
        (OnCut, "an argument is on the negative real axis"),
        (ReachesCut, "a ball argument reaches the negative real axis"),
        (NotFinite, "an argument is not finite"),
        (Domain, "m sin(phi)^2 > 1"),
        (Divergent, "the integral diverges"),
        (Range, "precision or exponent out of range"),
        (Undetermined, "undetermined"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}
