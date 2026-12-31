//! An edge that no other test here reaches: a value exactly between two doubles, where the arithmetic drops bits that are all 0.
use fill::*;

/// SPEC.md, section 7: the rounding needs to know whether a set bit was dropped. Here only zeros are (1 to 27 of them), and the
/// division leaves nothing: a tie, which goes to the even double. The first four rows fit 128 bits, the others do not.
/// The arguments are our own: for y1 and an odd n of 54 bits, y0 is chosen so that (y0 + 2^t y1) / (2^t + 1) = 2^t n.
#[test]
fn ties_after_dropped_zeros_go_to_even() {
    for (t, y0, y1, want) in [
        (11, 5.549621050916658e22, 2394022144328617.0, 2.708692702123873e19),
        (17, 1.8271725697371977e26, 6775740814592725.0, 1.3940181813464237e21),
        (23, 1.0258679285026723e30, 4413918281725945.0, 1.2229297676519461e23),
        (20, 1.927737090063074e28, 2525198848904319.0, 1.838431850831522e22),
        (38, 1.1441183971491203e39, 7308535435366405.0, 4.162278481624405e27),
        (44, 5.405967039055038e42, 8196539543682177.0, 3.072936487487183e29),
        (50, 1.470410944024204e46, 3718197735599785.0, 1.3059872685731858e31),
        (41, 7.540730708030319e40, 479978779999095.0, 3.4291273132234875e28),
    ] {
        let x = [0i64, 1 << t, (1 << t) + 1];
        let xf = x.map(|x| x as f64);
        for s in [1.0, -1.0] {
            for index in [Index::Int(&x), Index::Float(&xf)] {
                let v = [s * y0, f64::NAN, s * y1];
                let got = fill_linear(Values::Float(&v), None, index, None, &Rules::interpolate(), &mut || false).unwrap();
                assert_eq!(got.values[1], s * want, "{t} {s} {index:?}");
            }
        }
    }
}
