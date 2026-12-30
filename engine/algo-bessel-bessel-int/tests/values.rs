//! Every stored reference value (tests/ref.txt, made by tools/gen_ref.py from Arb's balls): J, Y, I, K and the scaled
//! forms within a unit in the last place of the rounded reference; next to a zero of J, Y or I_-nu, where that can't be had, with
//! 2^-58 M more, M = sqrt(J^2 + Y^2) or the two terms of I_-nu (2^-55 M above order 2^38). See also tests/points.txt.
use spf_bessel_int as b;
fn ulp(v: f64) -> f64 {
    let v = v.abs().max(f64::MIN_POSITIVE);
    f64::from_bits(v.to_bits() + 1) - v
}
/// The points where reviewers found errors above an earlier claim, and the worst ones of our own runs, at half the claim of SPEC.md:
/// 0.5 ulp + 2^-59 of the function (of M for J and Y; of the two terms of the reflection for I_-nu; 2^-57 M above order 2^38, 2^-56 M above 2^44)
#[test]
fn points_of_the_reviews() {
    for l in include_str!("points.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let g = |i: usize| f64::from_bits(u64::from_str_radix(t[i], 16).unwrap());
        let (nu, x, want, rest, m) = (g(1), g(2), g(3), g(4), g(5));
        let v = match t[0] {
            "j" => b::j,
            "y" => b::y,
            "i" => b::i,
            "k" => b::k,
            "ie" => b::i_scaled,
            _ => b::k_scaled,
        }(nu, x);
        let e = ((v.value - want) - rest).abs();
        let u = 2f64.powi(if nu > 2f64.powi(44) { -56 } else if nu > 2f64.powi(38) { -57 } else { -59 });
        assert!(e <= 0.5 * ulp(want) + u * m.max(want.abs()), "{} nu={nu} x={x}: {v:?} is {:.3} ulp off", t[0], e / ulp(want));
    }
}
#[test]
fn stored_references() {
    let (mut n, mut exact, mut near) = (0, 0, 0);
    for l in include_str!("ref.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let g = |i: usize| f64::from_bits(u64::from_str_radix(t[i], 16).unwrap());
        let (nu, x, want, m) = (g(1), g(2), g(3), g(4));
        let f = match t[0] {
            "j" => b::j,
            "y" => b::y,
            "i" => b::i,
            "k" => b::k,
            "ie" => b::i_scaled,
            "ke" => b::k_scaled,
            _ => panic!("{l}"),
        };
        let v = f(nu, x);
        n += 1;
        if want.is_infinite() {
            assert!(v.value == want && v.status == b::Status::Overflow, "{l}: {v:?}");
            exact += 1;
            continue;
        }
        // (want is itself rounded: at most one unit apart means an error below 1.5 ulp; how far below is measured by tools/accuracy.py)
        let d = (v.value - want).abs();
        if d == 0.0 {
            exact += 1;
        } else if d > ulp(want) {
            near += 1;
            let u = 2f64.powi(if nu.abs() > 2f64.powi(38) { -55 } else { -58 });
            assert!(d <= ulp(want) + u * m, "{} nu={nu:e} x={x:e}: {:e}, not {want:e} ({:.2} ulp)", t[0], v.value, d / ulp(want));
        }
    }
    assert!(n > 8000, "{n}");
    // (an error of 0.51 ulp rounds away from the nearest in 1 % of the cases)
    assert!(exact as f64 > 0.94 * n as f64, "{exact} of {n} are the nearest double, {near} are off by more than one");
}
