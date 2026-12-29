//! Written by bench/values.py (mpmath, 60 digits); matrices by columns.
/// The real form of the test, keys 1, 0, 2, 2: T'
pub const REAL_T: [f64; 16] = [-2.0, 0.0, 0.0, 0.0, -4.4633681472105267, 5.0, 0.0, 0.0, -1.6215673197470151, 0.22105250506373377, 1.0, 0.0, 2.471768920258114, -1.0526887616584157, -2.2764456452821597, 3.0];
/// Q' = Q0 W
pub const REAL_Q: [f64; 16] = [0.56471638336387583, -0.32694106405277022, 0.74304787284720504, -0.14860957456944101, -0.11631493862472645, 0.66748049746738447, 0.24327307424779388, -0.69408848996323692, -0.29831998397982254, -0.66365387740438782, -0.19671825030553515, -0.6571686603613482, 0.76063882925566492, 0.084515425472851658, -0.5916079783099616, -0.25354627641855497];
/// The complex form of the test, reversed: T'
pub const COMPLEX_T: [(f64, f64); 9] = [(2.0, -2.0), (0.0, 0.0), (0.0, 0.0), (2.352484057345255, -1.27592355652624), (-1.0, 2.0), (0.0, 0.0), (-0.3007392305039722, 2.3135331789020099), (0.20591332859596226, 1.8309990945655349), (1.0, 1.0)];
/// Q'
pub const COMPLEX_Q: [(f64, f64); 9] = [(0.71773386837945118, -0.17628551153179503), (0.050367289009084293, -0.17628551153179503), (-0.64218293486582474, -0.088142755765897513), (-0.3404026682499051, -0.26007165509358531), (0.7927666860864309, 0.26007165509358531), (-0.29270612918834022, -0.18626753675621651), (0.438598722555895, -0.279108277990115), (0.438598722555895, -0.279108277990115), (0.677834389404565, 0.0)];
/// ||T W - W T'|| / ||T|| of the real form times 2^-1033
pub const REAL_SMALL_ERROR: f64 = 3.0898607534967253e-14;
/// the same times 2^-1041, above the limit
pub const REAL_TINY_ERROR: f64 = 1.0661588362653665e-11;
/// ||T W - W T'|| / ||T|| of the complex form times 2^-1031
pub const COMPLEX_SMALL_ERROR: f64 = 1.3632105755174382e-14;
/// the same times 2^-1039, above the limit
pub const COMPLEX_TINY_ERROR: f64 = 2.780082859094331e-12;
/// [1 3 1; -2 1 2; 0 0 4], the last one selected: |first column of W|
pub const PAIR_FIRST: [f64; 3] = [0.50155039131781754, 0.22291128503014113, 0.83591731886302923];
/// |b| and |c| of the pair in T', the smaller one first
pub const PAIR_BLOCK: [f64; 2] = [2.0927902282231305, 2.8669858636975096];
/// the norm of the first row of T' beside its diagonal
pub const PAIR_ROW: f64 = 2.3239236471993701;
/// times 2^-1032: how far the pair moves, relative to ||T||; both imaginary parts are rounded too
pub const PAIR_SMALL_MOVED: f64 = 3.789561257387201e-14;
/// and the backward error
pub const PAIR_SMALL_ERROR: f64 = 1.6776491302936352e-14;
/// [1 4 1 2; -1 1 3 -1; 0 0 -1 1; 0 0 -3 -1], the second pair first: Q1 Q1^T for the first two columns of Q'
pub const PAIRS_PROJECTOR: [f64; 16] = [0.57455148499924619, -0.29172320217096336, 0.38233077039047188, -0.1147293833860998, -0.29172320217096336, 0.17051108095884215, -0.22071460877431027, -0.087290818634102216, 0.38233077039047188, -0.22071460877431027, 0.28599427106889793, 0.096487260666365144, -0.1147293833860998, -0.087290818634102216, 0.096487260666365144, 0.96894316297301372];
/// s, sep_1 and ||T||_1 of the real form, m = 3
pub const REAL_CONDITION: [f64; 3] = [0.72562240253068188, 1.3333333333333333, 14.0];
/// s, sep_1 and ||T||_1 of the pairs form, m = 2
pub const PAIRS_CONDITION: [f64; 3] = [0.52085753562529471, 0.73737373737373737, 8.0];
/// s, sep_1 and ||T||_1 of the complex form, m = 1
pub const COMPLEX_CONDITION: [f64; 3] = [0.51987524491003634, 1.5450849718747371, 7.2426406871192851];
/// V diag(-1, 2, 3) V^-1 with V = [1 1 0; 0 1 1; 1 1 1]
pub const FULL: [f64; 9] = [2.0, -1.0, -1.0, 3.0, 2.0, 3.0, -3.0, 1.0, 0.0];
/// ||strict upper triangle of T||_F for its Schur form: ||A||_F^2 without the squares of the eigenvalues
pub const FULL_REST: f64 = 4.8989794855663562;
/// the swap of tests/errors.rs, `refused`: `left`
pub const REFUSED_LEFT: f64 = 0.066773767439625487;
