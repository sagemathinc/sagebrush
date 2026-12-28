//! Fixed numbers for every public function and every output field. This file needs nothing but the crate, data.txt and far.txt.
//! Sources: PUBLISHED is DLMF 3.5, Tables 3.5.1 to 3.5.3; data.txt, far.txt (n from 2*10^9 to 2^52 - 1), WORST and EDGE were computed by tools/reference.py in 260 bits
//! from the recurrence, the series at x = 1 and Stieltjes' series, none of which src/ uses for n > 100.
use quad_gauss_legendre::{rule, Error, Node, Rule, BLOCK, MAX_N};

/// n, then (|x|, weight) from the middle outwards.
type Printed = (u64, &'static [(f64, f64)]);
#[allow(clippy::excessive_precision, clippy::unreadable_literal)]
const PUBLISHED: [Printed; 3] = [
    (
        5,
        &[
            (0.000000000000000, 0.568888888888889),
            (0.538469310105683, 0.478628670499366),
            (0.906179845938664, 0.236926885056189),
        ],
    ),
    (
        10,
        &[
            (0.148874338981631211, 0.295524224714752870),
            (0.433395394129247191, 0.269266719309996355),
            (0.679409568299024406, 0.219086362515982044),
            (0.865063366688984511, 0.149451349150580593),
            (0.973906528517171720, 0.066671344308688138),
        ],
    ),
    (
        20,
        &[
            (0.076526521133497333755, 0.152753387130725850698),
            (0.227785851141645078080, 0.149172986472603746788),
            (0.373706088715419560673, 0.142096109318382051329),
            (0.510867001950827098004, 0.131688638449176626898),
            (0.636053680726515025453, 0.118194531961518417312),
            (0.746331906460150792614, 0.101930119817240435037),
            (0.839116971822218823395, 0.083276741576704748725),
            (0.912234428251325905868, 0.062672048334109063570),
            (0.963971927277913791268, 0.040601429800386941331),
            (0.993128599185094924786, 0.017614007139152118312),
        ],
    ),
];

/// n, k, then cos t, w, t, 1 - cos t, each as two f64: the nodes with the largest errors found.
type Exact = (u64, u64, [f64; 8]);
#[rustfmt::skip]
#[allow(clippy::unreadable_literal)]
const WORST: [Exact; 11] = [
    (188, 1, [0.9999186219003616, 4.073712039117827e-17, 0.00020883965048345852, -1.2731109804202983e-20, 0.012757680305980592, 7.3811511573612e-19, 8.137809963833321e-05, 1.7762399645617478e-21]),
    (1710, 443, [0.6871934899272865, -2.722788174021966e-17, 0.001334280367778986, 6.956716249280543e-20, 0.8131775600722165, -4.779713089714252e-17, 0.31280651007271354, 2.722788174021966e-17]),
    (1881, 499, [0.6728241331011822, 5.504209213621657e-17, 0.001235268581683712, 5.954766023439149e-20, 0.8327767187878835, -5.792494317677102e-18, 0.3271758668988178, 4.6905909504125645e-19]),
    (48465, 1, [0.9999999987689612, -4.576191799416076e-17, 3.159243284290433e-09, -1.911799745262381e-25, 4.961932833981108e-05, 1.8860457507176782e-21, 1.2310388721944136e-09, -2.628098367917196e-26]),
    (126665, 1, [0.9999999998197727, 1.83037105567743e-17, 4.625213479191904e-10, -2.3600398621030774e-26, 1.898563979686282e-05, -5.773488764761941e-22, 1.80227259242697e-10, -4.621714564267271e-27]),
    (357836, 1, [0.9999999999774177, -1.5774822498780525e-17, 5.795343621529064e-11, -2.9309806865608277e-27, 6.7204590859093195e-06, 7.217848623063485e-23, 2.258228516260557e-11, -1.1287796978848982e-28]),
    (501457, 1, [0.9999999999885008, 1.2317931504403695e-17, 2.9510747070672445e-11, -3.049728371723869e-27, 4.79567173229112e-06, -2.187363270231664e-22, 1.1499233681926017e-11, -3.8461726327038657e-28]),
    (2166107, 1, [0.9999999999993837, 6.11229371767619e-18, 1.5815701297707104e-12, -9.054764995377161e-29, 1.110206006717465e-06, 2.290872329545556e-23, 6.162786886757067e-13, 1.3049463424369901e-29]),
    (8126435, 1, [0.9999999999999563, -4.338461393365805e-17, 1.1236945664900551e-13, -5.732854747869116e-30, 2.959262468391918e-07, 4.291283930803086e-24, 4.3786171784164826e-14, -2.87674686974488e-31]),
    (33333333, 8380492, [0.7039570202938825, 2.8532287943568136e-17, 6.693878522488908e-08, 2.6728646558561067e-24, 0.7898427355088825, 2.783575491243178e-17, 0.2960429797061174, 2.697886328768969e-17]),
    (118264952, 30017973, [0.6985708725514427, 2.852983838155033e-17, 1.9007642515049996e-08, 1.5986863511671743e-24, 0.7973980513547207, -5.0168466449722617e-17, 0.30142912744855727, 2.6981312849707494e-17]),
];
/// The last n whose first node is not -1, and the next n.
#[rustfmt::skip]
#[allow(clippy::unreadable_literal)]
const EDGE: [Exact; 2] = [
    (228233012, 1, [0.9999999999999999, 5.551115091085553e-17, 1.424595410753987e-16, 8.062235612711129e-33, 1.0536712158131694e-08, -2.433365657001334e-25, 5.551115155166012e-17, 6.0689193010870455e-33]),
    (228233013, 1, [1.0, -5.5511151065217336e-17, 1.4245953982702941e-16, 9.730192668119577e-33, 1.0536712111965225e-08, 2.547665176490176e-25, 5.5511151065217336e-17, 2.2761181049037096e-33]),
];

fn no() -> bool {
    false
}

/// Error of v in units in its last place; the true value is a + b.
fn ulps(v: f64, a: f64, b: f64) -> f64 {
    let ulp = f64::from_bits(v.abs().to_bits() + 1) - v.abs();
    ((v - a) - b).abs() / ulp
}

/// Nodes first to last by every public way; angle and gap are NaN where a way doesn't give them.
fn all_ways(n: u64, first: u64, last: u64) -> Vec<(&'static str, Vec<Node>)> {
    let r = Rule::new(n).unwrap();
    let len = (last - first + 1) as usize;
    let bare = |x: &[f64], w: &[f64]| -> Vec<Node> {
        assert_eq!((x.len(), w.len()), (len, len));
        x.iter().zip(w).map(|(&x, &weight)| Node { x, weight, angle: f64::NAN, gap: f64::NAN }).collect()
    };
    let mut ways = vec![("node", (first..=last).map(|k| r.node(k).unwrap()).collect())];
    let mut seen = Vec::new();
    r.for_each(first, last, &mut no, &mut |k, p| {
        assert_eq!(k, first + seen.len() as u64);
        seen.push(p);
    })
    .unwrap();
    ways.push(("for_each", seen));
    let (mut x, mut w) = (vec![0.0; len], vec![0.0; len]);
    r.fill(first, &mut x, &mut w, &mut no).unwrap();
    ways.push(("fill", bare(&x, &w)));
    let t = r.table(first, last, false, 16 * len as u64, &mut no).unwrap();
    assert!(t.first == first && t.angles.is_empty() && t.gaps.is_empty());
    ways.push(("table", bare(&t.nodes, &t.weights)));
    let t = r.table(first, last, true, 32 * len as u64, &mut no).unwrap();
    assert!(t.first == first && t.angles.len() == len && t.gaps.len() == len);
    let mut all = bare(&t.nodes, &t.weights);
    for (p, (a, g)) in all.iter_mut().zip(t.angles.iter().zip(&t.gaps)) {
        (p.angle, p.gap) = (*a, *g);
    }
    ways.push(("table with ends", all));
    if (first, last) == (1, n) {
        let t = rule(n, 16 * n, &mut no).unwrap();
        assert!(t.first == 1 && t.angles.is_empty() && t.gaps.is_empty());
        ways.push(("rule", bare(&t.nodes, &t.weights)));
    }
    ways
}

/// p is node k (k <= (n + 1)/2), or with `right` its mirror image, to the given units in the last place; NaN angles and gaps are passed over.
fn compare(p: &Node, right: bool, middle: bool, v: &[f64; 8], most: [f64; 4], at: &str) {
    let [c, cl, w, wl, t, tl, g, gl] = *v;
    if middle {
        assert!(p.x.to_bits() == 0 && (p.gap.is_nan() || p.gap == 1.0), "{at}: middle {p:?}");
    } else {
        assert!((p.x > 0.0) == right, "{at}: side");
        assert!(ulps(p.x.abs(), c, cl) <= most[0], "{at}: x {}", ulps(p.x.abs(), c, cl));
        assert!(p.gap.is_nan() || ulps(p.gap, g, gl) <= most[3], "{at}: gap {}", ulps(p.gap, g, gl));
    }
    assert!(ulps(p.weight, w, wl) <= most[1], "{at}: weight {}", ulps(p.weight, w, wl));
    if p.angle.is_nan() {
    } else if right {
        // pi - t; pi as two f64
        let e = ((p.angle - std::f64::consts::PI) + t) - 1.224_646_799_147_353_2e-16 + tl;
        assert!(e.abs() <= most[2] * if p.angle >= 2.0 { 4.45e-16 } else { 2.23e-16 }, "{at}: angle on the right {e}");
    } else {
        assert!(ulps(p.angle, t, tl) <= most[2], "{at}: angle {}", ulps(p.angle, t, tl));
    }
}

#[test]
fn published_values() {
    for (n, half) in PUBLISHED {
        for (way, nodes) in all_ways(n, 1, n) {
            assert_eq!(nodes.len() as u64, n);
            for (i, p) in nodes.iter().enumerate() {
                let i = i as u64;
                let out = if 2 * i < n { n.div_ceil(2) - 1 - i } else { i - n / 2 };
                let (x, w) = half[out as usize];
                // printed to 15 decimals for n = 5, to more than an f64 holds for the others
                let most = if n == 5 { 6.0e-16 } else { 1.2e-16 };
                assert!((p.x.abs() - x).abs() <= most && (x == 0.0 || (p.x < 0.0) == (2 * i < n)), "{way} {n} {i}: x");
                assert!((p.weight - w).abs() <= most, "{way} {n} {i}: weight");
                assert!(p.angle.is_nan() || (p.angle.cos() + p.x).abs() <= 3.0e-16, "{way} {n} {i}: angle");
                assert!(p.gap.is_nan() || (p.gap - (1.0 - x)).abs() <= 2.0 * most, "{way} {n} {i}: gap");
            }
        }
    }
}

#[test]
fn reference_values_by_every_way() {
    let mut rows = Vec::new();
    for l in include_str!("data.txt").lines().chain(include_str!("far.txt").lines()).filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = l.split(' ').collect();
        let mut v = [0.0; 8];
        for (v, s) in v.iter_mut().zip(&f[2..]) {
            *v = f64::from_bits(u64::from_str_radix(s, 16).unwrap());
        }
        rows.push((f[0].parse::<u64>().unwrap(), f[1].parse::<u64>().unwrap(), v));
    }
    assert_eq!(rows.len(), 370 + 264);
    let mut whole: Option<(u64, Vec<(&str, Vec<Node>)>)> = None;
    for (n, k, v) in &rows {
        let (n, k, other) = (*n, *k, *n + 1 - *k);
        let most = [0.51; 4];
        if n <= 2000 {
            if whole.as_ref().is_none_or(|w| w.0 != n) {
                whole = Some((n, all_ways(n, 1, n)));
            }
            for (way, nodes) in &whole.as_ref().unwrap().1 {
                compare(&nodes[k as usize - 1], false, k == other, v, most, &format!("{way} {n} {k}"));
                compare(&nodes[other as usize - 1], k != other, k == other, v, most, &format!("{way} {n} {other}"));
            }
        } else if other - k < 10 {
            // a range across the middle: `table` copies here
            for (way, nodes) in all_ways(n, k, other) {
                compare(&nodes[0], false, k == other, v, most, &format!("{way} {n} {k}"));
                compare(&nodes[nodes.len() - 1], k != other, k == other, v, most, &format!("{way} {n} {other}"));
            }
        } else {
            for (at, right) in [(k, false), (other, true)] {
                for (way, nodes) in all_ways(n, at, at) {
                    compare(&nodes[0], right, false, v, most, &format!("{way} {n} {at}"));
                }
            }
        }
    }
}

/// SPEC.md, section 5: the largest errors found, and the bound for users.
#[test]
fn largest_errors_found() {
    for (n, k, v) in &WORST {
        for (at, right) in [(*k, false), (n + 1 - k, true)] {
            for (way, nodes) in all_ways(*n, at, at) {
                compare(&nodes[0], right, false, v, [0.506, 0.553, 0.502, 0.515], &format!("{way} {n} {at}"));
                assert!(((nodes[0].weight - v[2]) - v[3]).abs() <= 1.07 * f64::EPSILON / 2.0 * v[2], "{way} {n} {at}: relative");
            }
        }
    }
}

/// SPEC.md, section 4: from which n on the first node is -1.
#[test]
fn first_node_becomes_minus_one() {
    for ((n, k, v), one) in EDGE.iter().zip([false, true]) {
        for (way, nodes) in all_ways(*n, *k, *k) {
            assert_eq!(nodes[0].x == -1.0, one, "{way} {n}");
            compare(&nodes[0], false, false, v, [0.51; 4], &format!("{way} {n}"));
        }
    }
}

#[test]
fn constants_and_messages() {
    assert_eq!((MAX_N, BLOCK), (4_503_599_627_370_495, 4096));
    assert_eq!(Rule::new(4_503_599_627_370_495).unwrap().n(), 4_503_599_627_370_495);
    assert_eq!(Rule::new(4_503_599_627_370_496).unwrap_err(), Error::TooMany);
    let texts = [
        (Error::Zero, "a rule needs at least one node"),
        (Error::TooMany, "more than 4503599627370495 nodes"),
        (Error::Range, "bad range of nodes"),
        (Error::Length, "slices of different lengths"),
        (Error::Memory(48), "48 bytes needed"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, text) in texts {
        assert_eq!(e.to_string(), text);
    }
    assert_eq!(rule(3, 47, &mut no).unwrap_err(), Error::Memory(48));
    assert_eq!(rule(1_000_000_000, 15_999_999_999, &mut no).unwrap_err(), Error::Memory(16_000_000_000));
}

/// 10,000 nodes: asked at nodes 0, 4096 and 8192.
#[test]
fn stop_in_numbers() {
    let r = Rule::new(10_000).unwrap();
    let mut asked = 0;
    let mut count = || {
        asked += 1;
        false
    };
    let (mut x, mut w) = (vec![0.0; 10_000], vec![0.0; 10_000]);
    rule(10_000, u64::MAX, &mut count).unwrap();
    r.table(1, 10_000, true, u64::MAX, &mut count).unwrap();
    r.fill(1, &mut x, &mut w, &mut count).unwrap();
    r.for_each(1, 10_000, &mut count, &mut |_, _| ()).unwrap();
    assert_eq!(asked, 12);
    assert_eq!(rule(10_000, u64::MAX, &mut || true).unwrap_err(), Error::Cancelled);
}
